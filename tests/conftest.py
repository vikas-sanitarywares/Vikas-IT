"""Run the whole suite against Postgres too:

    set TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55432/postgres
    python -m pytest tests

Every test then gets an empty Postgres database (all tables dropped first)
instead of its own SQLite file. NEVER point this at a real database.
"""
import inspect
import os

import pytest

PG_URL = os.environ.get("TEST_DATABASE_URL")


@pytest.fixture(autouse=True)
def _postgres(request, monkeypatch):
    if not PG_URL:
        yield
        return
    if "sqlite3.connect" in inspect.getsource(request.function):
        pytest.skip("reads the SQLite file directly")
    import psycopg
    from inventory import db
    with psycopg.connect(PG_URL, autocommit=True) as c:
        c.execute("DROP SCHEMA public CASCADE; CREATE SCHEMA public;")
    real_connect, real_migrate = db.connect, db.migrate
    to_pg = lambda p: PG_URL if p is None or str(p).endswith(".db") else p
    monkeypatch.setattr(db, "connect", lambda p=None: real_connect(to_pg(p)))
    monkeypatch.setattr(db, "migrate", lambda p=None: real_migrate(to_pg(p)))
    yield
