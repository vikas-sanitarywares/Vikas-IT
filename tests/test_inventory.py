import datetime as dt
import io

import openpyxl
import pytest

from inventory.app import create_app


@pytest.fixture
def client(tmp_path):
    app = create_app(str(tmp_path / "t.db"))
    return app.test_client()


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
    r = client.post("/api/import/master", data={"file": (f, "m.xlsx")})
    assert r.status_code == 200, r.json
    return r.json


def pid(client, code):
    return client.get("/api/lookup?code=" + code).json["id"]


DEFAULT_REASON = {"IN": "New stock received", "OUT": "Customer purchase"}


def move(client, type_, date, items, **kw):
    kw.setdefault("reason", DEFAULT_REASON[type_])
    return client.post("/api/movements", json={"type": type_, "date": date, "items": items, **kw})


def test_master_import(client):
    r = master(client)
    assert r["added"] == 2 and r["skipped_no_code"] == ["No code item"]
    assert master(client)["updated"] == 2  # re-import updates, no duplicates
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
    client.post("/api/import/master", data={"file": (f, "m.xlsx")})
    p = pid(client, "1046327")
    client.patch(f"/api/products/{p}", json={"description": "Typed name"})
    f = xlsx([["SNo", "Short", "Description", "Brand"], [1, "1046327", None, "Kohler"]])
    client.post("/api/import/master", data={"file": (f, "m.xlsx")})
    assert client.get(f"/api/products/{p}").json["description"] == "Typed name"
    f = xlsx([["SNo", "Short", "Description", "Brand"], [1, "1046327", "From Excel", "Kohler"]])
    client.post("/api/import/master", data={"file": (f, "m.xlsx")})
    assert client.get(f"/api/products/{p}").json["description"] == "From Excel"
