"""SQLite storage for products, barcodes and stock movements.

Stock is never stored as a number that gets overwritten. Every change is a
movement row (OPENING, IN or OUT), and the balance is always

    opening + stock in - stock out

summed over the movements. That way the ledger and the current stock can
never disagree.
"""
import os
import sqlite3
from contextlib import contextmanager

DEFAULT_PATH = os.environ.get(
    "INVENTORY_DB",
    os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "inventory.db"),
)

SCHEMA = """
CREATE TABLE IF NOT EXISTS products (
    id          INTEGER PRIMARY KEY,
    code        TEXT NOT NULL UNIQUE COLLATE NOCASE,
    description TEXT NOT NULL DEFAULT '',
    brand       TEXT NOT NULL DEFAULT 'Kohler',
    unit        TEXT NOT NULL DEFAULT 'Nos',
    created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- Extra barcodes that point at a product (e.g. an EAN printed on the box
-- that is not the Kohler product code itself).
CREATE TABLE IF NOT EXISTS barcodes (
    barcode    TEXT PRIMARY KEY COLLATE NOCASE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS movements (
    id         INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    date       TEXT NOT NULL,                       -- YYYY-MM-DD
    type       TEXT NOT NULL CHECK (type IN ('OPENING','IN','OUT')),
    qty        INTEGER NOT NULL CHECK (qty > 0),
    voucher_no TEXT NOT NULL DEFAULT '',
    branch     TEXT NOT NULL DEFAULT '',
    party      TEXT NOT NULL DEFAULT '',
    note       TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS ix_mov_product_date ON movements(product_id, date, id);
CREATE INDEX IF NOT EXISTS ix_mov_date ON movements(date);
"""

# Signed quantity: opening and stock in add, stock out subtracts.
SIGNED = "CASE m.type WHEN 'OUT' THEN -m.qty ELSE m.qty END"


def connect(path=None):
    path = path or DEFAULT_PATH
    if path != ":memory:":
        os.makedirs(os.path.dirname(path), exist_ok=True)
    conn = sqlite3.connect(path, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.executescript(SCHEMA)
    return conn


@contextmanager
def tx(conn):
    """Run a block in one transaction: all of it is saved, or none of it."""
    try:
        conn.execute("BEGIN")
        yield conn
        conn.execute("COMMIT")
    except Exception:
        conn.execute("ROLLBACK")
        raise


# ---------------------------------------------------------------- products

def find_product(conn, code):
    """Look a scanned code up: first as a product code, then as a linked barcode."""
    code = (code or "").strip()
    if not code:
        return None
    row = conn.execute("SELECT * FROM products WHERE code = ?", (code,)).fetchone()
    if row is None:
        row = conn.execute(
            "SELECT p.* FROM barcodes b JOIN products p ON p.id = b.product_id WHERE b.barcode = ?",
            (code,),
        ).fetchone()
    return row


def get_product(conn, product_id):
    return conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()


def balance(conn, product_id, before=None):
    """Stock on hand. With `before` (YYYY-MM-DD), the balance at the start of that day."""
    sql = f"SELECT COALESCE(SUM({SIGNED}), 0) FROM movements m WHERE m.product_id = ?"
    args = [product_id]
    if before:
        sql += " AND m.date < ?"
        args.append(before)
    return conn.execute(sql, args).fetchone()[0]


def search_products(conn, q="", limit=50, in_stock_only=False, offset=0, stock=None, product_id=None):
    """Products with opening / in / out / balance totals for the inventory list.
    `stock`: 'in' = balance above 0, 'out' = balance 0 or less."""
    where, args = [], []
    for word in (q or "").split():
        where.append("(p.code LIKE ? OR p.description LIKE ?)")
        args += [f"%{word}%", f"%{word}%"]
    if product_id is not None:
        where.append("p.id = ?")
        args.append(product_id)
    if in_stock_only:
        stock = "in"
    having = {"in": "HAVING balance > 0", "out": "HAVING balance <= 0"}.get(stock, "")
    sql = f"""
        SELECT p.*,
               COALESCE(SUM(CASE WHEN m.type='OPENING' THEN m.qty END),0) AS opening,
               COALESCE(SUM(CASE WHEN m.type='IN'      THEN m.qty END),0) AS stock_in,
               COALESCE(SUM(CASE WHEN m.type='OUT'     THEN m.qty END),0) AS stock_out,
               COALESCE(SUM({SIGNED}),0) AS balance
        FROM products p LEFT JOIN movements m ON m.product_id = p.id
        {'WHERE ' + ' AND '.join(where) if where else ''}
        GROUP BY p.id {having}
        ORDER BY p.description COLLATE NOCASE, p.code
        LIMIT ? OFFSET ?"""
    return conn.execute(sql, args + [limit, offset]).fetchall()


def count_products(conn):
    return conn.execute("SELECT COUNT(*) FROM products").fetchone()[0]


def upsert_product(conn, code, description, brand="Kohler", unit="Nos"):
    """Insert a product, or update its description/brand if the code exists.
    Returns 'added' or 'updated'."""
    code = str(code).strip()
    existing = conn.execute("SELECT id FROM products WHERE code = ?", (code,)).fetchone()
    if existing:
        # A blank description in the file never wipes a name that was typed in here.
        conn.execute(
            "UPDATE products SET description = COALESCE(NULLIF(?, ''), description), brand = ? WHERE id = ?",
            (description, brand or "Kohler", existing["id"]),
        )
        return "updated"
    conn.execute(
        "INSERT INTO products (code, description, brand, unit) VALUES (?,?,?,?)",
        (code, description, brand or "Kohler", unit or "Nos"),
    )
    return "added"


def product_totals(conn, product_id):
    rows = search_products(conn, limit=1, product_id=product_id)
    return rows[0] if rows else None


class BarcodeInUse(ValueError):
    def __init__(self, barcode, current):
        super().__init__(
            f"Barcode {barcode} is already linked to {current['code']} ({current['description']})")
        self.current = current


def link_barcode(conn, barcode, product_id, move=False):
    """Link an extra barcode to a product. A barcode already linked to a
    different product is only moved when `move` is True (asked for explicitly)."""
    barcode = barcode.strip()
    if not barcode:
        raise ValueError("Barcode is empty")
    clash = conn.execute("SELECT id FROM products WHERE code = ?", (barcode,)).fetchone()
    if clash and clash["id"] != product_id:
        raise ValueError(f"{barcode} is already the product code of another product")
    current = conn.execute(
        "SELECT p.* FROM barcodes b JOIN products p ON p.id = b.product_id WHERE b.barcode = ?",
        (barcode,)).fetchone()
    if current and current["id"] != product_id and not move:
        raise BarcodeInUse(barcode, current)
    conn.execute(
        "INSERT INTO barcodes (barcode, product_id) VALUES (?, ?) "
        "ON CONFLICT(barcode) DO UPDATE SET product_id = excluded.product_id",
        (barcode, product_id),
    )


# --------------------------------------------------------------- movements

class StockError(ValueError):
    pass


def add_movement(conn, product_id, date, type_, qty, voucher_no="", branch="", party="",
                 note="", allow_negative=False):
    qty = int(qty)
    if qty <= 0:
        raise StockError("Quantity must be at least 1")
    if type_ not in ("OPENING", "IN", "OUT"):
        raise StockError(f"Unknown movement type {type_}")
    if type_ == "OUT" and not allow_negative:
        # The balance on that date, and on every later date, must stay >= 0
        # (a back-dated stock out lowers every balance after it).
        available = lowest_balance_after(conn, product_id, date)
        if qty > available:
            p = get_product(conn, product_id)
            raise StockError(
                f"Only {max(available, 0)} of {p['code']} ({p['description']}) in stock, "
                f"you're taking out {qty}. Lower the quantity or remove the item."
            )
    cur = conn.execute(
        "INSERT INTO movements (product_id, date, type, qty, voucher_no, branch, party, note) "
        "VALUES (?,?,?,?,?,?,?,?)",
        (product_id, date, type_, qty, voucher_no or "", branch or "", party or "", note or ""),
    )
    return cur.lastrowid


def _running_points(conn, product_id, after_date):
    """Running balances at the end of `after_date` and after each later entry."""
    running = conn.execute(
        f"SELECT COALESCE(SUM({SIGNED}),0) FROM movements m WHERE m.product_id = ? AND m.date <= ?",
        (product_id, after_date),
    ).fetchone()[0]
    points = [running]
    for r in conn.execute(
        "SELECT type, qty FROM movements WHERE product_id = ? AND date > ? "
        "ORDER BY date, CASE type WHEN 'OPENING' THEN 0 ELSE 1 END, id",
        (product_id, after_date),
    ):
        running += -r["qty"] if r["type"] == "OUT" else r["qty"]
        points.append(running)
    return points


def lowest_balance_after(conn, product_id, date):
    """How much can go out on `date` without any later balance dropping below 0."""
    return min(_running_points(conn, product_id, date))


def ledger_goes_negative(conn, product_id):
    running = 0
    for r in conn.execute(
        "SELECT type, qty FROM movements WHERE product_id = ? "
        "ORDER BY date, CASE type WHEN 'OPENING' THEN 0 ELSE 1 END, id",
        (product_id,),
    ):
        running += -r["qty"] if r["type"] == "OUT" else r["qty"]
        if running < 0:
            return True
    return False


def set_opening(conn, product_id, date, qty, note=""):
    """Opening stock is one figure per product: setting it again replaces it."""
    conn.execute("DELETE FROM movements WHERE product_id = ? AND type = 'OPENING'", (product_id,))
    if int(qty) > 0:
        add_movement(conn, product_id, date, "OPENING", qty, note=note or "Opening stock")
    if ledger_goes_negative(conn, product_id):
        raise StockError("That opening is less than what has already gone out after it.")


def delete_movement(conn, movement_id):
    row = conn.execute("SELECT * FROM movements WHERE id = ?", (movement_id,)).fetchone()
    if row is None:
        raise StockError("Entry not found")
    conn.execute("DELETE FROM movements WHERE id = ?", (movement_id,))
    if row["type"] != "OUT" and ledger_goes_negative(conn, row["product_id"]):
        # Removing stock that was later sold would leave the ledger negative.
        raise StockError("Can't delete: that stock has already gone out. Delete the stock out first.")
    return row


def recent_movements(conn, limit=30, type_=None):
    sql = """SELECT m.*, p.code, p.description FROM movements m
             JOIN products p ON p.id = m.product_id"""
    args = []
    if type_:
        sql += " WHERE m.type = ?"
        args.append(type_)
    sql += " ORDER BY m.date DESC, m.id DESC LIMIT ?"
    return [with_reason(r) for r in conn.execute(sql, args + [limit]).fetchall()]


def units_in_stock(conn):
    """Total units on hand across all products (products below zero count as zero)."""
    row = conn.execute(f"""
        SELECT COALESCE(SUM(CASE WHEN b > 0 THEN b ELSE 0 END), 0), COALESCE(SUM(b > 0), 0)
        FROM (SELECT SUM({SIGNED}) AS b FROM movements m GROUP BY m.product_id)""").fetchone()
    return {"units": row[0], "products": row[1]}


def list_movements(conn, date_from=None, date_to=None, product_id=None, type_=None, q="",
                   limit=50, offset=0):
    """Movements across all products, newest first, for Movement History."""
    where, args = [], []
    if date_from:
        where.append("m.date >= ?"); args.append(date_from)
    if date_to:
        where.append("m.date <= ?"); args.append(date_to)
    if product_id:
        where.append("m.product_id = ?"); args.append(product_id)
    if type_ == "IN":
        where.append("m.type IN ('IN','OPENING')")
    elif type_ == "OUT":
        where.append("m.type = 'OUT'")
    for word in (q or "").split():
        where.append("(p.code LIKE ? OR p.description LIKE ? OR m.party LIKE ? OR m.voucher_no LIKE ?)")
        args += [f"%{word}%"] * 4
    w = ("WHERE " + " AND ".join(where)) if where else ""
    base = f"FROM movements m JOIN products p ON p.id = m.product_id {w}"
    total = conn.execute(f"SELECT COUNT(*) {base}", args).fetchone()[0]
    rows = conn.execute(
        f"SELECT m.*, p.code, p.description {base} ORDER BY m.date DESC, m.id DESC LIMIT ? OFFSET ?",
        args + [limit, offset]).fetchall()
    return {"total": total, "rows": [with_reason(r) for r in rows]}


def update_product(conn, product_id, description=None, brand=None):
    """Edit a product's description / brand. The product code never changes."""
    p = get_product(conn, product_id)
    if p is None:
        raise ValueError("Product not found")
    desc = p["description"] if description is None else str(description).strip()
    br = p["brand"] if brand is None else (str(brand).strip() or p["brand"])
    conn.execute("UPDATE products SET description = ?, brand = ? WHERE id = ?", (desc, br, product_id))


def today_totals(conn, date):
    """Stock in / out quantities dated `date` (opening stock is not counted as stock in)."""
    row = conn.execute(
        "SELECT COALESCE(SUM(CASE WHEN type='IN' THEN qty END),0), "
        "       COALESCE(SUM(CASE WHEN type='OUT' THEN qty END),0) "
        "FROM movements WHERE date = ?", (date,)).fetchone()
    return {"in": row[0], "out": row[1]}


# ----------------------------------------------------------------- reasons
# Why stock moved. Saved at the start of the existing `note` column (no
# database change): "Customer purchase" or "Customer purchase — remarks".
# Entries without one of these labels are shown as "Not specified".
REASONS = {
    "IN": ["New stock received", "Customer return", "Transfer received", "Other"],
    "OUT": ["Customer purchase", "Transfer to another location", "Return to supplier",
            "Damaged stock removed", "Other"],
}
# Earlier labels, still read back correctly.
LEGACY_REASONS = {"Other stock received": "Other", "Other stock issued": "Other"}
SEP = " — "


def make_note(type_, reason, remarks=""):
    if reason not in REASONS.get(type_, []):
        raise ValueError("Choose why the stock is moving")
    remarks = (remarks or "").strip()
    return reason + (SEP + remarks if remarks else "")


def split_note(type_, note):
    """(reason, remarks) read back from a movement's note."""
    note = note or ""
    if type_ == "OPENING":
        return "Opening stock", "" if note == "Opening stock" else note
    labels = [(r, r) for r in REASONS.get(type_, [])] + list(LEGACY_REASONS.items())
    # Longest label first, so "Other stock issued" is not read as "Other".
    for label, reason in sorted(labels, key=lambda x: -len(x[0])):
        if note == label:
            return reason, ""
        if note.startswith(label + SEP):
            return reason, note[len(label) + len(SEP):]
    return "", note


def with_reason(row):
    d = dict(row)
    d["reason"], d["remarks"] = split_note(d["type"], d.get("note"))
    return d


def ledger(conn, product_id, date_from=None, date_to=None, type_=None):
    """The stock ledger of one product for a date range.

    Returns the balance brought forward (everything before `date_from`), the
    rows inside the range with a running balance, and the totals.
    """
    bf = balance(conn, product_id, before=date_from) if date_from else 0
    sql = "SELECT * FROM movements WHERE product_id = ?"
    args = [product_id]
    if date_from:
        sql += " AND date >= ?"
        args.append(date_from)
    if date_to:
        sql += " AND date <= ?"
        args.append(date_to)
    sql += " ORDER BY date, CASE type WHEN 'OPENING' THEN 0 ELSE 1 END, id"
    running = bf
    rows, receipts, issues = [], 0, 0
    for m in conn.execute(sql, args).fetchall():
        signed = -m["qty"] if m["type"] == "OUT" else m["qty"]
        running += signed
        if m["type"] == "OUT":
            issues += m["qty"]
        else:
            receipts += m["qty"]
        if type_ and not (
            (type_ == "IN" and m["type"] in ("IN", "OPENING")) or (type_ == m["type"])
        ):
            continue  # filtered out of the view, but still counted in the balance
        rows.append({**with_reason(m), "balance": running})
    return {
        "balance_bf": bf,
        "rows": rows,
        "total_receipts": receipts,
        "total_issues": issues,
        "closing": running,
    }
