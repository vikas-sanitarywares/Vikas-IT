"""An admin corrects a saved stock entry (spec 015)."""
import datetime as dt
import io
from types import SimpleNamespace

import openpyxl
import pytest

from inventory import db
from inventory.app import create_app

PW = "admin-test-pass"
D = "2026-12-01"


@pytest.fixture
def app(tmp_path):
    return create_app(str(tmp_path / "t.db"))


@pytest.fixture
def client(app):
    c = app.test_client()
    c.post("/api/auth/setup", json={"username": "admin", "name": "Asha", "password": PW})
    c.environ_base["HTTP_X_BRANCH"] = "Kakkanad"
    return c


def product(client, code="A1"):
    client.post("/api/products", json={"code": code, "description": code})
    return client.get(f"/api/lookup?code={code}").json["id"]


def move(client, type_, pid, qty, **kw):
    b = {"type": type_, "date": D, "reason": "New stock received" if type_ == "IN" else "Customer purchase",
         "party": "Jaquar", "voucher_no": "B1", "items": [{"product_id": pid, "qty": qty}], **kw}
    r = client.post("/api/movements", json=b)
    assert r.status_code == 201, r.json
    return r.json["ids"][0]


def edit(client, mid, **kw):
    return client.patch(f"/api/movements/{mid}", json=kw)


def ledger(client, pid):
    return client.get(f"/api/ledger?product_id={pid}").json


def entry(client, pid, mid):
    return next(r for r in ledger(client, pid)["rows"] if r["id"] == mid)


def test_every_detail_can_be_corrected(client):
    p = product(client)
    m = move(client, "IN", p, 3)
    was = entry(client, p, m)
    assert not was["edited"] and "edits" not in was
    r = edit(client, m, date="2026-11-30", qty=5, reason="Customer return", party="Anil", voucher_no="B2", remarks="box open")
    assert r.status_code == 200 and r.json["changed"] == ["date", "qty", "reason", "party", "voucher_no", "remarks"]
    e = entry(client, p, m)
    assert [e[k] for k in ("date", "qty", "reason", "party", "voucher_no", "remarks", "type", "branch")] == \
        ["2026-11-30", 5, "Customer return", "Anil", "B2", "box open", "IN", "Kakkanad"]
    assert e["created_at"] == was["created_at"]
    assert ledger(client, p)["closing"] == client.get(f"/api/products/{p}").json["balance"] == 5


def test_edits_are_kept_and_marked(client):
    p = product(client)
    m, other = move(client, "IN", p, 3), move(client, "IN", p, 1)
    edit(client, m, voucher_no="B2")
    edit(client, m, qty=4, voucher_no="B2")          # what is the same is not a change
    edits = entry(client, p, m)["edits"]
    assert [(e["by"], e["changes"]) for e in edits] == [("Asha", {"qty": [3, 4]}), ("Asha", {"voucher_no": ["B1", "B2"]})]
    assert edits[0]["at"][:10] == dt.date.today().isoformat()
    marks = {r["id"]: r["edited"] for r in client.get("/api/movements").json["rows"]}
    assert marks == {m: True, other: False}
    assert client.get("/api/summary").json["recent"][0]["edited"] in (True, False)
    # They go with the entry, so a new entry never shows old edits.
    assert client.delete(f"/api/movements/{m}").status_code == 200
    assert client.delete(f"/api/movements/{other}").status_code == 200
    assert not entry(client, p, move(client, "IN", p, 2))["edited"]


def test_movement_history_and_its_excel_show_the_changes(client):
    p = product(client)
    m, other = move(client, "IN", p, 3), move(client, "IN", p, 1)
    edit(client, m, qty=5, date="2026-11-30")
    edit(client, m, remarks="box open")
    rows = {r["id"]: r for r in client.get("/api/movements").json["rows"]}
    assert "edits" not in rows[other]
    assert [e["changes"] for e in rows[m]["edits"]] == [{"remarks": ["", "box open"]}, {"date": [D, "2026-11-30"], "qty": [3, 5]}]
    ws = openpyxl.load_workbook(io.BytesIO(client.get("/api/movements.xlsx").data)).active
    data = list(ws.values)
    col = data[4].index("Changes")
    assert data[6][col] is None
    assert "by Asha: Remarks empty → box open; " in data[5][col]
    assert data[5][col].endswith("by Asha: Date 01-12-2026 → 30-11-2026, Quantity 3 → 5")


def test_wrong_values_are_refused(client):
    p = product(client)
    m = move(client, "IN", p, 3)
    tomorrow = (dt.date.today() + dt.timedelta(days=1)).isoformat()
    for kw, why in (({"qty": 0}, "whole number"), ({"qty": "2.5"}, "whole number"), ({"qty": -1}, "whole number"),
                    ({"qty": 10**9}, "too large"), ({"date": "soon"}, "valid date"), ({"date": tomorrow}, "future"),
                    ({"party": " "}, "Supplier"), ({"voucher_no": ""}, "Bill"), ({"reason": "Customer purchase"}, "why"),
                    ({"reason": ""}, "why"), ({"reason": "Other"}, "Remarks"), ({"reason": "Stock count"}, "why"),
                    ({}, "Nothing"), ({"qty": "3"}, "Nothing")):
        r = edit(client, m, **kw)
        assert r.status_code == 400 and why in r.json["error"], kw
    e = entry(client, p, m)
    assert (e["qty"], e["party"], e["edited"]) == (3, "Jaquar", False)


def test_never_below_zero(client):
    p = product(client)
    i, o = move(client, "IN", p, 5), move(client, "OUT", p, 4, date="2026-12-03")
    for mid, kw in ((i, {"qty": 3}), (i, {"date": "2026-12-04"}), (o, {"qty": 6}), (o, {"date": "2026-11-01"})):
        r = edit(client, mid, **kw)
        assert r.status_code == 409 and "Kakkanad" in r.json["error"], kw
    assert ledger(client, p)["closing"] == 1 and not any(r["edited"] for r in ledger(client, p)["rows"])
    assert edit(client, i, qty=4).status_code == 200 and edit(client, o, qty=1).status_code == 200
    assert ledger(client, p)["closing"] == 3


def test_a_sale_before_stock_in_stays_marked(client):
    p = product(client)
    m = move(client, "OUT", p, 2, early=True)
    assert edit(client, m, voucher_no="B9").status_code == 200      # below zero already, not further
    assert edit(client, m, remarks="paid").status_code == 200
    e = entry(client, p, m)
    assert (e["early"], e["remarks"], e["reason"]) == (True, "paid", "Customer purchase")
    assert edit(client, m, qty=3).status_code == 409
    assert edit(client, m, remarks="").status_code == 200 and entry(client, p, m)["early"]


def test_opening_stock_and_entries_without_a_reason(client, app, tmp_path):
    p = product(client)
    client.post("/api/opening", json={"product_id": p, "date": D, "qty": 10})
    m = ledger(client, p)["rows"][0]["id"]
    assert edit(client, m, qty=12, remarks="counted").status_code == 200
    assert "Only the date" in edit(client, m, party="X").json["error"]
    assert "another word" in edit(client, m, remarks="Stock count by me").json["error"]
    e = entry(client, p, m)
    assert (e["type"], e["qty"], e["remarks"]) == ("OPENING", 12, "counted")
    assert edit(client, m, remarks="").status_code == 200 and entry(client, p, m)["remarks"] == ""
    # Imported or old: no reason, and none is needed to correct something else.
    c = db.connect(str(tmp_path / "t.db"))
    with db.tx(c):
        old = db.add_movement(c, p, "2026-12-02", "OUT", 1, party="Raldo", branch="Kakkanad", note="from old book")
    c.close()
    assert edit(client, old, voucher_no="77").status_code == 200
    assert "another word" in edit(client, old, remarks="Other — x").json["error"]
    e = entry(client, p, old)
    assert (e["reason"], e["voucher_no"], e["remarks"]) == ("", "77", "from old book")
    assert edit(client, old, reason="Customer purchase").status_code == 200


def test_stock_counts_and_handed_over_stock(client):
    p = product(client)
    move(client, "IN", p, 10)
    r = client.post("/api/reservations", json={"customer": "Anil", "executive": "Ravi", "items": [{"product_id": p, "qty": 2}]})
    m = move(client, "OUT", p, 2, party="Anil", reservation=r.json["no"])
    for kw in ({"qty": 1}, {"reason": "Other", "remarks": "x"}):
        assert "handed over" in edit(client, m, **kw).json["error"]
    assert edit(client, m, voucher_no="B7", party="Anil K").status_code == 200
    e = entry(client, p, m)
    assert e["handed_over"] and e["voucher_no"] == "B7"
    client.post("/api/stock-count", json={"date": D, "rack": "A", "counted_by": "Sobin", "items": [{"product_id": p, "counted": 6}]})
    n = next(x for x in ledger(client, p)["rows"] if x["reason"] == "Stock count")
    r = edit(client, n["id"], qty=1)
    assert r.status_code == 400 and "Count the product again" in r.json["error"]


def test_only_an_admin_and_only_the_chosen_branch(client, app):
    p = product(client)
    m = move(client, "IN", p, 3)
    r = client.patch(f"/api/movements/{m}", json={"qty": 4}, headers={"X-Branch": "Ernakulam"})
    assert r.status_code == 403 and "another branch" in r.json["error"]
    for role in ("staff", "viewer", "accounts"):
        client.post("/api/users", json={"username": role, "name": role, "password": "user-test-pass", "role": role, "branch": "Kakkanad"})
        u = app.test_client()
        assert u.post("/api/auth/login", json={"username": role, "password": "user-test-pass"}).status_code == 200
        assert edit(u, m, qty=4).status_code == 403
    assert not entry(client, p, m)["edited"]
    client.delete(f"/api/movements/{m}")
    r = edit(client, m, qty=4)
    assert r.status_code == 409 and "deleted meanwhile" in r.json["error"]


def test_a_failed_save_keeps_nothing(client, monkeypatch):
    p = product(client)
    m = move(client, "IN", p, 3)

    def broken(*a, **k):
        raise ValueError("no")
    monkeypatch.setattr(db, "json", SimpleNamespace(dumps=broken))
    assert edit(client, m, qty=9).status_code == 400
    monkeypatch.undo()
    assert (entry(client, p, m)["qty"], entry(client, p, m)["edited"]) == (3, False)
