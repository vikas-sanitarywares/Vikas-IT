"""Kept Postgres connections (online database). Runs only with TEST_DATABASE_URL."""
import os

import pytest

from inventory import app as app_module, db, pg

PG_URL = os.environ.get("TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not PG_URL, reason="needs TEST_DATABASE_URL (a throwaway Postgres)")
PW = "admin-test-pass"


@pytest.fixture
def client(tmp_path, monkeypatch):
    opened = []
    real_open = pg.Connection._open
    def counting_open(self):
        opened.append(1)
        real_open(self)
    monkeypatch.setattr(pg.Connection, "_open", counting_open)
    c = app_module.create_app(str(tmp_path / "t.db")).test_client()
    assert c.post("/api/auth/setup", json={"username": "admin", "password": PW}).status_code == 201
    c.environ_base["HTTP_X_BRANCH"] = "Kakkanad"
    c.opened = opened
    return c


def test_connection_is_reused_between_requests(client):
    before = len(client.opened)
    for _ in range(5):
        assert client.get("/api/summary").status_code == 200
    assert len(client.opened) == before   # no new connections


def test_dropped_connection_is_replaced(client):
    import psycopg
    with psycopg.connect(PG_URL, autocommit=True) as admin:   # the server ends every other session
        admin.execute("SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                      "WHERE pid <> pg_backend_pid() AND datname = current_database()")
    before = len(client.opened)
    r = client.get("/api/summary")
    assert r.status_code == 200 and len(client.opened) == before + 1


def test_failed_save_leaves_nothing_open(client):
    r = client.post("/api/products", json={"code": "T1", "description": "Test tap"})
    assert r.status_code in (200, 201)
    pid = client.get("/api/products?q=T1").json[0]["id"]
    # Stock out of more than there is: refused inside a transaction.
    r = client.post("/api/movements", json={"type": "OUT", "date": "2026-12-01", "reason": "Other",
                                            "remarks": "test", "items": [{"product_id": pid, "qty": 5}]})
    assert r.status_code == 409   # not enough stock
    # The kept connection is clean: the next save and read work normally.
    r = client.post("/api/movements", json={"type": "IN", "date": "2026-12-01", "reason": "Other",
                                            "remarks": "test", "items": [{"product_id": pid, "qty": 3}]})
    assert r.status_code == 201, r.json
    assert client.get(f"/api/products/{pid}").json["balance"] == 3
