"""Company price lists as they come (.xlsx, .xlsb, any columns), and removing a brand."""
import io
import struct
import zipfile

import openpyxl

from tests.test_inventory import client  # noqa: F401
from tests.test_product_import import counts, products, send


def rec(kind, data=b""):
    head = bytes([kind]) if kind < 128 else bytes([kind & 0x7F | 0x80, kind >> 7])
    size, out = len(data), b""
    while True:
        out += bytes([size & 0x7F | (0x80 if size > 127 else 0)])
        size >>= 7
        if not size:
            return head + out + data


def text(s):
    return struct.pack("<I", len(s)) + s.encode("utf-16-le")


def xlsb(*sheets):
    """A small .xlsb workbook. sheets: (name, hidden, rows)."""
    shared, buf = [], io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        book, rels = b"", ""
        for n, (name, hidden, rows) in enumerate(sheets, 1):
            book += rec(156, struct.pack("<II", int(hidden), n) + text(f"rId{n}") + text(name))
            rels += f'<Relationship Id="rId{n}" Type="t" Target="worksheets/sheet{n}.bin"/>'
            body = b""
            for r, row in enumerate(rows):
                body += rec(0, struct.pack("<I", r) + b"\0" * 9)
                for c, v in enumerate(row):
                    at = struct.pack("<II", c, 0)
                    if isinstance(v, str):
                        shared.append(v)
                        body += rec(7, at + struct.pack("<I", len(shared) - 1))
                    elif isinstance(v, int):
                        body += rec(2, at + struct.pack("<i", v << 2 | 2))
                    elif isinstance(v, float):
                        body += rec(5, at + struct.pack("<d", v))
            z.writestr(f"xl/worksheets/sheet{n}.bin", body)
        z.writestr("xl/workbook.bin", book)
        z.writestr("xl/_rels/workbook.bin.rels", f"<Relationships>{rels}</Relationships>")
        z.writestr("xl/sharedStrings.bin", b"".join(rec(19, b"\0" + text(s)) for s in shared))
    return buf.getvalue()


def xlsx(*sheets):
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    for name, rows in sheets:
        ws = wb.create_sheet(name)
        for r in rows:
            ws.append(r)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


CERA = [[], ["Material Code", "MRP", "Material Desc", "MAT_GRP_NAME"],
        ["S1013202SN", 1870, "CONA EWC SNOW WHITE", "SANITARYWARE"],
        ["F1018211CH", 99.5, "BROOKLYN ANGLE COCK", "FAUCETS"],
        [2010105, 10, "NUMBER CODE", "FAUCETS"]]
JAQUAR = [["ItemCode", "ItemNumber", "FullDescription", "ItemName", "BRAND", "ColorCode", "ColorDescription", "MRP", "HSN"],
          ["SHA-BCH-566S", "566S", "HAND SHOWER WALL OUTLET", "WALL OUTLET", "JAQUAR FAUCET", "BCH", "BLACK CHROME", 10, "8481"],
          ["ALA-GBP-509727L130", "509727L130", "CLICK CLACK WASTE", "WASTE", "ARTIZE FAUCET", "GBP", "GOLD", 10, "8481"],
          ["ESS-CHR-1", "1", "ESSCO TAP", "TAP", "ESSCO FAUCET", "CHR", "CHROME", 10, "8481"]]


def test_binary_price_list(client):
    f = xlsb(("Old", True, [["Code", "Description"], ["X", "Hidden"]]), ("Price List 63", False, CERA))
    r = send(client, f, apply=True, name="Price 63.xlsb")
    assert counts(r)["new"] == 3
    assert r.json["read"] == {"sheet": "Price List 63", "more_sheets": [], "code": "Material Code",
                         "description": "Material Desc", "brand": ""}
    assert products(client) == {"S1013202SN": ("CONA EWC SNOW WHITE", "Cera"), "F1018211CH": ("BROOKLYN ANGLE COCK", "Cera"),
                                "2010105": ("NUMBER CODE", "Cera")}


def test_one_file_with_several_brands(client):
    f = xlsx(("Notes", [["Prices from December"]]), ("Sheet1", JAQUAR))
    r = send(client, f, "Jaquar", name="p.xlsx").json
    assert [x["code"] for x in r["new"]] == ["SHA-BCH-566S"] and r["problems"] == []
    assert r["others"] == [{"brand": "Artize", "count": 1}, {"brand": "ESSCO FAUCET", "count": 1}]
    assert (r["read"]["sheet"], r["read"]["description"], r["read"]["more_sheets"]) == ("Sheet1", "FullDescription", ["Notes"])
    for brand in ("Jaquar", "Artize", "Essco"):
        assert counts(send(client, f, brand, apply=True, name="p.xlsx"))["new"] == 1
    assert {k: v[1] for k, v in products(client).items()} == {
        "SHA-BCH-566S": "Jaquar", "ALA-GBP-509727L130": "Artize", "ESS-CHR-1": "Essco"}
    r = send(client, f, "Cera", name="p.xlsx")
    assert r.status_code == 400 and "not Cera" in r.json["error"]


def test_columns_with_other_names(client):
    f = xlsx(("A", [["HSN Code", "Colour Code", "Cat. Code No", "Group Name", "Item Particulars (English)"],
                    ["8481", "CH", "T-1", "Taps", "Pillar tap"]]))
    assert [(x["code"], x["description"]) for x in send(client, f, name="p.xlsx").json["new"]] == [("T-1", "Pillar tap")]
    r = send(client, xlsx(("A", [["Rate", "Colour"], [5, "Red"]])), name="p.xlsx")
    assert r.status_code == 400 and "Rate, Colour" in r.json["error"]


def test_other_imports_read_binary_files_too(client):
    send(client, xlsb(("P", False, CERA)), apply=True, name="p.xlsb")
    up = lambda path, rows, **f: client.post(path, content_type="multipart/form-data",   # noqa: E731
                                             data={"file": (io.BytesIO(xlsb(("S", False, rows))), "f.xlsb"), **f})
    r = up("/api/import/opening", [["Code", "Qty"], ["S1013202SN", 4], ["ZZ", 1]], date="2026-12-01")
    assert r.json == {"set": 1, "unknown_codes": ["ZZ"]}
    r = up("/api/import/barcodes", [["Barcode", "Product code"], ["890123", "F1018211CH"]], apply="1")
    assert len(r.json["new"]) == 1
    ledger = [["Product: Cona [S1013202SN]"],
              ["SNo", "Date", "Voucher No", "Branch", "Party", "SKU", "Receipts Quantity", "Issues Quantity"],
              [1, 46357, "V1", "Kakkanad", "Cera Ltd", "S1013202SN", 3, 0]]   # 46357 is 1 December 2026
    r = up("/api/import/ledger", ledger, replace="1")
    assert (r.json["entries"], r.json["balance"]) == (1, 3)
    assert client.get("/api/movements").json["rows"][0]["date"] == "2026-12-01"


def test_a_brand_without_products_can_be_removed(client):
    client.post("/api/brands", json={"name": "Essco/Bath"})
    client.post("/api/brands", json={"name": "Hindware"})
    client.post("/api/products", json={"code": "H1", "description": "Tap", "brand": "Hindware"})
    rows = {b["name"]: b for b in client.get("/api/brand-list").json}
    assert rows["Hindware"] == {"name": "Hindware", "products": 1}
    assert client.delete("/api/brands/essco%2Fbath").json == {"removed": "Essco/Bath"}
    for name, why in (("Hindware", "has 1 products"), ("Nobody", "not in the brand list")):
        r = client.delete(f"/api/brands/{name}")
        assert r.status_code == 400 and why in r.json["error"]
    pid = client.get("/api/products?q=H1").json[0]["id"]
    client.post("/api/products/delete", json={"ids": [pid]})
    assert client.delete("/api/brands/Hindware").status_code == 200
    assert client.get("/api/brands").json == ["Kohler", "Cera", "Jaquar", "Artize"]


def test_the_main_brands_can_be_removed_too(client):
    listed = lambda: client.get("/api/brands").json   # noqa: E731
    client.post("/api/products", json={"code": "C1", "description": "Tap", "brand": "Cera"})
    r = client.delete("/api/brands/Cera")
    assert r.status_code == 400 and "has 1 products" in r.json["error"]
    for name in ("Kohler", "jaquar", "Artize"):
        assert client.delete(f"/api/brands/{name}").status_code == 200
    assert listed() == ["Cera"]
    assert client.delete("/api/brands/Kohler").status_code == 400      # gone already
    # Added again, in any spelling: back under its own name
    assert client.post("/api/brands", json={"name": "KOHLER"}).json["name"] == "Kohler"
    assert listed() == ["Kohler", "Cera"]
    # A removed brand that gets products is listed again
    client.post("/api/products", json={"code": "J1", "description": "Tap", "brand": "JAQUAR"})
    assert listed() == ["Kohler", "Cera", "Jaquar"]
