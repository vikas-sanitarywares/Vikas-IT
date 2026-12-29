"""SQLite storage for products, barcodes and stock movements.

Stock is never stored as a number that gets overwritten. Every change is a
movement row (OPENING, IN or OUT), and the balance is always

    opening + stock in - stock out

summed over the movements. That way the ledger and the current stock can
never disagree.
"""
import datetime as dt
import json
import os
import re
import sqlite3
from contextlib import contextmanager

from . import pg

# DATABASE_URL (postgresql://..., e.g. Supabase) wins; otherwise a SQLite file.
DEFAULT_PATH = os.environ.get("DATABASE_URL") or os.environ.get(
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

-- The shop's branches (a new table; admins add and rename them in Settings).
-- The default branch is where entries saved without a branch belong.
CREATE TABLE IF NOT EXISTS branches (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- Where each branch is and what it is, for grouping the branch lists. Kept apart
-- from the branches table; a branch without a row here simply has no place set.
CREATE TABLE IF NOT EXISTS branch_details (
    branch_id  INTEGER PRIMARY KEY REFERENCES branches(id),
    place      TEXT NOT NULL,
    kind       TEXT NOT NULL CHECK (kind IN ('warehouse','store'))
);

-- Brands added by the admin, offered when importing products even before any
-- product has them.
CREATE TABLE IF NOT EXISTS saved_brands (
    name       TEXT PRIMARY KEY
);

-- Main brands (db.BRANDS) an admin took out of the list, in small letters.
CREATE TABLE IF NOT EXISTS removed_brands (
    name       TEXT PRIMARY KEY
);

-- Stock counts (see counts.py). Product code and name are copied into the items
-- so the history stays readable even if the product is later deleted.
CREATE TABLE IF NOT EXISTS stock_takings (
    id         INTEGER PRIMARY KEY,
    branch     TEXT NOT NULL,
    no         INTEGER NOT NULL,
    last_no    INTEGER NOT NULL DEFAULT 0,
    started_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_takings_branch_no ON stock_takings (lower(branch), no);

CREATE TABLE IF NOT EXISTS stock_counts (
    id         INTEGER PRIMARY KEY,
    taking_id  INTEGER NOT NULL REFERENCES stock_takings(id),
    branch     TEXT NOT NULL,
    status     TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','saved')),
    no         INTEGER,
    rack       TEXT NOT NULL DEFAULT '',
    count_date TEXT NOT NULL,
    counted_by TEXT NOT NULL DEFAULT '',
    remarks    TEXT NOT NULL DEFAULT '',
    version    INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL,
    saved_at   TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_counts_taking_no ON stock_counts (taking_id, no);

CREATE TABLE IF NOT EXISTS stock_count_items (
    id          INTEGER PRIMARY KEY,
    count_id    INTEGER NOT NULL REFERENCES stock_counts(id),
    product_id  INTEGER,
    code        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    counted     INTEGER,
    register    INTEGER,
    difference  INTEGER,
    balance     INTEGER,
    movement_id INTEGER,
    removed     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_count_items_count ON stock_count_items (count_id);
CREATE INDEX IF NOT EXISTS ix_count_items_movement ON stock_count_items (movement_id);

-- Stock reserved for customers (see reservations.py). reservation_moves links a
-- reservation to the stock out entries it was collected with.
CREATE TABLE IF NOT EXISTS reservations (
    id             INTEGER PRIMARY KEY,
    no             INTEGER NOT NULL,
    branch         TEXT NOT NULL,
    product_id     INTEGER NOT NULL REFERENCES products(id),
    customer       TEXT NOT NULL,
    executive      TEXT NOT NULL,
    qty            INTEGER NOT NULL CHECK (qty > 0),
    reserved_on    TEXT NOT NULL,
    reserved_until TEXT NOT NULL,
    remarks        TEXT NOT NULL DEFAULT '',
    status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','cancelled')),
    created_by     TEXT NOT NULL DEFAULT '',
    created_at     TEXT NOT NULL,
    updated_by     TEXT NOT NULL DEFAULT '',
    updated_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_reservations_product ON reservations (product_id);
CREATE INDEX IF NOT EXISTS ix_reservations_no ON reservations (no);

CREATE TABLE IF NOT EXISTS reservation_moves (
    id             INTEGER PRIMARY KEY,
    reservation_id INTEGER NOT NULL REFERENCES reservations(id),
    movement_id    INTEGER NOT NULL,
    qty            INTEGER NOT NULL CHECK (qty > 0)
);
CREATE INDEX IF NOT EXISTS ix_reservation_moves_res ON reservation_moves (reservation_id);
CREATE INDEX IF NOT EXISTS ix_reservation_moves_mov ON reservation_moves (movement_id);

-- What happened to a reservation, for Movement History: reserved or released,
-- how many and when. (Collected quantities are the stock out entries themselves.)
CREATE TABLE IF NOT EXISTS reservation_log (
    id             INTEGER PRIMARY KEY,
    reservation_id INTEGER NOT NULL REFERENCES reservations(id),
    seq            INTEGER NOT NULL,
    date           TEXT NOT NULL,
    kind           TEXT NOT NULL CHECK (kind IN ('RESERVED','RELEASED')),
    qty            INTEGER NOT NULL CHECK (qty > 0),
    note           TEXT NOT NULL DEFAULT '',
    done_by        TEXT NOT NULL DEFAULT '',
    created_at     TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_reservation_log_seq ON reservation_log (reservation_id, seq);

-- Changes an admin made to a stock entry: who, when, and the old and new values
-- ("changes" is JSON: detail -> [old, new]). A row is never changed; it goes with its entry.
CREATE TABLE IF NOT EXISTS movement_edits (
    id          INTEGER PRIMARY KEY,
    movement_id INTEGER NOT NULL REFERENCES movements(id) ON DELETE CASCADE,
    edited_at   TEXT NOT NULL,
    edited_by   TEXT NOT NULL,
    changes     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_movement_edits_mov ON movement_edits (movement_id);

-- Saved GST comparisons (see gst.py). counts and result are JSON; a row is never changed.
CREATE TABLE IF NOT EXISTS gst_comparisons (
    id            INTEGER PRIMARY KEY,
    period        TEXT NOT NULL DEFAULT '',
    official_name TEXT NOT NULL DEFAULT '',
    own_name      TEXT NOT NULL DEFAULT '',
    amended       INTEGER NOT NULL DEFAULT 0,
    counts        TEXT NOT NULL,
    result        TEXT NOT NULL,
    saved_by      TEXT NOT NULL DEFAULT '',
    saved_at      TEXT NOT NULL
);
"""

# Same-day order: opening, then receipts, then issues, so a day that both
# received and sold stock never shows a negative running balance in between.
DAY_ORDER = "CASE type WHEN 'OPENING' THEN 0 WHEN 'IN' THEN 1 ELSE 2 END"
# A stock count is saved as an ordinary stock in or stock out of the
# difference, with this reason at the start of its note (no database change).
COUNT_REASON = "Stock count"
IS_COUNT = "m.note LIKE 'Stock count%'"
# Ledger order. Within a day: entries saved before a stock count come first
# (opening, receipts, issues), then the count, then entries saved after it, so
# the balance right after a count is the counted figure. Needs alias m.
ORDER = (f"m.date, (SELECT COUNT(*) FROM movements c WHERE c.product_id = m.product_id "
         f"AND c.date = m.date AND c.branch = m.branch AND c.note LIKE 'Stock count%' AND c.id < m.id), "
         f"CASE WHEN {IS_COUNT} THEN 9 ELSE {DAY_ORDER} END, m.id")
# Written into the remarks of a sale made before its stock was entered.
EARLY_NOTE = "Sold before stock was entered"

# Signed quantity: opening and stock in add, stock out subtracts.
SIGNED = "CASE m.type WHEN 'OUT' THEN -m.qty ELSE m.qty END"

# Was this stock out the collection of a reservation? Did an admin edit the entry? Needs alias m.
HANDED = "EXISTS (SELECT 1 FROM reservation_moves t WHERE t.movement_id = m.id) AS handed_over, "\
         "EXISTS (SELECT 1 FROM movement_edits e WHERE e.movement_id = m.id) AS edited"
# Movement History also shows stock being reserved and released. Those rows have
# types of their own and negative ids: they move no stock and go only with their reservation.
HISTORY = """(SELECT id, product_id, date, type, qty, voucher_no, branch, party, note, created_at, '' AS executive
              FROM movements
              UNION ALL
              SELECT -l.id, r.product_id, l.date, l.kind, l.qty, '', r.branch, r.customer, l.note, l.created_at, r.executive
              FROM reservation_log l JOIN reservations r ON r.id = l.reservation_id)"""
RESERVE_REASON = {"RESERVED": "Reserved", "RELEASED": "Reservation released"}

# Branches. Stock is kept per branch, using the existing movements.branch
# column. Older entries saved without a branch belong to the default branch;
# they are read that way, never rewritten.
# The list lives in the branches table; these two are refreshed from it at the
# start of every request (load_branches). The settings below only fill the
# table the very first time.
DEFAULT_BRANCH = os.environ.get("DEFAULT_BRANCH", "Kakkanad")
BRANCHES = [b.strip() for b in os.environ.get("BRANCHES", f"{DEFAULT_BRANCH},Ernakulam").split(",") if b.strip()]
_SEED = (DEFAULT_BRANCH, list(BRANCHES))
MAX_BRANCH_NAME = 40
KINDS = ("warehouse", "store")
BRANCH_DETAILS = {}   # name -> {place, kind}; loaded together with BRANCHES
# The shop's own branches, filled in once at start-up where nothing is set yet.
_KNOWN = {"kkd - godown": ("Kakkanad", "warehouse"), "kkd - cp store": ("Kakkanad", "store"),
          "ekm - kasba": ("Ernakulam", "store"), "thammanam": ("Ernakulam", "store"),
          "ekm - ho": ("Ernakulam", "store"),
          "kakkanad": ("Kakkanad", "store"), "ernakulam": ("Ernakulam", "store")}


def seed_branches(conn):
    """Fill the branches table the first time (default branch first)."""
    if conn.execute("SELECT COUNT(*) FROM branches").fetchone()[0]:
        return
    default, names = _SEED
    with tx(conn):
        for name in [default] + [n for n in names if n.lower() != default.lower()]:
            conn.execute("INSERT INTO branches (name, is_default) VALUES (?, ?)",
                         (name, 1 if name == default else 0))


def fill_branch_details(conn):
    """Give the known branches their place and type. What an admin has set is never changed."""
    rows = conn.execute("SELECT b.id, b.name FROM branches b LEFT JOIN branch_details d ON d.branch_id = b.id "
                        "WHERE d.branch_id IS NULL").fetchall()
    todo = [(r["id"], *_KNOWN[r["name"].lower()]) for r in rows if r["name"].lower() in _KNOWN]
    if todo:
        with tx(conn):
            for t in todo:
                conn.execute("INSERT INTO branch_details (branch_id, place, kind) VALUES (?,?,?) ON CONFLICT DO NOTHING", t)


def load_branches(conn):
    global DEFAULT_BRANCH, BRANCHES, BRANCH_DETAILS
    rows = conn.execute("SELECT b.name, b.is_default, d.place, d.kind FROM branches b "
                        "LEFT JOIN branch_details d ON d.branch_id = b.id ORDER BY b.is_default DESC, b.id").fetchall()
    if rows:
        BRANCHES = [r["name"] for r in rows]
        DEFAULT_BRANCH = rows[0]["name"]
        BRANCH_DETAILS = {r["name"]: {"place": r["place"] or "", "kind": r["kind"] or ""} for r in rows}


def _branch_counts(conn, name, is_default):
    if is_default:
        entries = conn.execute("SELECT COUNT(*) FROM movements WHERE branch = '' OR lower(branch) = lower(?)",
                               (name,)).fetchone()[0]
    else:
        entries = conn.execute("SELECT COUNT(*) FROM movements WHERE lower(branch) = lower(?)", (name,)).fetchone()[0]
    staff = conn.execute("SELECT COUNT(*) FROM users WHERE role = 'staff' AND lower(branch) = lower(?)",
                         (name,)).fetchone()[0]
    return entries, staff


def list_branches(conn):
    out = []
    for r in conn.execute("SELECT b.*, d.place, d.kind FROM branches b LEFT JOIN branch_details d ON d.branch_id = b.id "
                          "ORDER BY b.is_default DESC, b.id").fetchall():
        entries, staff = _branch_counts(conn, r["name"], r["is_default"])
        out.append({"id": r["id"], "name": r["name"], "is_default": bool(r["is_default"]),
                    "place": r["place"] or "", "kind": r["kind"] or "",
                    "entries": entries, "staff": staff, "created_at": r["created_at"]})
    return out


def _clean_branch_name(conn, name, except_id=None):
    name = " ".join(str(name or "").split())
    if not name:
        raise ValueError("Enter the branch name")
    if len(name) > MAX_BRANCH_NAME:
        raise ValueError(f"Keep the branch name under {MAX_BRANCH_NAME} characters")
    if name.lower() in ("all branches", "all"):
        raise ValueError("Choose another name")
    clash = conn.execute("SELECT id FROM branches WHERE lower(name) = lower(?)", (name,)).fetchone()
    if clash and clash["id"] != except_id:
        raise ValueError(f"There is already a branch called {name}")
    return name


def _clean_details(conn, place, kind, except_id=None):
    place = " ".join(str(place or "").split())
    if not place:
        raise ValueError("Choose the place, such as Kakkanad")
    if len(place) > MAX_BRANCH_NAME:
        raise ValueError(f"Keep the place under {MAX_BRANCH_NAME} characters")
    if kind not in KINDS:
        raise ValueError("Choose Warehouse or Store")
    # "kakkanad" joins the existing Kakkanad.
    same = conn.execute("SELECT place FROM branch_details WHERE lower(place) = lower(?) AND branch_id <> ?",
                        (place, except_id or 0)).fetchone()
    return (same["place"] if same else place), kind


def add_branch(conn, name, place, kind):
    name = _clean_branch_name(conn, name)
    place, kind = _clean_details(conn, place, kind)
    bid = conn.execute("INSERT INTO branches (name, is_default) VALUES (?, 0)", (name,)).lastrowid
    conn.execute("INSERT INTO branch_details (branch_id, place, kind) VALUES (?,?,?)", (bid, place, kind))
    return name


def update_branch(conn, branch_id, values):
    """Change a branch's name, place or type: whichever are given.
    Returns (old name, new name, entries relabelled)."""
    row = conn.execute("SELECT b.name, d.place, d.kind FROM branches b LEFT JOIN branch_details d ON d.branch_id = b.id "
                       "WHERE b.id = ?", (branch_id,)).fetchone()
    if row is None:
        raise ValueError("Branch not found")
    if "place" in values or "kind" in values:
        place, kind = _clean_details(conn, values.get("place", row["place"]), values.get("kind", row["kind"]), branch_id)
        conn.execute("INSERT INTO branch_details (branch_id, place, kind) VALUES (?,?,?) "
                     "ON CONFLICT (branch_id) DO UPDATE SET place = excluded.place, kind = excluded.kind",
                     (branch_id, place, kind))
        if values.get("name", row["name"]) == row["name"]:
            return row["name"], row["name"], 0
    return rename_branch(conn, branch_id, values.get("name"))


def rename_branch(conn, branch_id, name):
    """Rename a branch. Its entries and staff accounts are relabelled with the
    new name (only the branch label changes; quantities, dates and everything
    else stay as they are). Returns (old name, new name, entries relabelled)."""
    row = conn.execute("SELECT * FROM branches WHERE id = ?", (branch_id,)).fetchone()
    if row is None:
        raise ValueError("Branch not found")
    old = row["name"]
    name = _clean_branch_name(conn, name, except_id=branch_id)
    conn.execute("UPDATE branches SET name = ? WHERE id = ?", (name, branch_id))
    n = conn.execute("UPDATE movements SET branch = ? WHERE lower(branch) = lower(?)", (name, old)).rowcount
    conn.execute("UPDATE users SET branch = ? WHERE lower(branch) = lower(?)", (name, old))
    for table in ("stock_takings", "stock_counts", "reservations"):
        conn.execute(f"UPDATE {table} SET branch = ? WHERE lower(branch) = lower(?)", (name, old))
    return old, name, n


def delete_branch(conn, branch_id):
    """Only a branch with no entries and no staff can be removed."""
    row = conn.execute("SELECT * FROM branches WHERE id = ?", (branch_id,)).fetchone()
    if row is None:
        raise ValueError("Branch not found")
    if row["is_default"]:
        raise ValueError("The default branch can't be removed")
    entries, staff = _branch_counts(conn, row["name"], False)
    if entries or staff:
        raise ValueError(f"{row['name']} has {entries} stock entries and {staff} staff accounts. "
                         "Only a branch with none of either can be removed.")
    if conn.execute("SELECT COUNT(*) FROM stock_counts WHERE lower(branch) = lower(?)", (row["name"],)).fetchone()[0]:
        raise ValueError(f"{row['name']} has stock counts or drafts, so it can't be removed")
    if conn.execute("SELECT COUNT(*) FROM reservations WHERE lower(branch) = lower(?)", (row["name"],)).fetchone()[0]:
        raise ValueError(f"{row['name']} has stock reservations, so it can't be removed")
    conn.execute("DELETE FROM stock_takings WHERE lower(branch) = lower(?)", (row["name"],))
    conn.execute("DELETE FROM branch_details WHERE branch_id = ?", (branch_id,))
    conn.execute("DELETE FROM branches WHERE id = ?", (branch_id,))
    return row["name"]


def where_branch(branch, alias="m."):
    """SQL ' AND ...' limiting movements to one branch (nothing for all branches)."""
    if not branch:
        return "", []
    return (f" AND lower(CASE WHEN {alias}branch = '' THEN ? ELSE {alias}branch END) = lower(?)",
            [DEFAULT_BRANCH, branch])


def branch_of(row):
    return row["branch"] or DEFAULT_BRANCH


def connect(path=None):
    path = path or DEFAULT_PATH
    if pg.is_url(path):
        return pg.Connection(path)  # tables are created once, by migrate()
    if path != ":memory:":
        os.makedirs(os.path.dirname(path), exist_ok=True)
    conn = sqlite3.connect(path, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.executescript(SCHEMA)
    return conn


def migrate(path=None):
    """Create any missing tables (both the stock and the sign-in tables on Postgres)."""
    path = path or DEFAULT_PATH
    conn = connect(path)
    try:
        if pg.is_url(path):
            conn.executescript(pg.SCHEMA)
        return conn
    except Exception:
        conn.close()
        raise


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
    row = conn.execute("SELECT * FROM products WHERE lower(code) = lower(?)", (code,)).fetchone()
    if row is None:
        row = conn.execute(
            "SELECT p.* FROM barcodes b JOIN products p ON p.id = b.product_id WHERE lower(b.barcode) = lower(?)",
            (code,),
        ).fetchone()
    return row


# Pack barcodes: "2P33978IN-4-CP-AA" = a box of 2 of product 33978IN-4-CP.
# The number before P is how many are in the box; the end ("-AA") is dropped
# until a product code matches.
PACK = re.compile(r"^(\d{1,3})P(.+)$", re.IGNORECASE)


def resolve_scan(conn, code):
    """What a scanned code means: (product, units in the box), or (None, 0).

    1. A product code exactly: 1 unit.
    2. A barcode in Barcode mapping (the way to handle exceptions).
    3. A pack barcode NP<code>[-suffix]: N units of <code>.
    A mapped barcode written as a pack (2P...) still counts its N units."""
    code = (code or "").strip()
    if not code:
        return None, 0
    row = conn.execute("SELECT * FROM products WHERE lower(code) = lower(?)", (code,)).fetchone()
    if row is not None:
        return row, 1
    m = PACK.match(code)
    units = int(m.group(1)) if m and int(m.group(1)) > 0 else 1
    row = conn.execute(
        "SELECT p.* FROM barcodes b JOIN products p ON p.id = b.product_id WHERE lower(b.barcode) = lower(?)",
        (code,)).fetchone()
    if row is not None:
        return row, units
    if m and int(m.group(1)) > 0:
        rest = m.group(2)
        while rest:
            row = find_product(conn, rest)
            if row is not None:
                return row, units
            if "-" not in rest:
                break
            rest = rest.rsplit("-", 1)[0]
    return None, 0


def get_product(conn, product_id):
    return conn.execute("SELECT * FROM products WHERE id = ?", (product_id,)).fetchone()


def balance(conn, product_id, before=None, branch=None):
    """Stock on hand. With `before` (YYYY-MM-DD), the balance at the start of that day."""
    bw, ba = where_branch(branch)
    sql = f"SELECT COALESCE(SUM({SIGNED}), 0) FROM movements m WHERE m.product_id = ?{bw}"
    args = [product_id] + ba
    if before:
        sql += " AND m.date < ?"
        args.append(before)
    return conn.execute(sql, args).fetchone()[0]


def search_products(conn, q="", limit=50, in_stock_only=False, offset=0, stock=None, product_id=None,
                    branch=None):
    """Products with opening / in / out / balance totals for the inventory list.
    `stock`: 'in' = balance above 0, 'out' = balance 0 or less."""
    bw, args = where_branch(branch)
    where = []
    for word in (q or "").split():
        where.append("(p.code LIKE ? OR p.description LIKE ?)")
        args += [f"%{word}%", f"%{word}%"]
    if product_id is not None:
        where.append("p.id = ?")
        args.append(product_id)
    if in_stock_only:
        stock = "in"
    # (Postgres can't use the "balance" alias in HAVING, so the sum is repeated.)
    having = {"in": f"HAVING COALESCE(SUM({SIGNED}),0) > 0",
              "out": f"HAVING COALESCE(SUM({SIGNED}),0) <= 0"}.get(stock, "")
    sql = f"""
        SELECT p.*,
               COALESCE(SUM(CASE WHEN m.type='OPENING' THEN m.qty END),0) AS opening,
               COALESCE(SUM(CASE WHEN m.type='IN'      THEN m.qty END),0) AS stock_in,
               COALESCE(SUM(CASE WHEN m.type='OUT'     THEN m.qty END),0) AS stock_out,
               COALESCE(SUM({SIGNED}),0) AS balance
        FROM products p LEFT JOIN movements m ON m.product_id = p.id{bw}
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
    existing = conn.execute("SELECT id FROM products WHERE lower(code) = lower(?)", (code,)).fetchone()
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


BRANDS = ("Kohler", "Cera", "Jaquar", "Artize")


def brands(conn):
    """The main brands not removed, then those saved by the admin and any others in use.
    A brand that has products is always listed."""
    removed = {r["name"] for r in conn.execute("SELECT name FROM removed_brands").fetchall()}
    saved = [r["name"] for r in conn.execute("SELECT name FROM saved_brands ORDER BY name").fetchall()]
    used = [r["brand"] for r in conn.execute("SELECT DISTINCT brand FROM products ORDER BY brand").fetchall()]
    in_use = {b.lower() for b in used}
    out = {}
    for b in [*(m for m in BRANDS if m.lower() not in removed or m.lower() in in_use), *saved, *used]:
        out.setdefault(b.lower(), b)
    return list(out.values())


def brand_name(conn, value):
    """The brand in its one spelling: "CERA" is the same as Cera."""
    name = " ".join(str(value or "").split())
    if not name:
        raise ValueError("Choose the brand")
    if len(name) > 40:
        raise ValueError("Keep the brand under 40 characters")
    return next((b for b in [*brands(conn), *BRANDS] if b.lower() == name.lower()), name)


def save_brand(conn, value):
    """Keep a new brand in the list. A brand that is there already is not added
    again, however it is spelled. Returns its name in the list."""
    name = brand_name(conn, value)
    conn.execute("DELETE FROM removed_brands WHERE name = ?", (name.lower(),))
    if name not in brands(conn):
        conn.execute("INSERT INTO saved_brands (name) VALUES (?) ON CONFLICT DO NOTHING", (name,))
    return name


def brand_list(conn):
    """Every brand with its number of products."""
    used = {}
    for r in conn.execute("SELECT brand, COUNT(*) AS n FROM products GROUP BY brand").fetchall():
        used[r["brand"].lower()] = used.get(r["brand"].lower(), 0) + r["n"]
    return [{"name": b, "products": used.get(b.lower(), 0)} for b in brands(conn)]


def delete_brand(conn, value):
    """Take any brand out of the list. Only one without products can go."""
    name = " ".join(str(value or "").split())
    row = next((b for b in brand_list(conn) if b["name"].lower() == name.lower()), None)
    if row is None:
        raise ValueError(f"{name} is not in the brand list")
    if row["products"]:
        raise ValueError(f"{row['name']} has {row['products']} products. Delete them first in Inventory, or give them another brand.")
    conn.execute("DELETE FROM saved_brands WHERE lower(name) = lower(?)", (row["name"],))
    if row["name"].lower() in {b.lower() for b in BRANDS}:
        conn.execute("INSERT INTO removed_brands (name) VALUES (?) ON CONFLICT DO NOTHING", (row["name"].lower(),))
    return row["name"]


BATCH = 400   # rows per INSERT statement in bulk imports


def upsert_products(conn, rows):
    """Bulk version of upsert_product for imports: the same result as calling it
    once per row, in a few database round trips instead of thousands (each
    round trip to an online database takes milliseconds).
    rows: (code, description, brand) in file order. Returns (added, updated)."""
    existing = {r["code"].lower(): {"id": r["id"], "description": r["description"], "brand": r["brand"]}
                for r in conn.execute("SELECT id, code, description, brand FROM products").fetchall()}
    new = {}        # lower(code) -> [code, description, brand], in first-seen order
    changes = {}    # id -> [description, brand]
    added = updated = 0
    for code, description, brand in rows:
        code, key, brand = str(code).strip(), str(code).strip().lower(), brand or "Kohler"
        if key in new:            # repeated in the file: later rows update the first
            if description:
                new[key][1] = description
            new[key][2] = brand
            updated += 1
        elif key in existing:
            e = existing[key]
            d = description or e["description"]   # a blank description never wipes a name
            if (d, brand) != (e["description"], e["brand"]):
                changes[e["id"]] = [d, brand]
                e["description"], e["brand"] = d, brand
            updated += 1
        else:
            new[key] = [code, description, brand]
            added += 1
    items = list(new.values())
    for i in range(0, len(items), BATCH):
        chunk = items[i:i + BATCH]
        conn.execute("INSERT INTO products (code, description, brand, unit) VALUES "
                     + ", ".join(["(?,?,?,'Nos')"] * len(chunk)),
                     [v for row in chunk for v in row])
    for pid, (d, b) in changes.items():   # only products whose name or brand changed
        conn.execute("UPDATE products SET description = ?, brand = ? WHERE id = ?", (d, b, pid))
    return added, updated


def product_index(conn):
    """lower(code) -> product id, then lower(barcode) -> product id for codes
    that are not product codes (the same order as find_product), in two queries."""
    index = {r["code"].lower(): r["id"] for r in conn.execute("SELECT id, code FROM products").fetchall()}
    for r in conn.execute("SELECT barcode, product_id FROM barcodes").fetchall():
        index.setdefault(r["barcode"].lower(), r["product_id"])
    return index


def set_openings(conn, items, date, note="Opening stock", branch=None):
    """Bulk version of set_opening: items is [(product_id, qty)], last one wins.
    Products with no other entries at this branch are written in batches; the
    rest go through set_opening, which checks the ledger stays valid."""
    branch = branch or DEFAULT_BRANCH
    bw, ba = where_branch(branch, "")
    wanted = dict(items)
    busy = {r[0] for r in conn.execute(
        f"SELECT DISTINCT product_id FROM movements WHERE type <> 'OPENING'{bw}", ba).fetchall()}
    simple = [(pid, int(q)) for pid, q in wanted.items() if pid not in busy]
    ids = [pid for pid, _ in simple]
    for i in range(0, len(ids), BATCH):   # replace any earlier opening of these products
        chunk = ids[i:i + BATCH]
        conn.execute(f"DELETE FROM movements WHERE type = 'OPENING'{bw} AND product_id IN ("
                     + ",".join("?" * len(chunk)) + ")", ba + chunk)
    rows = [(pid, q) for pid, q in simple if q > 0]
    for i in range(0, len(rows), BATCH):
        chunk = rows[i:i + BATCH]
        conn.execute("INSERT INTO movements (product_id, date, type, qty, voucher_no, branch, party, note) VALUES "
                     + ", ".join(["(?, ?, 'OPENING', ?, '', ?, '', ?)"] * len(chunk)),
                     [v for pid, q in chunk for v in (pid, date, q, branch, note)])
    for pid, q in wanted.items():
        if pid in busy:
            set_opening(conn, pid, date, q, note=note, branch=branch)


def product_totals(conn, product_id, branch=None):
    rows = search_products(conn, limit=1, product_id=product_id, branch=branch)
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
    clash = conn.execute("SELECT id FROM products WHERE lower(code) = lower(?)", (barcode,)).fetchone()
    if clash and clash["id"] != product_id:
        raise ValueError(f"{barcode} is already the product code of another product")
    current = conn.execute(
        "SELECT p.* FROM barcodes b JOIN products p ON p.id = b.product_id WHERE lower(b.barcode) = lower(?)",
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
    branch = (branch or "").strip() or DEFAULT_BRANCH
    if type_ == "OUT" and not allow_negative:
        # The balance on that date, and on every later date, must stay >= 0
        # (a back-dated stock out lowers every balance after it). Per branch.
        available = lowest_balance_after(conn, product_id, date, branch)
        if qty > available:
            p = get_product(conn, product_id)
            raise StockError(
                f"Only {max(available, 0)} of {p['code']} ({p['description']}) in stock at {branch}, "
                f"you're taking out {qty}. Lower the quantity or remove the item."
            )
    cur = conn.execute(
        "INSERT INTO movements (product_id, date, type, qty, voucher_no, branch, party, note) "
        "VALUES (?,?,?,?,?,?,?,?)",
        (product_id, date, type_, qty, voucher_no or "", branch, party or "", note or ""),
    )
    return cur.lastrowid


def _running_points(conn, product_id, after_date, branch=None):
    """Running balances at the end of `after_date` and after each later entry."""
    bw, ba = where_branch(branch)
    running = conn.execute(
        f"SELECT COALESCE(SUM({SIGNED}),0) FROM movements m WHERE m.product_id = ? AND m.date <= ?{bw}",
        [product_id, after_date] + ba,
    ).fetchone()[0]
    points = [running]
    for r in conn.execute(
        f"SELECT type, qty FROM movements m WHERE product_id = ? AND date > ?{bw} "
        f"ORDER BY {ORDER}",
        [product_id, after_date] + ba,
    ):
        running += -r["qty"] if r["type"] == "OUT" else r["qty"]
        points.append(running)
    return points


def lowest_balance_after(conn, product_id, date, branch=None):
    """How much can go out on `date` without any later balance dropping below 0."""
    return min(_running_points(conn, product_id, date, branch))


def lowest_running(conn, product_id, branch=None):
    """The lowest running balance the product's ledger reaches (0 if never below)."""
    bw, ba = where_branch(branch)
    running, low = 0, 0
    for r in conn.execute(
        f"SELECT type, qty FROM movements m WHERE product_id = ?{bw} ORDER BY {ORDER}",
        [product_id] + ba,
    ):
        running += -r["qty"] if r["type"] == "OUT" else r["qty"]
        low = min(low, running)
    return low


def ledger_goes_negative(conn, product_id, branch=None):
    return lowest_running(conn, product_id, branch) < 0


def set_opening(conn, product_id, date, qty, note="", branch=None):
    """Opening stock is one figure per product and branch: setting it again replaces it.
    Refused if it would push the ledger further below zero than it already is
    (it may already be below zero after a sale made before stock was entered)."""
    branch = branch or DEFAULT_BRANCH
    bw, ba = where_branch(branch, "")
    before = lowest_running(conn, product_id, branch)
    conn.execute(f"DELETE FROM movements WHERE product_id = ? AND type = 'OPENING'{bw}", [product_id] + ba)
    if int(qty) > 0:
        add_movement(conn, product_id, date, "OPENING", qty, note=note or "Opening stock", branch=branch)
    if lowest_running(conn, product_id, branch) < before:
        raise StockError("That opening is less than what has already gone out after it.")


def _uncount(conn, movement_ids):
    """Mark count results whose stock entry is being deleted: they stay in the
    count history but no longer add up with other racks. A stock out that
    collected a reservation gives the reserved quantity back to it."""
    conn.execute(f"DELETE FROM reservation_moves WHERE movement_id IN ({', '.join('?' * len(movement_ids))})", movement_ids)
    conn.execute(f"UPDATE stock_count_items SET removed = 1, movement_id = NULL "
                 f"WHERE movement_id IN ({', '.join('?' * len(movement_ids))})", movement_ids)


def edit_movement(conn, movement_id, values, by):
    """Correct a saved entry (admin). `values` holds the details to change: date,
    qty, reason, party, voucher_no, remarks. The product, branch and direction
    never change. The old and new values are kept in movement_edits, in the
    caller's transaction. Refused if it would take the product's ledger (further)
    below zero. Returns the names of the details that changed."""
    row = conn.execute(f"SELECT m.*, {HANDED} FROM movements m WHERE m.id = ?", (movement_id,)).fetchone()
    if row is None:
        raise StockError("Entry not found. It may have been deleted meanwhile.")
    old = with_reason(row)
    type_ = old["type"]
    if old["reason"] == COUNT_REASON:
        raise ValueError("A stock count can't be edited. Count the product again, or delete the entry.")
    keys = ("date", "qty", "reason", "party", "voucher_no", "remarks")
    new = {k: old[k] for k in keys}
    for k in keys:
        if values.get(k) is not None:
            new[k] = str(values[k]).strip()
    q = str(new["qty"])
    if not (q.isascii() and q.isdecimal() and int(q) > 0):
        raise ValueError("Quantity must be a whole number, 1 or more")
    if len(q.lstrip("0")) > 7:
        raise ValueError("That quantity is too large")
    new["qty"] = int(q)
    if new["date"] != old["date"]:
        try:
            new["date"] = dt.date.fromisoformat(new["date"]).isoformat()
        except ValueError:
            raise ValueError("Choose a valid date") from None
        if new["date"] > dt.date.today().isoformat():
            raise ValueError("The date can't be in the future")
    changes = {k: [old[k], new[k]] for k in keys if new[k] != old[k]}
    if not changes:
        raise ValueError("Nothing was changed")
    if type_ == "OPENING" and changes.keys() - {"date", "qty", "remarks"}:
        raise ValueError("Only the date, quantity and remarks of opening stock can be changed")
    if old["handed_over"] and changes.keys() & {"qty", "reason"}:
        raise ValueError("This stock was reserved and handed over, so its quantity and reason can't be changed")
    if type_ != "OPENING" and (new["reason"] or old["reason"]):
        if new["reason"] not in REASONS[type_]:
            raise ValueError("Choose why the stock is moving")
        check_details(type_, new["reason"], new)
    note = row["note"]
    if changes.keys() & {"reason", "remarks"}:
        if type_ == "OPENING":
            note = new["remarks"] or "Opening stock"
        elif new["reason"]:
            mark = EARLY_NOTE if old["early"] else ""
            note = make_note(type_, new["reason"], " · ".join(x for x in (mark, new["remarks"]) if x))
        else:
            note = new["remarks"]
        # Remarks alone must not read back as a reason or a stock count.
        if note.startswith(COUNT_REASON) or split_note(type_, note)[0] != new["reason"]:
            raise ValueError("Start the remarks with another word")
    branch = branch_of(row)
    before = lowest_running(conn, row["product_id"], branch)
    conn.execute("UPDATE movements SET date = ?, qty = ?, voucher_no = ?, party = ?, note = ? WHERE id = ?",
                 (new["date"], new["qty"], new["voucher_no"], new["party"], note, movement_id))
    if lowest_running(conn, row["product_id"], branch) < before:
        raise StockError(f"Can't save: more stock would have gone out than there was at {branch}. "
                         "Check the quantity and the date.")
    conn.execute("INSERT INTO movement_edits (movement_id, edited_at, edited_by, changes) VALUES (?, ?, ?, ?)",
                 (movement_id, dt.datetime.now().isoformat(sep=" ", timespec="seconds"), by,
                  json.dumps(changes, ensure_ascii=False)))
    return list(changes)


def add_edits(conn, rows):
    """Give each edited entry in `rows` its list of changes, newest first."""
    edited = {r["id"]: r for r in rows if r["edited"]}
    ids = list(edited)
    for r in edited.values():
        r["edits"] = []
    for i in range(0, len(ids), BATCH):
        chunk = ids[i:i + BATCH]
        for e in conn.execute(f"SELECT * FROM movement_edits WHERE movement_id IN ({', '.join('?' * len(chunk))}) "
                              "ORDER BY id DESC", chunk).fetchall():
            edited[e["movement_id"]]["edits"].append(
                {"at": e["edited_at"], "by": e["edited_by"], "changes": json.loads(e["changes"])})


EDIT_LABELS = {"date": "Date", "qty": "Quantity", "reason": "Reason", "party": "Party",
               "voucher_no": "Voucher / bill no", "remarks": "Remarks"}


def edits_text(edits):
    """The changes of an entry as text, for Excel."""
    day = lambda d: dt.date.fromisoformat(d[:10]).strftime("%d-%m-%Y")   # noqa: E731
    show = lambda k, v: "empty" if v == "" else day(v) if k == "date" else str(v)   # noqa: E731
    return "; ".join(
        f"{day(e['at'])} {e['at'][11:16]} by {e['by']}: "
        + ", ".join(f"{EDIT_LABELS[k]} {show(k, old)} → {show(k, new)}" for k, (old, new) in e["changes"].items())
        for e in edits)


def delete_movement(conn, movement_id):
    row = conn.execute("SELECT * FROM movements WHERE id = ?", (movement_id,)).fetchone()
    if row is None:
        raise StockError("Entry not found")
    branch = branch_of(row)
    before = lowest_running(conn, row["product_id"], branch)
    _uncount(conn, [movement_id])
    conn.execute("DELETE FROM movements WHERE id = ?", (movement_id,))
    if row["type"] != "OUT" and lowest_running(conn, row["product_id"], branch) < before:
        # Removing stock that was later sold would leave the ledger negative.
        raise StockError("Can't delete: that stock has already gone out. Delete the stock out first.")
    return row


def delete_movements(conn, ids, branch=None):
    """Delete many entries at once (admin). Same rule as deleting one: refused
    if it would take any product's ledger further below zero, e.g. removing
    stock that was later sold. All or nothing (run inside a transaction).
    With `branch`, every entry must belong to that branch."""
    ids = sorted({int(i) for i in ids})
    if not ids:
        raise StockError("Select at least one entry")
    rows = []
    for i in range(0, len(ids), BATCH):
        chunk = ids[i:i + BATCH]
        rows += conn.execute(f"SELECT * FROM movements WHERE id IN ({', '.join('?' * len(chunk))})", chunk).fetchall()
    if len(rows) != len(ids):
        raise StockError("Some entries were not found (already deleted?). Refresh and try again.")
    if branch and any(branch_of(r).lower() != branch.lower() for r in rows):
        raise StockError("Some entries belong to another branch")
    pairs = {(r["product_id"], branch_of(r)) for r in rows}
    before = {k: lowest_running(conn, k[0], k[1]) for k in pairs}
    for i in range(0, len(ids), BATCH):
        chunk = ids[i:i + BATCH]
        _uncount(conn, chunk)
        conn.execute(f"DELETE FROM movements WHERE id IN ({', '.join('?' * len(chunk))})", chunk)
    bad = [k for k in pairs if lowest_running(conn, k[0], k[1]) < before[k]]
    if bad:
        codes = sorted(get_product(conn, pid)["code"] for pid, _ in bad)
        raise StockError("Nothing was deleted: removing these entries would leave stock below zero for "
                         + ", ".join(codes[:10]) + (" …" if len(codes) > 10 else "")
                         + " (stock that was later sold). Select the stock out entries too, or leave those stock in entries out.")
    return {"deleted": len(rows), "products": len({k[0] for k in pairs})}


def stock_by_branch(conn, product_id):
    """One product's stock in every branch, including branches that have none."""
    rows = conn.execute(
        "SELECT lower(CASE WHEN m.branch = '' THEN ? ELSE m.branch END) b, "
        "SUM(CASE WHEN m.type = 'OUT' THEN 0 ELSE m.qty END) i, SUM(CASE WHEN m.type = 'OUT' THEN m.qty ELSE 0 END) o "
        "FROM movements m WHERE m.product_id = ? GROUP BY 1", (DEFAULT_BRANCH, product_id)).fetchall()
    got = {r["b"]: r for r in rows}
    out = []
    for name in BRANCHES:
        r = got.get(name.lower())
        i, o = (r["i"], r["o"]) if r else (0, 0)
        out.append({"branch": name, "stock_in": i, "stock_out": o, "balance": i - o})
    return out


def products_with_entries(conn):
    """Ids of products that have any stock entry or reservation, in any branch."""
    return {r[0] for r in conn.execute("SELECT product_id FROM movements UNION SELECT product_id FROM reservations").fetchall()}


def delete_products(conn, ids):
    """Delete products that have no stock entries in any branch (admin).
    Products that have entries are skipped and listed: their history is kept."""
    ids = sorted({int(i) for i in ids})
    if not ids:
        raise ValueError("Select at least one product")
    used = products_with_entries(conn)
    deleted, skipped = [], []
    # In batches: a whole brand is over 2,000 products, too many to do one by one online.
    for i in range(0, len(ids), BATCH):
        chunk = ids[i:i + BATCH]
        rows = conn.execute(f"SELECT id, code FROM products WHERE id IN ({', '.join('?' * len(chunk))}) ORDER BY id",
                            chunk).fetchall()
        skipped += [r["code"] for r in rows if r["id"] in used]
        free = [r["id"] for r in rows if r["id"] not in used]
        deleted += [r["code"] for r in rows if r["id"] not in used]
        if not free:
            continue
        marks = f"({', '.join('?' * len(free))})"
        conn.execute(f"DELETE FROM barcodes WHERE product_id IN {marks}", free)
        # Count history keeps the code and name; an open draft just loses the line.
        conn.execute(f"DELETE FROM stock_count_items WHERE product_id IN {marks} AND count_id IN "
                     "(SELECT id FROM stock_counts WHERE status = 'draft')", free)
        conn.execute(f"UPDATE stock_count_items SET product_id = NULL WHERE product_id IN {marks}", free)
        conn.execute(f"DELETE FROM products WHERE id IN {marks}", free)
    return {"deleted": deleted, "skipped": skipped}


def recent_movements(conn, limit=30, type_=None, branch=None):
    bw, args = where_branch(branch)
    sql = f"""SELECT m.*, p.code, p.description FROM movements m
             JOIN products p ON p.id = m.product_id WHERE 1=1{bw}"""
    if type_:
        sql += " AND m.type = ?"
        args.append(type_)
    sql += " ORDER BY m.date DESC, m.id DESC LIMIT ?"
    return [with_reason(r) for r in conn.execute(sql, args + [limit]).fetchall()]


def units_in_stock(conn, branch=None):
    """Total units on hand across all products (products below zero count as zero)."""
    bw, ba = where_branch(branch)
    row = conn.execute(f"""
        SELECT COALESCE(SUM(CASE WHEN b > 0 THEN b ELSE 0 END), 0), COALESCE(SUM(CASE WHEN b > 0 THEN 1 ELSE 0 END), 0)
        FROM (SELECT SUM({SIGNED}) AS b FROM movements m WHERE 1=1{bw} GROUP BY m.product_id)""",
        ba).fetchone()
    return {"units": row[0], "products": row[1]}


def list_movements(conn, date_from=None, date_to=None, product_id=None, type_=None, q="",
                   limit=50, offset=0, branch=None):
    """Movements across all products, newest first, for Movement History,
    with stock reserved and released (type RESERVED / RELEASED) in between."""
    bw, args = where_branch(branch)
    where = ["1=1" + bw]
    if date_from:
        where.append("m.date >= ?"); args.append(date_from)
    if date_to:
        where.append("m.date <= ?"); args.append(date_to)
    if product_id:
        where.append("m.product_id = ?"); args.append(product_id)
    if type_ == "IN":
        where.append(f"m.type IN ('IN','OPENING') AND NOT {IS_COUNT}")
    elif type_ == "OUT":
        where.append(f"m.type = 'OUT' AND NOT {IS_COUNT}")
    elif type_ == "COUNT":
        where.append(IS_COUNT)
    elif type_ == "RESERVE":   # reserved, released, and handed over
        where.append("(m.type IN ('RESERVED','RELEASED') OR EXISTS (SELECT 1 FROM reservation_moves t WHERE t.movement_id = m.id))")
    elif type_ == "EARLY":
        where.append("m.type = 'OUT' AND m.note LIKE ?"); args.append(f"%{SEP}{EARLY_NOTE}%")
    for word in (q or "").split():
        where.append("(p.code LIKE ? OR p.description LIKE ? OR m.party LIKE ? OR m.voucher_no LIKE ? OR m.executive LIKE ?)")
        args += [f"%{word}%"] * 5
    w = ("WHERE " + " AND ".join(where)) if where else ""
    base = f"FROM {HISTORY} m JOIN products p ON p.id = m.product_id {w}"
    total = conn.execute(f"SELECT COUNT(*) {base}", args).fetchone()[0]
    rows = conn.execute(
        f"SELECT m.*, {HANDED}, p.code, p.description {base} ORDER BY m.date DESC, m.created_at DESC, m.id DESC LIMIT ? OFFSET ?",
        args + [limit, offset]).fetchall()
    rows = [with_reason(r) for r in rows]
    add_edits(conn, rows)
    return {"total": total, "rows": rows}


def update_product(conn, product_id, description=None, brand=None, unit=None):
    """Edit a product's description / brand / unit. The product code never changes
    (Excel re-imports find products by their code)."""
    p = get_product(conn, product_id)
    if p is None:
        raise ValueError("Product not found")
    desc = p["description"] if description is None else str(description).strip()
    br = p["brand"] if brand is None else (str(brand).strip() or p["brand"])
    un = p["unit"] if unit is None else (str(unit).strip() or p["unit"])
    if not desc:
        raise ValueError("Description can't be empty")
    conn.execute("UPDATE products SET description = ?, brand = ?, unit = ? WHERE id = ?",
                 (desc, br, un, product_id))


def today_totals(conn, date, branch=None):
    """Stock in / out quantities dated `date` (opening stock is not counted as stock in)."""
    bw, ba = where_branch(branch)
    row = conn.execute(
        "SELECT COALESCE(SUM(CASE WHEN type='IN' THEN qty END),0), "
        "       COALESCE(SUM(CASE WHEN type='OUT' THEN qty END),0) "
        f"FROM movements m WHERE date = ? AND NOT {IS_COUNT}{bw}", [date] + ba).fetchone()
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
# The details each reason must have before stock moves (all required).
# Keys are movement columns; remarks go into the note after the reason.
REQUIRED = {
    "IN": {
        "New stock received": [("party", "Supplier"), ("voucher_no", "Bill / reference no")],
        "Customer return": [("party", "Customer"), ("voucher_no", "Bill no")],
        "Transfer received": [("party", "Received from (location)")],
        "Other": [("remarks", "Remarks")],
    },
    "OUT": {
        "Customer purchase": [("party", "Customer"), ("voucher_no", "Bill no")],
        "Transfer to another location": [("party", "Sent to (location)")],
        "Return to supplier": [("party", "Supplier"), ("voucher_no", "Reference no")],
        "Damaged stock removed": [("remarks", "What happened?")],
        "Other": [("remarks", "Remarks")],
    },
}


def check_details(type_, reason, values):
    """Refuse a stock in / out whose required details are empty."""
    missing = [label for key, label in REQUIRED.get(type_, {}).get(reason, [])
               if not str(values.get(key) or "").strip()]
    if missing:
        raise ValueError("Fill in " + " and ".join(missing))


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
    if type_ in ("IN", "OUT"):
        labels.append((COUNT_REASON, COUNT_REASON))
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
    d["reason"] = RESERVE_REASON.get(d["type"], d["reason"])
    d["handed_over"] = bool(d.get("handed_over"))
    d["edited"] = bool(d.get("edited"))
    if "branch" in d:
        d["branch"] = d["branch"] or DEFAULT_BRANCH
    # Sales made before their stock was entered carry a mark in the remarks:
    # report it as a flag, and show only the remarks typed by the user.
    d["early"] = d["type"] == "OUT" and d["remarks"].startswith(EARLY_NOTE)
    if d["early"]:
        d["remarks"] = d["remarks"][len(EARLY_NOTE):].lstrip(" ·")
    # A stock count: the figure counted and what the register showed before it.
    if d["reason"] == COUNT_REASON:
        m = COUNT_RE.match(d["remarks"])
        if m:
            d["counted"], d["register"] = int(m.group(1)), int(m.group(2))
            d["remarks"] = m.group(3) or ""
    return d


COUNT_RE = re.compile(r"^Counted (-?\d+), register showed (-?\d+)(?: · (.*))?$", re.S)


def save_counts(conn, items, date, branch, counted_by, remarks="", label="", target=None):
    """Stock counts: for each (product_id, counted), save one stock in or stock
    out of the difference so the balance becomes the counted figure. Earlier
    entries are not changed. A product whose count matches saves nothing.
    `target(product_id, counted, register)` gives the new balance when it is not
    simply the count (other racks); `label` is put before the remarks.
    Refused for a product with entries dated after the count date (the count
    would no longer be the stock at that point)."""
    counted_by = (counted_by or "").strip()
    if not counted_by:
        raise ValueError("Fill in Counted by")
    if not items:
        raise ValueError("Add at least one product you counted")
    remarks = (remarks or "").strip()
    bw, ba = where_branch(branch)
    seen, results = set(), []
    for it in items:
        pid, counted = int(it["product_id"]), it.get("counted")
        p = get_product(conn, pid)
        if p is None:
            raise ValueError("Product not found")
        if counted is None or str(counted).strip() == "" or int(counted) < 0:
            raise ValueError(f"Enter the counted quantity for {p['code']} (0 or more)")
        counted = int(counted)
        if pid in seen:
            raise ValueError(f"{p['code']} is listed twice")
        seen.add(pid)
        later = conn.execute(f"SELECT MAX(m.date) FROM movements m WHERE m.product_id = ? AND m.date > ?{bw}",
                             [pid, date] + ba).fetchone()[0]
        if later:
            raise ValueError(f"{p['code']} has entries dated after {date} (latest {later}). "
                             "Count it on or after its latest entry.")
        register = balance(conn, pid, branch=branch)
        new = target(pid, counted, register) if target else counted
        diff = new - register
        movement_id = None
        if diff:
            extra = " · ".join(x for x in [label + (f": {counted} here, {new} in all" if new != counted else ""), remarks] if x)
            note = f"{COUNT_REASON}{SEP}Counted {new}, register showed {register}" + (f" · {extra}" if extra else "")
            movement_id = add_movement(conn, pid, date, "IN" if diff > 0 else "OUT", abs(diff), branch=branch,
                         party=counted_by, note=note, allow_negative=True)
        results.append({"product_id": pid, "code": p["code"], "description": p["description"],
                        "register": register, "counted": counted, "difference": diff,
                        "balance": new, "movement_id": movement_id})
    return results


def ledger(conn, product_id, date_from=None, date_to=None, type_=None, branch=None):
    """The stock ledger of one product for a date range.

    Returns the balance brought forward (everything before `date_from`), the
    rows inside the range with a running balance, and the totals.
    """
    bf = balance(conn, product_id, before=date_from, branch=branch) if date_from else 0
    bw, ba = where_branch(branch)
    sql = f"SELECT m.*, {HANDED} FROM movements m WHERE product_id = ?{bw}"
    args = [product_id] + ba
    if date_from:
        sql += " AND date >= ?"
        args.append(date_from)
    if date_to:
        sql += " AND date <= ?"
        args.append(date_to)
    sql += f" ORDER BY {ORDER}"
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
    add_edits(conn, rows)
    return {
        "balance_bf": bf,
        "rows": rows,
        "total_receipts": receipts,
        "total_issues": issues,
        "closing": running,
    }


def waiting_for_stock_in(conn, branch=None):
    """Products below zero because something was sold before its stock was
    entered: how many are owed, and the first date the balance went negative.
    Per branch; with all branches, each branch that is short is listed."""
    if not branch:
        return [w | {"branch": b} for b in BRANCHES for w in waiting_for_stock_in(conn, b)]
    bw, ba = where_branch(branch)
    rows = conn.execute(f"""
        SELECT p.id, p.code, p.description, SUM({SIGNED}) AS balance
        FROM movements m JOIN products p ON p.id = m.product_id WHERE 1=1{bw}
        GROUP BY p.id HAVING SUM({SIGNED}) < 0 ORDER BY p.description COLLATE NOCASE""", ba).fetchall()
    out = []
    for r in rows:
        running, since = 0, None
        for m in conn.execute(
                f"SELECT date, type, qty FROM movements m WHERE product_id = ?{bw} ORDER BY {ORDER}",
                [r["id"]] + ba):
            running += -m["qty"] if m["type"] == "OUT" else m["qty"]
            if running < 0 and since is None:
                since = m["date"]
            elif running >= 0:
                since = None
        out.append({"product_id": r["id"], "code": r["code"], "description": r["description"],
                    "owed": -r["balance"], "since": since, "branch": branch})
    return out
