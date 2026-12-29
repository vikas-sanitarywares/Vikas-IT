"""The file formats shown at each upload (fileFormats.json) are the ones the server reads."""
import io
import json
from pathlib import Path

import openpyxl
import pytest

from tests.test_inventory import client  # noqa: F401

SRC = Path(__file__).parent.parent / "frontend" / "src"
FORMATS = json.loads((SRC / "lib" / "fileFormats.json").read_text(encoding="utf-8"))
URLS = {"products": "master", "opening": "opening", "ledger": "ledger", "barcodes": "barcodes"}


def workbook(name, leave_out=()):
    """The file as the screen describes it, with its example row."""
    wb = openpyxl.Workbook()
    if "top" in FORMATS[name]:
        wb.active.append([FORMATS[name]["top"]["example"]])
    cols = [c for c in FORMATS[name]["columns"] if c["name"] not in leave_out]
    wb.active.append([c["name"] for c in cols])
    wb.active.append([c["example"] for c in cols])
    out = io.BytesIO()
    wb.save(out)
    return io.BytesIO(out.getvalue())


def send(c, name, leave_out=()):
    if name.startswith("gst"):
        files = {k: (workbook(f, leave_out if f == name else ()), f"{k}.xlsx") for k, f in (("official", "gstOfficial"), ("own", "gstOwn"))}
        return c.post("/api/gst/compare", data=files)
    return c.post(f"/api/import/{URLS[name]}", data={
        "file": (workbook(name, leave_out), "list.xlsx"), "brand": "Kohler", "apply": "1", "date": "2026-12-01"})


@pytest.fixture
def shop(client):  # noqa: F811
    r = send(client, "products")
    assert r.status_code == 200 and [p["code"] for p in r.json["new"]] == ["CS-1001"]
    return client


@pytest.mark.parametrize("name", FORMATS)
def test_the_described_file_is_accepted_and_required_columns_are_needed(shop, name):
    columns = FORMATS[name]["columns"]
    for c in columns:
        if c["required"]:
            assert send(shop, name, [c["name"]]).status_code == 400, c["name"]
    assert send(shop, name).status_code == 200
    if name != "ledger":   # a second ledger asks before it replaces the first
        assert send(shop, name, [c["name"] for c in columns if not c["required"]]).status_code == 200


def test_the_described_files_are_read_correctly(shop):
    assert send(shop, "ledger").json["entries"] == 1
    assert send(shop, "opening").json == {"set": 1, "unknown_codes": []}
    assert send(shop, "barcodes").json["added"] == 1
    assert [(b["barcode"], b["code"]) for b in shop.get("/api/barcodes").json] == [("8901234567890", "CS-1001")]
    p = shop.get("/api/products?q=CS-1001").json[0]
    assert (p["code"], p["description"], p["brand"], p["balance"]) == ("CS-1001", "Wall mixer", "Kohler", 24)
    assert len(send(shop, "gstOwn").json["groups"]["matched"]) == 1


def test_every_file_box_shows_its_format():
    text = {p.name: p.read_text(encoding="utf-8") for p in SRC.rglob("*.tsx")}
    assert [n for n, s in text.items() if 'type="file"' in s] == ["FilePick.tsx"]
    assert sorted(f for f in FORMATS for s in text.values() if f'format="{f}"' in s) == sorted(FORMATS)
