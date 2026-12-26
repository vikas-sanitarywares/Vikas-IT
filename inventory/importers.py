"""Read the Excel reports the shop already has.

* Stock Master  (SNo | Short | Description | Brand)  -> products
* Brand list    (Id | Code number | Make | Description | ...), .csv or .xlsx -> products
* Stock Ledger  (one product, SNo | Date | Voucher No | Branch | Party | SKU |
  Receipts Quantity | Issues Quantity | Balance)      -> that product's movements
* Opening stock (Code | Qty, header row anywhere)      -> opening figures
"""
import csv
import datetime as dt
import io
import itertools
import re
import zipfile

import openpyxl
from openpyxl.utils.exceptions import InvalidFileException

from . import db


def _norm(v):
    return re.sub(r"[^a-z]", "", str(v or "").lower())


def _find_header(rows, wanted, max_rows=20):
    """Find the header row: the first row containing all `wanted` names.
    Returns (row_number, {name: column_index})."""
    if hasattr(rows, "iter_rows"):   # a worksheet
        rows = rows.iter_rows(min_row=1, max_row=max_rows, values_only=True)
    for r_idx, row in enumerate(itertools.islice(rows, max_rows), start=1):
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


def _table(data):
    """The rows of an uploaded .xlsx or .csv file, as tuples."""
    if data[:2] == b"PK":
        try:
            ws = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True).active
            return list(ws.iter_rows(values_only=True))
        except (zipfile.BadZipFile, InvalidFileException, KeyError):
            raise ValueError("This Excel file can't be opened. Save it again as .xlsx and try once more.") from None
    if b"\0" in data[:2000]:
        raise ValueError("Use an Excel file (.xlsx) or a CSV file (.csv)")
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = data.decode("cp1252", errors="replace")   # saved as plain CSV by Excel on Windows
    first = text.split("\n", 1)[0]
    try:
        return [tuple(r) for r in csv.reader(io.StringIO(text, newline=""), delimiter=max(",;\t", key=first.count))]
    except csv.Error:
        raise ValueError("This CSV file can't be read. Open it in Excel, save it as .xlsx and try again.") from None


def import_master(conn, fileobj, brand, apply=False):
    """A brand's product list, from the Stock Master Excel (Short, Description,
    Brand) or the CSV export (Code number, Make, Description), either as .xlsx or .csv.

    Rows are sorted into: new, renamed (the name changes), same, repeated (code
    already listed above in the file), clashes (the code is in use by another brand
    or as another product's barcode; never changed) and problems (left out).
    With apply=False nothing is written."""
    brand = db.brand_name(conn, brand)
    table = _table(fileobj.read())
    hdr, cols = _find_header(table, {
        "code": ["short", "codenumber", "code", "productcode", "productid", "itemcode"],
        "description": ["description", "productname", "name"],
    })
    names = {_norm(v): i for i, v in reversed(list(enumerate(table[hdr - 1])))}
    cols["brand"] = names.get("brand", names.get("make"))
    rows, others, problems = [], {}, []
    for n, row in enumerate(table[hdr:], start=hdr + 1):
        get = lambda k: " ".join(_cell_text(row[cols[k]]).split()) if cols[k] is not None and cols[k] < len(row) else ""  # noqa: E731
        code, desc, own = get("code"), get("description"), get("brand")
        item = {"row": n, "code": code, "description": desc}
        if not code:
            if desc and not desc.startswith(("Date", "User Name")):
                problems.append(item | {"why": "No product code"})
        elif own and own.lower() != brand.lower():
            others.setdefault(own.lower(), own)
            problems.append(item | {"why": f"Belongs to {own}, not {brand}"})
        elif re.fullmatch(r"\d+(\.\d+)?[eE]\+?\d+", code):
            problems.append(item | {"why": "Excel changed this code into a number. Type the code again in the file"})
        else:
            rows.append(item)
    if others and not rows:
        raise ValueError(f"This file is for {', '.join(others.values())}, not {brand}. Choose the right brand or another file.")

    def sort_rows():
        products = {r["code"].lower(): r for r in
                    conn.execute("SELECT id, code, description, brand FROM products").fetchall()}
        linked = {r["barcode"].lower(): r["code"] for r in conn.execute(
            "SELECT b.barcode, p.code FROM barcodes b JOIN products p ON p.id = b.product_id").fetchall()}
        out = {"new": [], "renamed": [], "same": [], "repeated": [], "clashes": [], "problems": problems}
        seen = set()
        for item in rows:
            key = item["code"].lower()
            p = products.get(key)
            if key in seen:
                out["repeated"].append(item)
                continue
            seen.add(key)
            if p is None and key in linked:
                out["clashes"].append(item | {"why": f"Already a barcode of {linked[key]}"})
            elif p is None:
                out["new"].append(item)
            elif p["brand"].lower() != brand.lower():
                out["clashes"].append(item | {"why": f"Already in the list under {p['brand']}: {p['description'] or 'no description'}"})
            elif item["description"] and item["description"] != " ".join(p["description"].split()):
                out["renamed"].append(item | {"was": p["description"]})
            else:
                out["same"].append(item)
        return out

    if not apply:
        return sort_rows() | {"brand": brand, "applied": False}
    with db.tx(conn):   # saved in a few batches: fast also on an online database
        out = sort_rows()
        db.upsert_products(conn, [(r["code"], r["description"], brand) for r in out["new"] + out["renamed"]])
    return out | {"brand": brand, "applied": True}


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
        raise ValueError(f"{code} already has {existing} entries at {branch}. Choose 'replace' to overwrite them.")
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
        for r in chosen:   # only the barcodes the user selected to move
            conn.execute("UPDATE barcodes SET product_id = ? WHERE lower(barcode) = lower(?)",
                         (pid[r["code"].lower()], r["barcode"]))
        moved = len(chosen)
    return out | {"applied": True, "added": len(new), "moved": moved}
