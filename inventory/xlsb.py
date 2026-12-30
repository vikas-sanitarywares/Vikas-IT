"""Read the cell values of an Excel Binary Workbook (.xlsb).

openpyxl can't open this format. Only values are read: no formulas, styles or
pictures. The file is a zip of parts made of records: a type, a length, data."""
import re
import struct
import zipfile

import defusedxml.ElementTree as ET

ROW, CELLS = 0, range(1, 12)
ROWS, COLUMNS = 1_048_576, 16_384   # the most Excel has
MAX_CELLS = 10_000_000
TOO_LARGE = "This Excel file is too large. Delete the rows, columns and sheets that aren't needed and try again."
SHARED, SHEET = 19, 156


def _records(data):
    pos, end = 0, len(data)
    while pos < end:
        kind = data[pos]
        pos += 1
        if kind & 0x80:
            kind = (kind & 0x7F) | (data[pos] & 0x7F) << 7
            pos += 1
        size = shift = 0
        while True:
            b = data[pos]
            pos += 1
            size |= (b & 0x7F) << shift
            shift += 7
            if not b & 0x80:
                break
        yield kind, data[pos:pos + size]
        pos += size


def _text(d, at):
    """A string: its length in characters, then UTF-16. Returns (text, where it ends)."""
    n, = struct.unpack_from("<I", d, at)
    if n == 0xFFFFFFFF:
        return "", at + 4
    end = at + 4 + n * 2
    return d[at + 4:end].decode("utf-16-le", "replace"), end


def _packed(raw):
    """A number in Excel's 4-byte form."""
    n, = struct.unpack("<i", raw)
    if n & 2:
        value = n >> 2
    else:
        value, = struct.unpack("<d", b"\0\0\0\0" + struct.pack("<I", n & 0xFFFFFFFC))
    value = value / 100 if n & 1 else value
    return int(value) if value == int(value) else value


def _value(kind, d, shared):
    if kind == 2:
        return _packed(d[8:12])
    if kind in (4, 10):
        return bool(d[8])
    if kind in (5, 9):
        v, = struct.unpack_from("<d", d, 8)
        return int(v) if v == v and abs(v) < 1e15 and v == int(v) else v
    if kind in (6, 8):
        return _text(d, 8)[0]
    if kind == 7:
        return shared[struct.unpack_from("<I", d, 8)[0]]
    return None   # empty, or an error such as #N/A


def _rows(data, shared):
    """Every row up to the last used one, so a row's place in the list is its number in Excel."""
    rows, cur = [], None
    for kind, d in _records(data):
        if kind == ROW:
            r, = struct.unpack_from("<I", d, 0)
            if r >= ROWS:
                raise ValueError(TOO_LARGE)
            while len(rows) <= r:
                rows.append([])
            cur = rows[r]
        elif kind in CELLS and cur is not None:
            v = _value(kind, d, shared)
            if v is not None:
                c, = struct.unpack_from("<I", d, 0)
                if c >= COLUMNS:
                    raise ValueError(TOO_LARGE)
                cur.extend([None] * (c + 1 - len(cur)))
                cur[c] = v
    width = max(map(len, rows), default=0)
    if width * len(rows) > MAX_CELLS:
        raise ValueError(TOO_LARGE)
    return [tuple(r) + (None,) * (width - len(r)) for r in rows]


def sheets(fileobj):
    """[(sheet name, hidden, rows)] in the workbook's order."""
    with zipfile.ZipFile(fileobj) as z:
        names = set(z.namelist())
        shared = []
        if "xl/sharedStrings.bin" in names:
            shared = [_text(d, 1)[0] for kind, d in _records(z.read("xl/sharedStrings.bin")) if kind == SHARED]
        links = {e.get("Id"): e.get("Target") for e in ET.fromstring(z.read("xl/_rels/workbook.bin.rels"))}
        out = []
        for kind, d in _records(z.read("xl/workbook.bin")):
            if kind != SHEET:
                continue
            state, = struct.unpack_from("<I", d, 0)
            rel, at = _text(d, 8)
            name, _ = _text(d, at)
            path = re.sub(r"^/?(xl/)?", "xl/", links.get(rel, ""))
            if "worksheets/" in path and path in names:
                out.append((name, state != 0, _rows(z.read(path), shared)))
        return out
