"""Stock count sessions: racks, numbering, drafts and history.

A stock-taking is one full count of a branch, done rack by rack over hours or
days. Each saved count in it is numbered 1, 2, 3, ... Starting a new
stock-taking starts again from 1. A product on several racks adds up within
one stock-taking.

These are separate tables. The stock itself is still only the movements table:
saving a count adds one ordinary "Stock count" movement per product that
differs, and nothing here ever changes an earlier movement.
"""
import datetime as dt

from . import db

MAX_RACK = 40


class Conflict(Exception):
    """The draft was changed or saved somewhere else meanwhile (409)."""


def _now():
    return dt.datetime.now().replace(microsecond=0).isoformat(sep=" ")


def _text(v):
    return " ".join(str(v or "").split())


def clean_rack(v):
    rack = _text(v)
    if len(rack) > MAX_RACK:
        raise ValueError(f"Keep the rack name under {MAX_RACK} characters")
    return rack


# ----------------------------------------------------------- stock-takings

def current_taking(conn, branch):
    return conn.execute("SELECT * FROM stock_takings WHERE lower(branch) = lower(?) ORDER BY no DESC LIMIT 1",
                        (branch,)).fetchone()


def _add_taking(conn, branch, no):
    # Two people starting at once: the second insert is ignored, both use the first.
    conn.execute("INSERT INTO stock_takings (branch, no, started_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
                 (branch, no, _now()))
    return current_taking(conn, branch)


def ensure_taking(conn, branch):
    return current_taking(conn, branch) or _add_taking(conn, branch, 1)


def start_new(conn, branch):
    """Begin a fresh stock-taking: numbers restart at 1 and racks no longer add
    up with earlier counts."""
    t = current_taking(conn, branch)
    if t is None or not t["last_no"]:
        raise ValueError("This stock-taking has no saved counts yet, so there is nothing to start over")
    if conn.execute("SELECT COUNT(*) FROM stock_counts WHERE taking_id = ? AND status = 'draft'",
                    (t["id"],)).fetchone()[0]:
        raise ValueError("Save or discard the drafts first")
    return _add_taking(conn, branch, t["no"] + 1)


def counted_so_far(conn, taking_id):
    """The latest count of each product on each rack in this stock-taking:
    {product_id: [{rack, counted, no}]}. Counts whose stock entry an admin has
    since deleted are left out."""
    out = {}
    for r in conn.execute(
            "SELECT i.product_id, i.counted, c.rack, c.no FROM stock_count_items i "
            "JOIN stock_counts c ON c.id = i.count_id "
            "WHERE c.taking_id = ? AND c.status = 'saved' AND i.removed = 0 ORDER BY c.no", (taking_id,)).fetchall():
        out.setdefault(r["product_id"], {})[r["rack"].lower()] = {
            "rack": r["rack"], "counted": r["counted"], "no": r["no"]}
    return {pid: list(racks.values()) for pid, racks in out.items()}


def overview(conn, branch):
    """What the Stock count page needs: this stock-taking, its drafts, the rack
    names used before, and what has been counted where."""
    t = current_taking(conn, branch)
    drafts = conn.execute(
        "SELECT c.*, (SELECT COUNT(*) FROM stock_count_items i WHERE i.count_id = c.id) products "
        "FROM stock_counts c WHERE lower(c.branch) = lower(?) AND c.status = 'draft' ORDER BY c.updated_at DESC, c.id DESC",
        (branch,)).fetchall()
    racks = conn.execute(
        "SELECT rack, MAX(id) latest FROM stock_counts WHERE lower(branch) = lower(?) AND rack <> '' "
        "GROUP BY rack ORDER BY latest DESC LIMIT 50", (branch,)).fetchall()
    done = [] if t is None else conn.execute(
        "SELECT no, rack, count_date, saved_at FROM stock_counts WHERE taking_id = ? AND status = 'saved' ORDER BY no",
        (t["id"],)).fetchall()
    return {
        "taking": {"no": t["no"] if t else 1, "started_at": t["started_at"] if t else None,
                   "last_saved": done[-1]["saved_at"] if done else None},
        "next_no": (t["last_no"] if t else 0) + 1,
        "done": [dict(r) for r in done],
        "drafts": [dict(r) for r in drafts],
        "racks": [r["rack"] for r in racks],
        "counted": counted_so_far(conn, t["id"]) if t else {},
    }


# ------------------------------------------------------------------ drafts

def _draft(conn, count_id, branch):
    c = conn.execute("SELECT * FROM stock_counts WHERE id = ?", (int(count_id),)).fetchone()
    if c is None or (branch and c["branch"].lower() != branch.lower()):
        raise Conflict("This draft no longer exists. It may have been discarded on another device.")
    if c["status"] != "draft":
        raise Conflict(f"This count was already saved, as Count {c['no']}")
    return c


def save_draft(conn, branch, data, count_id=None):
    """Create or replace a draft. Drafts never touch stock. `version` guards
    against two devices overwriting each other's work."""
    items, seen = [], set()
    for it in data.get("items") or []:
        p = db.get_product(conn, int(it["product_id"]))
        if p is None or p["id"] in seen:
            continue
        seen.add(p["id"])
        n = it.get("counted")
        n = None if n is None or str(n).strip() == "" else int(n)
        if n is not None and n < 0:
            raise ValueError(f"Enter the counted quantity for {p['code']} (0 or more)")
        items.append((p["id"], p["code"], p["description"], n))
    values = (clean_rack(data.get("rack")), str(data.get("date") or "") or dt.date.today().isoformat(),
              _text(data.get("counted_by")), str(data.get("remarks") or "").strip(), _now())
    if count_id is None:
        t = ensure_taking(conn, branch)
        count_id = conn.execute(
            "INSERT INTO stock_counts (rack, count_date, counted_by, remarks, updated_at, taking_id, branch) "
            "VALUES (?, ?, ?, ?, ?, ?, ?)", values + (t["id"], t["branch"])).lastrowid
    else:
        _draft(conn, count_id, branch)
        n = conn.execute(
            "UPDATE stock_counts SET rack = ?, count_date = ?, counted_by = ?, remarks = ?, updated_at = ?, "
            "version = version + 1 WHERE id = ? AND status = 'draft' AND version = ?",
            values + (count_id, int(data.get("version") or 0))).rowcount
        if n != 1:
            raise Conflict("This draft was changed on another device. Open it again to see the latest.")
        conn.execute("DELETE FROM stock_count_items WHERE count_id = ?", (count_id,))
    for it in items:
        conn.execute("INSERT INTO stock_count_items (count_id, product_id, code, description, counted) "
                     "VALUES (?, ?, ?, ?, ?)", (count_id,) + it)
    return dict(conn.execute("SELECT * FROM stock_counts WHERE id = ?", (count_id,)).fetchone())


def discard_draft(conn, count_id, branch):
    _draft(conn, count_id, branch)
    conn.execute("DELETE FROM stock_count_items WHERE count_id = ?", (count_id,))
    conn.execute("DELETE FROM stock_counts WHERE id = ? AND status = 'draft'", (count_id,))


# ------------------------------------------------------------------ saving

def save(conn, branch, data):
    """Save a count (run in one transaction): number it, adjust the stock, and
    keep it in the history. `draft_id` turns that draft into the saved count.

    Each product's new balance:
    - not counted on any other rack in this stock-taking: exactly the count;
    - counted on other racks too: the balance plus this rack's count (less what
      this same rack was counted at before, if it is being counted again), so
      stock sold or received between the counts is kept in the balance.
    """
    date = data.get("date") or dt.date.today().isoformat()
    rack = clean_rack(data.get("rack"))
    if not rack:
        raise ValueError("Fill in the rack number or name")
    counted_by = _text(data.get("counted_by"))
    remarks = str(data.get("remarks") or "").strip()
    # Taking the number first also locks this stock-taking, so two counts saved
    # at the same moment go one after the other.
    t = ensure_taking(conn, branch)
    conn.execute("UPDATE stock_takings SET last_no = last_no + 1 WHERE id = ?", (t["id"],))
    no = conn.execute("SELECT last_no FROM stock_takings WHERE id = ?", (t["id"],)).fetchone()[0]
    draft_id = data.get("draft_id")
    if draft_id:
        _draft(conn, draft_id, branch)
    before = counted_so_far(conn, t["id"])

    def target(pid, counted, register):
        on = before.get(pid, [])
        if not any(r["rack"].lower() != rack.lower() for r in on):
            return counted
        total = register + counted - sum(r["counted"] for r in on if r["rack"].lower() == rack.lower())
        return max(counted, total)   # never less than what is on this rack

    results = db.save_counts(conn, data.get("items") or [], date, branch, counted_by, remarks,
                             label=f"Count {no}, " + (rack if "rack" in rack.lower() else f"rack {rack}"), target=target)
    values = (rack, date, counted_by, remarks, _now(), _now(), no, t["id"])
    if draft_id:
        n = conn.execute(
            "UPDATE stock_counts SET rack = ?, count_date = ?, counted_by = ?, remarks = ?, updated_at = ?, "
            "saved_at = ?, no = ?, taking_id = ?, status = 'saved' WHERE id = ? AND status = 'draft'",
            values + (int(draft_id),)).rowcount
        if n != 1:
            raise Conflict("This count was already saved")
        count_id = int(draft_id)
        conn.execute("DELETE FROM stock_count_items WHERE count_id = ?", (count_id,))
    else:
        count_id = conn.execute(
            "INSERT INTO stock_counts (rack, count_date, counted_by, remarks, updated_at, saved_at, no, taking_id, "
            "branch, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'saved')", values + (t["branch"],)).lastrowid
    for r in results:
        conn.execute(
            "INSERT INTO stock_count_items (count_id, product_id, code, description, counted, register, "
            "difference, balance, movement_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (count_id, r["product_id"], r["code"], r["description"], r["counted"], r["register"],
             r["difference"], r["balance"], r.pop("movement_id")))
    return {"id": count_id, "no": no, "taking_no": t["no"], "rack": rack, "results": results,
            "adjusted": sum(1 for r in results if r["difference"])}


# ----------------------------------------------------------------- history

def history(conn, branch=None, date_from="", date_to="", q="", page=1, size=50):
    """Saved counts, newest first. `q` finds a rack, a person or a product."""
    where, args = "c.status = 'saved'", []
    if branch:
        where += " AND lower(c.branch) = lower(?)"
        args.append(branch)
    if date_from:
        where += " AND c.count_date >= ?"
        args.append(date_from)
    if date_to:
        where += " AND c.count_date <= ?"
        args.append(date_to)
    if (q or "").strip():
        like = f"%{q.strip()}%"
        where += (" AND (c.rack LIKE ? OR c.counted_by LIKE ? OR c.remarks LIKE ? OR EXISTS (SELECT 1 FROM "
                  "stock_count_items i WHERE i.count_id = c.id AND (i.code LIKE ? OR i.description LIKE ?)))")
        args += [like] * 5
    total = conn.execute(f"SELECT COUNT(*) FROM stock_counts c WHERE {where}", args).fetchone()[0]
    rows = conn.execute(
        "SELECT c.*, t.no taking_no, "
        "(SELECT COUNT(*) FROM stock_count_items i WHERE i.count_id = c.id) products, "
        "(SELECT COUNT(*) FROM stock_count_items i WHERE i.count_id = c.id AND i.difference <> 0) adjusted "
        f"FROM stock_counts c JOIN stock_takings t ON t.id = c.taking_id WHERE {where} "
        "ORDER BY c.saved_at DESC, c.id DESC LIMIT ? OFFSET ?", args + [size, (max(1, page) - 1) * size]).fetchall()
    return {"rows": [dict(r) for r in rows], "total": total, "page": max(1, page), "size": size}


def detail(conn, count_id, branch=None):
    """One count (draft or saved) with its products."""
    c = conn.execute("SELECT c.*, t.no taking_no FROM stock_counts c JOIN stock_takings t ON t.id = c.taking_id "
                     "WHERE c.id = ?", (count_id,)).fetchone()
    if c is None or (branch and c["branch"].lower() != branch.lower()):
        return None
    items = conn.execute("SELECT * FROM stock_count_items WHERE count_id = ? ORDER BY id", (count_id,)).fetchall()
    return {**dict(c), "items": [dict(i) for i in items]}


def delete_count(conn, count_id, branch=None):
    """Delete a saved count and the stock entries it made (admin), so balances go
    back to what they were without it. Refused when one of its products was
    counted again later: that later count was worked out on top of this one."""
    c = detail(conn, count_id, branch)
    if c is None or c["status"] != "saved":
        raise Conflict("This stock count was already deleted")
    later = conn.execute(
        "SELECT DISTINCT i.code, c2.no, t2.no taking_no FROM stock_count_items i "
        "JOIN stock_counts c2 ON c2.id = i.count_id JOIN stock_takings t2 ON t2.id = c2.taking_id "
        "WHERE lower(c2.branch) = lower(?) AND c2.status = 'saved' AND i.removed = 0 "
        "AND (t2.no > ? OR (t2.no = ? AND c2.no > ?)) "
        "AND i.product_id IN (SELECT product_id FROM stock_count_items WHERE count_id = ? AND removed = 0) "
        "ORDER BY t2.no DESC, c2.no DESC",
        (c["branch"], c["taking_no"], c["taking_no"], c["no"], count_id)).fetchall()
    if later:
        r = later[0]
        where = "" if r["taking_no"] == c["taking_no"] else f" of stock-taking {r['taking_no']}"
        raise Conflict(f"{r['code']} was counted again in Count {r['no']}{where}. Delete that count first.")
    moves = [i["movement_id"] for i in c["items"] if i["movement_id"]]
    if moves:
        db.delete_movements(conn, moves, c["branch"])
    conn.execute("DELETE FROM stock_count_items WHERE count_id = ?", (count_id,))
    conn.execute("DELETE FROM stock_counts WHERE id = ?", (count_id,))
    return {"no": c["no"], "rack": c["rack"], "entries": len(moves)}
