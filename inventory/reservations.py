"""Stock reserved for customers who will collect it later.

A reservation holds stock; it does not move it. Stock changes only when the goods
are scanned out, and that stock out is linked to the reservation, so how many were
collected is always read from the entries themselves (deleting a wrong stock out
puts the reservation back).

    total in the branch  = the register's balance
    reserved             = reserved - collected, over reservations not cancelled
    free                 = total - reserved

Products reserved together share a number (`no`). When the date passes, the stock
stays held and the screens ask staff to continue or release it.
"""
import datetime as dt

from . import db

DEFAULT_DAYS = 3
STATES = ("active", "overdue", "collected", "cancelled")
TAKEN = "COALESCE((SELECT SUM(t.qty) FROM reservation_moves t WHERE t.reservation_id = r.id), 0)"


class ReservedStock(ValueError):
    """The stock asked for is held for other customers."""

    def __init__(self, items):
        self.items = items
        super().__init__("Reserved for other customers: " + "; ".join(
            f"{i['code']} has {i['balance']} in stock, {i['reserved']} reserved, so {max(i['free'], 0)} free"
            for i in items))


def _now():
    return dt.datetime.now().replace(microsecond=0).isoformat(sep=" ")


def _today():
    return dt.date.today().isoformat()


def _where(branch):
    return (" AND lower(r.branch) = lower(?)", [branch]) if branch else ("", [])


def _lock(conn, product_ids):
    """Two people must not both be given the last free piece."""
    if getattr(conn, "is_pg", False):
        for pid in sorted(set(product_ids)):
            conn.execute("SELECT id FROM products WHERE id = ? FOR UPDATE", (pid,))


def reserved_totals(conn, branch=None, except_no=None):
    """{product id: units still held}, for one branch or all."""
    w, args = _where(branch)
    if except_no is not None:
        w += " AND r.no <> ?"
        args = args + [except_no]
    out = {}
    for r in conn.execute(
            f"SELECT r.product_id, r.qty - {TAKEN} AS remaining FROM reservations r WHERE r.status = 'active'{w}", args):
        if r["remaining"] > 0:
            out[r["product_id"]] = out.get(r["product_id"], 0) + r["remaining"]
    return out


def reserved_by_branch(conn, product_id):
    out = {}
    for r in conn.execute(f"SELECT r.branch, r.qty - {TAKEN} AS remaining FROM reservations r "
                          "WHERE r.status = 'active' AND r.product_id = ?", (product_id,)):
        if r["remaining"] > 0:
            out[r["branch"].lower()] = out.get(r["branch"].lower(), 0) + r["remaining"]
    return out


def _date(value, label):
    try:
        return dt.date.fromisoformat(str(value or "")).isoformat()
    except ValueError:
        raise ValueError(f"Choose the {label} date") from None


def _until(value):
    until = _date(value, "reserved until")
    if until < _today():
        raise ValueError("The reserved until date has already passed. Choose today or later.")
    return until


def _name(value, label):
    name = " ".join(str(value or "").split())
    if not name:
        raise ValueError(f"Fill in {label}")
    return name


def _qty(value):
    try:
        qty = int(value)
    except (TypeError, ValueError):
        raise ValueError("Quantity must be a whole number") from None
    if qty < 1:
        raise ValueError("Quantity must be at least 1")
    return qty


def _need_free(conn, product_id, branch, extra, held):
    bal = db.balance(conn, product_id, branch=branch)
    reserved = held.get(product_id, 0)
    free = max(bal - reserved, 0)
    if extra > free:
        code = db.get_product(conn, product_id)["code"]
        raise db.StockError(f"Only {free} of {code} free to reserve at {branch}: {bal} in stock, {reserved} already reserved")


def _log(conn, rid, kind, qty, note, user, at=None):
    seq = conn.execute("SELECT COALESCE(MAX(seq), 0) + 1 FROM reservation_log WHERE reservation_id = ?", (rid,)).fetchone()[0]
    at = at or _now()
    conn.execute("INSERT INTO reservation_log (reservation_id, seq, date, kind, qty, note, done_by, created_at) "
                 "VALUES (?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING", (rid, seq, at[:10], kind, qty, note, user, at))


def _until_note(until, remarks=""):
    return f"Until {dt.date.fromisoformat(until).strftime('%d-%m-%Y')}" + (f" · {remarks}" if remarks else "")


def backfill(conn):
    """Reservations made before there was a log: write what is known about them, once."""
    rows = conn.execute(f"SELECT r.*, {TAKEN} AS taken FROM reservations r WHERE NOT EXISTS "
                        "(SELECT 1 FROM reservation_log l WHERE l.reservation_id = r.id) ORDER BY r.id").fetchall()
    if not rows:
        return
    with db.tx(conn):
        for r in rows:
            _log(conn, r["id"], "RESERVED", r["qty"], _until_note(r["reserved_until"], r["remarks"]), r["created_by"], r["created_at"])
            if r["status"] == "cancelled" and r["qty"] > r["taken"]:
                _log(conn, r["id"], "RELEASED", r["qty"] - r["taken"], "Cancelled", r["updated_by"], r["updated_at"])


def create(conn, branch, items, customer, executive, until, remarks, user):
    """Reserve one or more products for a customer. Returns the reservation number."""
    customer, executive = _name(customer, "Customer"), _name(executive, "Sales executive")
    until = _until(until or (dt.date.today() + dt.timedelta(days=DEFAULT_DAYS)).isoformat())
    want = {}
    for it in items:
        pid = int(it["product_id"])
        want[pid] = want.get(pid, 0) + _qty(it.get("qty"))
    if not want:
        raise ValueError("Scan at least one product")
    if any(db.get_product(conn, pid) is None for pid in want):
        raise ValueError("Product not found")
    _lock(conn, want)
    held = reserved_totals(conn, branch)
    no = None
    for pid, qty in want.items():
        _need_free(conn, pid, branch, qty, held)
        rid = conn.execute(
            "INSERT INTO reservations (no, branch, product_id, customer, executive, qty, reserved_on, reserved_until, "
            "remarks, status, created_by, created_at, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?,'active',?,?,?,?)",
            (no or 0, branch, pid, customer, executive, qty, _today(), until, str(remarks or "").strip(),
             user, _now(), user, _now())).lastrowid
        _log(conn, rid, "RESERVED", qty, _until_note(until, str(remarks or "").strip()), user)
        if no is None:   # numbered by its first line, so two people can never get the same number
            no = rid
            conn.execute("UPDATE reservations SET no = ? WHERE id = ?", (no, rid))
    return no


def _open_row(conn, rid, branch):
    w, args = _where(branch)
    row = conn.execute(f"SELECT r.* FROM reservations r WHERE r.id = ?{w}", [rid] + args).fetchone()
    if row is None:
        raise ValueError("Reservation not found")
    _lock(conn, [row["product_id"]])
    row = dict(conn.execute(f"SELECT r.*, {TAKEN} AS taken FROM reservations r WHERE r.id = ?", (rid,)).fetchone())
    if row["status"] != "active" or row["taken"] >= row["qty"]:
        raise ValueError("This reservation is already collected or cancelled")
    return row


def edit(conn, rid, branch, values, user):
    """Change the quantity, date, names or remarks. Lowering the quantity frees the difference."""
    row = _open_row(conn, rid, branch)
    qty = _qty(values["qty"]) if "qty" in values else row["qty"]
    if qty < row["taken"]:
        raise ValueError(f"{row['taken']} are already collected, so the quantity can't be lower than that")
    if qty > row["qty"]:
        _need_free(conn, row["product_id"], row["branch"], qty - row["qty"], reserved_totals(conn, row["branch"]))
    until = row["reserved_until"]
    if values.get("reserved_until") and values["reserved_until"] != until:
        until = _until(values["reserved_until"])
    customer = _name(values.get("customer", row["customer"]), "Customer")
    executive = _name(values.get("executive", row["executive"]), "Sales executive")
    remarks = str(values.get("remarks", row["remarks"]) or "").strip()
    conn.execute("UPDATE reservations SET qty = ?, reserved_until = ?, remarks = ?, updated_by = ?, updated_at = ? WHERE id = ?",
                 (qty, until, remarks, user, _now(), rid))
    if qty != row["qty"]:
        _log(conn, rid, "RESERVED" if qty > row["qty"] else "RELEASED", abs(qty - row["qty"]),
             f"Changed from {row['qty']} to {qty}", user)
    # The names belong to the whole reservation, not to one of its products.
    conn.execute("UPDATE reservations SET customer = ?, executive = ? WHERE no = ?", (customer, executive, row["no"]))


def cancel(conn, rid, branch, user):
    """Release what is still held. What was already collected stays recorded."""
    row = _open_row(conn, rid, branch)
    _log(conn, rid, "RELEASED", row["qty"] - row["taken"], "Cancelled", user)
    conn.execute("UPDATE reservations SET status = 'cancelled', updated_by = ?, updated_at = ? WHERE id = ?",
                 (user, _now(), rid))


def delete(conn, ids, branch):
    """Remove finished reservations (collected or cancelled) with their log (admin).
    Open ones are kept. Stock entries are never touched, so no stock changes."""
    ids = sorted({int(i) for i in ids})
    if not ids:
        raise ValueError("Select at least one reservation")
    w, args = _where(branch)
    deleted = kept = 0
    for i in range(0, len(ids), db.BATCH):
        chunk = ids[i:i + db.BATCH]
        rows = conn.execute(f"SELECT r.id, r.status, r.qty, {TAKEN} AS taken FROM reservations r "
                            f"WHERE r.id IN ({', '.join('?' * len(chunk))}){w}", chunk + args).fetchall()
        gone = [r["id"] for r in rows if r["status"] == "cancelled" or r["taken"] >= r["qty"]]
        deleted, kept = deleted + len(gone), kept + len(rows) - len(gone)
        if gone:
            marks = f"({', '.join('?' * len(gone))})"
            conn.execute(f"DELETE FROM reservation_log WHERE reservation_id IN {marks}", gone)
            conn.execute(f"DELETE FROM reservation_moves WHERE reservation_id IN {marks}", gone)
            conn.execute(f"DELETE FROM reservations WHERE id IN {marks}", gone)
    return {"deleted": deleted, "kept": kept}


def check_free(conn, items, branch, no=None):
    """Before a stock out: refuse what would use stock held for (other) customers."""
    want = {}
    for it in items:
        want[int(it["product_id"])] = want.get(int(it["product_id"]), 0) + int(it["qty"])
    _lock(conn, want)
    held = reserved_totals(conn, branch, except_no=no)
    out = []
    for pid, qty in want.items():
        if not held.get(pid):
            continue
        bal = db.balance(conn, pid, branch=branch)
        if qty > bal - held[pid]:
            p = db.get_product(conn, pid)
            out.append({"product_id": pid, "code": p["code"], "description": p["description"], "qty": qty,
                        "balance": bal, "reserved": held[pid], "free": bal - held[pid],
                        "held_for": [{k: r[k] for k in ("no", "customer", "executive", "remaining", "reserved_until")}
                                     for r in listing(conn, branch, product_id=pid)
                                     if r["remaining"] and r["no"] != no]})
    return out


def collect(conn, no, branch, saved):
    """Link a stock out to its reservation. saved: [(movement id, product id, qty)]."""
    rows = [dict(r) for r in conn.execute(
        f"SELECT r.*, {TAKEN} AS taken FROM reservations r WHERE r.no = ? AND lower(r.branch) = lower(?) "
        "AND r.status = 'active' ORDER BY r.id", (no, branch)).fetchall()]
    left = {r["product_id"]: [r["id"], r["qty"] - r["taken"]] for r in rows if r["qty"] > r["taken"]}
    if not left:
        raise ValueError("This reservation is already collected or cancelled")
    linked = 0
    for mid, pid, qty in saved:
        rid, remaining = left.get(pid, (None, 0))
        take = min(qty, remaining)
        if take > 0:
            conn.execute("INSERT INTO reservation_moves (reservation_id, movement_id, qty) VALUES (?,?,?)", (rid, mid, take))
            left[pid][1] -= take
            linked += take
    if not linked:
        raise ValueError("None of the scanned products are in this reservation")
    return linked


def listing(conn, branch=None, state="", q="", date_from=None, date_to=None, product_id=None):
    """Reservations, newest first, with their state and any shortage.
    state: '' = all, 'open' = active and overdue, or one of STATES."""
    w, args = _where(branch)
    if product_id:
        w += " AND r.product_id = ?"
        args = args + [product_id]
    rows = [dict(r) for r in conn.execute(
        f"SELECT r.*, p.code, p.description, {TAKEN} AS taken FROM reservations r JOIN products p ON p.id = r.product_id "
        f"WHERE 1 = 1{w} ORDER BY r.id", args).fetchall()]
    today = _today()
    for r in rows:
        r["remaining"] = max(r["qty"] - r["taken"], 0) if r["status"] == "active" else 0
        r["state"] = ("cancelled" if r["status"] == "cancelled" else "collected" if not r["remaining"]
                      else "overdue" if r["reserved_until"] < today else "active")
        r["days"] = (dt.date.fromisoformat(r["reserved_until"]) - dt.date.fromisoformat(r["reserved_on"])).days
    # Stock covers the oldest reservations first; the rest wait for new stock.
    stock = _balances(conn, sorted({r["product_id"] for r in rows if r["remaining"]}))
    for r in rows:
        key = (r["product_id"], r["branch"].lower())
        have = max(stock.get(key, 0), 0)
        r["short"] = max(r["remaining"] - have, 0)
        if r["remaining"]:
            stock[key] = have - min(have, r["remaining"])
    words = (q or "").lower().split()

    def keep(r):
        if state == "open" and r["state"] not in ("active", "overdue"):
            return False
        if state in STATES and r["state"] != state:
            return False
        if (date_from and r["reserved_on"] < date_from) or (date_to and r["reserved_on"] > date_to):
            return False
        hay = f"{r['customer']} {r['executive']} {r['code']} {r['description']}".lower()
        return all(x in hay for x in words)

    return [r for r in reversed(rows) if keep(r)]


def _balances(conn, ids):
    out = {}
    for i in range(0, len(ids), db.BATCH):
        chunk = ids[i:i + db.BATCH]
        for r in conn.execute(
                "SELECT m.product_id, lower(CASE WHEN m.branch = '' THEN ? ELSE m.branch END) b, "
                f"SUM({db.SIGNED}) n FROM movements m WHERE m.product_id IN ({', '.join('?' * len(chunk))}) GROUP BY 1, 2",
                [db.DEFAULT_BRANCH] + chunk):
            out[(r["product_id"], r["b"])] = r["n"]
    return out
