"""Attacks the register must withstand. Run on throwaway data like every test."""
import io
import json
import re
import struct
import zipfile
from pathlib import Path

import openpyxl
import pytest

from inventory import importers, xlsb
from inventory.app import create_app
from tests.test_auth import PW, app, login, setup_admin  # noqa: F401
from tests.test_inventory import xlsx

ROOT = Path(__file__).parent.parent
USER_PW = "quiet-river-77"
# What a login other than an admin's may use. Anything new is refused until it is added here on purpose.
OPEN = {"POST /api/auth/login", "POST /api/auth/setup", "GET /api/auth/status"}
OWN_LOGIN = {"POST /api/auth/logout", "POST /api/auth/password", "GET /api/auth/sessions",
             "DELETE /api/auth/sessions/<int:sid>", "POST /api/auth/sessions/end-others"}
LOOK = {"GET /api/config", "GET /api/products", "GET /api/products/<int:pid>", "GET /api/brands", "GET /api/lookup"}
GST = {"POST /api/gst/compare", "POST /api/gst/history", "GET /api/gst/history", "GET /api/gst/history/<int:cid>",
       "GET /api/gst/history/<int:cid>/excel"}
MAY = {
    "viewer": LOOK | {"POST /api/auth/logout"},
    "accounts": OWN_LOGIN | GST | {"GET /api/config"},
    "staff": OWN_LOGIN | LOOK | {
        "GET /api/summary", "GET /api/waiting", "POST /api/products", "PATCH /api/products/<int:pid>",
        "GET /api/products/with-entries", "GET /api/movements", "GET /api/movements.xlsx", "POST /api/movements",
        "GET /api/movements/recent", "GET /api/barcodes", "POST /api/barcodes", "GET /api/parties",
        "GET /api/ledger", "GET /api/ledger.xlsx", "GET /api/reservations", "POST /api/reservations",
        "PATCH /api/reservations/<int:rid>", "POST /api/reservations/<int:rid>/cancel", "GET /api/reservations.xlsx",
        "GET /api/stock-count", "POST /api/stock-count", "POST /api/stock-count/new", "POST /api/stock-count/drafts",
        "PUT /api/stock-count/drafts/<int:cid>", "DELETE /api/stock-count/drafts/<int:cid>",
        "GET /api/stock-counts", "GET /api/stock-counts/<int:cid>"},
}


def routes(app):  # noqa: F811
    return sorted((f"{m} {r.rule}", m, re.sub(r"<int:\w+>", "999999", re.sub(r"<path:\w+>", "none", r.rule)))
                  for r in app.url_map.iter_rules() for m in r.methods if m != "OPTIONS" and r.rule.startswith("/api/"))


def user(app, role, branch="Kakkanad"):  # noqa: F811
    admin = setup_admin(app)
    r = admin.post("/api/users", json={"username": role + "1", "name": role, "password": USER_PW, "role": role,
                                       "branch": branch if role == "staff" else ""})
    assert r.status_code == 201, r.json
    c, r = login(app, role + "1", USER_PW)
    assert r.status_code == 200
    return admin, c


# ------------------------------------------------------------ who may do what

def test_nothing_opens_without_signing_in(app):  # noqa: F811
    setup_admin(app)
    c = app.test_client()
    c.set_cookie("sr_session", "made-up-token")
    for name, method, path in routes(app):
        if name.replace("HEAD", "GET") not in OPEN:
            assert c.open(path, method=method).status_code == 401, name


@pytest.mark.parametrize("role", MAY)
def test_each_login_reaches_only_what_it_is_for(app, role):  # noqa: F811
    _, c = user(app, role)
    allowed = {name for name, method, path in routes(app)
               if name.replace("HEAD", "GET") not in OPEN | {"POST /api/auth/logout"}
               and c.open(path, method=method, json={} if method not in ("GET", "HEAD") else None).status_code != 403}
    may = MAY[role] - {"POST /api/auth/logout"}
    assert allowed == may | {n.replace("GET", "HEAD") for n in may if n.startswith("GET")}


def test_staff_cannot_read_or_change_another_branch(app):  # noqa: F811
    admin, c = user(app, "staff")
    there = {"X-Branch": "Ernakulam"}
    pid = admin.post("/api/products", json={"code": "A-1", "description": "Tap"}).json["id"]
    move = {"date": "2026-12-01", "reason": "New stock received", "party": "Secret Supplier", "voucher_no": "1",
            "items": [{"product_id": pid, "qty": 9}], "type": "IN"}
    assert admin.post("/api/movements", json=move, headers=there).status_code == 201
    r = admin.post("/api/reservations", headers=there, json={"items": [{"product_id": pid, "qty": 2}], "customer": "Anu",
                                                             "executive": "Biju", "reserved_until": "2099-01-01"})
    assert r.status_code == 201, r.json
    rid = admin.get("/api/reservations", headers=there).json[0]["id"]
    for extra, q in ((there, ""), ({}, "?branch=Ernakulam")):   # asking for the other branch changes nothing
        assert c.get("/api/movements" + q, headers=extra).json["total"] == 0
        assert c.get("/api/reservations" + q, headers=extra).json == []
        assert c.get(f"/api/ledger?product_id={pid}{q.replace('?', '&')}", headers=extra).json["rows"] == []
        assert c.get(f"/api/products/{pid}" + q, headers=extra).json["balance"] == 0
    assert "by_branch" not in c.get(f"/api/products/{pid}").json
    assert c.patch(f"/api/reservations/{rid}", json={"qty": 1}, headers=there).status_code == 400
    assert c.post(f"/api/reservations/{rid}/cancel", headers=there).status_code == 400
    assert c.post("/api/movements", json=move | {"branch": "Ernakulam", "items": [{"product_id": pid, "qty": 1}]},
                  headers=there).status_code == 201
    assert admin.get(f"/api/products/{pid}", headers=there).json["balance"] == 9   # it went to the staff's own branch


def test_staff_cannot_make_themselves_admin(app):  # noqa: F811
    admin, c = user(app, "staff")
    me = c.get("/api/auth/status").json["user"]["id"]
    assert c.patch(f"/api/users/{me}", json={"role": "admin"}).status_code == 403
    assert c.post("/api/auth/password", json={"current": USER_PW, "new": "another-pass-1", "role": "admin"}).status_code == 200
    assert c.get("/api/auth/status").json["user"]["role"] == "staff"
    assert app.test_client().post("/api/auth/setup", json={"username": "x", "password": PW}).status_code == 400


# ------------------------------------------------------------------ signing in

def test_wrong_passwords_are_counted_across_servers(tmp_path):
    """Online, each request may reach another copy of the server."""
    path = str(tmp_path / "t.db")
    first, second = create_app(path), create_app(path)
    setup_admin(first)
    for i in range(6):
        r = login(second if i % 2 else first, "admin", "wrong-password")[1]
    assert r.status_code == 429
    assert login(first, "admin", PW)[1].status_code == 429


def test_trying_many_names_from_one_place_is_stopped(app):  # noqa: F811
    setup_admin(app)
    seen = [login(app, f"name{i}", "summer-2026")[1].status_code for i in range(35)]
    assert seen[:20] == [401] * 20 and seen[-1] == 429


def test_guessing_the_current_password_in_a_stolen_session_is_stopped(app):  # noqa: F811
    c = setup_admin(app)
    seen = [c.post("/api/auth/password", json={"current": f"guess-{i}", "new": "new-password-1"}).status_code for i in range(7)]
    assert seen[0] == 400 and seen[-1] == 429


def test_easy_passwords_are_refused(app):  # noqa: F811
    admin = setup_admin(app)
    for pw in ("password", "Password123", "12345678", "11111111", "anitha123", "vikas123", "short"):
        r = admin.post("/api/users", json={"username": "anitha", "password": pw, "role": "accounts"})
        assert r.status_code == 400, pw


def test_the_sign_in_page_tells_a_stranger_little(app):  # noqa: F811
    admin = setup_admin(app)
    s = app.test_client().get("/api/auth/status").json
    assert s["user"] is None and s["branches"] == [] and s["branch_details"] == {}
    assert admin.get("/api/auth/status").json["branches"] != []
    a, b = (login(app, n, "wrong-password")[1] for n in ("admin", "nobody"))
    assert (a.status_code, a.json) == (b.status_code, b.json)   # doesn't say which names exist


def test_the_cookie_is_locked_down(app):  # noqa: F811
    setup_admin(app)
    body = {"username": "admin", "password": PW}
    plain = app.test_client().post("/api/auth/login", json=body).headers["Set-Cookie"]
    assert "HttpOnly" in plain and "SameSite=Lax" in plain
    online = app.test_client().post("/api/auth/login", json=body, headers={"X-Forwarded-Proto": "https"})
    assert "Secure" in online.headers["Set-Cookie"]


def test_no_password_or_token_is_ever_sent(app):  # noqa: F811
    admin = setup_admin(app)
    for path in ("/api/users", "/api/auth/status", "/api/auth/sessions", "/api/auth/all-sessions"):
        text = admin.get(path).get_data(as_text=True)
        assert not re.search(r"scrypt|pbkdf2|password_hash|token", text), path


def test_other_sites_cannot_use_a_signed_in_browser(app):  # noqa: F811
    c = setup_admin(app)
    for origin in ("https://evil.example", "null", "http://localhost.evil.example"):
        for path in ("/api/brands", "/api/auth/login", "/api/auth/logout"):
            assert c.post(path, json={}, headers={"Origin": origin}).status_code == 403, (origin, path)


# ------------------------------------------------------------------ the browser

def test_pages_and_answers_carry_the_browser_protections(app):  # noqa: F811
    c = setup_admin(app)
    for path in ("/", "/api/auth/status", "/api/products"):
        h = c.get(path).headers
        assert h["X-Content-Type-Options"] == "nosniff" and h["X-Frame-Options"] == "DENY"
        assert h["Referrer-Policy"] == "same-origin"
        csp = h["Content-Security-Policy"]
        assert "default-src 'self'" in csp and "frame-ancestors 'none'" in csp
        assert "script-src" not in csp and "unsafe-eval" not in csp
    assert c.get("/api/products").headers["Cache-Control"] == "no-store"


def test_the_website_sends_the_same_protections(app):  # noqa: F811
    """Vercel serves the pages itself, so vercel.json repeats them."""
    rules = json.loads((ROOT / "vercel.json").read_text(encoding="utf-8"))["headers"]
    sent = {h["key"]: h["value"] for h in rules[0]["headers"]}
    page = app.test_client().get("/").headers
    assert sent == {k: page[k] for k in sent} and "Content-Security-Policy" in sent


# ------------------------------------------------------------- hostile input

EVIL = ("' OR 1=1 --", "'; DROP TABLE users; --", "%' UNION SELECT password_hash,1,1 FROM users --", "\\", "%", '"')


def test_database_commands_typed_as_text_stay_text(app):  # noqa: F811
    c = setup_admin(app)
    c.environ_base["HTTP_X_BRANCH"] = "Kakkanad"
    for n, evil in enumerate(EVIL):
        assert login(app, evil, evil)[1].status_code == 401
        pid = c.post("/api/products", json={"code": f"E{n}{evil}", "description": evil}).json["id"]
        assert c.post("/api/movements", json={"type": "IN", "date": "2026-12-01", "reason": "New stock received",
                                              "party": evil, "voucher_no": evil, "remarks": evil,
                                              "items": [{"product_id": pid, "qty": 1}]}).status_code == 201
        for path in ("/api/products", "/api/movements", "/api/parties", "/api/reservations", "/api/stock-counts"):
            r = c.get(path, query_string={"q": evil, "kind": "supplier"})
            assert r.status_code == 200 and "scrypt" not in r.get_data(as_text=True), (path, evil)
        for key in ("type", "from", "to", "stock", "state"):
            for path in ("/api/movements", "/api/products", "/api/reservations"):
                assert "scrypt" not in c.get(path, query_string={key: evil}).get_data(as_text=True)
    assert len(c.get("/api/users").json) == 1


def test_text_is_never_a_formula_in_the_excel_downloads(app):  # noqa: F811
    c = setup_admin(app)
    c.environ_base["HTTP_X_BRANCH"] = "Kakkanad"
    evil = '=HYPERLINK("https://evil.example","Open")'
    pid = c.post("/api/products", json={"code": "=1+1", "description": evil}).json["id"]
    assert c.post("/api/movements", json={"type": "IN", "date": "2026-12-01", "reason": "New stock received",
                                          "party": evil, "voucher_no": "=2+2", "remarks": evil,
                                          "items": [{"product_id": pid, "qty": 5}]}).status_code == 201
    assert c.post("/api/reservations", json={"items": [{"product_id": pid, "qty": 1}], "customer": evil,
                                             "executive": evil, "reserved_until": "2099-01-01"}).status_code == 201
    own = xlsx([["PartyGSTIN", "Supplier Bill No", "Supplier Bill Date", "Taxable Value", "IGST", "CGST", "SGST", "Party Account"],
                ["32AAAAA0000A1Z5", "=3+3", "05-11-2026", 1, 0, 0, 0, "'" + evil]])
    ws = openpyxl.load_workbook(own)
    for row in ws.active.iter_rows(min_row=2):
        for cell in row:
            if isinstance(cell.value, str):
                cell.value, cell.data_type = cell.value.lstrip("'"), "s"
    own = io.BytesIO()
    ws.save(own)
    official = xlsx([["GSTIN of supplier", "Invoice number", "Invoice Date", "Taxable Value", "Integrated Tax", "Central Tax", "State/UT Tax"],
                     ["32BBBBB0000B1Z5", "X1", "05/11/2026", 1, 0, 0, 0]])
    files = [c.get("/api/movements.xlsx"), c.get(f"/api/ledger.xlsx?product_id={pid}"), c.get("/api/reservations.xlsx"),
             c.post("/api/gst/compare", data={"official": (official, "a.xlsx"), "own": (io.BytesIO(own.getvalue()), "b.xlsx"), "excel": "1"})]
    for n, r in enumerate(files):
        assert r.status_code == 200, r.json
        cells = [x for s in openpyxl.load_workbook(io.BytesIO(r.data)) for row in s.iter_rows() for x in row]
        assert any("HYPERLINK" in str(x.value) for x in cells) or n == 1
        assert [x.value for x in cells if x.data_type == "f" and re.search(r"HYPERLINK|\d\+\d", str(x.value))] == [], n


def send(c, data, path="/api/import/barcodes"):
    return c.post(path, data={"file": (io.BytesIO(data), "x.xlsx")})


def packed(**parts):
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in parts.items():
            z.writestr(name, data)
    return out.getvalue()


def test_a_small_file_that_unpacks_to_a_huge_one_is_refused(app, monkeypatch):  # noqa: F811
    c = setup_admin(app)
    monkeypatch.setattr(importers, "MAX_UNPACKED", 1_000_000)
    bomb = packed(**{"xl/workbook.xml": b" " * 5_000_000})
    assert len(bomb) < 10_000
    r = send(c, bomb)
    assert r.status_code == 400 and "too large" in r.json["error"]
    r = c.post("/api/gst/compare", data={"official": (io.BytesIO(bomb), "a.xlsx"), "own": (io.BytesIO(bomb), "b.xlsx")})
    assert r.status_code == 400 and "too large" in r.json["error"]


def test_a_cell_far_away_does_not_fill_the_memory(app):  # noqa: F811
    c = setup_admin(app)
    wb = openpyxl.Workbook()
    wb.active["A1"], wb.active["B1"], wb.active["XFD1048576"] = "Barcode", "Product code", "x"
    out = io.BytesIO()
    wb.save(out)
    assert "too large" in send(c, out.getvalue()).json["error"]
    r = c.post("/api/gst/compare", data={"official": (io.BytesIO(out.getvalue()), "a.xlsx"), "own": (io.BytesIO(out.getvalue()), "b.xlsx")})
    assert r.status_code == 400 and "too large" in r.json["error"]
    row = lambda n: bytes([0, 4]) + struct.pack("<I", n)   # noqa: E731
    with pytest.raises(ValueError):
        xlsb._rows(row(4_000_000_000), [])


def test_an_excel_file_cannot_read_files_from_the_server(app):  # noqa: F811
    c = setup_admin(app)
    secret = (ROOT / "requirements.txt").as_uri()
    rels = f'<!DOCTYPE r [<!ENTITY x SYSTEM "{secret}">]><Relationships><Relationship Id="a" Target="&x;"/></Relationships>'
    for data in (packed(**{"xl/workbook.bin": b"\x00", "xl/_rels/workbook.bin.rels": rels}),
                 packed(**{"xl/workbook.xml": rels, "[Content_Types].xml": rels}), b"PK\x03\x04broken", b"\x00\x01"):
        r = send(c, data)
        assert r.status_code == 400 and "flask" not in r.get_data(as_text=True)


def test_nonsense_is_refused_without_showing_the_inside(app):  # noqa: F811
    c = setup_admin(app)
    c.environ_base["HTTP_X_BRANCH"] = "Kakkanad"
    app.testing = False
    app.config["PROPAGATE_EXCEPTIONS"] = False
    for name, method, path in routes(app):
        if method in ("GET", "HEAD") or "logout" in name or "end-others" in name:
            continue
        for body in ([], "x", 5, None, {"items": "x"}, {"items": [5]}, {"ids": [None]}, {"ids": {"a": 1}}, {"name": {}}):
            r = c.open(path, method=method, json=body)
            text = r.get_data(as_text=True)
            assert r.status_code >= 400 or r.status_code in (200, 201), name
            assert not re.search(r"Traceback|File \"|sqlite3|psycopg|SELECT ", text), (name, body)
    assert c.get("/api/auth/status").json["user"]["role"] == "admin"


def test_files_outside_the_screens_are_not_served(app):  # noqa: F811
    c = app.test_client()
    for path in ("/assets/../../app.py", "/assets/..%2f..%2fapp.py", "/assets/%2e%2e/%2e%2e/auth.py", "/assets/C:/Windows/win.ini",
                 "/assets/NUL", "/assets/..\\..\\app.py", "/.env", "/data/inventory.db", "/inventory/app.py"):
        assert c.get(path).status_code in (400, 404), path


def test_lists_cannot_be_asked_for_without_a_limit(app):  # noqa: F811
    c = setup_admin(app)
    for path in ("/api/products", "/api/movements", "/api/movements/recent", "/api/summary", "/api/stock-counts"):
        for q in ("limit=-1", "offset=-5", "page=-1"):
            assert c.get(f"{path}?{q}").status_code in (200, 400), (path, q)


# ---------------------------------------------------------------- the project

def test_libraries_have_their_security_fixes():
    from importlib.metadata import version
    need = dict(re.findall(r"(?m)^([\w-]+)(?:\[\w+\])?>=([\d.]+)", (ROOT / "requirements.txt").read_text(encoding="utf-8")))
    assert {"flask", "werkzeug", "openpyxl", "psycopg", "defusedxml"} <= set(need)
    parts = lambda v: [int(x) for x in v.split(".")[:3]]   # noqa: E731
    for name, least in need.items():
        assert parts(version(name)) >= parts(least), name
    assert parts(need["werkzeug"]) >= [3, 1, 9] and parts(need["flask"]) >= [3, 1, 3]


def test_every_online_table_is_closed_to_the_outside():
    text = (ROOT / "inventory" / "pg.py").read_text(encoding="utf-8")
    tables = set(re.findall(r"CREATE TABLE IF NOT EXISTS (\w+)", text))
    assert tables == set(re.findall(r"'(\w+)'::regclass", text)) and "ENABLE ROW LEVEL SECURITY" in text


def test_the_online_database_connection_is_encrypted():
    from inventory import pg
    assert pg.ssl_mode("postgresql://u:p@db.example.com:6543/postgres") == {"sslmode": "require"}
    assert pg.ssl_mode("postgresql://u:p@db.example.com/x?sslmode=verify-full") == {}
    assert pg.ssl_mode("postgresql://postgres@127.0.0.1:55433/t_a") == {}
