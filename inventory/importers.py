"""Read the Excel reports the shop already has.

* Stock Master  (SNo | Short | Description | Brand)  -> products
* Brand list    (Id | Code number | Make | Description | ...), and any price list with a
  code and a description column (.xlsx, .xlsb or .csv) -> products
* Stock Ledger  (one product, SNo | Date | Voucher No | Branch | Party | SKU |
  Receipts Quantity | Issues Quantity | Balance)      -> that product's movements
* Opening stock (Code | Qty, header row anywhere)      -> opening figures
"""
import csv
import datetime as dt
import io
import itertools
import re
import struct
import xml.etree.ElementTree as ET
import zipfile

import openpyxl
from defusedxml import DefusedXmlException
from openpyxl.utils.exceptions import InvalidFileException

from . import db, xlsb


def _norm(v):
    return re.sub(r"[^a-z]", "", str(v or "").lower())


def _find_header(rows, wanted, max_rows=20):
    """Find the header row: the first row containing all `wanted` names.
    Returns (row_number, {name: column_index})."""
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
    if isinstance(v, (int, float)) and 20000 < v < 80000:   # a date in an .xlsb file: days since 1900
        return (dt.date(1899, 12, 30) + dt.timedelta(days=int(v))).isoformat()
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


MAX_UNPACKED = 200 * 1024 * 1024   # a real price list unpacks to a few MB
MAX_CELLS, TOO_LARGE = xlsb.MAX_CELLS, xlsb.TOO_LARGE


def check_unpacked(data):
    """A small file can unpack to one that fills the server's memory: look before unpacking.
    Pictures don't count, they are never read."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            size = sum(i.file_size for i in z.infolist() if not i.filename.startswith("xl/media/"))
    except (zipfile.BadZipFile, ValueError, OSError):
        return   # opening it says what is wrong
    if size > MAX_UNPACKED:
        raise ValueError(TOO_LARGE)


def _sheets(data):
    """The visible sheets of an uploaded workbook, the one it was saved on first:
    [(name, a function that reads its rows)]. A CSV file is one sheet without a name."""
    if data[:2] == b"PK":
        check_unpacked(data)
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                binary = "xl/workbook.bin" in z.namelist()
            if binary:
                found = [(name, lambda rows=rows: rows) for name, hidden, rows in xlsb.sheets(io.BytesIO(data)) if not hidden]
            else:
                wb = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True, keep_links=False)
                found = [(ws.title, lambda ws=ws: _rows(ws)) for ws in
                         sorted(wb.worksheets, key=lambda ws: ws is not wb.active) if ws.sheet_state == "visible"]
        except (zipfile.BadZipFile, InvalidFileException, KeyError, IndexError, TypeError, AttributeError,
                struct.error, ET.ParseError, DefusedXmlException, SyntaxError):
            raise ValueError("This Excel file can't be opened. Save it again as .xlsx and try once more.") from None
        if not found:
            raise ValueError("This Excel file has no sheet with data")
        return found
    if b"\0" in data[:2000]:
        raise ValueError("Use an Excel file (.xlsx or .xlsb) or a CSV file (.csv)")
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = data.decode("cp1252", errors="replace")   # saved as plain CSV by Excel on Windows
    first = text.split("\n", 1)[0]
    try:
        rows = _even(csv.reader(io.StringIO(text, newline=""), delimiter=max(",;\t", key=first.count)))
    except csv.Error:
        raise ValueError("This CSV file can't be read. Open it in Excel, save it as .xlsx and try again.") from None
    return [("", lambda: rows)]


def _rows(ws):
    ws.reset_dimensions()   # some programs write a wrong sheet size, which would hide rows
    return _even(ws.iter_rows(values_only=True))


def _even(rows):
    """Every row as long as the longest one, without the empty cells and rows at the end."""
    out, width, last = [], 0, 0
    for n, r in enumerate(rows, start=1):
        end = next((i for i in range(len(r), 0, -1) if r[i - 1] is not None), 0)
        out.append(tuple(r[:end]))
        if end:
            width, last = max(width, end), n
    if width * last > MAX_CELLS:
        raise ValueError(TOO_LARGE)
    return [r + (None,) * (width - len(r)) for r in out[:last]]


def _read(data, wanted, likely=None):
    """The first sheet with the `wanted` columns: (sheet name, rows, header row number,
    {name: column index}, names of the other sheets)."""
    sheets, loaded = _sheets(data), {}

    def load(i):   # a sheet is read only when it is needed
        if i not in loaded:
            loaded[i] = sheets[i][1]()
        return loaded[i]

    for find in (lambda rows: _find_header(rows, wanted), likely):
        for i in range(len(sheets)) if find else ():
            try:
                hdr, cols = find(load(i))
            except ValueError:
                continue
            return sheets[i][0], load(i), hdr, cols, [s[0] for s in sheets if s is not sheets[i]]
    try:
        return _find_header(load(0), wanted)
    except ValueError as e:
        row = max(load(0)[:20], key=lambda r: sum(isinstance(v, str) and bool(v.strip()) for v in r), default=())
        seen = [" ".join(str(v).split())[:30] for v in row if v is not None and str(v).strip()][:12]
        raise ValueError(f"{e}. " + (f"This file has: {', '.join(seen)}." if seen else "The first sheet is empty.")) from None


PRODUCT_COLUMNS = {
    "code": ["short", "codenumber", "code", "productcode", "productid", "itemcode", "materialcode", "materialnumber",
             "materialno", "articlecode", "articleno", "sku", "skucode", "modelno", "partno", "catno", "itemno"],
    "description": ["description", "fulldescription", "productdescription", "itemdescription", "materialdesc",
                    "materialdescription", "productname", "itemname", "name", "particulars"],
}
# For a heading not in the list above: words it must have, and words that mean something else.
LIKELY = {
    "code": (r"code|sku|article|(model|item|part|cat|material|product)(no|num)",
             r"hsn|sac|colou?r|bar|range|gro?u?p|grp|pin|gst|tax|state|brand|make|vendor|supplier|party|categ|plant|desc|name"),
    "description": (r"desc|particular|name",
                    r"hsn|colou?r|range|gro?u?p|grp|gst|tax|state|brand|make|vendor|supplier|party|categ|plant|code|user|file"),
}


def _likely_product_header(rows):
    for n, row in enumerate(rows[:20], start=1):
        heads = [_norm(v) for v in row]
        cols = {k: next((i for i, h in enumerate(heads) if len(h) <= 30 and re.search(yes, h) and not re.search(no, h)), None)
                for k, (yes, no) in LIKELY.items()}
        if None not in cols.values():
            return n, cols
    raise ValueError


def _same_brand(own, known):
    """A file's brand as it is in the shop's list: "JAQUAR FAUCET" is Jaquar."""
    words = own.lower().split()
    found = [b for b in known if words[:len(b.split())] == b.lower().split()]
    return max(found, key=len, default=own)


def import_master(conn, fileobj, brand, apply=False):
    """A brand's product list, from any Excel or CSV file with a code and a description
    column. Other columns are ignored. Rows of other brands are only counted (`others`).

    Rows are sorted into: new, renamed (the name changes), same, repeated (code
    already listed above in the file), clashes (the code is in use by another brand
    or as another product's barcode; never changed) and problems (left out).
    With apply=False nothing is written."""
    brand = db.brand_name(conn, brand)
    sheet, table, hdr, cols, more = _read(fileobj.read(), PRODUCT_COLUMNS, _likely_product_header)
    names = {_norm(v): i for i, v in reversed(list(enumerate(table[hdr - 1])))}
    cols["brand"] = next((names[k] for k in ("brand", "brandname", "make") if k in names), None)
    source = {"sheet": sheet, "more_sheets": more} | {
        k: "" if i is None else " ".join(str(table[hdr - 1][i]).split()) for k, i in cols.items()}
    known = {brand, *db.brands(conn)}
    rows, others, problems = [], {}, []
    for n, row in enumerate(table[hdr:], start=hdr + 1):
        get = lambda k: " ".join(_cell_text(row[cols[k]]).split()) if cols[k] is not None and cols[k] < len(row) else ""  # noqa: E731
        code, desc, own = get("code"), get("description"), get("brand")
        item = {"row": n, "code": code, "description": desc}
        if not code:
            if desc and not desc.startswith(("Date", "User Name")):
                problems.append(item | {"why": "No product code"})
        elif own and _same_brand(own, known).lower() != brand.lower():
            name = _same_brand(own, known)
            others[name] = others.get(name, 0) + 1
        elif re.fullmatch(r"\d+(\.\d+)?[eE]\+?\d+", code):
            problems.append(item | {"why": "Excel changed this code into a number. Type the code again in the file"})
        else:
            rows.append(item)
    if others and not rows:
        raise ValueError(f"This file is for {', '.join(others)}, not {brand}. Choose the right brand or another file.")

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

    about = {"brand": brand, "read": source, "others": [{"brand": b, "count": n} for b, n in others.items()]}
    if not apply:
        return sort_rows() | about | {"applied": False}
    with db.tx(conn):   # saved in a few batches: fast also on an online database
        out = sort_rows()
        db.upsert_products(conn, [(r["code"], r["description"], brand) for r in out["new"] + out["renamed"]])
    return out | about | {"applied": True}


def import_ledger(conn, fileobj, replace=False, branch=None):
    """Entries are saved for `branch` (the branch whose ledger this is)."""
    branch = branch or db.DEFAULT_BRANCH
    bw, ba = db.where_branch(branch, "")
    table = _sheets(fileobj.read())[0][1]()
    code = None
    for row in table[:10]:
        for v in row:
            m = re.search(r"Product:.*\[([^\]]+)\]", str(v or ""))
            if m:
                code = m.group(1).strip()
    if not code:
        raise ValueError("Couldn't find 'Product: ... [CODE]' at the top of the ledger")
    product = db.find_product(conn, code)
    if product is None:
        raise ValueError(f"Product {code} is not in the stock master. Import the master first.")
    hdr, cols = _find_header(table, {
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
        for row in table[hdr:]:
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
    _, table, hdr, cols, _ = _read(fileobj.read(), {
        "code": ["short", "code", "productcode", "productid", "itemcode", "barcode"],
        "qty": ["qty", "quantity", "opening", "openingqty", "openingstock", "stock", "balance"],
    })
    done, unknown, items = 0, [], []
    with db.tx(conn):
        index = db.product_index(conn)
        for row in table[hdr:]:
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
    _, table, hdr, cols, _ = _read(fileobj.read(), {
        "barcode": ["barcode", "boxbarcode", "ean", "scancode"],
        "code": ["productcode", "code", "short", "itemcode", "productid", "product"],
    })
    rows = []
    for n, row in enumerate(table[hdr:], start=hdr + 1):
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
