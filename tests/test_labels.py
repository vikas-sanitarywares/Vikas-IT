"""QR labels, with what the shop's scanner really typed (specs/010)."""
import pytest

from tests.test_inventory import client, master  # noqa: F401
from tests.test_product_import import HEAD, line, send

GOOD = ("Item Id: 397986821,Code: SHA-BCH-566S,Desc: WALL OUTLET WITH SHOWER HOOK IN SQUARE S,"
        "Name: JCPL-UN-1,Vendor Code: ,Month: Oct,Year: 2026,Qty: 1,")
# Letters lost elsewhere, but the code is whole.
AROUND = ("Item Id: 397986821,Code: SHA-BCH-566S,Desc: WALL OUTLET WITH SHOWERN-OOendorN ode: ,onthS,"
          "Octe: ar:PL6UN-1,Vendor Code: ,Month: Oct,Year: 2026,Qty: 1")
DAMAGED = [
    "Item 6821,A-BCH-566S,L e: JCPL-UN-1, Code: ,Month: Oct,Year: 2026,qty; 1,",
    "Item 86821,A-BCH-566S,TLET PL-UN-1,Vendor Code: , 1,",
    "Item Id:,BCH-566S,c: ET OWER K IN SQUARE S,Name: jcpl-un-1,vendor code; ,month; oct,year 2026,qty; 1,",
    "Item 86821,A-BCH-566S,ET WITH endor code; ,month; oct,year; 2026,qt 1,",
    "Item Id:6821,HA-BCH-566S,Desc: WALL OUTLET QUARE S,th: oct,year; 2026,qty; 1,",
    "Item Id: 6821,Code: CH-566S,ITH SHOWER HOOK RE : Oct,year; 2026,qty; 1,",
    "Item 986821,HA-BCH-566S,Desc: WALL ET WITH SHOWER HOOK IN SQUARE S,Name: jcpl-un-1,vendor code; ,month; oct,yea",
    "Item 986821,A-BCH-566S,Desc:   1,",
]
TWINS = "Item id; 397986821,code a-bch-566,dsc; ALL OUTLET WITH SHOWER  SQUARE S,Name: jcpl-un-1,vendor code; ,month; oct,year; 2026,qty; 1,"
TOO_LITTLE = "Item Id:6821,,WER E CPL-UN-1,nth:Oct,:y: 1,"


@pytest.fixture
def shop(client):
    master(client)
    text = HEAD + "".join(line(c, d, "Jaquar") for c, d in [
        ("SHA-BCH-566S", "Shower Hook"), ("SHA-BCH-566R", "Wall Outlet with Shower Hook in Round Shape"),
        ("ALD-CHR-079N", "Health Faucet"), ("ALD-CHR-079", "Angle Valve"), ("KUP-CHR-35011BPM", "Basin Mixer")])
    assert send(client, text, "Jaquar", apply=True).status_code == 200
    return client


def look(c, text):
    r = c.get("/api/lookup", query_string={"code": text})
    return r.json["code"] if r.status_code == 200 else [p["code"] for p in r.json.get("suggestions", [])]


@pytest.mark.parametrize("text", [GOOD, AROUND, GOOD.lower().replace(":", ";"), GOOD * 3, f"{DAMAGED[0]}\n{GOOD}"])
def test_whole_code_is_the_product(shop, text):
    assert look(shop, text) == "SHA-BCH-566S"


@pytest.mark.parametrize("text", DAMAGED)
def test_damaged_code_is_only_suggested(shop, text):
    assert look(shop, text)[0] == "SHA-BCH-566S" and isinstance(look(shop, text), list)


def test_twins_and_too_little(shop):
    assert look(shop, TWINS) == ["SHA-BCH-566R", "SHA-BCH-566S"]
    assert look(shop, TOO_LITTLE) == []
    assert look(shop, "\n".join([TWINS, TOO_LITTLE, *DAMAGED]))[0] == "SHA-BCH-566S"   # reads used together


def test_code_that_may_have_lost_its_end_is_not_added(shop):
    whole = GOOD.replace("SHA-BCH-566S", "ALD-CHR-079")
    assert look(shop, whole) == "ALD-CHR-079"
    assert set(look(shop, whole.replace("Desc: WALL", "Dsc WL"))) == {"ALD-CHR-079", "ALD-CHR-079N"}


def test_unknown_code_is_returned_without_the_rest(shop):
    r = shop.get("/api/lookup", query_string={"code": GOOD.replace("SHA-BCH-566S", "XYZ-QQQ-98765")})
    assert r.status_code == 404 and r.json["label_code"] == "XYZ-QQQ-98765" and r.json["suggestions"] == []


def test_vendor_code_and_other_layouts(shop):
    assert look(shop, "Item Id: 1,Vendor Code: ALD-CHR-079,Month: Oct,Year: 2026")[0] == "ALD-CHR-079"
    assert look(shop, "https://example.com/p?item=KUP-CHR-35011BPM&x=1") == ["KUP-CHR-35011BPM"]


def test_barcodes_are_as_before(shop):
    r = shop.get("/api/lookup", query_string={"code": "2P882IN-NA-AA"})
    assert r.json["code"] == "882IN-NA" and r.json["scan_units"] == 2
    assert "label" not in shop.get("/api/lookup", query_string={"code": "8901234567890"}).json
    # A whole QR text linked in Barcode mapping still wins.
    p = shop.get("/api/lookup", query_string={"code": "882IN-NA"}).json["id"]
    text = "maker=1;batch=22;serial=333"
    assert shop.post("/api/barcodes", json={"barcode": text, "product_id": p}).status_code == 200
    assert look(shop, text) == "882IN-NA"
