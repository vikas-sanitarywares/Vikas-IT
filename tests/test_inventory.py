import datetime as dt
import io

import openpyxl
import pytest

from inventory import db
from inventory.app import create_app


def fill_required(type_, kw):
    """Every stock in / out needs its details; tests that don't care get sample ones."""
    for key, _label in db.REQUIRED.get(type_, {}).get(kw.get("reason"), []):
        kw.setdefault(key, {"party": "Test party", "voucher_no": "V-1", "remarks": "test"}[key])


ADMIN_PW = "admin-test-pass"


@pytest.fixture
def client(tmp_path):
    app = create_app(str(tmp_path / "t.db"))
    c = app.test_client()
    r = c.post("/api/auth/setup", json={"username": "admin", "name": "Admin", "password": ADMIN_PW})
    assert r.status_code == 201, r.json
    c.environ_base["HTTP_X_BRANCH"] = "Kakkanad"  # the admin works in one branch
    return c


def xlsx(rows):
    wb = openpyxl.Workbook()
    for r in rows:
        wb.active.append(r)
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf


def master(client):
    f = xlsx([["Vikas Sanitary Stores"], ["Ernakulam"], ["Product brand"],
              ["SNo", "Short", "Description", "Brand"],
              [1, "882IN-NA", "Aqua Turbo 235 Manual Valve NA", "Kohler"],
              [2, "1237064", "1.0 GPM Flow Regulator", "Kohler"],
              [3, None, "No code item", "Kohler"],
              ["Date  : 16-12-2026", None, None, None]])
    r = client.post("/api/import/master", data={"file": (f, "m.xlsx"), "brand": "Kohler", "apply": "1"})
    assert r.status_code == 200, r.json
    return r.json


def pid(client, code):
    return client.get("/api/lookup?code=" + code).json["id"]


DEFAULT_REASON = {"IN": "New stock received", "OUT": "Customer purchase"}


def move(client, type_, date, items, **kw):
    kw.setdefault("reason", DEFAULT_REASON[type_])
    fill_required(type_, kw)
    return client.post("/api/movements", json={"type": type_, "date": date, "items": items, **kw})


def test_master_import(client):
    r = master(client)
    assert len(r["new"]) == 2 and [x["description"] for x in r["problems"]] == ["No code item"]
    assert len(master(client)["same"]) == 2  # importing again adds nothing
    assert client.get("/api/lookup?code=882in-na").status_code == 200  # case-insensitive scan


def test_opening_plus_in_minus_out(client):
    master(client)
    p = pid(client, "882IN-NA")
    client.post("/api/opening", json={"product_id": p, "qty": 38, "date": "2026-04-01"})
    assert move(client, "IN", "2026-06-06", [{"product_id": p, "qty": 20}], party="Kohler").status_code == 201
    assert move(client, "OUT", "2026-04-13", [{"product_id": p, "qty": 5}], party="Desco").status_code == 201
    assert client.get(f"/api/products/{p}").json["balance"] == 38 + 20 - 5


def test_cannot_sell_more_than_stock(client):
    master(client)
    p = pid(client, "882IN-NA")
    client.post("/api/opening", json={"product_id": p, "qty": 2, "date": "2026-04-01"})
    r = move(client, "OUT", "2026-05-01", [{"product_id": p, "qty": 3}])
    assert r.status_code == 409 and "Only 2 of 882IN-NA" in r.json["error"]
    # Back-dated: stock arrives in June, sale dated May must not use it.
    move(client, "IN", "2026-06-01", [{"product_id": p, "qty": 10}])
    assert move(client, "OUT", "2026-05-01", [{"product_id": p, "qty": 3}]).status_code == 409
    assert move(client, "OUT", "2026-06-02", [{"product_id": p, "qty": 3}]).status_code == 201


def test_batch_is_all_or_nothing(client):
    master(client)
    a, b = pid(client, "882IN-NA"), pid(client, "1237064")
    client.post("/api/opening", json={"product_id": a, "qty": 5, "date": "2026-04-01"})
    r = move(client, "OUT", "2026-05-01", [{"product_id": a, "qty": 1}, {"product_id": b, "qty": 1}])
    assert r.status_code == 409
    assert client.get(f"/api/products/{a}").json["balance"] == 5


def test_ledger_date_range(client):
    master(client)
    p = pid(client, "882IN-NA")
    client.post("/api/opening", json={"product_id": p, "qty": 38, "date": "2026-04-01"})
    move(client, "OUT", "2026-04-13", [{"product_id": p, "qty": 5}], party="Desco")
    move(client, "IN", "2026-06-06", [{"product_id": p, "qty": 20}], party="Kohler")
    move(client, "OUT", "2026-06-17", [{"product_id": p, "qty": 1}], party="Danny")
    move(client, "OUT", "2026-07-01", [{"product_id": p, "qty": 2}], party="LA")

    led = client.get(f"/api/ledger?product_id={p}&from=2026-06-01&to=2026-06-30").json
    assert led["balance_bf"] == 33
    assert [(r["party"], r["balance"]) for r in led["rows"]] == [("Kohler", 53), ("Danny", 52)]
    assert led["total_receipts"] == 20 and led["total_issues"] == 1 and led["closing"] == 52

    outs = client.get(f"/api/ledger?product_id={p}&from=2026-04-01&to=2026-12-31&type=OUT").json
    assert [r["party"] for r in outs["rows"]] == ["Desco", "Danny", "LA"]
    assert outs["closing"] == 50

    x = client.get(f"/api/ledger.xlsx?product_id={p}&from=2026-06-01&to=2026-06-30")
    ws = openpyxl.load_workbook(io.BytesIO(x.data)).active
    assert ws["F6"].value == "Balance b/f" and ws["I6"].value == 33


def test_unknown_barcode_link_and_delete(client):
    master(client)
    p = pid(client, "882IN-NA")
    assert client.get("/api/lookup?code=8901234567890").status_code == 404
    client.post("/api/barcodes", json={"barcode": "8901234567890", "product_id": p})
    assert client.get("/api/lookup?code=8901234567890").json["code"] == "882IN-NA"

    move(client, "IN", "2026-06-01", [{"product_id": p, "qty": 4}])
    move(client, "OUT", "2026-06-02", [{"product_id": p, "qty": 3}])
    recent = client.get("/api/movements/recent").json
    in_id = next(r["id"] for r in recent if r["type"] == "IN")
    out_id = next(r["id"] for r in recent if r["type"] == "OUT")
    assert client.delete(f"/api/movements/{in_id}").status_code == 409  # stock already sold
    assert client.delete(f"/api/movements/{out_id}").status_code == 200
    assert client.delete(f"/api/movements/{in_id}").status_code == 200
    assert client.get(f"/api/products/{p}").json["balance"] == 0


def test_ledger_import(client):
    master(client)
    f = xlsx([["Vikas Sanitary Stores"], ["Ernakulam"], ["Stock Ledger"],
              ["From: 01-04-2026 To: 16-12-2026\nBranch: All\n\nProduct: Aqua Turbo 235 Manual Valve NA [882IN-NA]"],
              ["SNo", "Date", "Voucher No", "Branch", "Party", "SKU", "Receipts Quantity", "Issues Quantity", "Balance"],
              [1, dt.datetime(2026, 4, 1), None, None, None, "Balance b/f", 38, None, 38],
              [2, dt.datetime(2026, 4, 13), None, "Kakkanad", "Desco", "Nos", None, 5, 33],
              [3, dt.datetime(2026, 6, 6), None, "Kakkanad", "Kohler", "Nos", 20, None, 53],
              [None, None, None, None, None, None, 58, 5, None]])
    r = client.post("/api/import/ledger", data={"file": (f, "l.xlsx")})
    assert r.status_code == 200, r.json
    assert r.json["entries"] == 3 and r.json["balance"] == 53


def test_reason_is_required_and_saved_in_note(client):
    master(client)
    p = pid(client, "882IN-NA")
    assert move(client, "IN", "2026-06-01", [{"product_id": p, "qty": 5}], reason="").status_code == 400
    # A stock-out reason can't be used for stock in.
    assert move(client, "IN", "2026-06-01", [{"product_id": p, "qty": 5}],
                reason="Customer purchase").status_code == 400
    move(client, "IN", "2026-06-01", [{"product_id": p, "qty": 5}], reason="Transfer received",
         party="Edappally")
    move(client, "OUT", "2026-06-02", [{"product_id": p, "qty": 1}], reason="Damaged stock removed",
         remarks="box crushed")
    rows = client.get(f"/api/ledger?product_id={p}").json["rows"]
    assert [(r["reason"], r["remarks"], r["note"]) for r in rows] == [
        ("Transfer received", "", "Transfer received"),
        ("Damaged stock removed", "box crushed", "Damaged stock removed — box crushed"),
    ]


def test_old_entries_without_reason_show_unspecified(client):
    master(client)
    p = pid(client, "882IN-NA")
    import sqlite3
    from inventory import db
    c = client.application.config["DB_PATH"]
    conn = sqlite3.connect(c)
    conn.execute("INSERT INTO movements (product_id, date, type, qty, note) VALUES (?,?,?,?,?)",
                 (p, "2026-05-01", "IN", 3, "old free text"))
    conn.commit()
    conn.close()
    row = client.get(f"/api/ledger?product_id={p}").json["rows"][0]
    assert row["reason"] == "" and row["remarks"] == "old free text"
    assert db.split_note("OPENING", "Opening stock") == ("Opening stock", "")


def test_summary_and_stock_filter(client):
    master(client)
    p = pid(client, "882IN-NA")
    today = dt.date.today().isoformat()
    client.post("/api/opening", json={"product_id": p, "qty": 10, "date": today})
    move(client, "IN", today, [{"product_id": p, "qty": 4}])
    move(client, "OUT", today, [{"product_id": p, "qty": 3}])
    s = client.get("/api/summary").json
    assert s["products"] == 2 and s["moved_today"] == {"in": 4, "out": 3}  # opening not counted
    assert s["recent"][0]["reason"] == "Customer purchase"
    assert [r["code"] for r in client.get("/api/products?stock=in").json] == ["882IN-NA"]
    assert [r["code"] for r in client.get("/api/products?stock=out").json] == ["1237064"]
    d = client.get(f"/api/products/{p}").json
    assert (d["opening"], d["stock_in"], d["stock_out"], d["balance"]) == (10, 4, 3, 11)


def test_barcode_is_not_moved_without_asking(client):
    master(client)
    a, b = pid(client, "882IN-NA"), pid(client, "1237064")
    assert client.post("/api/barcodes", json={"barcode": "890111", "product_id": a}).status_code == 200
    r = client.post("/api/barcodes", json={"barcode": "890111", "product_id": b})
    assert r.status_code == 409 and r.json["in_use"] and r.json["current"]["code"] == "882IN-NA"
    assert client.get("/api/lookup?code=890111").json["id"] == a
    assert client.post("/api/barcodes", json={"barcode": "890111", "product_id": b, "move": True}).status_code == 200
    assert client.get("/api/lookup?code=890111").json["id"] == b
    assert [x["barcode"] for x in client.get("/api/barcodes").json] == ["890111"]
    assert client.delete("/api/barcodes/890111").status_code == 200
    assert client.get("/api/lookup?code=890111").status_code == 404


def test_other_reason_and_legacy_labels(client):
    from inventory import db
    master(client)
    p = pid(client, "882IN-NA")
    move(client, "IN", "2026-06-01", [{"product_id": p, "qty": 3}], reason="Other", remarks="found in godown")
    assert client.get(f"/api/ledger?product_id={p}").json["rows"][0]["reason"] == "Other"
    assert db.split_note("OUT", "Other stock issued — x") == ("Other", "x")
    assert db.split_note("IN", "Other") == ("Other", "")


def test_movement_history_units_and_product_edit(client):
    master(client)
    a, b = pid(client, "882IN-NA"), pid(client, "1237064")
    client.post("/api/opening", json={"product_id": a, "qty": 10, "date": "2026-04-01"})
    move(client, "IN", "2026-06-01", [{"product_id": b, "qty": 4}], party="Kohler")
    move(client, "OUT", "2026-06-02", [{"product_id": a, "qty": 3}], party="Ravi")
    h = client.get("/api/movements").json
    assert h["total"] == 3 and [r["party"] for r in h["rows"]] == ["Ravi", "Kohler", ""]
    assert client.get("/api/movements?type=OUT").json["total"] == 1
    assert client.get("/api/movements?q=kohler").json["rows"][0]["code"] == "1237064"
    assert client.get("/api/movements?from=2026-06-02").json["total"] == 1
    assert client.get(f"/api/movements?product_id={b}").json["total"] == 1
    s = client.get("/api/summary").json
    assert s["stock"] == {"units": 11, "products": 2}
    assert client.get("/api/config").json["api_version"] >= 3
    r = client.patch(f"/api/products/{a}", json={"description": "Renamed valve"})
    assert r.status_code == 200 and r.json["description"] == "Renamed valve" and r.json["code"] == "882IN-NA"
    assert r.json["balance"] == 7


def test_reimport_does_not_wipe_a_typed_name(client):
    f = xlsx([["SNo", "Short", "Description", "Brand"], [1, "1046327", None, "Kohler"]])
    client.post("/api/import/master", data={"file": (f, "m.xlsx"), "brand": "Kohler", "apply": "1"})
    p = pid(client, "1046327")
    client.patch(f"/api/products/{p}", json={"description": "Typed name"})
    f = xlsx([["SNo", "Short", "Description", "Brand"], [1, "1046327", None, "Kohler"]])
    client.post("/api/import/master", data={"file": (f, "m.xlsx"), "brand": "Kohler", "apply": "1"})
    assert client.get(f"/api/products/{p}").json["description"] == "Typed name"
    f = xlsx([["SNo", "Short", "Description", "Brand"], [1, "1046327", "From Excel", "Kohler"]])
    client.post("/api/import/master", data={"file": (f, "m.xlsx"), "brand": "Kohler", "apply": "1"})
    assert client.get(f"/api/products/{p}").json["description"] == "From Excel"


def test_sold_before_stock_was_entered(client):
    """14 arrive, 4 are sold before the stock is entered, next day 10 are on the shelf."""
    master(client)
    p = pid(client, "882IN-NA")
    # A normal sale is still refused when there is no stock.
    assert move(client, "OUT", "2026-12-16", [{"product_id": p, "qty": 4}]).status_code == 409
    # "Sell anyway" saves it and marks it.
    r = move(client, "OUT", "2026-12-16", [{"product_id": p, "qty": 4}], early=True, party="Ravi")
    assert r.status_code == 201
    w = client.get("/api/waiting").json
    assert w == [{"product_id": p, "code": "882IN-NA", "description": "Aqua Turbo 235 Manual Valve NA",
                  "owed": 4, "since": "2026-12-16", "branch": "Kakkanad"}]
    assert client.get("/api/summary").json["waiting"][0]["owed"] == 4
    # While it is owed, a normal sale is still refused.
    assert move(client, "OUT", "2026-12-17", [{"product_id": p, "qty": 1}]).status_code == 409
    # Next day: the 14 received are entered, dated the day they arrived.
    assert move(client, "IN", "2026-12-16", [{"product_id": p, "qty": 14}]).status_code == 201
    assert client.get("/api/waiting").json == []
    led = client.get(f"/api/ledger?product_id={p}&from=2026-12-16&to=2026-12-16").json
    # Same day: receipt listed before the sale, so no negative row.
    assert [(r["type"], r["qty"], r["balance"]) for r in led["rows"]] == [("IN", 14, 14), ("OUT", 4, 10)]
    assert led["rows"][1]["early"] is True and led["rows"][1]["remarks"] == ""
    assert led["closing"] == 10


def test_edits_allowed_while_a_product_is_owed(client):
    master(client)
    p = pid(client, "882IN-NA")
    move(client, "OUT", "2026-12-16", [{"product_id": p, "qty": 4}], early=True)
    # Setting an opening that doesn't make things worse is allowed.
    assert client.post("/api/opening", json={"product_id": p, "qty": 2, "date": "2026-12-01"}).status_code == 200
    assert client.get("/api/waiting").json[0]["owed"] == 2
    # Removing that opening again would make it worse, so it is refused.
    assert client.post("/api/opening", json={"product_id": p, "qty": 0, "date": "2026-12-01"}).status_code == 409


def test_early_is_ignored_for_stock_in(client):
    master(client)
    p = pid(client, "882IN-NA")
    r = move(client, "IN", "2026-12-16", [{"product_id": p, "qty": 3}], early=True)
    assert r.status_code == 201
    led = client.get(f"/api/ledger?product_id={p}").json
    assert led["rows"][0]["remarks"] == ""


def test_early_sale_is_marked_in_ledger_history_and_export(client):
    master(client)
    p = pid(client, "882IN-NA")
    move(client, "OUT", "2026-12-16", [{"product_id": p, "qty": 4}], early=True, party="Ravi", remarks="paid cash")
    move(client, "IN", "2026-12-16", [{"product_id": p, "qty": 14}])
    move(client, "OUT", "2026-12-17", [{"product_id": p, "qty": 1}])
    rows = client.get(f"/api/ledger?product_id={p}").json["rows"]
    assert [(r["type"], r["early"]) for r in rows] == [("IN", False), ("OUT", True), ("OUT", False)]
    assert rows[1]["remarks"] == "paid cash"
    h = client.get("/api/movements?type=EARLY").json
    assert h["total"] == 1 and h["rows"][0]["early"] and h["rows"][0]["party"] == "Ravi"
    assert [m["early"] for m in client.get("/api/summary").json["recent"]] == [False, False, True]
    import io, openpyxl
    x = client.get(f"/api/ledger.xlsx?product_id={p}")
    ws = openpyxl.load_workbook(io.BytesIO(x.data)).active
    assert any(c.value == "Ravi (sold before stock-in)" for row in ws.iter_rows() for c in row)


def test_stock_in_and_out_details_are_required(client):
    master(client)
    p = client.get("/api/lookup?code=882IN-NA").json["id"]
    post = lambda **kw: client.post("/api/movements", json={"date": "2026-06-01", "items": [{"product_id": p, "qty": 1}], **kw})
    r = post(type="IN", reason="New stock received")
    assert r.status_code == 400 and r.json["error"] == "Fill in Supplier and Bill / reference no"
    r = post(type="IN", reason="New stock received", party="Kohler India", voucher_no="  ")
    assert r.status_code == 400 and r.json["error"] == "Fill in Bill / reference no"
    assert post(type="IN", reason="New stock received", party="Kohler India", voucher_no="B-12").status_code == 201
    r = post(type="OUT", reason="Customer purchase", party="Ravi")
    assert r.status_code == 400 and "Bill no" in r.json["error"]
    r = post(type="OUT", reason="Damaged stock removed")
    assert r.status_code == 400 and "What happened?" in r.json["error"]
    # Even "Sell anyway" needs the customer and bill no.
    assert post(type="OUT", reason="Customer purchase", early=True).status_code == 400
    assert post(type="OUT", reason="Customer purchase", party="Ravi", voucher_no="S-1").status_code == 201
    assert client.get(f"/api/products/{p}").json["balance"] == 0


def test_edit_product_details(client):
    master(client)
    p = client.get("/api/lookup?code=882IN-NA").json["id"]
    r = client.patch(f"/api/products/{p}", json={"description": "Valve NA", "brand": "Kohler", "unit": "Set"})
    assert r.status_code == 200 and (r.json["description"], r.json["unit"]) == ("Valve NA", "Set")
    assert client.patch(f"/api/products/{p}", json={"description": "  "}).status_code == 400
    assert client.get(f"/api/products/{p}").json["code"] == "882IN-NA"  # the code never changes


def test_pack_barcodes_give_product_and_units(client):
    client.post("/api/products", json={"code": "33978IN-4-CP", "description": "APT Angle Valve"})
    client.post("/api/products", json={"code": "28695IN-CP", "description": "Strainer"})
    look = lambda c: client.get("/api/lookup", query_string={"code": c})
    r = look("1P33978IN-4-CP-AA")
    assert r.status_code == 200 and (r.json["code"], r.json["scan_units"]) == ("33978IN-4-CP", 1)
    assert look("2P33978IN-4-CP-AA").json["scan_units"] == 2
    assert look("12p33978IN-4-CP").json["scan_units"] == 12          # no suffix, lower-case p
    assert look("3P28695IN-CP-AA-X").json["code"] == "28695IN-CP"   # several suffix parts dropped
    assert look("33978IN-4-CP").json["scan_units"] == 1              # the plain code: 1
    assert look("2P99999IN-AA").status_code == 404                   # unknown product: ask, as before
    assert look("0P33978IN-4-CP-AA").status_code == 404              # a box of 0 makes no sense
    # Exceptions go through Barcode mapping, which wins over the automatic reading.
    other = client.get("/api/lookup?code=28695IN-CP").json["id"]
    assert client.post("/api/barcodes", json={"barcode": "2PODD-CODE", "product_id": other}).status_code == 200
    r = look("2PODD-CODE")
    assert (r.json["code"], r.json["scan_units"]) == ("28695IN-CP", 2)


def test_bulk_import_matches_row_by_row_rules(tmp_path):
    """The batched imports keep the old per-row results: repeats in a file update
    the first row, a blank description never wipes a name, brand changes apply,
    and opening stock finds products by code or barcode."""
    from inventory import db
    c = db.migrate(str(tmp_path / "b.db"))   # opens it and creates the tables
    with db.tx(c):
        db.upsert_product(c, "A1", "Old name", "Kohler")
        c.execute("INSERT INTO barcodes (barcode, product_id) VALUES ('SCAN-A1', 1)")
    with db.tx(c):
        added, updated = db.upsert_products(c, [
            ("a1", "", "Jaquar"),          # existing, blank name: keeps "Old name"
            ("B2", "Basin", "Kohler"),
            ("b2", "Basin mixer", None),   # repeat in the file: updates B2
            ("C3", "Cistern", "Kohler"),
        ])
    assert (added, updated) == (2, 2)
    rows = {r["code"]: (r["description"], r["brand"]) for r in c.execute("SELECT * FROM products")}
    assert rows == {"A1": ("Old name", "Jaquar"), "B2": ("Basin mixer", "Kohler"), "C3": ("Cistern", "Kohler")}
    idx = db.product_index(c)
    assert idx["scan-a1"] == idx["a1"] == 1
    b2 = idx["b2"]
    with db.tx(c):
        db.add_movement(c, b2, "2026-04-02", "IN", 3, branch="Kakkanad")
        db.set_openings(c, [(1, 5), (b2, 2), (1, 7)], "2026-04-01", branch="Kakkanad")
    assert db.balance(c, 1, branch="Kakkanad") == 7      # last figure wins
    assert db.balance(c, b2, branch="Kakkanad") == 5     # 2 opening + 3 in, via set_opening
    with db.tx(c):                                        # setting again replaces it
        db.set_openings(c, [(1, 4)], "2026-04-01", branch="Kakkanad")
    assert db.balance(c, 1, branch="Kakkanad") == 4
    assert db.balance(c, 1, branch="Ernakulam") == 0


def test_barcode_import_checks_first_and_moves_only_when_ticked(client):
    for code, desc in (("A1", "Tap"), ("B2", "Basin"), ("C3", "Cistern")):
        client.post("/api/products", json={"code": code, "description": desc})
    ids = {p["code"]: p["id"] for p in client.get("/api/products?limit=50").json}
    assert client.post("/api/barcodes", json={"barcode": "OLD-1", "product_id": ids["A1"]}).status_code in (200, 201)
    assert client.post("/api/barcodes", json={"barcode": "MOVE-1", "product_id": ids["A1"]}).status_code in (200, 201)
    sheet = [["Barcode", "Product code"],
             ["NEW-1", "b2"],                 # new (code matched in any case)
             [8901234567890.0, "C3"],         # new; Excel number -> text without ".0"
             ["OLD-1", "A1"],                 # already linked to A1
             ["MOVE-1", "B2"],                # linked to A1: moves only if ticked
             ["NEW-2", "ZZ9"],                # unknown product code
             ["B2", "C3"],                    # is another product's code
             ["new-1", "C3"],                 # repeated with a different product
             ["", "A1"]]                      # empty barcode
    def send(**form):
        return client.post("/api/import/barcodes", data={"file": (xlsx(sheet), "b.xlsx"), **form},
                           content_type="multipart/form-data")
    r = send().json   # check only
    assert r["applied"] is False
    assert [x["barcode"] for x in r["new"]] == ["NEW-1", "8901234567890"]
    assert [x["barcode"] for x in r["same"]] == ["OLD-1"]
    assert [(x["barcode"], x["current_code"], x["code"]) for x in r["moves"]] == [("MOVE-1", "A1", "B2")]
    assert [x["code"] for x in r["unknown"]] == ["ZZ9"]
    assert len(r["problems"]) == 3
    links = lambda: {b["barcode"]: b["code"] for b in client.get("/api/barcodes").json}
    assert links() == {"OLD-1": "A1", "MOVE-1": "A1"}   # nothing written yet
    r = send(apply="1").json   # save without ticking the move
    assert (r["added"], r["moved"]) == (2, 0)
    assert links() == {"OLD-1": "A1", "MOVE-1": "A1", "NEW-1": "B2", "8901234567890": "C3"}
    r = send(apply="1", move='["MOVE-1"]').json   # now ticked
    assert (r["added"], r["moved"]) == (0, 1)
    assert links()["MOVE-1"] == "B2"
    assert client.get("/api/lookup?code=8901234567890").json["code"] == "C3"


def test_movement_history_excel_follows_filters(client):
    client.post("/api/products", json={"code": "A1", "description": "Tap"})
    client.post("/api/products", json={"code": "B2", "description": "Basin"})
    ids = {p["code"]: p["id"] for p in client.get("/api/products?limit=50").json}
    def move(t, d, pid, qty, party):
        r = client.post("/api/movements", json={"type": t, "date": d, "reason": "Other", "remarks": "x",
                                                "party": party, "items": [{"product_id": pid, "qty": qty}]})
        assert r.status_code == 201, r.json
    move("IN", "2026-12-01", ids["A1"], 10, "Kohler")
    move("IN", "2026-12-02", ids["B2"], 4, "Kohler")
    move("OUT", "2026-12-03", ids["A1"], 3, "Ravi")
    def sheet(qs=""):
        r = client.get("/api/movements.xlsx" + qs)
        assert r.status_code == 200
        ws = openpyxl.load_workbook(io.BytesIO(r.data)).active
        return [list(row) for row in ws.iter_rows(min_row=6, values_only=True)]
    rows = sheet()
    assert [r[5] for r in rows[:-1]] == ["A1", "B2", "A1"]          # oldest first
    assert rows[-1][7:10] == ["Total", 14, 3]
    assert rows[2][8:10] == [None, 3] and rows[2][4] == "Ravi"
    rows = sheet("?type=OUT")
    assert len(rows) == 2 and rows[-1][7:10] == ["Total", 0, 3]
    rows = sheet("?from=2026-12-02&q=basin")
    assert [r[5] for r in rows[:-1]] == ["B2"]


def test_stock_count_sets_balance_without_changing_earlier_entries(client):
    client.post("/api/products", json={"code": "A1", "description": "Tap"})
    pid = client.get("/api/products?q=A1").json[0]["id"]
    def move(t, d, qty, early=False):
        r = client.post("/api/movements", json={"type": t, "date": d, "reason": "Other", "remarks": "x",
                                                "early": early, "items": [{"product_id": pid, "qty": qty}]})
        assert r.status_code == 201, r.json
    # The user's example: 10 in, then 5, 6, 7, 2 out -> register shows -10.
    move("IN", "2026-12-01", 10)
    for q in (5, 6, 7, 2):
        move("OUT", "2026-12-01", q, early=True)
    assert client.get(f"/api/products/{pid}").json["balance"] == -10
    # Next day the shelf has 20.
    r = client.post("/api/stock-count", json={"date": "2026-12-02", "rack": "A", "counted_by": "Sobin", "remarks": "monthly",
                                              "items": [{"product_id": pid, "counted": 20}]})
    assert r.status_code == 201, r.json
    assert r.json["results"][0] | {} == {"product_id": pid, "code": "A1", "description": "Tap",
                                         "register": -10, "counted": 20, "difference": 30, "balance": 20}
    move("IN", "2026-12-02", 10)   # saved after the count, same day
    led = client.get(f"/api/ledger?product_id={pid}").json
    assert [(x["type"], x["qty"], x["balance"]) for x in led["rows"]] == [
        ("IN", 10, 10), ("OUT", 5, 5), ("OUT", 6, -1), ("OUT", 7, -8), ("OUT", 2, -10),
        ("IN", 30, 20), ("IN", 10, 30)]
    count = led["rows"][5]
    assert (count["reason"], count["counted"], count["register"], count["remarks"], count["party"]) == \
        ("Stock count", 20, -10, "Count 1, rack A · monthly", "Sobin")
    assert led["closing"] == 30
    # A count lower than the register saves a stock out; a matching count saves nothing.
    r = client.post("/api/stock-count", json={"date": "2026-12-02", "rack": "A", "counted_by": "Sobin",
                                              "items": [{"product_id": pid, "counted": 27}]})
    assert r.json["adjusted"] == 1
    r = client.post("/api/stock-count", json={"date": "2026-12-02", "rack": "A", "counted_by": "Sobin",
                                              "items": [{"product_id": pid, "counted": 27}]})
    assert r.json["adjusted"] == 0 and r.json["results"][0]["difference"] == 0
    assert client.get(f"/api/products/{pid}").json["balance"] == 27
    # Movement History: its own filter; In / Out leave counts out.
    hist = lambda t: client.get(f"/api/movements?type={t}").json["rows"]
    assert [(m["type"], m["qty"]) for m in hist("COUNT")] == [("OUT", 3), ("IN", 30)]
    assert all(m["reason"] != "Stock count" for m in hist("IN") + hist("OUT"))
    # Refused: no one counted, a future date, a date before the product's latest entry, negative.
    bad = [{"date": "2026-12-02", "rack": "A", "counted_by": "", "items": [{"product_id": pid, "counted": 1}]},
           {"date": "2999-01-01", "rack": "A", "counted_by": "S", "items": [{"product_id": pid, "counted": 1}]},
           {"date": "2026-12-01", "rack": "A", "counted_by": "S", "items": [{"product_id": pid, "counted": 1}]},
           {"date": "2026-12-02", "rack": "A", "counted_by": "S", "items": [{"product_id": pid, "counted": -1}]}]
    for b in bad:
        assert client.post("/api/stock-count", json=b).status_code == 400, b
    assert client.get(f"/api/products/{pid}").json["balance"] == 27
    # Excel exports show the count.
    ws = openpyxl.load_workbook(io.BytesIO(client.get(f"/api/ledger.xlsx?product_id={pid}").data)).active
    assert any("Stock count by Sobin: counted 20" == r[4] for r in ws.iter_rows(values_only=True))
    ws = openpyxl.load_workbook(io.BytesIO(client.get("/api/movements.xlsx?type=COUNT").data)).active
    rows = [r for r in ws.iter_rows(min_row=6, values_only=True)]
    assert rows[0][7] == "Stock count" and rows[0][10] == "Counted 20, register showed -10 · Count 1, rack A · monthly"


def test_bulk_delete_entries_all_or_nothing(client):
    for code in ("A1", "B2"):
        client.post("/api/products", json={"code": code, "description": code})
    ids = {p["code"]: p["id"] for p in client.get("/api/products?limit=50").json}
    def move(t, code, qty):
        r = client.post("/api/movements", json={"type": t, "date": "2026-12-01", "reason": "Other", "remarks": "x",
                                                "items": [{"product_id": ids[code], "qty": qty}]})
        return r.json["ids"][0]
    a_in, a_out, b_in = move("IN", "A1", 5), move("OUT", "A1", 3), move("IN", "B2", 4)
    bal = lambda c: client.get(f"/api/products/{ids[c]}").json["balance"]
    # A1's stock in was partly sold: deleting it alone (even with B2's) is refused, nothing deleted.
    r = client.post("/api/movements/delete", json={"ids": [a_in, b_in]})
    assert r.status_code == 409 and "A1" in r.json["error"]
    assert (bal("A1"), bal("B2")) == (2, 4)
    # With the stock out ticked too, all three go.
    r = client.post("/api/movements/delete", json={"ids": [a_in, a_out, b_in]})
    assert r.status_code == 200 and r.json == {"deleted": 3, "products": 2}
    assert (bal("A1"), bal("B2")) == (0, 0)
    assert client.post("/api/movements/delete", json={"ids": [a_in]}).status_code == 409   # already gone
    assert client.post("/api/movements/delete", json={"ids": []}).status_code == 409


def test_delete_products_only_without_entries(client):
    for code in ("A1", "B2", "C3"):
        client.post("/api/products", json={"code": code, "description": code})
    ids = {p["code"]: p["id"] for p in client.get("/api/products?limit=50").json}
    client.post("/api/barcodes", json={"barcode": "BOX-C3", "product_id": ids["C3"]})
    client.post("/api/movements", json={"type": "IN", "date": "2026-12-01", "reason": "Other", "remarks": "x",
                                        "items": [{"product_id": ids["A1"], "qty": 1}]})
    assert client.get("/api/products/with-entries").json == [ids["A1"]]
    r = client.post("/api/products/delete", json={"ids": [ids["A1"], ids["B2"], ids["C3"]]})
    assert r.json == {"deleted": ["B2", "C3"], "skipped": ["A1"]}
    assert [p["code"] for p in client.get("/api/products?limit=50").json] == ["A1"]
    assert client.get("/api/barcodes").json == []


def test_party_suggestions_by_kind(client):
    client.post("/api/products", json={"code": "A1", "description": "Tap"})
    pid = client.get("/api/products?q=A1").json[0]["id"]
    def move(t, reason, party, qty=1):
        r = client.post("/api/movements", json={"type": t, "date": "2026-12-01", "reason": reason, "party": party,
                                                "voucher_no": "B1", "items": [{"product_id": pid, "qty": qty}]})
        assert r.status_code == 201, r.json
    move("IN", "New stock received", "Kohler India Corp", 5)
    move("IN", "New stock received", "Kohler India Corp", 5)
    move("IN", "New stock received", "Jaquar Supplies", 5)
    move("OUT", "Customer purchase", "Ravi Kumar")
    move("OUT", "Return to supplier", "Old Supplier Co")
    client.post("/api/stock-count", json={"rack": "A", "counted_by": "Sobin", "items": [{"product_id": pid, "counted": 3}]})
    get = lambda **a: client.get("/api/parties", query_string=a).json
    assert get(kind="supplier") == ["Kohler India Corp", "Old Supplier Co", "Jaquar Supplies"]   # most used, then latest
    assert get(kind="supplier", q="jaq") == ["Jaquar Supplies"]
    assert get(kind="customer") == ["Ravi Kumar"]
    assert "Sobin" not in get()   # whoever counted stock is not a party


def _products(client, *codes):
    for code in codes:
        client.post("/api/products", json={"code": code, "description": f"Item {code}"})
    return [client.get(f"/api/products?q={c}").json[0]["id"] for c in codes]


def _count(client, rack, items, status=201, **extra):
    r = client.post("/api/stock-count", json={"date": "2026-12-02", "rack": rack, "counted_by": "Sobin", **extra,
                                              "items": [{"product_id": p, "counted": n} for p, n in items]})
    assert r.status_code == status, r.json
    return r.json


def _move(client, t, pid, qty):
    r = client.post("/api/movements", json={"type": t, "date": "2026-12-02", "reason": "Other", "remarks": "x",
                                            "items": [{"product_id": pid, "qty": qty}]})
    assert r.status_code == 201, r.json


def test_racks_add_up_and_counts_are_numbered(client):
    a, b = _products(client, "A1", "B2")
    bal = lambda p: client.get(f"/api/products/{p}").json["balance"]
    _move(client, "IN", a, 20)
    assert _count(client, "", [(a, 5)], 400)["error"] == "Fill in the rack number or name"
    r = _count(client, "Rack A", [(a, 5)])
    assert (r["no"], r["taking_no"], bal(a)) == (1, 1, 5)
    _move(client, "OUT", a, 2)                          # sold between the two counts
    r = _count(client, "Rack B", [(a, 7), (b, 4)])
    assert (r["no"], bal(a), bal(b)) == (2, 10, 4)      # 5 - 2 + 7
    # The same rack counted again replaces that rack's figure, whatever the capitals.
    r = _count(client, "rack b", [(a, 6)])
    assert (r["no"], bal(a)) == (3, 9)
    _move(client, "OUT", a, 9)
    _count(client, "Rack A", [(a, 1)])
    assert bal(a) == 1                                  # never less than what is on the rack
    # A refused count uses up no number.
    _count(client, "Rack C", [(a, -1)], 400)
    assert client.get("/api/stock-count").json["next_no"] == 5
    # A new stock-taking: numbers restart and the racks start over.
    assert client.post("/api/stock-count/new").json["next_no"] == 1
    assert client.post("/api/stock-count/new").status_code == 400
    r = _count(client, "Rack B", [(a, 3)])
    assert (r["no"], r["taking_no"], bal(a)) == (1, 2, 3)


def test_deleting_a_count_entry_stops_it_adding_up(client):
    (a,) = _products(client, "A1")
    _move(client, "IN", a, 20)
    _count(client, "A", [(a, 25)])
    mid = client.get("/api/movements?type=COUNT").json["rows"][0]["id"]
    assert client.delete(f"/api/movements/{mid}").status_code == 200
    _count(client, "B", [(a, 7)])
    assert client.get(f"/api/products/{a}").json["balance"] == 7   # not 20 + 7
    first = client.get("/api/stock-counts").json["rows"][-1]
    assert client.get(f"/api/stock-counts/{first['id']}").json["items"][0]["removed"] == 1


def test_stock_count_drafts(client):
    a, b = _products(client, "A1", "B2")
    _move(client, "IN", a, 20)
    body = {"rack": "", "counted_by": "Sobin", "date": "2026-12-02",
            "items": [{"product_id": a, "counted": 5}, {"product_id": b, "counted": None}]}
    d = client.post("/api/stock-count/drafts", json=body)
    assert d.status_code == 201
    d = d.json
    url = f"/api/stock-count/drafts/{d['id']}"
    assert client.get(f"/api/products/{a}").json["balance"] == 20       # a draft moves no stock
    assert client.get("/api/stock-counts").json["total"] == 0           # and is not history yet
    up = client.put(url, json=body | {"rack": "R1", "version": d["version"]})
    assert up.status_code == 200 and up.json["version"] == d["version"] + 1
    assert client.put(url, json=body | {"version": d["version"]}).status_code == 409   # an older screen
    o = client.get("/api/stock-count").json
    assert [(x["rack"], x["products"]) for x in o["drafts"]] == [("R1", 2)]
    assert [i["counted"] for i in client.get(f"/api/stock-counts/{d['id']}").json["items"]] == [5, None]
    # Not while a draft is open; saving the draft makes it Count 1, once only.
    r = _count(client, "R1", [(a, 5), (b, 1)], draft_id=d["id"])
    assert (r["id"], r["no"]) == (d["id"], 1)
    _count(client, "R1", [(a, 5)], 409, draft_id=d["id"])
    assert client.put(url, json=body | {"version": 2}).status_code == 409
    assert client.get("/api/stock-count").json["drafts"] == []
    d2 = client.post("/api/stock-count/drafts", json=body).json
    assert client.post("/api/stock-count/new").status_code == 400
    assert client.delete(f"/api/stock-count/drafts/{d2['id']}").status_code == 200
    assert client.post("/api/stock-count/new").status_code == 201


def test_stock_count_history(client):
    a, b = _products(client, "A1", "B2")
    _count(client, "Rack A", [(a, 5)], remarks="morning")
    _count(client, "Rack B", [(b, 0)])                                   # matched: still in the history
    h = client.get("/api/stock-counts").json
    assert [(r["no"], r["rack"], r["products"], r["adjusted"]) for r in h["rows"]] == [
        (2, "Rack B", 1, 0), (1, "Rack A", 1, 1)]
    find = lambda q: [r["no"] for r in client.get("/api/stock-counts", query_string={"q": q}).json["rows"]]
    assert (find("rack a"), find("b2"), find("morning"), find("zzz")) == ([1], [2], [1], [])
    assert client.get("/api/stock-counts?from=2026-12-03").json["total"] == 0
    # A product deleted later stays readable in the history.
    client.post("/api/products/delete", json={"ids": [b]})
    it = client.get(f"/api/stock-counts/{h['rows'][0]['id']}").json["items"][0]
    assert (it["code"], it["description"], it["product_id"]) == ("B2", "Item B2", None)
    # Another branch has its own numbers and can't see these.
    other = {"X-Branch": "Ernakulam"}
    assert client.get("/api/stock-count", headers=other).json["next_no"] == 1
    assert client.get("/api/stock-counts", headers=other).json["total"] == 0
    assert client.get(f"/api/stock-counts/{h['rows'][0]['id']}", headers=other).status_code == 404


def test_delete_a_stock_count(client):
    a, b = _products(client, "A1", "B2")
    bal = lambda p: client.get(f"/api/products/{p}").json["balance"]
    _move(client, "IN", a, 20)
    one = _count(client, "Rack 1", [(a, 5), (b, 0)])["id"]
    two = _count(client, "Rack 2", [(a, 7)])["id"]
    three = _count(client, "Rack 3", [(b, 3)])["id"]
    r = client.delete(f"/api/stock-counts/{one}")
    assert r.status_code == 409 and "Delete that count first" in r.json["error"]
    assert client.delete(f"/api/stock-counts/{two}").json == {"no": 2, "rack": "Rack 2", "entries": 1}
    assert bal(a) == 5
    # Counted stock that was since sold can't be taken away.
    _move(client, "OUT", b, 2)
    assert client.delete(f"/api/stock-counts/{three}").status_code == 409
    assert (bal(b), client.get("/api/stock-counts").json["total"]) == (1, 2)
    client.delete(f"/api/movements/{client.get('/api/movements?type=OUT').json['rows'][0]['id']}")
    assert client.delete(f"/api/stock-counts/{three}").status_code == 200
    assert client.delete(f"/api/stock-counts/{one}").status_code == 200
    assert (bal(a), bal(b), client.get("/api/stock-counts").json["total"]) == (20, 0, 0)
    assert client.delete(f"/api/stock-counts/{one}").status_code == 409


def test_remarks_with_any_reason(client):
    (a,) = _products(client, "A1")
    for t, reason, remarks in (("IN", "New stock received", "2 boxes dented"), ("OUT", "Customer purchase", "deliver Monday"),
                               ("OUT", "Customer purchase", "")):
        r = client.post("/api/movements", json={"type": t, "date": "2026-12-02", "reason": reason, "party": "P",
                                                "voucher_no": "V", "remarks": remarks, "items": [{"product_id": a, "qty": 1 if t == "OUT" else 5}]})
        assert r.status_code == 201
    rows = client.get("/api/movements").json["rows"]
    assert sorted((m["reason"], m["remarks"]) for m in rows) == [
        ("Customer purchase", ""), ("Customer purchase", "deliver Monday"), ("New stock received", "2 boxes dented")]
