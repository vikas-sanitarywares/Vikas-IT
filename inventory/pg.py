"""Postgres (Supabase) support.

The register's queries are written for SQLite. This module gives a Postgres
connection the same small interface the code uses (execute / fetchone /
fetchall / rowcount / lastrowid / rows by name or position), and translates
the few SQLite-only bits of SQL:

    ?                -> %s placeholders
    LIKE             -> ILIKE (SQLite's LIKE ignores case)
    COLLATE NOCASE   -> dropped (lookups that must ignore case use lower())
    BEGIN IMMEDIATE  -> BEGIN
    INSERT ...       -> INSERT ... RETURNING id (for lastrowid)

The connection runs in autocommit mode; db.tx() and the sign-in code send
BEGIN / COMMIT themselves, exactly as with SQLite. Values are bound on the
client (no prepared statements), so it works through Supabase's pooler.
"""
import decimal
import re

SCHEMA = """
CREATE TABLE IF NOT EXISTS products (
    id          BIGSERIAL PRIMARY KEY,
    code        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    brand       TEXT NOT NULL DEFAULT 'Kohler',
    unit        TEXT NOT NULL DEFAULT 'Nos',
    created_at  TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS')
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_products_code ON products (lower(code));

CREATE TABLE IF NOT EXISTS barcodes (
    barcode    TEXT PRIMARY KEY,
    product_id BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_barcodes_lower ON barcodes (lower(barcode));

CREATE TABLE IF NOT EXISTS movements (
    id         BIGSERIAL PRIMARY KEY,
    product_id BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    date       TEXT NOT NULL,
    type       TEXT NOT NULL CHECK (type IN ('OPENING','IN','OUT')),
    qty        INTEGER NOT NULL CHECK (qty > 0),
    voucher_no TEXT NOT NULL DEFAULT '',
    branch     TEXT NOT NULL DEFAULT '',
    party      TEXT NOT NULL DEFAULT '',
    note       TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS')
);
CREATE INDEX IF NOT EXISTS ix_mov_product_date ON movements(product_id, date, id);
CREATE INDEX IF NOT EXISTS ix_mov_date ON movements(date);

CREATE TABLE IF NOT EXISTS users (
    id            BIGSERIAL PRIMARY KEY,
    username      TEXT NOT NULL,
    name          TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin','staff')),
    active        INTEGER NOT NULL DEFAULT 1,
    branch        TEXT NOT NULL DEFAULT '',
    created_at    TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS')
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_users_username ON users (lower(username));

CREATE TABLE IF NOT EXISTS sessions (
    id         BIGSERIAL PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    last_seen  TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    user_agent TEXT NOT NULL DEFAULT '',
    ip         TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ix_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS view_only (
    user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS accounts_only (
    user_id BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sign_in_attempts (
    id       BIGSERIAL PRIMARY KEY,
    key_hash TEXT NOT NULL,
    tried_at DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_sign_in_attempts ON sign_in_attempts(key_hash, tried_at);

CREATE TABLE IF NOT EXISTS branches (
    id         BIGSERIAL PRIMARY KEY,
    name       TEXT NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT to_char(now() AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS')
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_branches_name ON branches (lower(name));

-- Where each branch is and what it is, for grouping the branch lists. Kept apart
-- from the branches table; a branch without a row here simply has no place set.
CREATE TABLE IF NOT EXISTS branch_details (
    branch_id  INTEGER PRIMARY KEY REFERENCES branches(id),
    place      TEXT NOT NULL,
    kind       TEXT NOT NULL CHECK (kind IN ('warehouse','store'))
);

-- Brands added by the admin, offered when importing products even before any
-- product has them.
CREATE TABLE IF NOT EXISTS saved_brands (
    name       TEXT PRIMARY KEY
);

-- Main brands (db.BRANDS) an admin took out of the list, in small letters.
CREATE TABLE IF NOT EXISTS removed_brands (
    name       TEXT PRIMARY KEY
);

-- Stock counts (see counts.py). Product code and name are copied into the items
-- so the history stays readable even if the product is later deleted.
CREATE TABLE IF NOT EXISTS stock_takings (
    id         BIGSERIAL PRIMARY KEY,
    branch     TEXT NOT NULL,
    no         INTEGER NOT NULL,
    last_no    INTEGER NOT NULL DEFAULT 0,
    started_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_takings_branch_no ON stock_takings (lower(branch), no);

CREATE TABLE IF NOT EXISTS stock_counts (
    id         BIGSERIAL PRIMARY KEY,
    taking_id  BIGINT NOT NULL REFERENCES stock_takings(id),
    branch     TEXT NOT NULL,
    status     TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','saved')),
    no         INTEGER,
    rack       TEXT NOT NULL DEFAULT '',
    count_date TEXT NOT NULL,
    counted_by TEXT NOT NULL DEFAULT '',
    remarks    TEXT NOT NULL DEFAULT '',
    version    INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL,
    saved_at   TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_counts_taking_no ON stock_counts (taking_id, no);

CREATE TABLE IF NOT EXISTS stock_count_items (
    id          BIGSERIAL PRIMARY KEY,
    count_id    BIGINT NOT NULL REFERENCES stock_counts(id),
    product_id  BIGINT,
    code        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    counted     INTEGER,
    register    INTEGER,
    difference  INTEGER,
    balance     INTEGER,
    movement_id BIGINT,
    removed     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_count_items_count ON stock_count_items (count_id);
CREATE INDEX IF NOT EXISTS ix_count_items_movement ON stock_count_items (movement_id);

-- Stock reserved for customers (see reservations.py). reservation_moves links a
-- reservation to the stock out entries it was collected with.
CREATE TABLE IF NOT EXISTS reservations (
    id             BIGSERIAL PRIMARY KEY,
    no             BIGINT NOT NULL,
    branch         TEXT NOT NULL,
    product_id     BIGINT NOT NULL REFERENCES products(id),
    customer       TEXT NOT NULL,
    executive      TEXT NOT NULL,
    qty            INTEGER NOT NULL CHECK (qty > 0),
    reserved_on    TEXT NOT NULL,
    reserved_until TEXT NOT NULL,
    remarks        TEXT NOT NULL DEFAULT '',
    status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','cancelled')),
    created_by     TEXT NOT NULL DEFAULT '',
    created_at     TEXT NOT NULL,
    updated_by     TEXT NOT NULL DEFAULT '',
    updated_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_reservations_product ON reservations (product_id);
CREATE INDEX IF NOT EXISTS ix_reservations_no ON reservations (no);

CREATE TABLE IF NOT EXISTS reservation_moves (
    id             BIGSERIAL PRIMARY KEY,
    reservation_id BIGINT NOT NULL REFERENCES reservations(id),
    movement_id    BIGINT NOT NULL,
    qty            INTEGER NOT NULL CHECK (qty > 0)
);
CREATE INDEX IF NOT EXISTS ix_reservation_moves_res ON reservation_moves (reservation_id);
CREATE INDEX IF NOT EXISTS ix_reservation_moves_mov ON reservation_moves (movement_id);

-- What happened to a reservation, for Movement History: reserved or released,
-- how many and when. (Collected quantities are the stock out entries themselves.)
CREATE TABLE IF NOT EXISTS reservation_log (
    id             BIGSERIAL PRIMARY KEY,
    reservation_id BIGINT NOT NULL REFERENCES reservations(id),
    seq            INTEGER NOT NULL,
    date           TEXT NOT NULL,
    kind           TEXT NOT NULL CHECK (kind IN ('RESERVED','RELEASED')),
    qty            INTEGER NOT NULL CHECK (qty > 0),
    note           TEXT NOT NULL DEFAULT '',
    done_by        TEXT NOT NULL DEFAULT '',
    created_at     TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_reservation_log_seq ON reservation_log (reservation_id, seq);

-- Changes an admin made to a stock entry: who, when, and the old and new values
-- ("changes" is JSON: detail -> [old, new]). A row is never changed; it goes with its entry.
CREATE TABLE IF NOT EXISTS movement_edits (
    id          BIGSERIAL PRIMARY KEY,
    movement_id BIGINT NOT NULL REFERENCES movements(id) ON DELETE CASCADE,
    edited_at   TEXT NOT NULL,
    edited_by   TEXT NOT NULL,
    changes     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_movement_edits_mov ON movement_edits (movement_id);

-- Saved GST comparisons (see gst.py). counts and result are JSON; a row is never changed.
CREATE TABLE IF NOT EXISTS gst_comparisons (
    id            BIGSERIAL PRIMARY KEY,
    period        TEXT NOT NULL DEFAULT '',
    official_name TEXT NOT NULL DEFAULT '',
    own_name      TEXT NOT NULL DEFAULT '',
    amended       INTEGER NOT NULL DEFAULT 0,
    counts        TEXT NOT NULL,
    result        TEXT NOT NULL,
    saved_by      TEXT NOT NULL DEFAULT '',
    saved_at      TEXT NOT NULL
);

-- Like the other tables on Supabase: closed to its public API. The app connects
-- as the owner, which this does not limit.
DO $$ DECLARE t regclass; BEGIN
    FOR t IN SELECT oid FROM pg_class WHERE NOT relrowsecurity AND oid IN
        ('products'::regclass, 'barcodes'::regclass, 'movements'::regclass, 'users'::regclass, 'sessions'::regclass,
         'branches'::regclass, 'sign_in_attempts'::regclass, 'stock_takings'::regclass, 'stock_counts'::regclass, 'stock_count_items'::regclass, 'view_only'::regclass,
         'accounts_only'::regclass, 'gst_comparisons'::regclass, 'branch_details'::regclass, 'saved_brands'::regclass, 'removed_brands'::regclass, 'movement_edits'::regclass,
         'reservations'::regclass, 'reservation_moves'::regclass, 'reservation_log'::regclass) LOOP
        EXECUTE 'ALTER TABLE ' || t || ' ENABLE ROW LEVEL SECURITY';
    END LOOP;
END $$;
"""

# Tables with an id column, so an INSERT can report the new row's id.
ID_TABLES = {"products", "movements", "users", "sessions", "branches",
             "stock_takings", "stock_counts", "stock_count_items",
             "reservations", "reservation_moves", "reservation_log", "gst_comparisons",
             "movement_edits", "sign_in_attempts"}
_INSERT = re.compile(r"^\s*INSERT\s+INTO\s+(\w+)", re.IGNORECASE)


def is_url(path):
    return isinstance(path, str) and path.startswith(("postgres://", "postgresql://"))


def translate(sql):
    sql = sql.replace("%", "%%").replace("?", "%s")
    sql = re.sub(r"\s+COLLATE\s+NOCASE", "", sql, flags=re.IGNORECASE)
    sql = re.sub(r"\bLIKE\b", "ILIKE", sql)
    sql = re.sub(r"^\s*BEGIN\s+IMMEDIATE\b", "BEGIN", sql, flags=re.IGNORECASE)
    m = _INSERT.match(sql)
    if m and m.group(1).lower() in ID_TABLES and "RETURNING" not in sql.upper():
        sql = sql.rstrip().rstrip(";") + " RETURNING id"
    return sql


def _plain(v):
    # SUM over integers comes back as Decimal; the app expects whole numbers.
    if isinstance(v, decimal.Decimal):
        return int(v) if v == v.to_integral_value() else float(v)
    return v


class Row(dict):
    """A row readable by column name (row["code"]) or position (row[0]), like sqlite3.Row.
    Positions are kept separately: two unnamed columns can share a name."""

    def __init__(self, names, values):
        super().__init__(zip(names, values))
        self._values = list(values)

    def __getitem__(self, key):
        if isinstance(key, int):
            return self._values[key]
        return super().__getitem__(key)


class Cursor:
    def __init__(self, cur, inserted):
        self._cur = cur
        self.rowcount = cur.rowcount
        self.lastrowid = None
        self._first = None
        if inserted and cur.description:
            self._first = cur.fetchone()
            self.lastrowid = self._first[0] if self._first else None

    def _row(self, t):
        if t is None:
            return None
        names = [d.name for d in self._cur.description]
        return Row(names, [_plain(v) for v in t])

    def fetchone(self):
        if self._cur.description is None:
            return None
        return self._row(self._cur.fetchone())

    def fetchall(self):
        if self._cur.description is None:
            return []
        return [self._row(t) for t in self._cur.fetchall()]

    def __iter__(self):
        return iter(self.fetchall())


def ssl_mode(url):
    """Never fall back to an unencrypted connection, except to this computer."""
    import psycopg
    set_ = psycopg.conninfo.conninfo_to_dict(url)
    local = set_.get("host", "") in ("", "localhost", "127.0.0.1", "::1")
    return {} if local or "sslmode" in set_ else {"sslmode": "require"}


class Connection:
    is_pg = True

    def __init__(self, url):
        self.url = url
        self._reused = False   # True while a kept connection runs its first statement
        self._open()

    def _open(self):
        import psycopg
        self._conn = psycopg.connect(self.url, **ssl_mode(self.url), autocommit=True, prepare_threshold=None,
                                     cursor_factory=psycopg.ClientCursor, connect_timeout=10)

    @property
    def usable(self):
        return not (self._conn.closed or self._conn.broken)

    def begin_request(self):
        """Called when a kept connection is used for a new request. If the server
        closed it while idle, the request's first statement reconnects and runs
        again (nothing can have been saved through a dead connection)."""
        self._reused = True

    def end_request(self):
        """Leave the connection clean for the next request: no open transaction."""
        import psycopg
        try:
            if self.usable and self._conn.info.transaction_status != psycopg.pq.TransactionStatus.IDLE:
                self._conn.execute("ROLLBACK")
        except psycopg.Error:
            pass

    def execute(self, sql, args=()):
        import psycopg
        q = translate(sql)
        try:
            cur = self._conn.cursor()
            cur.execute(q, list(args) if args else None)
        except psycopg.OperationalError:
            if not (self._reused and not self.usable):
                raise
            self._open()           # the kept connection had died: reconnect once
            cur = self._conn.cursor()
            cur.execute(q, list(args) if args else None)
        finally:
            self._reused = False
        return Cursor(cur, inserted=q.rstrip().upper().endswith("RETURNING ID"))

    def executescript(self, script):
        self._conn.execute(script)

    def commit(self):
        pass  # autocommit; explicit transactions send COMMIT themselves

    def close(self):
        self._conn.close()
