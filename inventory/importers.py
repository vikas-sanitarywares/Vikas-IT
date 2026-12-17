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
    added = updated = 0
    skipped = []
    with db.tx(conn):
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
            result = db.upsert_product(conn, str(code).strip(), str(desc or "").strip(),
                                       str(brand).strip() if brand else "Kohler")
            if result == "added":
                added += 1
            else:
                updated += 1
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
    done, unknown = 0, []
    with db.tx(conn):
        for row in ws.iter_rows(min_row=hdr + 1, values_only=True):
            code = row[cols["code"]]
            if code is None or str(code).strip() == "":
                continue
            if isinstance(code, float) and code.is_integer():
                code = int(code)
            p = db.find_product(conn, str(code))
            if p is None:
                unknown.append(str(code))
                continue
            db.set_opening(conn, p["id"], date, _to_int(row[cols["qty"]]), branch=branch)
            done += 1
    return {"set": done, "unknown_codes": unknown}
