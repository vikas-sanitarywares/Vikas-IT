"""Read the Excel reports the shop already has.

* Stock Master  (SNo | Short | Description | Brand)  -> products
* Stock Ledger  (one product, SNo | Date | Voucher No | Branch | Party | SKU |
  Receipts Quantity | Issues Quantity | Balance)      -> that product's movements
* Opening stock (Code | Qty, header row anywhere)      -> opening figures
"""
import datetime as dt
import re

import openpyxl

from . import db


def _norm(v):
    return re.sub(r"[^a-z]", "", str(v or "").lower())


def _find_header(ws, wanted, max_rows=20):
    """Find the header row: the first row containing all `wanted` names.
    Returns (row_number, {name: column_index})."""
    for r_idx, row in enumerate(ws.iter_rows(min_row=1, max_row=max_rows, values_only=True), start=1):
        cols = {_norm(v): i for i, v in enumerate(row) if v is not None}
        found = {}
        for name, aliases in wanted.items():
            for a in aliases:
                if a in cols:
                    found[name] = cols[a]
                    break
        if len(found) == len(wanted):
            return r_idx, found
    raise ValueError("Couldn't find the header row (expected columns: "
                     + ", ".join(a[0] for a in wanted.values()) + ")")


def _to_date(v):
    if isinstance(v, dt.datetime):
        return v.date().isoformat()
    if isinstance(v, dt.date):
        return v.isoformat()
    s = str(v or "").strip()
    for fmt in ("%d-%m-%Y", "%d/%m/%Y", "%Y-%m-%d", "%d.%m.%Y"):
        try:
            return dt.datetime.strptime(s[:10], fmt).date().isoformat()
        except ValueError:
            pass
    return None


def _to_int(v):
    if v is None or str(v).strip() == "":
        return 0
    return int(round(float(v)))


def import_master(conn, fileobj):
    ws = openpyxl.load_workbook(fileobj, read_only=True, data_only=True).active
    hdr, cols = _find_header(ws, {
        "code": ["short", "code", "productcode", "productid", "itemcode"],
        "description": ["description", "productname", "name"],
    })
    brand_col = None
    for r in ws.iter_rows(min_row=hdr, max_row=hdr, values_only=True):
        for i, v in enumerate(r):
            if _norm(v) == "brand":
                brand_col = i
    rows, skipped = [], []
    for row in ws.iter_rows(min_row=hdr + 1, values_only=True):
        code = row[cols["code"]] if cols["code"] < len(row) else None
        desc = row[cols["description"]] if cols["description"] < len(row) else None
        if code is None or str(code).strip() == "":
            if desc and not str(desc).startswith(("Date", "User Name")):
                skipped.append(str(desc))
            continue
        if isinstance(code, float) and code.is_integer():
            code = int(code)
        brand = row[brand_col] if brand_col is not None and brand_col < len(row) else None
        rows.append((str(code).strip(), str(desc or "").strip(), str(brand).strip() if brand else "Kohler"))
    with db.tx(conn):   # saved in a few batches: fast also on an online database
        added, updated = db.upsert_products(conn, rows)
    return {"added": added, "updated": updated, "skipped_no_code": skipped}


def import_ledger(conn, fileobj, replace=False, branch=None):
    """Entries are saved for `branch` (the branch whose ledger this is)."""
    branch = branch or db.DEFAULT_BRANCH
    bw, ba = db.where_branch(branch, "")
    ws = openpyxl.load_workbook(fileobj, data_only=True).active
    code = None
    for row in ws.iter_rows(min_row=1, max_row=10, values_only=True):
        for v in row:
            m = re.search(r"Product:.*\[([^\]]+)\]", str(v or ""))
            if m:
                code = m.group(1).strip()
    if not code:
        raise ValueError("Couldn't find 'Product: ... [CODE]' at the top of the ledger")
    product = db.find_product(conn, code)
    if product is None:
        raise ValueError(f"Product {code} is not in the stock master. Import the master first.")
    hdr, cols = _find_header(ws, {
        "sno": ["sno"], "date": ["date"], "voucher": ["voucherno"], "branch": ["branch"],
        "party": ["party"], "sku": ["sku"], "receipts": ["receiptsquantity", "receipts"],
        "issues": ["issuesquantity", "issues"],
    })
    existing = conn.execute(f"SELECT COUNT(*) FROM movements WHERE product_id = ?{bw}",
                            [product["id"]] + ba).fetchone()[0]
    if existing and not replace:
        raise ValueError(f"{code} already has {existing} entries at {branch}. Tick 'replace' to overwrite them.")
    count = 0
    with db.tx(conn):
        conn.execute(f"DELETE FROM movements WHERE product_id = ?{bw}", [product["id"]] + ba)
        for row in ws.iter_rows(min_row=hdr + 1, values_only=True):
            if not isinstance(row[cols["sno"]], (int, float)):
                continue  # totals / footer rows
            date = _to_date(row[cols["date"]])
            if not date:
                continue
            rec, iss = _to_int(row[cols["receipts"]]), _to_int(row[cols["issues"]])
            common = dict(voucher_no=str(row[cols["voucher"]] or ""),
                          branch=branch,
                          party=str(row[cols["party"]] or ""))
            if str(row[cols["sku"]] or "").strip().lower() == "balance b/f":
                if rec:
                    db.add_movement(conn, product["id"], date, "OPENING", rec, note="Opening stock", branch=branch)
                    count += 1
                continue
            if rec:
                db.add_movement(conn, product["id"], date, "IN", rec, **common)
                count += 1
            if iss:
                db.add_movement(conn, product["id"], date, "OUT", iss, allow_negative=True, **common)
                count += 1
    return {"code": product["code"], "description": product["description"], "entries": count,
            "branch": branch, "balance": db.balance(conn, product["id"], branch=branch)}


def import_opening(conn, fileobj, date, branch=None):
    ws = openpyxl.load_workbook(fileobj, read_only=True, data_only=True).active
    hdr, cols = _find_header(ws, {
        "code": ["short", "code", "productcode", "productid", "itemcode", "barcode"],
        "qty": ["qty", "quantity", "opening", "openingqty", "openingstock", "stock", "balance"],
    })
    done, unknown, items = 0, [], []
    with db.tx(conn):
        index = db.product_index(conn)
        for row in ws.iter_rows(min_row=hdr + 1, values_only=True):
            code = row[cols["code"]]
            if code is None or str(code).strip() == "":
                continue
            if isinstance(code, float) and code.is_integer():
                code = int(code)
            pid = index.get(str(code).strip().lower())
            if pid is None:
                unknown.append(str(code))
                continue
            items.append((pid, _to_int(row[cols["qty"]])))
            done += 1
        db.set_openings(conn, items, date, branch=branch)
    return {"set": done, "unknown_codes": unknown}


def _cell_text(v):
    if isinstance(v, float) and v.is_integer():
        v = int(v)   # long numeric barcodes come out of Excel as numbers
    return str(v).strip() if v is not None else ""


def import_barcodes(conn, fileobj, apply=False, move=()):
    """Barcode mappings from an Excel file with Barcode and Product code columns.

    Every row is sorted into: new (will be linked), same (already linked to
    that product), moves (linked to a different product: changed only for the
    barcodes listed in `move`), unknown (no such product code: skipped, products
    are never created) and problems (skipped, with the reason).
    With apply=False nothing is written. With apply=True the new links and the
    chosen moves are saved together, or nothing is."""
    ws = openpyxl.load_workbook(fileobj, read_only=True, data_only=True).active
    hdr, cols = _find_header(ws, {
        "barcode": ["barcode", "boxbarcode", "ean", "scancode"],
        "code": ["productcode", "code", "short", "itemcode", "productid", "product"],
    })
    rows = []
    for n, row in enumerate(ws.iter_rows(min_row=hdr + 1, values_only=True), start=hdr + 1):
        get = lambda k: _cell_text(row[cols[k]]) if cols[k] < len(row) else ""
        barcode, code = get("barcode"), get("code")
        if barcode or code:
            rows.append((n, barcode, code))
    move = {m.lower() for m in move}

    def sort_rows():
        products = {r["code"].lower(): r for r in
                    conn.execute("SELECT id, code, description FROM products").fetchall()}
        by_id = {r["id"]: r for r in products.values()}
        links = {r["barcode"].lower(): r["product_id"] for r in
                 conn.execute("SELECT barcode, product_id FROM barcodes").fetchall()}
        out = {"new": [], "same": [], "moves": [], "unknown": [], "problems": []}
        seen = {}
        for n, barcode, code in rows:
            item = {"row": n, "barcode": barcode, "code": code}
            if not barcode or not code:
                out["problems"].append(item | {"why": "Barcode or product code is empty"})
                continue
            p = products.get(code.lower())
            if p is None:
                out["unknown"].append(item)
                continue
            item |= {"code": p["code"], "description": p["description"]}
            key = barcode.lower()
            if key in seen:
                if seen[key] != p["id"]:
                    out["problems"].append(item | {"why": "Listed again for a different product; the first row is used"})
                continue
            seen[key] = p["id"]
            own = products.get(key)
            if own is not None:
                why = ("It is this product's own code; it scans without a link" if own["id"] == p["id"]
                       else f"It is the product code of {own['code']}")
                out["problems"].append(item | {"why": why})
            elif key not in links:
                out["new"].append(item)
            elif links[key] == p["id"]:
                out["same"].append(item)
            else:
                cur = by_id.get(links[key])
                out["moves"].append(item | {"current_code": cur["code"] if cur else "",
                                            "current_description": cur["description"] if cur else ""})
        return out

    if not apply:
        return sort_rows() | {"applied": False}
    with db.tx(conn):
        out = sort_rows()
        new = out["new"]
        chosen = [r for r in out["moves"] if r["barcode"].lower() in move]
        pid = {}
        if new or chosen:
            pid = {r["code"].lower(): r["id"] for r in conn.execute("SELECT id, code FROM products").fetchall()}
        for i in range(0, len(new), db.BATCH):
            chunk = new[i:i + db.BATCH]
            conn.execute("INSERT INTO barcodes (barcode, product_id) VALUES "
                         + ", ".join(["(?, ?)"] * len(chunk)),
                         [v for r in chunk for v in (r["barcode"], pid[r["code"].lower()])])
        for r in chosen:   # only the barcodes the user ticked to move
            conn.execute("UPDATE barcodes SET product_id = ? WHERE lower(barcode) = lower(?)",
                         (pid[r["code"].lower()], r["barcode"]))
        moved = len(chosen)
    return out | {"applied": True, "added": len(new), "moved": moved}
