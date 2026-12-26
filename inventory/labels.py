"""QR labels: the product code inside a longer text.

A Jaquar label reads
    Item Id: 397986821,Code: SHA-BCH-566S,Desc: ...,Name: JCPL-UN-1,Vendor Code: ,Month: Oct,Year: 2026,Qty: 1
Scanners type this very fast and can lose letters on the way ("A-BCH-566S") or the
Shift key ("code; sha-bch-566s"). Letters are lost, never added, so a damaged code
is the real one with some letters missing."""
import re

from . import db

# A complete label: every field name is there and in order.
WHOLE = re.compile(r"^\s*item id[:;]\s*\d+,\s*code[:;][^,]+,\s*desc[:;].*,\s*name[:;].*,\s*vendor code[:;].*,"
                   r"\s*month[:;].*,\s*year[:;]\s*\d{4},\s*qty[:;]\s*\d+\s*,?\s*$", re.IGNORECASE)
CODE = re.compile(r"(\w*)\s*\bcode\s*[:;]\s*([^,;|\s][^,;|]*)", re.IGNORECASE)
PLANT = "JCPL-UN-1"      # the Name field, on every label; not a product
MAX_TEXT = 4000
SUGGESTIONS = 6


def is_label(text):
    """A text with several parts, not a barcode or a product name."""
    return len(text) >= 20 and ("://" in text or len(re.findall(r"[,;:|=\t\n]", text)) >= 2)


def reads(text):
    """The label may have been typed several times in a row."""
    return [r for r in re.split(r"\n|(?=\bitem\b)", text[-MAX_TEXT:], flags=re.IGNORECASE) if r.strip()]


def inside(part, whole):
    """Are the letters of `part` in `whole`, in the same order?"""
    rest = iter(whole)
    return all(ch in rest for ch in part)


def code_field(read):
    """What follows "Code:" (never "Vendor Code:", also when that is damaged)."""
    for before, value in CODE.findall(read):
        value = value.strip()
        vendor = before and inside(before.lower(), "vendor")
        if not vendor and len(value) >= 4 and re.search(r"\d", value) and not re.fullmatch(r"20\d\d", value):
            return value
    return None


def read_label(conn, text):
    """(product, code, suggestions). `product` only when its code was read whole.
    `code` is given only for a complete label whose code no product has."""
    rows = [(r["id"], r["code"].upper(), (r["description"] or "").upper())
            for r in conn.execute("SELECT id, code, description FROM products").fetchall()]
    found, unknown = {}, None
    for read in reads(text):
        code = code_field(read)
        if not code:
            continue
        row = db.resolve_scan(conn, code)[0]
        if row is None:
            if WHOLE.match(read):
                unknown = code
            continue
        up = code.upper()
        # In a damaged label "ABC-12" may be what is left of "ABC-12B".
        longer = [] if WHOLE.match(read) else [
            i for i, c, _ in rows if i != row["id"] and 0 < len(c) - len(up) <= 3 and inside(up, c)]
        found[row["id"]] = found.get(row["id"], False) or not longer
    if len(found) == 1 and all(found.values()):
        return db.get_product(conn, next(iter(found))), None, []
    return None, unknown, suggest(conn, text, rows, found, by_name=not unknown)


def suggest(conn, text, rows, found, by_name=True):
    """The products that fit what was read, best first: by code, else by their name."""
    text = text.upper()
    parts = {p.strip(" .") for p in re.split(r"[,;:|=\s/?&]+", text)}
    whole = {p for p in parts if len(p) >= 5 and re.search(r"\d", p)}
    pieces = [p for p in parts if len(p) >= 4 and re.search(r"\d", p) and re.search(r"[A-Z-]", p) and not inside(p, PLANT)]
    words = {w for w in re.findall(r"[A-Z]{4,}", text)} - {"ITEM", "CODE", "DESC", "NAME", "VENDOR", "MONTH", "YEAR", "WITH"}
    codes, names = [], []
    for i, code, desc in rows:
        same = len(words & set(re.findall(r"[A-Z]{4,}", desc)))
        if i in found or code in whole:
            codes.append((2, same, code, i))
            continue
        # A piece found in one stretch counts a little more than scattered letters.
        fit = max((len(p) / len(code) + (0.1 if p in code else 0) for p in pieces
                   if len(p) * 2 >= len(code) and inside(p, code)), default=0)
        if fit:
            codes.append((fit, same, code, i))
        elif by_name and same >= 2:
            names.append((same, 0, code, i))
    best = sorted(codes or names, key=lambda s: (-s[0], -s[1], s[2]))[:SUGGESTIONS]
    return [db.get_product(conn, i) for *_, i in best]
