import datetime as dt
import sqlite3

import pytest

from inventory import auth
from inventory.app import create_app

PW = "admin-test-pass"
STAFF_PW = "staff-test-pass"


@pytest.fixture
def app(tmp_path):
    return create_app(str(tmp_path / "t.db"))


def setup_admin(app):
    c = app.test_client()
    assert c.post("/api/auth/setup", json={"username": "admin", "password": PW}).status_code == 201
    return c


def login(app, username, password):
    c = app.test_client()
    return c, c.post("/api/auth/login", json={"username": username, "password": password})


def test_everything_needs_sign_in(app):
    c = app.test_client()
    s = c.get("/api/auth/status").json
    assert s["setup_needed"] is True and s["user"] is None
    for path in ("/api/config", "/api/summary", "/api/products", "/api/ledger?product_id=1"):
        r = c.get(path)
        assert r.status_code == 401 and r.json["signed_out"] is True, path
    assert c.post("/api/movements", json={}).status_code == 401


def test_setup_once_then_login(app):
    a = setup_admin(app)
    assert a.get("/api/auth/status").json["user"]["role"] == "admin"
    assert a.get("/api/config").status_code == 200
    # Setup can't be repeated to take over the register.
    r = app.test_client().post("/api/auth/setup", json={"username": "x", "password": "xxxxxxxxxx"})
    assert r.status_code == 400
    _, r = login(app, "admin", "wrong-password")
    assert r.status_code == 401
    c, r = login(app, "ADMIN", PW)  # username is not case-sensitive
    assert r.status_code == 200 and c.get("/api/config").status_code == 200


def test_password_rules(app):
    c = app.test_client()
    r = c.post("/api/auth/setup", json={"username": "admin", "password": "short"})
    assert r.status_code == 400 and "8 characters" in r.json["error"]


def test_logout_ends_the_session(app):
    a = setup_admin(app)
    assert a.post("/api/auth/logout").status_code == 200
    assert a.get("/api/config").status_code == 401


def test_session_is_stored_hashed(app, tmp_path):
    a = setup_admin(app)
    token = a.get_cookie(auth.COOKIE).value
    db = sqlite3.connect(str(tmp_path / "t.db"))
    stored = [r[0] for r in db.execute("SELECT token_hash FROM sessions")]
    assert token not in stored and auth._hash(token) in stored


def test_idle_and_max_age_expiry(app, tmp_path, monkeypatch):
    a = setup_admin(app)
    assert a.get("/api/config").status_code == 200
    real = auth.now()
    monkeypatch.setattr(auth, "now", lambda: real + auth.IDLE + dt.timedelta(minutes=1))
    assert a.get("/api/config").status_code == 401
    # Activity keeps a session alive, but never past the maximum age.
    b, _ = login(app, "admin", PW)
    monkeypatch.setattr(auth, "now", lambda: real + auth.MAX_AGE + dt.timedelta(minutes=1))
    assert b.get("/api/config").status_code == 401


def test_staff_role_limits(app):
    a = setup_admin(app)
    r = a.post("/api/users", json={"username": "ravi", "name": "Ravi", "password": STAFF_PW, "branch": "Kakkanad"})
    assert r.status_code == 201
    s, r = login(app, "ravi", STAFF_PW)
    assert r.json["user"]["role"] == "staff"
    assert s.get("/api/summary").status_code == 200
    assert s.post("/api/movements", json={"type": "IN", "reason": "New stock received", "items": []}).status_code == 400
    for method, path in (("post", "/api/opening"), ("post", "/api/import/master"), ("post", "/api/brands"), ("delete", "/api/brands/X"), ("get", "/api/brand-list"), ("post", "/api/import/barcodes"), ("post", "/api/movements/delete"), ("post", "/api/products/delete"), ("post", "/api/reservations/delete"), ("delete", "/api/stock-counts/1"),
                         ("delete", "/api/movements/1"), ("patch", "/api/movements/1"), ("get", "/api/users"), ("delete", "/api/users/1"),
                         ("post", "/api/users"), ("delete", "/api/barcodes/X")):
        assert getattr(s, method)(path).status_code == 403, path
    assert s.post("/api/barcodes", json={"barcode": "B1", "product_id": 1, "move": True}).status_code in (400, 403)
    # Staff can count stock in their own branch.
    r = s.post("/api/stock-count", json={"rack": "A", "counted_by": "Ravi", "items": []})
    assert r.status_code == 400 and "at least one product" in r.json["error"]


def test_reset_and_switch_off_sign_user_out(app):
    a = setup_admin(app)
    a.post("/api/users", json={"username": "ravi", "password": STAFF_PW, "branch": "Kakkanad"})
    uid = [u for u in a.get("/api/users").json if u["username"] == "ravi"][0]["id"]
    s, _ = login(app, "ravi", STAFF_PW)
    assert a.patch(f"/api/users/{uid}", json={"password": "new-staff-pass"}).status_code == 200
    assert s.get("/api/config").status_code == 401
    s, r = login(app, "ravi", "new-staff-pass")
    assert r.status_code == 200
    a.patch(f"/api/users/{uid}", json={"active": False})
    assert s.get("/api/config").status_code == 401
    _, r = login(app, "ravi", "new-staff-pass")
    assert r.status_code == 403


def test_last_admin_is_protected(app):
    a = setup_admin(app)
    me = a.get("/api/auth/status").json["user"]["id"]
    assert a.patch(f"/api/users/{me}", json={"role": "staff"}).status_code == 400
    assert a.patch(f"/api/users/{me}", json={"active": False}).status_code == 400


def test_change_password_signs_out_other_sessions(app):
    a = setup_admin(app)
    b, _ = login(app, "admin", PW)
    assert len(a.get("/api/auth/sessions").json) == 2
    r = a.post("/api/auth/password", json={"current": "wrong", "new": "another-pass"})
    assert r.status_code == 400
    assert a.post("/api/auth/password", json={"current": PW, "new": "another-pass"}).status_code == 200
    assert a.get("/api/config").status_code == 200 and b.get("/api/config").status_code == 401
    assert len(a.get("/api/auth/sessions").json) == 1


def test_end_a_session(app):
    a = setup_admin(app)
    b, _ = login(app, "admin", PW)
    other = [x for x in a.get("/api/auth/sessions").json if not x["current"]][0]
    assert a.delete(f"/api/auth/sessions/{other['id']}").status_code == 200
    assert b.get("/api/config").status_code == 401


def test_too_many_wrong_passwords(app):
    setup_admin(app)
    for _ in range(5):
        login(app, "admin", "wrong-password")
    _, r = login(app, "admin", PW)
    assert r.status_code == 429


def test_other_site_cannot_post(app):
    a = setup_admin(app)
    r = a.post("/api/auth/logout", headers={"Origin": "http://evil.example"})
    assert r.status_code == 403


def test_setup_code_protects_a_public_site(tmp_path, monkeypatch):
    monkeypatch.setenv("SETUP_CODE", "test-setup-code")
    app = create_app(str(tmp_path / "t.db"))
    c = app.test_client()
    assert c.get("/api/auth/status").json["setup_code_required"] is True
    r = c.post("/api/auth/setup", json={"username": "admin", "password": PW})
    assert r.status_code == 400 and "setup code" in r.json["error"]
    r = c.post("/api/auth/setup", json={"username": "admin", "password": PW, "setup_code": "wrong"})
    assert r.status_code == 400
    r = c.post("/api/auth/setup", json={"username": "admin", "password": PW, "setup_code": "test-setup-code"})
    assert r.status_code == 201
