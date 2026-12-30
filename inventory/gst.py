"""Compare the official GST listing with the shop's own GST Input Listing.

The official file (GSTR-2B from the GST website) is the reference. A
transaction is supplier GSTIN + invoice number + invoice date. Both files are
read in memory and never kept; only a result is saved, and only when asked for
(gst_comparisons). No stock is read or changed.

The B2B (invoices) and Cr Nt (credit and debit notes) tabs are always compared.
The amended tabs (B2B A, Cr Nt A) only when asked for.

Amounts are signed: credit notes and returns are negative in both files, so
"difference" is always the shop's value minus the official one.
"""
import datetime as dt
import difflib
import io
import json
import re
import zipfile
from collections import Counter

import openpyxl
from openpyxl.styles import Alignment, Font
from openpyxl.utils import get_column_letter
from openpyxl.utils.exceptions import InvalidFileException

from .importers import MAX_CELLS, TOO_LARGE, check_unpacked

AMOUNTS = ("taxable", "igst", "cgst", "sgst")
LIMIT = 3.0   # rupees, either way, for each amount
GROUPS = ("differ", "missing", "check", "extra", "reverse", "matched")
KINDS = {"invoice": "Invoice", "credit": "Credit note", "debit": "Debit note", "amended": "Amended invoice",
         "amended-credit": "Amended credit note", "amended-debit": "Amended debit note"}

OFFICIAL = {"gstin": "gstinofsupplier", "date": ("invoicedate", "notedate"), "number": ("invoicenumber", "notenumber"),
            "taxable": "taxablevalue", "igst": "integratedtax", "cgst": "centraltax", "sgst": ("stateuttax", "statetax")}
OWN = {"gstin": "partygstin", "number": "supplierbillno", "date": "supplierbilldate",
       "taxable": "taxablevalue", "igst": "igst", "cgst": "cgst", "sgst": "sgst"}


# ----------------------------------------------------------- reading cells

def _norm(v):
    return re.sub(r"[^a-z]", "", str(v or "").lower())


def _text(v):
    if isinstance(v, float) and v.is_integer():
        v = int(v)   # an invoice number stored as a number: 256, not 256.0
    return " ".join(str(v if v is not None else "").split())


def _date(v):
    if isinstance(v, dt.datetime):
        return v.date().isoformat()
    if isinstance(v, dt.date):
        return v.isoformat()
    s = _text(v).split(" ")[0]
    for fmt in ("%d/%m/%Y", "%d-%m-%Y", "%Y-%m-%d", "%d.%m.%Y", "%d-%b-%Y", "%d-%b-%y", "%d/%m/%y", "%d-%m-%y"):
        try:
            return dt.datetime.strptime(s, fmt).date().isoformat()
        except ValueError:
            pass
    return None


def _amount(v):
    """Empty and '-' are 0. Raises ValueError for text that isn't a number."""
    if v is None or isinstance(v, (int, float)):
        return float(v or 0)
    s = re.sub(r"[,\s₹]", "", str(v))
    return float(s) if s not in ("", "-") else 0.0


def _columns(names, wanted, start=0):
    """{field: column} using the first column with each name, or None if any is missing."""
    out = {}
    for field, options in wanted.items():
        options = (options,) if isinstance(options, str) else options
        i = next((i for i in range(start, len(names)) if names[i] in options), None)
        if i is None:
            return None
        out[field] = i
    return out


def _optional(names, start=0, **wanted):
    return {f: next((i for i in range(start, len(names)) if names[i] == n), None) for f, n in wanted.items()}


# ----------------------------------------------------------- the two files

def _open(data, label):
    check_unpacked(data)
    try:
        wb = openpyxl.load_workbook(io.BytesIO(data), data_only=True)
        if any(ws.max_row * ws.max_column > MAX_CELLS for ws in wb.worksheets):
            raise ValueError(f"{label}: {TOO_LARGE}")
        return wb
    except (zipfile.BadZipFile, InvalidFileException, KeyError, OSError, SyntaxError, TypeError, AttributeError):
        raise ValueError(f"{label} can't be read. Open it in Excel, save it as an Excel Workbook (.xlsx) "
                         "without a password, and choose that file.") from None


def _official_header(rows):
    """Header of one tab: (first data row index, columns, extra columns, is note, is amended).
    The header is two rows: a group name such as 'Tax Amount' above its columns."""
    for r, row in enumerate(rows[:20]):
        top = [_norm(v) for v in row]
        if OFFICIAL["gstin"] not in top:
            continue
        start = top.index(OFFICIAL["gstin"])   # amended tabs have the original details before this
        under = rows[r + 1] if r + 1 < len(rows) else [None] * len(top)
        for names, first in ((top, r + 1), ([_norm(b) or a for a, b in zip(top, under)], r + 2)):
            cols = _columns(names, OFFICIAL, start)
            if cols:
                extra = _optional(names, start, name="tradelegalname", reverse="supplyattractreversecharge",
                                  notetype="notetype")
                return first, cols, extra, names[cols["number"]] == "notenumber", start > 0
        return None
    return None


def _own_header(rows):
    for r, row in enumerate(rows[:20]):
        names = [_norm(v) for v in row]
        cols = _columns(names, OWN)
        if cols:
            return r + 1, cols, _optional(names, name="partyaccount", voucher="voucherno", branch="branch")
    return None


def _entry(row, cols):
    """The identity and amounts of one row, and what is wrong with it ('' if nothing)."""
    t = {"gstin": re.sub(r"\s", "", str(row[cols["gstin"]] or "")).upper(),
         "number": _text(row[cols["number"]]), "date": _date(row[cols["date"]])}
    wrong = [w for w, bad in (("GSTIN", not t["gstin"]), ("invoice number", not t["number"]), ("date", not t["date"])) if bad]
    why = "No readable " + " or ".join(wrong) if wrong else ""
    try:
        t |= {a: _amount(row[cols[a]]) for a in AMOUNTS}
    except ValueError:
        why = why or "An amount is not a number"
    return t, why


def _get(row, i):
    return "" if i is None else _text(row[i])


def _find(wb, header):
    for ws in wb.worksheets:
        rows = list(ws.iter_rows(values_only=True))
        h = header(rows)
        if h:
            yield ws.title, rows, h


def read_official(wb, skipped, with_amended=False):
    """The transactions, and every tab found with its number of rows and whether it is used."""
    out, tabs = [], []
    for title, rows, (first, cols, extra, note, amended) in _find(wb, _official_header):
        used = with_amended or not amended
        tab = {"name": title, "count": 0, "used": used, "kind": "amended" if amended else "notes" if note else "invoices"}
        tabs.append(tab)
        for n, row in enumerate(rows[first:], first + 1):
            if all(v is None or str(v).strip() == "" for v in row):
                continue
            t, why = _entry(row, cols)
            if t["number"].lower().endswith("-total"):
                continue   # some downloads repeat a total line under each invoice's tax rates
            tab["count"] += 1
            if not used:
                continue
            if why:
                skipped.append({"file": "official", "sheet": title, "row": n, "why": why})
                continue
            kind = "invoice"
            if note:
                kind = "debit" if "debit" in _get(row, extra["notetype"]).lower() else "credit"
                if kind == "credit":
                    t |= {a: -abs(t[a]) for a in AMOUNTS}
            if amended:
                kind = "amended" if kind == "invoice" else f"amended-{kind}"
            out.append(t | {"name": _get(row, extra["name"]), "kind": kind,
                            "reverse": _get(row, extra["reverse"]).lower() in ("yes", "y")})
    return out, tabs


def read_own(wb, skipped):
    out, sheets = [], []
    for title, rows, (first, cols, extra) in _find(wb, _own_header):
        sheets.append(title)
        for n, row in enumerate(rows[first:], first + 1):
            t, why = _entry(row, cols)
            voucher = _get(row, extra["voucher"])
            if not (t["gstin"] or t["number"] or voucher):
                continue   # blank, the totals line, or the "printed on" lines at the end
            if why:
                skipped.append({"file": "own", "sheet": title, "row": n,
                                "why": why + (f" (voucher {voucher})" if voucher else "")})
                continue
            out.append(t | {"name": _get(row, extra["name"]), "voucher": voucher, "branch": _get(row, extra["branch"])})
    return out, sheets


# ----------------------------------------------------------------- pairing

def _key(t):
    return t["gstin"], re.sub(r"\s", "", t["number"]).upper(), t["date"]


def _loose(number):
    return re.sub(r"[^A-Z0-9]", "", number.upper())


def _minus(t):
    return sum(t[a] for a in AMOUNTS) < 0


def _together(rows):
    """Rows of the same bill (two branches or two tax rates) become one transaction.
    A return entered under the bill's own number stays apart from the bill."""
    out = {}
    for r in rows:
        k = (_key(r), _minus(r), r.get("kind", "").startswith("amended"))
        t = out.get(k)
        if t is None:
            t = out[k] = {f: v for f, v in r.items() if f not in ("voucher", "branch")}
            if "voucher" in r:
                t["vouchers"], t["branches"] = [], []
        else:
            for a in AMOUNTS:
                t[a] += r[a]
        for f, many in (("voucher", "vouchers"), ("branch", "branches")):
            if r.get(f) and r[f] not in t[many]:
                t[many].append(r[f])
    for t in out.values():
        for a in AMOUNTS:
            t[a] = round(t[a], 2) + 0.0   # + 0.0: an empty tax on a credit note is 0, not -0
    return list(out.values())


def _diff(o, s):
    return {a: round(s[a] - o[a], 2) for a in AMOUNTS}


def _close(o, s, limit=LIMIT):
    return all(abs(d) <= limit for d in _diff(o, s).values())


def _inside(o, s):
    """One number is the other with something added: BB8305 and BB8305/2026-27."""
    short, long = sorted((_loose(o["number"]), _loose(s["number"])), key=len)
    return len(short) >= 3 and short in long


def _similar(o, s):
    a, b = _loose(o["number"]), _loose(s["number"])
    return 1.0 if _inside(o, s) else difflib.SequenceMatcher(None, a, b).ratio()


# Is this shop entry probably the same bill, although its identity differs?
# Tried in this order, the surest first.
PROBABLE = (
    lambda o, s: o["gstin"] == s["gstin"] and _loose(o["number"]) == _loose(s["number"]),
    lambda o, s: o["date"] == s["date"] and _loose(o["number"]) == _loose(s["number"]) and _close(o, s),
    lambda o, s: o["gstin"] == s["gstin"] and _close(o, s) and _inside(o, s),
    lambda o, s: o["gstin"] == s["gstin"] and o["date"] == s["date"] and _close(o, s),
    # A return is often entered under the bill it belongs to, not the credit note's own number.
    lambda o, s: _minus(o) and o["gstin"] == s["gstin"] and _close(o, s, 1),
)


def _what_differs(o, s):
    out = [label for label, same in (
        ("GSTIN", o["gstin"] == s["gstin"]), ("invoice number", _key(o)[1] == _key(s)[1]),
        ("date", o["date"] == s["date"]), ("amounts", _close(o, s))) if not same]
    text = " and ".join([", ".join(out[:-1]), out[-1]] if len(out) > 1 else out)
    return text[0].upper() + text[1:] + (" differ" if len(out) > 1 or out == ["amounts"] else " differs")


def compare(official, own):
    """Put every transaction of both lists in exactly one group."""
    official, own = _together(official), _together(own)
    groups = {g: [] for g in GROUPS}

    def add(group, o, s, reason=""):
        clean = lambda t: t and {k: v for k, v in t.items() if k not in ("kind", "reverse")}
        groups[group].append({
            "kind": o["kind"] if o else "credit" if _minus(s) else "invoice",
            "reverse": bool(o and o["reverse"]), "reason": reason,
            "official": clean(o), "own": clean(s), "diff": _diff(o, s) if o and s else None})

    waiting = {(_key(s), _minus(s)): s for s in own}
    left = []
    # An amended invoice replaces the first one, so it is paired first.
    for o in sorted(official, key=lambda o: not o["kind"].startswith("amended")):
        s = waiting.pop((_key(o), _minus(o)), None)
        if s is None:
            left.append(o)
        elif _close(o, s):
            add("matched", o, s)
        else:
            n = len(s["vouchers"])
            add("differ", o, s, f"{n} vouchers added together: entered twice?" if n > 1 else "")

    for probable in PROBABLE:
        still = []
        for o in left:
            found = [k for k, s in waiting.items() if k[1] == _minus(o) and probable(o, s)]
            if found:
                s = waiting.pop(max(found, key=lambda k: (_close(o, waiting[k]), _similar(o, waiting[k]),
                                                          -abs(_diff(o, waiting[k])["taxable"]))))
                add("check", o, s, _what_differs(o, s))
            else:
                still.append(o)
        left = still
    for o in left:
        add("reverse" if o["reverse"] else "missing", o, None)
    for s in waiting.values():
        add("extra", None, s)
    for rows in groups.values():
        rows.sort(key=lambda r: ((r["official"] or r["own"])["name"].lower(), (r["official"] or r["own"])["date"],
                                 (r["official"] or r["own"])["number"]))
    return groups, len(official), len(own)


def _period(official):
    """The month most bills belong to, YYYY-MM."""
    months = Counter(o["date"][:7] for o in official if not o["kind"].startswith("amended"))
    return max(months, key=lambda m: (months[m], m)) if months else ""


def run(official_data, own_data, with_amended=False):
    skipped = []
    a = _open(official_data, "The official GST file")
    b = _open(own_data, "Your GST Input Listing")
    official, tabs = read_official(a, skipped, with_amended)
    own, sheets_b = read_own(b, skipped)
    if not tabs or not sheets_b:
        if any(True for _ in _find(a, _own_header)) and any(True for _ in _find(b, _official_header)):
            raise ValueError("The two files look swapped. Put the file from the GST website in the first box "
                             "and your GST Input Listing in the second.")
        if not tabs:
            raise ValueError("The first file doesn't look like the official GST listing. It needs the columns GSTIN of "
                             "supplier, Invoice number, Invoice Date, Taxable Value, Integrated Tax, Central Tax and State/UT Tax.")
        raise ValueError("The second file doesn't look like your GST Input Listing. It needs the columns PartyGSTIN, "
                         "Supplier Bill No, Supplier Bill Date, Taxable Value, CGST, SGST and IGST.")
    groups, n, m = compare(official, own)
    return {"period": _period(official), "official": {"count": n, "tabs": tabs}, "own": {"count": m, "sheets": sheets_b},
            "groups": groups, "skipped": skipped}


# ----------------------------------------------------------------- history

SAVED = "id, period, official_name, own_name, amended, counts, saved_by, saved_at"


def _saved(row):
    d = dict(row)
    d["amended"] = bool(d["amended"])
    d["counts"] = json.loads(d["counts"])
    if "result" in d:
        d["result"] = json.loads(d["result"])
    return d


def save(conn, result, official_name, own_name, amended, by):
    counts = {g: len(result["groups"][g]) for g in GROUPS}
    cur = conn.execute(
        "INSERT INTO gst_comparisons (period, official_name, own_name, amended, counts, result, saved_by, saved_at) "
        "VALUES (?,?,?,?,?,?,?,?)",
        (result["period"], official_name, own_name, int(amended), json.dumps(counts),
         json.dumps(result, ensure_ascii=False, separators=(",", ":")), by,
         dt.datetime.now().replace(microsecond=0).isoformat(sep=" ")))
    conn.commit()
    return _saved(conn.execute(f"SELECT {SAVED} FROM gst_comparisons WHERE id = ?", (cur.lastrowid,)).fetchone())


def history(conn):
    return [_saved(r) for r in conn.execute(f"SELECT {SAVED} FROM gst_comparisons ORDER BY id DESC").fetchall()]


def load(conn, cid):
    row = conn.execute(f"SELECT {SAVED}, result FROM gst_comparisons WHERE id = ?", (cid,)).fetchone()
    return _saved(row) if row else None


def remove(conn, cid):
    found = conn.execute("SELECT id FROM gst_comparisons WHERE id = ?", (cid,)).fetchone()
    conn.execute("DELETE FROM gst_comparisons WHERE id = ?", (cid,))
    conn.commit()
    return found is not None


# ------------------------------------------------------------------- Excel

TITLES = {"differ": "Amounts differ", "missing": "Not in our listing", "check": "Check details",
          "extra": "Not on GST website", "reverse": "Reverse charge", "matched": "Matched"}
ABOUT = {"differ": "Same bill in both, but an amount is off by more than Rs 3",
         "missing": "On the GST website, not in our listing",
         "check": "Probably the same bill, but the GSTIN, number or date differs",
         "extra": "In our listing, not on the GST website",
         "reverse": "Reverse charge bills on the GST website, not in our listing",
         "matched": "Same bill, every amount within Rs 3"}


def search(rows, q):
    """The rows containing every word of q: the same search as on the screen."""
    words = q.lower().split()

    def text(r):
        return " ".join(str(v) for t in (r["official"], r["own"]) if t for v in
                        (t["name"], t["gstin"], t["number"], *t.get("vouchers", ()), *t.get("branches", ()))).lower()
    return [r for r in rows if all(w in text(r) for w in words)]


def workbook(result, shop="", group=None, q=""):
    """All groups with a summary, or only one group (and only the rows matching q)."""
    wb = openpyxl.Workbook()
    bold = Font(bold=True)

    def put(ws, values):
        ws.append(values)
        for cell in ws[ws.max_row]:
            if cell.data_type == "f":
                cell.data_type = "s"   # text from the files is never run as a formula

    ws = wb.active
    ws.title = "Summary"
    put(ws, [shop])
    put(ws, ["GST comparison: official listing and our input listing"])
    put(ws, [])
    put(ws, ["Group", "Transactions", "Meaning"])
    for g in GROUPS:
        put(ws, [TITLES[g], len(result["groups"][g]), ABOUT[g]])
    put(ws, [])
    for t in result["official"]["tabs"]:
        put(ws, [f"GST website tab {t['name']}", t["count"], "" if t["used"] else "Not included in this comparison"])
    put(ws, ["Official transactions", result["official"]["count"]])
    put(ws, ["Our transactions", result["own"]["count"]])
    put(ws, ["Rows that could not be read", len(result["skipped"])])
    for r in (1, 2, 4):
        for cell in ws[r]:
            cell.font = bold
    for col, w in zip("ABC", (30, 14, 64)):
        ws.column_dimensions[col].width = w

    names = ("Taxable Value", "IGST", "CGST", "SGST")
    head = (["SNo", "Supplier", "Type", "What to check", "GST website: GSTIN", "Invoice No", "Date"] + [f"GST {n}" for n in names]
            + ["Ours: GSTIN", "Bill No", "Date", "Voucher No", "Branch"] + [f"Our {n}" for n in names]
            + [f"Difference {n}" for n in names])
    day = lambda t: dt.date.fromisoformat(t["date"]) if t else None
    for g in [group] if group else GROUPS:
        ws = wb.create_sheet(TITLES[g])
        put(ws, head)
        for n, r in enumerate(search(result["groups"][g], q), 1):
            o, s, d = r["official"], r["own"], r["diff"]
            put(ws, [n, (o or s)["name"], KINDS[r["kind"]] + (", reverse charge" if r["reverse"] else ""), r["reason"]]
                + ([o["gstin"], o["number"], day(o)] + [o[a] for a in AMOUNTS] if o else [None] * 7)
                + ([s["gstin"], s["number"], day(s), ", ".join(s["vouchers"]), ", ".join(s["branches"])]
                   + [s[a] for a in AMOUNTS] if s else [None] * 9)
                + ([d[a] for a in AMOUNTS] if d else [None] * 4))
        for cell in ws[1]:
            cell.font = bold
            cell.alignment = Alignment(wrap_text=True, vertical="top")
        for i, w in enumerate((6, 38, 18, 24, 19, 20, 12, 13, 12, 12, 12, 19, 20, 12, 18, 14, 13, 12, 12, 12, 13, 12, 12, 12), 1):
            ws.column_dimensions[get_column_letter(i)].width = w
        for row in ws.iter_rows(min_row=2):
            for i in (6, 13):
                row[i].number_format = "DD-MM-YYYY"
            for i in (*range(7, 11), *range(16, 24)):
                row[i].number_format = "#,##0.00"
        ws.freeze_panes = "C2"
    if group:
        del wb["Summary"]
        return wb
    if result["skipped"]:
        ws = wb.create_sheet("Not read")
        put(ws, ["File", "Sheet", "Row", "Why"])
        for x in result["skipped"]:
            put(ws, ["GST website" if x["file"] == "official" else "Our listing", x["sheet"], x["row"], x["why"]])
        for col, w in zip("ABCD", (16, 18, 8, 60)):
            ws.column_dimensions[col].width = w
        for cell in ws[1]:
            cell.font = bold
    return wb
