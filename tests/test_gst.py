"""GST comparison and the accounts login (specs/005). Suppliers here are invented."""
import datetime as dt
import io

import openpyxl
import pytest

from inventory import db
from inventory.app import create_app

PW = "admin-test-pass"
USER_PW = "accounts-test-pass"
A, B = "32AAAAA0000A1Z5", "29BBBBB0000B1Z3"


def xlsx(*tabs):
    wb = openpyxl.Workbook()
    wb.remove(wb.active)
    for title, rows in tabs:
        ws = wb.create_sheet(title)
        for r in rows:
            ws.append(r)
        for row in ws.iter_rows():
            for cell in row:
                if cell.data_type == "f":
                    cell.data_type = "s"
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def inv(gstin, no, date, taxable, igst=0, cgst=0, sgst=0, rc="No", name="Supplier"):
    return [gstin, name, no, "Regular", date, taxable + igst + cgst + sgst, "Kerala", rc, taxable, igst, cgst, sgst, 0]


def official(invoices=(), notes=(), amended=()):
    """Laid out like the GST website's file: two header rows and a tab per kind."""
    tax = ["Integrated Tax(₹)", "Central Tax(₹)", "State/UT Tax(₹)", "Cess(₹)"]
    return xlsx(
        ("Read me", [["Goods and Services Tax"]]),
        ("B2B", [["Goods and Services Tax  - GSTR-2B"], [], [], ["Taxable inward supplies"],
                 ["GSTIN of supplier", "Trade/Legal name", "Invoice Details", None, None, None, "Place of supply",
                  "Supply Attract Reverse Charge", "Taxable Value (₹)", "Tax Amount"],
                 [None, None, "Invoice number", "Invoice type", "Invoice Date", "Invoice Value(₹)", None, None, None, *tax],
                 *invoices]),
        ("B2BA", [["Amendments"], ["Original Details", None, "Revised Details"],
                  ["Invoice number", "Invoice Date", "GSTIN of supplier", "Trade/Legal name", "Invoice Details", None, None, None,
                   "Place of supply", "Supply Attract Reverse Charge", "Taxable Value (₹)", "Tax Amount"],
                  [None, None, None, None, "Invoice number", "Invoice type", "Invoice Date", "Invoice Value(₹)", None, None, None, *tax],
                  *[["OLD-1", "01/10/2026", *r] for r in amended]]),
        ("Cr Nt", [["GSTIN of supplier", "Trade/Legal name", "Credit note/Debit note details", None, None, None, None,
                    "Place of supply", "Supply Attract Reverse Charge", "Taxable Value (₹)", "Tax Amount"],
                   [None, None, "Note number", "Note type", "Note Supply type", "Note date", "Note Value (₹)", None, None, None, *tax],
                   *[[r[0], r[1], r[2], kind, "Regular", r[4], r[5], "Kerala", "No", *r[8:]] for kind, r in notes]]))


def bill(gstin, no, date, taxable, igst=None, cgst=None, sgst=None, voucher="V1", branch="MAIN", name="Our supplier"):
    d = dt.datetime.strptime(date, "%d/%m/%Y")
    return [1, d, voucher, "Purchase Vouchers", branch, f"{gstin} ", name, taxable, cgst, sgst, igst, f"{no}      ", d]


OWN_HEAD = ["SNo", "Date", "Voucher No", "Transaction Type", "Branch", "PartyGSTIN", "Party Account", "Taxable Value", "CGST", "SGST",
            "IGST", "Supplier Bill No", "Supplier Bill Date"]


def own(*bills):
    return xlsx(("Sheet", [["Vikas Sanitary Stores"], ["GST Input Listing"], OWN_HEAD, *bills,
                           [None] * 7 + [999, 9, 9, 9], ["Date  : 21-12-2026"], ["User Name : X"]]))


@pytest.fixture
def app(tmp_path):
    return create_app(str(tmp_path / "t.db"))


@pytest.fixture
def admin(app):
    c = app.test_client()
    assert c.post("/api/auth/setup", json={"username": "admin", "password": PW}).status_code == 201
    return c


def send(c, a, b, **form):
    return c.post("/api/gst/compare", data={
        "official": (io.BytesIO(a), "a.xlsx"), "own": (io.BytesIO(b), "b.xlsx"), **form}, content_type="multipart/form-data")


def groups(c, a, b, **form):
    r = send(c, a, b, **form)
    assert r.status_code == 200, r.json
    j = r.json
    # Every transaction is in exactly one group (SC-002).
    rows = [x for g in j["groups"].values() for x in g]
    assert sum(x["official"] is not None for x in rows) == j["official"]["count"]
    assert sum(x["own"] is not None for x in rows) == j["own"]["count"]
    return j, {g: [(x["official"] or x["own"])["number"] for x in v] for g, v in j["groups"].items() if v}


def user(app, admin, name, role, branch=""):
    r = admin.post("/api/users", json={"username": name, "password": USER_PW, "role": role, "branch": branch})
    assert r.status_code == 201, r.json
    c = app.test_client()
    assert c.post("/api/auth/login", json={"username": name, "password": USER_PW}).status_code == 200
    return c


# ------------------------------------------------------------- comparing

def test_three_rupee_limit_and_decimals(admin):
    d = "05/11/2026"
    a = official([inv(A, "SAME", d, 1500.10, cgst=135.01, sgst=135.01), inv(A, "THREE", d, 1000, igst=180),
                  inv(A, "MORE", d, 1000, igst=180), inv(A, "TAX", d, 1000, igst=180), inv(B, "IGST", d, 200, igst=36)])
    b = own(bill(A, "same", d, 1500.95, cgst=135.9, sgst=135.0), bill(A, "THREE", d, 997, igst=183),
            bill(A, "MORE", d, 1003.01, igst=180), bill(A, "TAX", d, 1000, cgst=90, sgst=90), bill(B, "IGST", d, 200, igst=36))
    j, g = groups(admin, a, b)
    assert g == {"matched": ["IGST", "SAME", "THREE"], "differ": ["MORE", "TAX"]}
    more, tax = j["groups"]["differ"]
    assert more["diff"] == {"taxable": 3.01, "igst": 0, "cgst": 0, "sgst": 0}
    assert tax["diff"] == {"taxable": 0, "igst": -180, "cgst": 90, "sgst": 90}
    assert more["own"]["vouchers"] == ["V1"] and more["own"]["branches"] == ["MAIN"]


def test_missing_extra_reverse_and_amended(admin):
    d = "05/11/2026"
    a = official([inv(A, "M1", d, 100, igst=18), inv(A, "R1", d, 50, cgst=1.25, sgst=1.25, rc="Yes"), inv(A, "R2", d, 70, rc="Yes")],
                 amended=[inv(B, "AM1", d, 300, igst=54), inv(B, "AM2", d, 900, igst=162)])
    b = own(bill(B, "X1", d, 5000, igst=900), bill(A, "R2", d, 70), bill(B, "AM1", d, 300, igst=54))
    j, g = groups(admin, a, b, amended="1")
    assert {k: sorted(v) for k, v in g.items()} == {"missing": ["AM2", "M1"], "reverse": ["R1"], "extra": ["X1"], "matched": ["AM1", "R2"]}
    assert {x["official"]["number"]: x["kind"] for x in j["groups"]["missing"]} == {"M1": "invoice", "AM2": "amended"}


def test_credit_notes_and_returns(admin):
    d = "05/11/2026"
    a = official([inv(A, "P1", d, 1000, igst=180)],
                 notes=[("Credit Note", inv(A, "CN1", d, 200, igst=36)), ("Debit Note", inv(A, "DN1", d, 10, igst=1.8)),
                        ("Credit Note", inv(A, "CN2", d, 40, igst=7.2))])
    # The return carries the bill's own number: it must not make P1 look different.
    b = own(bill(A, "P1", d, 1000, igst=180), bill(A, "P1", d, -300, igst=-54), bill(A, "CN1", d, -200, igst=-36),
            bill(A, "DN1", d, 10, igst=1.8))
    j, g = groups(admin, a, b)
    assert {k: sorted(v) for k, v in g.items()} == {"matched": ["CN1", "DN1", "P1"], "missing": ["CN2"], "extra": ["P1"]}
    assert j["groups"]["extra"][0]["own"]["taxable"] == -300
    assert j["groups"]["missing"][0]["kind"] == "credit"
    assert str(j["groups"]["missing"][0]["official"]["cgst"]) == "0.0"


def test_return_entered_under_the_bill_number(admin):
    """The shop's return has the bill's number; the GST website has the credit note's."""
    a = official(notes=[("Credit Note", inv(A, "SR122", "19/11/2026", 1352.46, igst=243.4)),
                        ("Credit Note", inv(A, "SR123", "19/11/2026", 60, igst=10.8))])
    b = own(bill(A, "F2263", "11/11/2026", -1352.45, igst=-243.44), bill(A, "F9", "11/11/2026", -62, igst=-10.8))
    j, g = groups(admin, a, b)
    assert g == {"check": ["SR122"], "missing": ["SR123"], "extra": ["F9"]}
    assert j["groups"]["check"][0]["reason"] == "Invoice number and date differ"


def test_split_bill_is_added_up(admin):
    d = "05/11/2026"
    a = official([inv(A, "S1", d, 600, igst=108), inv(A, "S1", d, 400, igst=20), inv(A, "TWICE", d, 100, igst=18)])
    b = own(bill(A, "S1", d, 500, igst=64, voucher="K1", branch="Kakkanad"), bill(A, "S1", d, 500, igst=64, voucher="M1"),
            bill(A, "TWICE", d, 100, igst=18, voucher="M2"), bill(A, "TWICE", d, 100, igst=18, voucher="M3"))
    j, g = groups(admin, a, b)
    assert g == {"matched": ["S1"], "differ": ["TWICE"]}
    assert j["groups"]["matched"][0]["own"]["branches"] == ["Kakkanad", "MAIN"]
    assert "entered twice" in j["groups"]["differ"][0]["reason"]


def test_typed_differently_is_only_suggested(admin):
    a = official([inv(A, "BB8305/2026-27", "02/11/2026", 156, cgst=3.9, sgst=3.9), inv(A, "D1", "28/11/2026", 418, igst=75),
                  inv(A, "G1", "03/11/2026", 777, igst=139.86), inv(A, "T1026", "19/11/2026", 1380, igst=248),
                  inv(A, "K1001", "01/11/2026", 50, igst=9)])
    b = own(bill(A, "BB8305", "02/11/2026", 156, cgst=3.9, sgst=3.9), bill(A, "D1", "12/11/2026", 418, igst=75),
            bill(B, "G1", "03/11/2026", 777, igst=139.86), bill(A, "T10226", "19/11/2026", 1380, igst=248),
            bill(A, "K1002", "09/11/2026", 50, igst=9))   # another bill of the same amount: not the same one
    j, g = groups(admin, a, b)
    assert {k: sorted(v) for k, v in g.items()} == {"check": ["BB8305/2026-27", "D1", "G1", "T1026"], "missing": ["K1001"], "extra": ["K1002"]}
    assert {x["official"]["number"]: x["reason"] for x in j["groups"]["check"]} == {
        "BB8305/2026-27": "Invoice number differs", "D1": "Date differs", "G1": "GSTIN differs", "T1026": "Invoice number differs"}


def test_unreadable_rows_are_reported(admin):
    d = "05/11/2026"
    a = official([inv(A, "OK", d, 100, igst=18), inv(A, "BAD", "soon", 100, igst=18), inv(A, "AMT", d, 100) [:8] + ["n/a", 0, 0, 0, 0]])
    b = own(bill(A, "OK", d, 100, igst=18), bill("", "CASH", d, 40, voucher="V7"))
    j, g = groups(admin, a, b)
    assert g == {"matched": ["OK"]}
    assert [(s["file"], s["row"]) for s in j["skipped"]] == [("official", 8), ("official", 9), ("own", 5)]
    assert "V7" in j["skipped"][2]["why"] and "GSTIN" in j["skipped"][2]["why"]


def test_wrong_files_get_a_plain_message(admin):
    a, b = official([inv(A, "1", "05/11/2026", 1)]), own(bill(A, "1", "05/11/2026", 1))
    assert "swapped" in send(admin, b, a).json["error"]
    assert "first file" in send(admin, xlsx(("S", [["x"]])), b).json["error"]
    assert "second file" in send(admin, a, xlsx(("S", [["x"]]))).json["error"]
    r = send(admin, b"not excel", b)
    assert r.status_code == 400 and ".xlsx" in r.json["error"]
    assert admin.post("/api/gst/compare", data={}).status_code == 400


def test_excel_has_the_same_transactions(admin):
    d = "05/11/2026"
    a = official([inv(A, "OK", d, 100, igst=18), inv(A, "M1", d, 100, igst=18, name="=1+1"), inv(A, "D1", d, 500, igst=90)])
    b = own(bill(A, "OK", d, 100, igst=18), bill(A, "D1", d, 400, igst=72), bill(B, "X1", d, 7000))
    j, _ = groups(admin, a, b)
    r = send(admin, a, b, excel="1")
    assert r.status_code == 200 and "GST comparison.xlsx" in r.headers["Content-Disposition"]
    wb = openpyxl.load_workbook(io.BytesIO(r.data))
    titles = {"differ": "Amounts differ", "missing": "Not in our listing", "extra": "Not on GST website", "matched": "Matched",
              "check": "Check details", "reverse": "Reverse charge"}
    for g, title in titles.items():
        rows = list(wb[title].iter_rows(min_row=2, values_only=True))
        assert [x[5] or x[12] for x in rows] == [(x["official"] or x["own"])["number"] for x in j["groups"][g]]
    assert wb["Amounts differ"]["U2"].value == -100
    assert wb["Not in our listing"]["B2"].value == "=1+1" and wb["Not in our listing"]["B2"].data_type != "f"


def test_excel_of_one_list(admin):
    d = "05/11/2026"
    a = official([inv(A, "M1", d, 100, name="Lakshmi Traders"), inv(A, "M2", d, 200, name="Other Shop"), inv(A, "D1", d, 500)])
    b = own(bill(A, "D1", d, 400, voucher="K77"))

    def rows(**form):
        r = send(admin, a, b, excel="1", **form)
        assert r.status_code == 200, r.json
        wb = openpyxl.load_workbook(io.BytesIO(r.data))
        assert len(wb.sheetnames) == 1
        return wb.sheetnames[0], [x[5] for x in wb.active.iter_rows(min_row=2, values_only=True)]
    assert rows(group="missing") == ("Not in our listing", ["M1", "M2"])
    assert rows(group="missing", q="traders LAKSHMI") == ("Not in our listing", ["M1"])
    assert rows(group="differ", q="k77") == ("Amounts differ", ["D1"])
    assert rows(group="extra") == ("Not on GST website", [])
    assert send(admin, a, b, excel="1", group="nope").status_code == 400


def test_amended_tab_only_when_asked_for(admin):
    d = "05/11/2026"
    a = official([inv(A, "M1", d, 100)], notes=[("Credit Note", inv(A, "C1", d, 40))], amended=[inv(B, "AM1", d, 300), inv(B, "", d, 5)])
    j, g = groups(admin, a, own(bill(A, "M1", d, 100)))
    assert g == {"missing": ["C1"], "matched": ["M1"]} and j["skipped"] == [] and j["period"] == "2026-11"
    assert [(t["name"], t["count"], t["used"], t["kind"]) for t in j["official"]["tabs"]] == [
        ("B2B", 1, True, "invoices"), ("B2BA", 2, False, "amended"), ("Cr Nt", 1, True, "notes")]
    j, g = groups(admin, a, own(bill(A, "M1", d, 100)), amended="1")
    assert g == {"missing": ["AM1", "C1"], "matched": ["M1"]} and len(j["skipped"]) == 1
    assert all(t["used"] for t in j["official"]["tabs"])


# --------------------------------------------------------------- history

def save(c, a, b, **form):
    return c.post("/api/gst/history", data={"official": (io.BytesIO(a), "GSTR2B.xlsx"), "own": (io.BytesIO(b), "Input.xlsx"), **form},
                  content_type="multipart/form-data")


def test_save_and_open_history(app, admin):
    d = "05/11/2026"
    a = official([inv(A, "M1", d, 100, name="Lakshmi ₹ Traders"), inv(A, "M2", d, 200)], amended=[inv(B, "AM1", d, 300)])
    b = own(bill(A, "M2", d, 200))
    acc = user(app, admin, "acc", "accounts")
    assert acc.get("/api/gst/history").json == []
    send(acc, a, b)
    assert acc.get("/api/gst/history").json == []   # comparing alone saves nothing
    first = save(acc, a, b)
    assert first.status_code == 201, first.json
    assert save(acc, a, b, amended="1").status_code == 201
    rows = acc.get("/api/gst/history").json
    assert [(r["amended"], r["counts"]["missing"], r["counts"]["matched"]) for r in rows] == [(True, 2, 1), (False, 1, 1)]
    assert "result" not in rows[0]
    assert {k: rows[1][k] for k in ("period", "official_name", "own_name", "saved_by")} == {
        "period": "2026-11", "official_name": "GSTR2B.xlsx", "own_name": "Input.xlsx", "saved_by": "acc"}
    cid = first.json["id"]
    assert acc.get(f"/api/gst/history/{cid}").json["result"] == send(acc, a, b).json
    x = acc.get(f"/api/gst/history/{cid}/excel?group=missing&q=lakshmi")
    wb = openpyxl.load_workbook(io.BytesIO(x.data))
    assert wb.sheetnames == ["Not in our listing"] and wb.active.max_row == 2
    assert len(openpyxl.load_workbook(io.BytesIO(acc.get(f"/api/gst/history/{cid}/excel").data)).sheetnames) == 7
    # A bad file saves nothing.
    assert save(acc, b, a).status_code == 400 and len(acc.get("/api/gst/history").json) == 2
    # Only an admin removes; the name stays when the user is gone.
    assert acc.delete(f"/api/gst/history/{cid}").status_code == 403
    uid = next(u["id"] for u in admin.get("/api/users").json if u["username"] == "acc")
    assert admin.delete(f"/api/users/{uid}").status_code == 200
    assert admin.get(f"/api/gst/history/{cid}").json["saved_by"] == "acc"
    assert admin.delete(f"/api/gst/history/{cid}").status_code == 200
    assert admin.delete(f"/api/gst/history/{cid}").status_code == 404
    assert admin.get(f"/api/gst/history/{cid}").status_code == 404
    assert admin.get(f"/api/gst/history/{cid}/excel").status_code == 404
    assert len(admin.get("/api/gst/history").json) == 1


def test_history_closed_to_staff_and_viewers(app, admin):
    a, b = official([inv(A, "M1", "05/11/2026", 100)]), own(bill(A, "M1", "05/11/2026", 100))
    cid = save(admin, a, b).json["id"]
    for c in (user(app, admin, "st", "staff", db.BRANCHES[0]), user(app, admin, "vw", "viewer")):
        assert save(c, a, b).status_code == 403
        for path in ("", f"/{cid}", f"/{cid}/excel"):
            assert c.get("/api/gst/history" + path).status_code == 403
        assert c.delete(f"/api/gst/history/{cid}").status_code == 403


# --------------------------------------------------------- accounts login

def test_accounts_user_reaches_only_the_comparison(app, admin):
    c = user(app, admin, "acc", "accounts")
    me = c.get("/api/auth/status").json["user"]
    assert me["role"] == "accounts" and me["branch"] == ""
    allowed = {("GET", "/api/config"), ("POST", "/api/gst/compare"), ("POST", "/api/auth/logout"), ("POST", "/api/auth/password"),
               ("GET", "/api/auth/sessions"), ("DELETE", "/api/auth/sessions/<int:sid>"), ("POST", "/api/auth/sessions/end-others"),
               ("POST", "/api/gst/history"), ("GET", "/api/gst/history"), ("GET", "/api/gst/history/<int:cid>"),
               ("GET", "/api/gst/history/<int:cid>/excel")}
    public = {"/api/auth/status", "/api/auth/login", "/api/auth/setup"}
    tried = 0
    for rule in app.url_map.iter_rules():
        if not rule.rule.startswith("/api/") or rule.rule in public:
            continue
        for m in rule.methods - {"OPTIONS", "HEAD"}:
            if (m, rule.rule) in allowed:
                continue
            url = rule.rule.replace("<path:barcode>", "x")
            url = "/".join("1" if p.startswith("<int:") else p for p in url.split("/"))
            assert c.open(url, method=m, json={}).status_code == 403, (m, url)
            tried += 1
    assert tried > 40
    admin.post("/api/products", json={"code": "P1", "description": "x"})
    assert c.get("/api/config").json["products"] == 0 and admin.get("/api/config").json["products"] == 1
    # A branch left over in the browser from someone else's sign-in does no harm.
    assert c.get("/api/config", headers={"X-Branch": "Nowhere"}).status_code == 200
    a, b = official([inv(A, "1", "05/11/2026", 1)]), own(bill(A, "1", "05/11/2026", 1))
    assert groups(c, a, b)[1] == {"matched": ["1"]}
    assert c.post("/api/auth/password", json={"current": USER_PW, "new": "another-test-pass"}).status_code == 200


def test_others_and_role_changes(app, admin):
    a, b = official([inv(A, "1", "05/11/2026", 1)]), own(bill(A, "1", "05/11/2026", 1))
    staff, viewer = user(app, admin, "st", "staff", db.BRANCHES[0]), user(app, admin, "vi", "viewer")
    assert send(staff, a, b).status_code == 403 and send(viewer, a, b).status_code == 403
    assert send(app.test_client(), a, b).status_code == 401
    ids = {u["username"]: u["id"] for u in admin.get("/api/users").json}
    # Staff to accounts: signed out, and stock is closed on the next sign-in.
    assert admin.patch(f"/api/users/{ids['st']}", json={"role": "accounts"}).status_code == 200
    assert staff.get("/api/products").status_code == 401
    assert staff.post("/api/auth/login", json={"username": "st", "password": USER_PW}).status_code == 200
    assert staff.get("/api/products").status_code == 403 and send(staff, a, b).status_code == 200
    # Accounts to view only: one role at a time.
    assert admin.patch(f"/api/users/{ids['st']}", json={"role": "viewer"}).status_code == 200
    assert {u["username"]: u["role"] for u in admin.get("/api/users").json}["st"] == "viewer"
    # Back to staff needs a branch.
    assert admin.patch(f"/api/users/{ids['st']}", json={"role": "staff"}).status_code == 400
    assert admin.patch(f"/api/users/{ids['admin']}", json={"role": "accounts"}).status_code == 400
    assert admin.delete(f"/api/users/{ids['st']}").status_code == 200
    assert admin.post("/api/users", json={"username": "q", "password": USER_PW, "role": "boss"}).status_code == 400
