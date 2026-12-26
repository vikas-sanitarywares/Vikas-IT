"""Product lists by brand: the Stock Master Excel and the brands' CSV export."""
import io

import pytest

from inventory import db
from tests.test_inventory import client, master, move, pid, xlsx  # noqa: F401

HEAD = "Id,Code number,Make,Quantity,Description,Mrp,Rate,Image,Created at,Updated at,Nrp,Video url\n"


def line(code, desc, make="Cera"):
    return f'1,{code},{make},,"{desc}",3950.0,,https://example.com/a.jpg,2026-12-15,2026-12-15,,""\n'


def send(c, data, brand="Cera", apply=False, name="list.csv"):
    if isinstance(data, str):
        data = data.encode("utf-8-sig")
    f = data if hasattr(data, "read") else io.BytesIO(data)
    form = {"file": (f, name)}
    if brand is not None:
        form["brand"] = brand
    if apply:
        form["apply"] = "1"
    return c.post("/api/import/master", data=form)


def products(c):
    return {p["code"]: (p["description"], p["brand"]) for p in c.get("/api/products?limit=50000").json}


def counts(r):
    assert r.status_code == 200, r.json
    return {k: len(v) for k, v in r.json.items() if isinstance(v, list) and v}


def test_csv_is_checked_then_saved_under_its_brand(client):
    master(client)
    a = pid(client, "882IN-NA")
    move(client, "IN", "2026-12-20", [{"product_id": a, "qty": 5}])
    before = products(client)
    text = (HEAD + line("7090151SS", 'FLOOR DRAIN 18"" STEEL') + line("F1015104", "VICTOR  PILLAR COCK\n")
            + line(" S4020101SN", "Casey Urinal") + line("S4020101SN", "Casey Urinal again", "CERA") + line("", "No code"))
    r = send(client, text)
    assert counts(r) == {"new": 3, "repeated": 1, "problems": 1} and not r.json["applied"]
    assert products(client) == before                              # checking saves nothing
    r = send(client, text, "cera", apply=True)
    assert r.json["applied"] and r.json["brand"] == "Cera"
    after = products(client)
    assert {k: v for k, v in after.items() if k not in before} == {
        "7090151SS": ('FLOOR DRAIN 18" STEEL', "Cera"), "F1015104": ("VICTOR PILLAR COCK", "Cera"),
        "S4020101SN": ("Casey Urinal", "Cera")}
    assert {k: after[k] for k in before} == before
    assert client.get(f"/api/products/{a}").json["balance"] == 5
    assert counts(send(client, text)) == {"same": 3, "repeated": 1, "problems": 1}


def test_brand_is_needed_and_must_match_the_file(client):
    text = HEAD + line("A1", "Tap", "Jaquar")
    assert send(client, text, None).status_code == 400
    assert send(client, text, " ").status_code == 400
    r = send(client, text, "Cera", apply=True)
    assert r.status_code == 400 and "for Jaquar, not Cera" in r.json["error"]
    mixed = text + line("C1", "Basin")
    assert counts(send(client, mixed, "Cera", apply=True)) == {"new": 1, "problems": 1}
    assert products(client) == {"C1": ("Basin", "Cera")}
    # No brand column at all: the chosen brand is used, also a new one.
    assert send(client, "Code,Description\nP1,Pipe\n", "  Parry ware ", apply=True).status_code == 200
    assert products(client)["P1"] == ("Pipe", "Parry ware")
    assert client.get("/api/brands").json == ["Kohler", "Cera", "Jaquar", "Artize", "Parry ware"]


def test_both_formats_as_excel_or_csv(client):
    f = xlsx([["Id", "Code number", "Make", "Description"], [1, 2522103, "Cera", "Seat"], [2, "F10", "Cera", "Tap"]])
    assert counts(send(client, f, apply=True, name="c.xlsx")) == {"new": 2}
    k = "Vikas\nSNo,Short,Description,Brand\n1,K-1,Valve,Kohler\nDate : 16-12-2026,,,\n"
    assert counts(send(client, k, "Kohler", apply=True)) == {"new": 1}
    win = "Code number;Make;Description\nW1;Cera;18\u201d Basin\n".encode("cp1252")
    assert counts(send(client, win, apply=True)) == {"new": 1}
    got = products(client)
    assert got["2522103"] == ("Seat", "Cera") and got["K-1"] == ("Valve", "Kohler") and got["W1"][0] == "18\u201d Basin"


def test_other_brands_and_barcodes_are_never_changed(client):
    master(client)
    a = pid(client, "882IN-NA")
    assert client.post("/api/barcodes", json={"barcode": "BOX9", "product_id": a}).status_code in (200, 201)
    before = products(client)
    text = HEAD + line("882in-na", "Cera name") + line("box9", "Something") + line("1.23E+10", "Broken")
    r = send(client, text, apply=True)
    assert counts(r) == {"clashes": 2, "problems": 1}
    assert "Kohler" in r.json["clashes"][0]["why"] and "882IN-NA" in r.json["clashes"][1]["why"]
    assert products(client) == before


def test_name_changes_are_shown_first(client):
    send(client, HEAD + line("A1", "Old name") + line("A2", "Kept"), apply=True)
    text = HEAD + line("A1", "New name") + line("A2", "")
    r = send(client, text)
    assert counts(r) == {"renamed": 1, "same": 1}
    assert (r.json["renamed"][0]["was"], r.json["renamed"][0]["description"]) == ("Old name", "New name")
    assert products(client)["A1"][0] == "Old name"
    send(client, text, apply=True)
    assert products(client) == {"A1": ("New name", "Cera"), "A2": ("Kept", "Cera")}


def test_a_new_brand_is_kept_in_the_list(client):
    r = client.post("/api/brands", json={"name": "  Hind  ware "})
    assert r.status_code == 201 and r.json["name"] == "Hind ware"
    listed = ["Kohler", "Cera", "Jaquar", "Artize", "Hind ware"]
    assert r.json["brands"] == listed == client.get("/api/brands").json
    for again, name in (("HIND WARE", "Hind ware"), ("cera", "Cera")):     # never twice
        assert client.post("/api/brands", json={"name": again}).json == {"name": name, "brands": listed}
    for bad in ("", "  ", "x" * 41):
        assert client.post("/api/brands", json={"name": bad}).status_code == 400
    send(client, "Code,Description\nH1,Basin\n", "hind ware", apply=True)
    assert products(client)["H1"] == ("Basin", "Hind ware")
    assert client.get("/api/brands").json == listed


def test_products_use_the_brand_list(client):
    from tests.test_auth import STAFF_PW, login
    admin = client
    assert admin.post("/api/products", json={"code": "C9", "description": "Basin", "brand": "CERA"}).json["brand"] == "Cera"
    p = pid(admin, "C9")
    assert admin.patch(f"/api/products/{p}", json={"brand": "jaquar"}).json["brand"] == "Jaquar"
    assert admin.patch(f"/api/products/{p}", json={"brand": ""}).json["brand"] == "Jaquar"      # blank keeps it
    admin.post("/api/brands", json={"name": "Hindware"})
    for name, role in (("ravi", "staff"), ("view", "viewer")):
        assert admin.post("/api/users", json={"username": name, "name": name, "password": STAFF_PW,
                                              "role": role, "branch": "Kakkanad"}).status_code == 201
    staff, _ = login(admin.application, "ravi", STAFF_PW)
    assert "Hindware" in staff.get("/api/brands").json
    new = {"code": "H9", "description": "Tap", "brand": "Unknown"}
    r = staff.post("/api/products", json=new)
    assert r.status_code == 400 and "Ask an admin" in r.json["error"]
    assert staff.patch(f"/api/products/{p}", json={"brand": "Unknown"}).status_code == 400
    assert staff.post("/api/products", json=new | {"brand": "hindware"}).json["brand"] == "Hindware"
    viewer, _ = login(admin.application, "view", STAFF_PW)
    assert viewer.get("/api/brands").status_code == 200
    assert viewer.post("/api/brands", json={"name": "X"}).status_code == 403


@pytest.mark.parametrize("data", [b"PK not really excel", b"\xd0\xcf\x11\xe0\0\0", b"a,b\n1,2\n", b""])
def test_unreadable_files_are_refused(client, data):
    assert send(client, data).status_code == 400


def test_all_brands_together_are_all_listed(client):
    n = 6500
    c = db.connect(client.application.config["DB_PATH"])
    with db.tx(c):
        db.upsert_products(c, [(f"X{i}", "Tap", "Jaquar") for i in range(n)])
    c.close()
    assert len(products(client)) == n


def test_whole_brand_is_deleted_but_products_in_use_stay(client):
    master(client)
    kohler = {k for k, v in products(client).items()}
    assert send(client, HEAD + "".join(line(f"C{i:05}", f"Tap {i}") for i in range(2000)), apply=True).status_code == 200
    ids = {p["code"]: p["id"] for p in client.get("/api/products?limit=50000").json if p["brand"] == "Cera"}
    move(client, "IN", "2026-12-20", [{"product_id": ids["C00007"], "qty": 5}])
    for i in (3, 1999):
        assert client.post("/api/barcodes", json={"barcode": f"BOX{i}", "product_id": ids[f"C{i:05}"]}).status_code == 200
    r = client.post("/api/products/delete", json={"ids": list(ids.values()) + [999999]})
    assert len(r.json["deleted"]) == 1999 and r.json["skipped"] == ["C00007"]
    assert set(products(client)) == kohler | {"C00007"}
    assert client.get(f"/api/products/{ids['C00007']}").json["balance"] == 5
    assert client.get("/api/barcodes").json == []
