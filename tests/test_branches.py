"""Each branch keeps its own stock; staff only see and record their own branch."""
import sqlite3

import pytest

from inventory import db
from inventory.app import create_app

PW = "admin-test-pass"
STAFF_PW = "staff-test-pass"

AT = {"place": "Kochi", "kind": "store"}


@pytest.fixture
def app(tmp_path):
    return create_app(str(tmp_path / "t.db"))


@pytest.fixture
def admin(app):
    a = app.test_client()
    assert a.post("/api/auth/setup", json={"username": "admin", "password": PW}).status_code == 201
    r = a.post("/api/products", json={"code": "882IN-NA", "description": "Valve"})
    assert r.status_code == 201
    return a


def staff(app, admin, username, branch):
    r = admin.post("/api/users", json={"username": username, "password": STAFF_PW, "branch": branch})
    assert r.status_code == 201, r.json
    c = app.test_client()
    assert c.post("/api/auth/login", json={"username": username, "password": STAFF_PW}).status_code == 200
    return c


def move(c, type_, qty, date="2026-12-16", **kw):
    reason = "New stock received" if type_ == "IN" else "Customer purchase"
    kw.setdefault("party", "Test party")
    kw.setdefault("voucher_no", "V-1")
    return c.post("/api/movements", json={"type": type_, "reason": reason, "date": date,
                                          "items": [{"product_id": 1, "qty": qty}], **kw})


def balance(c, **headers):
    return c.get("/api/products/1", headers=headers).json["balance"]


def test_two_branches_are_listed(admin):
    assert admin.get("/api/config").json["branches"] == ["Kakkanad", "Ernakulam"]
    assert admin.get("/api/auth/status").json["branches"] == ["Kakkanad", "Ernakulam"]


def test_staff_see_and_record_only_their_branch(app, admin):
    k = staff(app, admin, "kavya", "Kakkanad")
    e = staff(app, admin, "eby", "Ernakulam")
    assert move(k, "IN", 10).status_code == 201
    assert move(e, "IN", 3).status_code == 201
    assert balance(k) == 10 and balance(e) == 3
    # Each branch's stock limits its own sales.
    r = move(e, "OUT", 5)
    assert r.status_code == 409 and "Ernakulam" in r.json["error"]
    assert move(k, "OUT", 5).status_code == 201
    assert balance(k) == 5 and balance(e) == 3
    # History, ledger, summary and the inventory list are per branch.
    assert {m["branch"] for m in k.get("/api/movements").json["rows"]} == {"Kakkanad"}
    assert e.get("/api/movements").json["total"] == 1
    assert e.get("/api/ledger?product_id=1").json["closing"] == 3
    assert k.get("/api/summary").json["stock"]["units"] == 5
    assert e.get("/api/products").json[0]["balance"] == 3


def test_staff_cannot_reach_another_branch(app, admin):
    k = staff(app, admin, "kavya", "Kakkanad")
    move(staff(app, admin, "eby", "Ernakulam"), "IN", 3)
    # Asking for the other branch, in the header or the body, changes nothing.
    assert balance(k, **{"X-Branch": "Ernakulam"}) == 0
    assert move(k, "IN", 2, branch="Ernakulam").status_code == 201
    assert balance(admin, **{"X-Branch": "Ernakulam"}) == 3
    assert balance(admin, **{"X-Branch": "Kakkanad"}) == 2


def test_admin_chooses_a_branch_or_views_all(admin):
    k, e = {"X-Branch": "Kakkanad"}, {"X-Branch": "ernakulam"}  # not case-sensitive
    assert admin.post("/api/movements", headers=k, json={
        "type": "IN", "reason": "New stock received", "party": "Kohler", "voucher_no": "B1",
        "items": [{"product_id": 1, "qty": 4}]}).status_code == 201
    assert admin.post("/api/opening", headers=e, json={"product_id": 1, "qty": 6, "date": "2026-04-01"}).status_code == 200
    assert balance(admin, **k) == 4 and balance(admin, **e) == 6
    assert balance(admin) == 10  # all branches together
    # Recording needs one branch.
    r = admin.post("/api/movements", json={"type": "IN", "reason": "New stock received", "party": "K", "voucher_no": "B",
                                           "items": [{"product_id": 1, "qty": 1}]})
    assert r.status_code == 400 and "branch" in r.json["error"]
    assert admin.post("/api/opening", json={"product_id": 1, "qty": 1}).status_code == 400
    r = admin.get("/api/summary", headers={"X-Branch": "Nowhere"})
    assert r.status_code == 400 and r.json["bad_branch"] is True


def test_opening_is_per_branch(admin):
    k, e = {"X-Branch": "Kakkanad"}, {"X-Branch": "Ernakulam"}
    admin.post("/api/opening", headers=k, json={"product_id": 1, "qty": 5, "date": "2026-04-01"})
    admin.post("/api/opening", headers=e, json={"product_id": 1, "qty": 7, "date": "2026-04-01"})
    admin.post("/api/opening", headers=k, json={"product_id": 1, "qty": 8, "date": "2026-04-01"})  # replace
    assert balance(admin, **k) == 8 and balance(admin, **e) == 7


def test_admin_cannot_delete_another_branchs_entry_from_a_branch_view(admin):
    e = {"X-Branch": "Ernakulam"}
    admin.post("/api/opening", headers=e, json={"product_id": 1, "qty": 7, "date": "2026-04-01"})
    mid = admin.get("/api/movements", headers=e).json["rows"][0]["id"]
    assert admin.delete(f"/api/movements/{mid}", headers={"X-Branch": "Kakkanad"}).status_code == 403
    assert admin.delete(f"/api/movements/{mid}", headers=e).status_code == 200


def test_entries_saved_without_a_branch_belong_to_the_first(admin, tmp_path):
    # Entries from before branches existed have a blank branch. They are read
    # as Kakkanad and left as they are in the database.
    db = sqlite3.connect(str(tmp_path / "t.db"))
    db.execute("INSERT INTO movements (product_id, date, type, qty, branch) VALUES (1,'2026-04-01','OPENING',9,'')")
    db.commit()
    assert balance(admin, **{"X-Branch": "Kakkanad"}) == 9
    assert balance(admin, **{"X-Branch": "Ernakulam"}) == 0
    row = admin.get("/api/movements", headers={"X-Branch": "Kakkanad"}).json["rows"][0]
    assert row["branch"] == "Kakkanad"
    assert db.execute("SELECT branch FROM movements").fetchone()[0] == ""


def test_staff_need_a_branch_and_moving_them_signs_them_out(app, admin):
    r = admin.post("/api/users", json={"username": "x", "password": STAFF_PW, "role": "staff"})
    assert r.status_code == 400 and "branch" in r.json["error"]
    r = admin.post("/api/users", json={"username": "x", "password": STAFF_PW, "branch": "Nowhere"})
    assert r.status_code == 400
    k = staff(app, admin, "kavya", "Kakkanad")
    uid = [u for u in admin.get("/api/users").json if u["username"] == "kavya"][0]["id"]
    assert admin.patch(f"/api/users/{uid}", json={"branch": "Ernakulam"}).status_code == 200
    assert k.get("/api/summary").status_code == 401
    u = [u for u in admin.get("/api/users").json if u["username"] == "kavya"][0]
    assert u["branch"] == "Ernakulam"
    # Making them admin clears the branch: admins choose.
    assert admin.patch(f"/api/users/{uid}", json={"role": "admin"}).status_code == 200
    assert [u for u in admin.get("/api/users").json if u["id"] == uid][0]["branch"] == ""


def test_older_users_table_gets_the_branch_column(tmp_path):
    path = str(tmp_path / "old.db")
    db = sqlite3.connect(path)
    db.execute("CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, "
               "name TEXT NOT NULL DEFAULT '', password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'staff', "
               "active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT '')")
    db.commit()
    db.close()
    create_app(path)
    cols = [r[1] for r in sqlite3.connect(path).execute("PRAGMA table_info(users)")]
    assert "branch" in cols


def test_ledger_import_goes_to_the_chosen_branch(admin):
    import io
    import openpyxl
    wb = openpyxl.Workbook()
    for r in [["Vikas"], ["Ernakulam"], ["Stock Ledger"], ["From: x To: y    Product: Valve [882IN-NA]"],
              ["SNo", "Date", "Voucher No", "Branch", "Party", "SKU", "Receipts Quantity", "Issues Quantity", "Balance"],
              [1, "01-04-2026", "", "", "", "Balance b/f", 5, None, 5],
              [2, "02-04-2026", "V1", "Kakkanad", "Ravi", "Nos", None, 2, 3]]:
        wb.active.append(r)
    buf = io.BytesIO(); wb.save(buf); buf.seek(0)
    r = admin.post("/api/import/ledger", headers={"X-Branch": "Ernakulam"}, data={"file": (buf, "l.xlsx")})
    assert r.status_code == 200 and r.json["branch"] == "Ernakulam" and r.json["balance"] == 3
    assert balance(admin, **{"X-Branch": "Ernakulam"}) == 3
    assert balance(admin, **{"X-Branch": "Kakkanad"}) == 0


def test_admin_adds_renames_and_removes_branches(app, admin):
    r = admin.get("/api/branches").json
    assert [(b["name"], b["is_default"]) for b in r] == [("Kakkanad", True), ("Ernakulam", False)]
    # Add a third branch: it works like the others straight away.
    assert admin.post("/api/branches", json={"name": "  Aluva  ", **AT}).status_code == 201
    assert admin.get("/api/config").json["branches"] == ["Kakkanad", "Ernakulam", "Aluva"]
    assert admin.post("/api/branches", json={"name": "aluva", **AT}).status_code == 400   # already there
    assert admin.post("/api/branches", json={"name": "", **AT}).status_code == 400
    a = staff(app, admin, "anu", "Aluva")
    assert move(a, "IN", 4).status_code == 201
    assert balance(admin, **{"X-Branch": "Aluva"}) == 4
    # Rename: its entries and staff follow the new name; nothing else changes.
    bid = [b["id"] for b in admin.get("/api/branches").json if b["name"] == "Aluva"][0]
    r = admin.patch(f"/api/branches/{bid}", json={"name": "Aluva Showroom"})
    assert r.status_code == 200 and r.json["relabelled"] == 1
    assert balance(admin, **{"X-Branch": "Aluva Showroom"}) == 4
    assert a.get("/api/auth/status").json["user"]["branch"] == "Aluva Showroom"
    assert balance(a) == 4
    row = admin.get("/api/movements", headers={"X-Branch": "Aluva Showroom"}).json["rows"][0]
    assert (row["qty"], row["date"], row["party"]) == (4, "2026-12-16", "Test party")
    # A branch with entries or staff can't be removed; an empty one can.
    r = admin.delete(f"/api/branches/{bid}")
    assert r.status_code == 400 and "1 stock entries" in r.json["error"]
    assert admin.post("/api/branches", json={"name": "Temp", **AT}).status_code == 201
    tid = [b["id"] for b in admin.get("/api/branches").json if b["name"] == "Temp"][0]
    assert admin.delete(f"/api/branches/{tid}").status_code == 200
    assert "Temp" not in admin.get("/api/config").json["branches"]
    default = admin.get("/api/branches").json[0]["id"]
    assert admin.delete(f"/api/branches/{default}").status_code == 400


def test_renaming_the_default_branch_keeps_unlabelled_entries(admin, tmp_path):
    db = sqlite3.connect(str(tmp_path / "t.db"))
    db.execute("INSERT INTO movements (product_id, date, type, qty, branch) VALUES (1,'2026-04-01','OPENING',9,'')")
    db.commit()
    kid = admin.get("/api/branches").json[0]["id"]
    assert admin.patch(f"/api/branches/{kid}", json={"name": "Kakkanad Main"}).status_code == 200
    assert balance(admin, **{"X-Branch": "Kakkanad Main"}) == 9
    assert db.execute("SELECT branch FROM movements").fetchone()[0] == ""   # the old row is untouched


def test_branches_have_a_place_and_a_type(app, admin, tmp_path):
    def rows():
        return {b["name"]: (b["place"], b["kind"], b["id"]) for b in admin.get("/api/branches").json}

    add = lambda **b: admin.post("/api/branches", json=b)  # noqa: E731
    assert add(name="Aluva").status_code == 400
    assert add(name="Aluva", place="Aluva").status_code == 400
    assert add(name="Aluva", place=" ", kind="store").status_code == 400
    assert add(name="Aluva", place="Aluva", kind="shop").status_code == 400
    assert "Aluva" not in rows()
    assert add(name="Aluva Godown", place="  aluva ", kind="warehouse").status_code == 201
    assert add(name="Aluva Shop", place="ALUVA", kind="store").status_code == 201
    assert rows()["Aluva Shop"][:2] == ("aluva", "store")            # joins the place already there
    bid = rows()["Aluva Shop"][2]
    k = staff(app, admin, "anu", "Aluva Shop")
    assert move(k, "IN", 4).status_code == 201
    url = f"/api/branches/{bid}"
    r = admin.patch(url, json={"name": "Aluva Shop", "place": "Kochi", "kind": "warehouse"})
    assert r.status_code == 200 and r.json["relabelled"] == 0
    assert rows()["Aluva Shop"][:2] == ("Kochi", "warehouse") and balance(k) == 4
    assert admin.patch(url, json={"kind": "other"}).status_code == 400
    # A new name that is taken changes nothing at all.
    assert admin.patch(url, json={"name": "Aluva Godown", "place": "Thrissur"}).status_code == 400
    assert rows()["Aluva Shop"][0] == "Kochi"
    assert admin.patch(url, json={"name": "Aluva Main"}).status_code == 200
    assert rows()["Aluva Main"][:2] == ("Kochi", "warehouse") and balance(k) == 4
    assert admin.get("/api/auth/status").json["branch_details"]["Aluva Main"] == {"place": "Kochi", "kind": "warehouse"}
    assert k.get("/api/auth/status").json["branch_details"] == {}
    assert k.patch(url, json={"kind": "store"}).status_code == 403
    assert admin.delete(f"/api/branches/{rows()['Aluva Godown'][2]}").status_code == 200


def test_known_branches_get_their_place_once(admin):
    ids = [b["id"] for b in admin.get("/api/branches").json]
    c = db.connect(admin.application.config["DB_PATH"])
    with db.tx(c):
        c.execute("DELETE FROM branch_details")
        c.execute("UPDATE branches SET name = 'KKD - CP STORE' WHERE id = ?", (ids[0],))
        c.execute("UPDATE branches SET name = 'EKM - HO' WHERE id = ?", (ids[1],))
        for n in ("EKM - KASBA", "THAMMANAM", "KKD - GODOWN", "Somewhere"):
            c.execute("INSERT INTO branches (name, is_default) VALUES (?, 0)", (n,))
    db.fill_branch_details(c)
    got = {b["name"]: (b["place"], b["kind"]) for b in admin.get("/api/branches").json}
    assert got == {"KKD - CP STORE": ("Kakkanad", "store"), "KKD - GODOWN": ("Kakkanad", "warehouse"),
                   "EKM - HO": ("Ernakulam", "store"), "EKM - KASBA": ("Ernakulam", "store"),
                   "THAMMANAM": ("Ernakulam", "store"), "Somewhere": ("", "")}
    # Changed by the admin: starting again leaves it alone.
    assert admin.patch(f"/api/branches/{ids[1]}", json={"kind": "warehouse"}).status_code == 200
    db.fill_branch_details(c)
    c.close()
    assert {b["name"]: b["kind"] for b in admin.get("/api/branches").json}["EKM - HO"] == "warehouse"


def test_only_admins_manage_branches(app, admin):
    k = staff(app, admin, "kavya", "Kakkanad")
    assert k.get("/api/branches").status_code == 403
    assert k.post("/api/branches", json={"name": "X"}).status_code == 403
    assert k.patch("/api/branches/1", json={"name": "X"}).status_code == 403
    assert k.delete("/api/branches/2").status_code == 403


def test_five_branches_with_one_products_stock_in_each(app, admin):
    old = {b["name"]: b["id"] for b in admin.get("/api/branches").json}
    k = staff(app, admin, "kavya", "Kakkanad")
    move(k, "IN", 1)
    # The older two are renamed (stock and staff move along), the rest added.
    assert admin.patch(f"/api/branches/{old['Kakkanad']}", json={"name": "KKD - CP STORE"}).status_code == 200
    assert admin.patch(f"/api/branches/{old['Ernakulam']}", json={"name": "EKM - HO"}).status_code == 200
    for n in ("EKM - KASBA", "THAMMANAM", "KKD - GODOWN"):
        assert admin.post("/api/branches", json={"name": n, **AT}).status_code == 201
    for n, qty in (("EKM - HO", 5), ("EKM - KASBA", 5), ("THAMMANAM", 2), ("KKD - GODOWN", 9)):
        move(staff(app, admin, n.split()[-1].lower() + "user", n), "IN", qty)
    g = app.test_client()
    g.post("/api/auth/login", json={"username": "godownuser", "password": STAFF_PW})
    move(g, "OUT", 2)
    p = admin.get("/api/products/1").json
    assert {b["branch"]: b["balance"] for b in p["by_branch"]} == {
        "KKD - CP STORE": 1, "EKM - HO": 5, "EKM - KASBA": 5, "THAMMANAM": 2, "KKD - GODOWN": 7}
    assert p["balance"] == 20 == sum(b["balance"] for b in p["by_branch"])
    # Staff get only their own figure, whatever they ask for; so does an admin inside one branch.
    for h in ({}, {"X-Branch": "EKM - HO"}):
        s = g.get("/api/products/1", headers=h).json
        assert s["balance"] == 7 and "by_branch" not in s
    assert "by_branch" not in admin.get("/api/products/1", headers={"X-Branch": "THAMMANAM"}).json
    assert k.get("/api/products/1").json["balance"] == 1
    # Staff can count their own rack but not delete a saved count.
    r = g.post("/api/stock-count", json={"rack": "R1", "counted_by": "G", "items": [{"product_id": 1, "counted": 6}]})
    assert r.status_code == 201
    assert k.get(f"/api/stock-counts/{r.json['id']}").status_code == 404
    assert g.delete(f"/api/stock-counts/{r.json['id']}").status_code == 403
    assert admin.delete(f"/api/stock-counts/{r.json['id']}").status_code == 200


def test_view_only_login(app, admin):
    move(staff(app, admin, "kavya", "Kakkanad"), "IN", 4)
    move(staff(app, admin, "eby", "Ernakulam"), "IN", 3)
    def add(username, branch=""):
        assert admin.post("/api/users", json={"username": username, "password": STAFF_PW, "role": "viewer",
                                              "branch": branch}).status_code == 201
        c = app.test_client()
        r = c.post("/api/auth/login", json={"username": username, "password": STAFF_PW})
        assert r.json["user"]["role"] == "viewer"
        return c
    v = add("view")
    assert v.get("/api/products").json[0]["balance"] == 7
    p = v.get("/api/products/1").json
    assert p["balance"] == 7 and {b["branch"]: b["balance"] for b in p["by_branch"]} == {"Kakkanad": 4, "Ernakulam": 3}
    assert v.get("/api/products", headers={"X-Branch": "Ernakulam"}).json[0]["balance"] == 3
    assert v.get("/api/lookup?code=882IN-NA").status_code == 200
    # Every other route of the app is refused, reading or writing.
    allowed = {("GET", "/api/config"), ("GET", "/api/products"), ("GET", "/api/products/1"), ("GET", "/api/lookup"), ("GET", "/api/brands"),
               ("POST", "/api/auth/logout"), ("GET", "/api/auth/status"), ("POST", "/api/auth/login"), ("POST", "/api/auth/setup")}
    tried = 0
    for rule in app.url_map.iter_rules():
        path = rule.rule
        for a in rule.arguments:
            path = path.replace(f"<int:{a}>", "1").replace(f"<path:{a}>", "x").replace(f"<{a}>", "x")
        for m in rule.methods - {"HEAD", "OPTIONS"}:
            if path.startswith("/api/") and (m, path) not in allowed:
                assert v.open(path, method=m, json={}).status_code == 403, (m, path)
                tried += 1
    assert tried > 40
    # Limited to one branch: only that one, whatever is asked.
    one = add("viewkkd", "Kakkanad")
    r = one.get("/api/products/1", headers={"X-Branch": "Ernakulam"}).json
    assert r["balance"] == 4 and "by_branch" not in r
    # Listed as view only; changing the role signs it out and takes effect.
    users = {u["username"]: u for u in admin.get("/api/users").json}
    assert users["view"]["role"] == "viewer" and users["kavya"]["role"] == "staff"
    url = f"/api/users/{users['viewkkd']['id']}"
    assert admin.patch(url, json={"password": "another-pass"}).status_code == 200
    assert {u["username"]: u["role"] for u in admin.get("/api/users").json}["viewkkd"] == "viewer"
    assert admin.patch(url, json={"role": "staff"}).status_code == 200
    assert one.get("/api/products").status_code == 401
    assert admin.patch(f"/api/users/{users['kavya']['id']}", json={"role": "viewer", "branch": ""}).status_code == 200
    assert {u["username"]: (u["role"], u["branch"]) for u in admin.get("/api/users").json}["kavya"] == ("viewer", "")


def test_admin_removes_a_user(app, admin):
    k = staff(app, admin, "kavya", "Kakkanad")
    move(k, "IN", 4)
    admin.post("/api/users", json={"username": "view", "password": STAFF_PW, "role": "viewer"})
    ids = {u["username"]: u["id"] for u in admin.get("/api/users").json}
    assert k.delete(f"/api/users/{ids['view']}").status_code == 403
    assert admin.delete(f"/api/users/{ids['admin']}").status_code == 400     # not yourself
    for name in ("kavya", "view"):
        assert admin.delete(f"/api/users/{ids[name]}").json == {"removed": name}
    assert admin.delete(f"/api/users/{ids['kavya']}").status_code == 400     # already gone
    # Signed out at once, can't sign in again; the stock they entered stays.
    assert k.get("/api/products").status_code == 401
    assert app.test_client().post("/api/auth/login", json={"username": "kavya", "password": STAFF_PW}).status_code == 401
    assert balance(admin) == 4
    assert [u["username"] for u in admin.get("/api/users").json] == ["admin"]
    # The username is free again, and nothing of the old account carries over.
    k2 = staff(app, admin, "view", "Kakkanad")
    assert k2.get("/api/auth/status").json["user"]["role"] == "staff"
