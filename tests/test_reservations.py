import datetime as dt
import io

import openpyxl

from inventory import db
from tests.test_inventory import client, master, move, pid  # noqa: F401

TODAY = dt.date.today()
D = TODAY.isoformat()


def day(n):
    return (TODAY + dt.timedelta(days=n)).isoformat()


def setup(client, qty=20):
    master(client)
    a = pid(client, "882IN-NA")
    assert move(client, "IN", D, [{"product_id": a, "qty": qty}]).status_code == 201
    return a


def reserve(client, items, **kw):
    b = {"customer": "Anil", "executive": "Ravi", "items": [{"product_id": p, "qty": q} for p, q in items], **kw}
    return client.post("/api/reservations", json=b)


def rows(client, **q):
    return client.get("/api/reservations", query_string=q).json


def product(client, p):
    return client.get(f"/api/products/{p}").json


def test_reserve_shows_and_defaults_to_three_days(client):
    a = setup(client)
    assert reserve(client, [(a, 10)]).status_code == 201
    p = product(client, a)
    assert (p["balance"], p["reserved"]) == (20, 10)          # stock itself has not moved
    assert [x["reserved"] for x in client.get("/api/products").json if x["id"] == a] == [10]
    r = rows(client, product_id=a)[0]
    assert (r["customer"], r["executive"], r["qty"], r["reserved_until"], r["days"], r["state"]) == \
        ("Anil", "Ravi", 10, day(3), 3, "active")
    assert reserve(client, [(a, 11)]).status_code == 409       # only 10 free
    assert reserve(client, [(a, 6), (a, 5)]).status_code == 409
    assert reserve(client, [(a, 1)], customer=" ").status_code == 400
    assert reserve(client, [(a, 1)], executive="").status_code == 400
    assert reserve(client, [(a, 1)], reserved_until=day(-1)).status_code == 400
    assert product(client, a)["reserved"] == 10


def test_collecting_by_stock_out(client):
    a = setup(client)
    b = pid(client, "1237064")
    move(client, "IN", D, [{"product_id": b, "qty": 5}])
    no = reserve(client, [(a, 10), (b, 2)]).json["no"]
    assert {r["no"] for r in rows(client)} == {no}
    # Part of it goes: the rest stays reserved.
    r = move(client, "OUT", D, [{"product_id": a, "qty": 4}], party="Anil", reservation=no)
    assert r.status_code == 201
    assert (product(client, a)["balance"], product(client, a)["reserved"]) == (16, 6)
    # The rest, with 1 extra of a.
    r2 = move(client, "OUT", D, [{"product_id": a, "qty": 7}, {"product_id": b, "qty": 2}], reservation=no)
    assert r2.status_code == 201
    assert (product(client, a)["balance"], product(client, a)["reserved"]) == (9, 0)
    assert {x["state"] for x in rows(client)} == {"collected"}
    assert move(client, "OUT", D, [{"product_id": a, "qty": 1}], reservation=no).status_code == 400
    assert product(client, a)["balance"] == 9                  # nothing saved by the refused one
    # An admin deletes a wrong stock out: the reservation is open again.
    assert client.delete(f"/api/movements/{r.json['ids'][0]}").status_code == 200
    assert (product(client, a)["balance"], product(client, a)["reserved"]) == (13, 4)
    client.post("/api/movements/delete", json={"ids": r2.json["ids"]})
    assert (product(client, a)["balance"], product(client, a)["reserved"]) == (20, 10)


def test_wrong_product_does_not_collect(client):
    a = setup(client)
    b = pid(client, "1237064")
    move(client, "IN", D, [{"product_id": b, "qty": 5}])
    no = reserve(client, [(a, 3)]).json["no"]
    assert move(client, "OUT", D, [{"product_id": b, "qty": 1}], reservation=no).status_code == 400
    assert product(client, b)["balance"] == 5


def test_other_customer_and_reserved_stock(client):
    a = setup(client, 4)
    reserve(client, [(a, 4)])
    out = [{"product_id": a, "qty": 2}]
    r = move(client, "OUT", D, out)
    assert r.status_code == 409 and r.json["reserved"][0]["held_for"][0]["customer"] == "Anil"
    assert product(client, a)["balance"] == 4
    # Staff decide to use it: the reservation stays 4 and is short by 2 …
    assert move(client, "OUT", D, out, use_reserved=True).status_code == 201
    r = rows(client, state="open")[0]
    assert (r["remaining"], r["short"]) == (4, 2)
    assert "Used reserved stock" in client.get("/api/movements?type=OUT").json["rows"][0]["remarks"]
    # … until new stock arrives.
    move(client, "IN", D, out)
    assert rows(client, state="open")[0]["short"] == 0
    # Selling more than the register has still needs "sell anyway" as well.
    many = [{"product_id": a, "qty": 9}]
    assert move(client, "OUT", D, many, use_reserved=True).status_code == 409
    assert move(client, "OUT", D, many, early=True).status_code == 409
    assert move(client, "OUT", D, many, early=True, use_reserved=True).status_code == 201


def test_one_reservation_cannot_take_anothers(client):
    a = setup(client, 5)
    no = reserve(client, [(a, 2)]).json["no"]
    reserve(client, [(a, 3)], customer="Biju")
    r = move(client, "OUT", D, [{"product_id": a, "qty": 3}], reservation=no)
    assert r.status_code == 409 and [h["customer"] for h in r.json["reserved"][0]["held_for"]] == ["Biju"]
    assert move(client, "OUT", D, [{"product_id": a, "qty": 2}], reservation=no).status_code == 201


def test_edit_and_cancel(client):
    a = setup(client, 5)
    reserve(client, [(a, 4)])
    rid = rows(client)[0]["id"]
    edit = lambda **kw: client.patch(f"/api/reservations/{rid}", json=kw).status_code
    assert edit(qty=2) == 200 and product(client, a)["reserved"] == 2
    assert edit(qty=6) == 409 and edit(qty=0) == 400
    assert edit(qty=5, reserved_until=day(10), customer="Anil K") == 200
    r = rows(client)[0]
    assert (r["qty"], r["days"], r["customer"]) == (5, 10, "Anil K")
    move(client, "OUT", D, [{"product_id": a, "qty": 1}], reservation=r["no"])
    assert edit(qty=0) == 400
    assert client.post(f"/api/reservations/{rid}/cancel").status_code == 200
    assert product(client, a)["reserved"] == 0 and rows(client)[0]["state"] == "cancelled"
    assert edit(qty=2) == 400


def test_date_passed_keeps_holding_until_staff_decide(client):
    a = setup(client, 5)
    reserve(client, [(a, 4)])
    rid = rows(client)[0]["id"]
    c = db.connect(client.application.config["DB_PATH"])
    c.execute("UPDATE reservations SET reserved_on = ?, reserved_until = ? WHERE id = ?", (day(-4), day(-1), rid))
    c.commit()
    c.close()
    assert [r["id"] for r in rows(client, state="overdue")] == [rid]
    assert product(client, a)["reserved"] == 4
    assert client.patch(f"/api/reservations/{rid}", json={"qty": 3}).status_code == 200   # the old date may stay
    assert client.patch(f"/api/reservations/{rid}", json={"reserved_until": day(3)}).status_code == 200
    assert rows(client, state="overdue") == []


def test_branches_staff_and_viewers(client):
    a = setup(client)
    client.post("/api/branches", json={"name": "Kaloor", "place": "Kochi", "kind": "store"})
    reserve(client, [(a, 4)])
    rid = rows(client)[0]["id"]
    for u, role, br in (("other", "staff", "Kaloor"), ("mine", "staff", "Kakkanad"), ("look", "viewer", "")):
        assert client.post("/api/users", json={"username": u, "name": u, "password": "a-test-pass-1",
                                               "role": role, "branch": br}).status_code == 201

    def login(u):
        c = client.application.test_client()
        assert c.post("/api/auth/login", json={"username": u, "password": "a-test-pass-1"}).status_code == 200
        return c

    other, mine, look = login("other"), login("mine"), login("look")
    assert rows(other) == [] and other.patch(f"/api/reservations/{rid}", json={"qty": 1}).status_code == 400
    assert other.post(f"/api/reservations/{rid}/cancel").status_code == 400
    assert mine.patch(f"/api/reservations/{rid}", json={"qty": 3}).status_code == 200
    # View only: the number, not the customer.
    assert product(look, a)["reserved"] == 3 and look.get("/api/reservations").status_code == 403
    client.environ_base.pop("HTTP_X_BRANCH")
    assert {b["branch"]: b["reserved"] for b in product(client, a)["by_branch"]} == {"Kakkanad": 3, "Ernakulam": 0, "Kaloor": 0}
    assert len(rows(client)) == 1 and reserve(client, [(a, 1)]).status_code == 400
    # Renaming the branch keeps its reservations.
    b = next(x for x in client.get("/api/branches").json if x["name"] == "Kakkanad")
    assert client.patch(f"/api/branches/{b['id']}", json={"name": "KKD"}).status_code == 200
    assert rows(client)[0]["branch"] == "KKD"
    assert client.post("/api/products/delete", json={"ids": [a]}).json["deleted"] == []


def test_overview_counts_reserved_stock(client):
    a = setup(client)
    held = lambda: client.get("/api/summary").json["reserved"]  # noqa: E731
    assert held() == {"units": 0, "products": 0}
    reserve(client, [(a, 3)])
    reserve(client, [(a, 2)], customer="Binu")
    assert held() == {"units": 5, "products": 1}
    client.environ_base["HTTP_X_BRANCH"] = "Ernakulam"
    assert held() == {"units": 0, "products": 0}               # another branch
    client.environ_base.pop("HTTP_X_BRANCH")
    assert held() == {"units": 5, "products": 1}               # all branches
    client.environ_base["HTTP_X_BRANCH"] = "Kakkanad"
    first, second = [r["id"] for r in rows(client)]
    assert client.post(f"/api/reservations/{first}/cancel").status_code == 200
    no = next(r["no"] for r in rows(client) if r["id"] == second)
    assert move(client, "OUT", D, [{"product_id": a, "qty": 1}], reservation=no).status_code == 201
    assert held() == {"units": 2, "products": 1}               # one collected, two released
    assert held()["units"] == sum(r["remaining"] for r in rows(client, state="open"))


def test_report_and_suggestions(client):
    a = setup(client)
    reserve(client, [(a, 4)])
    reserve(client, [(a, 2)], customer="Biju", executive="Meera")
    assert [r["customer"] for r in rows(client, q="meera")] == ["Biju"]
    assert rows(client, **{"to": day(-1)}) == []
    ws = openpyxl.load_workbook(io.BytesIO(client.get("/api/reservations.xlsx?state=open").data)).active
    data = list(ws.values)
    assert data[2][0] == "Stock Reservation Report" and data[4][1:3] == ("Sales Executive", "Customer")
    assert [d[1] for d in data[5:7]] == ["Meera", "Ravi"] and data[7][8:10] == ("Total", 6)
    assert set(client.get("/api/parties?kind=executive").json) == {"Ravi", "Meera"}
    assert "Biju" in client.get("/api/parties?kind=customer&q=bij").json


def test_movement_history_shows_reservations(client):
    a = setup(client)
    no = reserve(client, [(a, 10)], reserved_until=day(5)).json["no"]
    rid = rows(client)[0]["id"]
    client.patch(f"/api/reservations/{rid}", json={"qty": 6})
    client.patch(f"/api/reservations/{rid}", json={"qty": 8, "customer": "Anil K"})
    out = move(client, "OUT", D, [{"product_id": a, "qty": 3}], reservation=no).json["ids"][0]
    client.post(f"/api/reservations/{rid}/cancel")
    h = client.get("/api/movements").json
    assert h["total"] == 6 and h["total"] == len(h["rows"])
    seen = sorted((m["type"], m["qty"], m["handed_over"]) for m in h["rows"])
    assert seen == [("IN", 20, False), ("OUT", 3, True), ("RELEASED", 4, False), ("RELEASED", 5, False),
                    ("RESERVED", 2, False), ("RESERVED", 10, False)]
    made = next(m for m in h["rows"] if m["qty"] == 10)
    assert (made["reason"], made["party"], made["executive"]) == ("Reserved", "Anil K", "Ravi")
    assert dt.date.fromisoformat(day(5)).strftime("%d-%m-%Y") in made["remarks"]
    total = lambda **q: client.get("/api/movements", query_string=q).json["total"]
    assert (total(type="IN"), total(type="OUT"), total(type="RESERVE"), total(q="ravi")) == (1, 1, 5, 4)
    # The ledger and the balance hold only real stock movements.
    led = client.get(f"/api/ledger?product_id={a}").json
    assert len(led["rows"]) == 2 and led["closing"] == 17 and led["rows"][1]["handed_over"]
    # Excel: not in the receipts / issues totals.
    data = list(openpyxl.load_workbook(io.BytesIO(client.get("/api/movements.xlsx").data)).active.values)
    assert data[-1][7:10] == ("Total", 20, 3)
    assert [d[11] for d in data[5:-1] if d[11]].count(10) == 1
    # Reservation rows can't be deleted from the history.
    assert client.delete(f"/api/movements/{made['id']}").status_code >= 400
    client.delete(f"/api/movements/{out}")
    assert total() == 5


def test_reservations_made_before_the_log(client):
    a = setup(client)
    reserve(client, [(a, 4)])
    reserve(client, [(a, 2)])
    client.post(f"/api/reservations/{rows(client)[0]['id']}/cancel")
    from inventory import reservations
    c = db.connect(client.application.config["DB_PATH"])
    c.execute("DELETE FROM reservation_log")
    c.commit()
    reservations.backfill(c)
    reservations.backfill(c)
    c.commit()
    c.close()
    h = client.get("/api/movements?type=RESERVE").json["rows"]
    assert sorted((m["type"], m["qty"]) for m in h) == [("RELEASED", 2), ("RESERVED", 2), ("RESERVED", 4)]


def remove(client, ids, **headers):
    return client.post("/api/reservations/delete", json={"ids": ids}, headers=headers)


def test_only_finished_reservations_are_deleted(client):
    a = setup(client)
    collected, cancelled, part, open_ = [reserve(client, [(a, n)]).json["no"] for n in (2, 3, 4, 5)]
    for no, qty in ((collected, 2), (part, 1)):
        assert move(client, "OUT", D, [{"product_id": a, "qty": qty}], reservation=no).status_code == 201
    for no in (cancelled, part):
        assert client.post(f"/api/reservations/{no}/cancel").status_code == 200
    before = product(client, a)
    assert (before["balance"], before["reserved"]) == (17, 5)
    entries = [m["id"] for m in client.get("/api/movements").json["rows"] if m["id"] > 0]
    r = remove(client, [collected, cancelled, part, open_, 9999])
    assert r.status_code == 200 and r.json == {"deleted": 3, "kept": 1}
    assert [x["id"] for x in rows(client)] == [open_]
    after = product(client, a)
    assert (after["balance"], after["reserved"]) == (17, 5)
    history = client.get("/api/movements").json["rows"]
    assert [m["id"] for m in history if m["id"] > 0] == entries           # the stock entries stay
    assert [m["qty"] for m in history if m["type"] in ("RESERVED", "RELEASED")] == [5]
    # Its stock out is deleted later: the pieces come back as free stock.
    out = next(m["id"] for m in history if m["type"] == "OUT" and m["qty"] == 2)
    assert client.delete(f"/api/movements/{out}").status_code == 200
    assert (product(client, a)["balance"], product(client, a)["reserved"]) == (19, 5)
    # Reservations made afterwards are not mixed up with the deleted ones.
    no = reserve(client, [(a, 1)]).json["no"]
    assert no != open_ and [x["qty"] for x in rows(client) if x["no"] == no] == [1]
    assert remove(client, []).status_code == 400


def test_a_reservation_that_opened_again_is_kept(client):
    a = setup(client)
    no = reserve(client, [(a, 2)]).json["no"]
    move(client, "OUT", D, [{"product_id": a, "qty": 2}], reservation=no)
    assert rows(client)[0]["state"] == "collected"
    out = next(m["id"] for m in client.get("/api/movements").json["rows"] if m["type"] == "OUT")
    client.delete(f"/api/movements/{out}")
    assert remove(client, [no]).json == {"deleted": 0, "kept": 1}


def test_deleting_stays_in_the_branch(client):
    a = setup(client)
    no = reserve(client, [(a, 2)]).json["no"]
    client.post(f"/api/reservations/{no}/cancel")
    assert remove(client, [no], **{"X-Branch": "Ernakulam"}).json == {"deleted": 0, "kept": 0}
    assert len(rows(client)) == 1
    assert remove(client, [no]).json == {"deleted": 1, "kept": 0}


def test_many_are_deleted_together_or_not_at_all(client, monkeypatch):
    from inventory import reservations
    a = setup(client)
    c = db.connect(client.application.config["DB_PATH"])
    with db.tx(c):
        for i in range(0, 2000, 400):
            c.execute("INSERT INTO reservations (no, branch, product_id, customer, executive, qty, reserved_on, reserved_until, "
                      "status, created_at, updated_at) VALUES " + ", ".join([f"(?, 'Kakkanad', {a}, 'Old', 'Ravi', 1, ?, ?, 'cancelled', ?, ?)"] * 400),
                      [v for n in range(400) for v in (i + n + 1, D, D, D, D)])
    reservations.backfill(c)
    ids = [r["id"] for r in rows(client)]
    assert len(ids) == 2000
    monkeypatch.setattr(db, "BATCH", 1500)
    real, calls = reservations.TAKEN, []

    class Breaks:   # the second batch fails
        def __str__(self):
            calls.append(1)
            if len(calls) == 2:
                raise ValueError("stopped")
            return real
    monkeypatch.setattr(reservations, "TAKEN", Breaks())
    assert remove(client, ids).status_code == 400
    monkeypatch.undo()
    assert len(rows(client)) == 2000
    assert remove(client, ids).json == {"deleted": 2000, "kept": 0}
    assert c.execute("SELECT COUNT(*) FROM reservation_log").fetchone()[0] == 0
    c.close()


def test_only_an_admin_deletes_reservations(client):
    a = setup(client)
    no = reserve(client, [(a, 2)]).json["no"]
    client.post(f"/api/reservations/{no}/cancel")
    for role, br in (("staff", "Kakkanad"), ("viewer", ""), ("accounts", "")):
        assert client.post("/api/users", json={"username": role, "name": role, "password": "a-test-pass-1",
                                               "role": role, "branch": br}).status_code == 201
        c = client.application.test_client()
        assert c.post("/api/auth/login", json={"username": role, "password": "a-test-pass-1"}).status_code == 200
        assert remove(c, [no]).status_code == 403
    assert len(rows(client)) == 1
