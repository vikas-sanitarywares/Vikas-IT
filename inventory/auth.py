"""Sign-in, user accounts and server-side sessions.

Its own tables only (see SCHEMA); the stock tables are not touched.

- Passwords are stored as salted hashes (werkzeug), never as text.
- A session is a random token in an HttpOnly cookie. Only its SHA-256 is
  stored, so a copy of the database can't be used to sign in.
- A session ends after SESSION_IDLE_HOURS without use, after
  SESSION_MAX_DAYS in any case, on sign-out, or when an admin ends it.
- Roles: 'admin' can do everything; 'staff' can scan stock in / out, look
  things up and link barcodes, but not import, change opening stock, delete
  entries or manage users.
- 'viewer' (view only) can only look at products and stock: one login that can
  be shared. Kept as a 'staff' row plus a row in view_only, so the users table
  is unchanged. It sees all branches, or one if the admin sets one. It can't
  change its password or see sessions, as that would affect everyone using it.
- 'accounts' can only compare the GST files and manage its own sign-in. Kept as
  a 'staff' row (with no branch) plus a row in accounts_only.
- Branches: each staff account belongs to one branch and only ever sees and
  records that branch's stock. An admin picks the branch to work in (sent as
  the X-Branch header; none = all branches together, view only).
"""
import datetime as dt
import hashlib
import hmac
import os
import re
import secrets
import threading
import time

from flask import g, jsonify, request
from werkzeug.security import check_password_hash, generate_password_hash

from . import db

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name          TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin','staff')),
    active        INTEGER NOT NULL DEFAULT 1,
    branch        TEXT NOT NULL DEFAULT '',
    created_at    TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE TABLE IF NOT EXISTS sessions (
    id         INTEGER PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    last_seen  TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    user_agent TEXT NOT NULL DEFAULT '',
    ip         TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ix_sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS view_only (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS accounts_only (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS sign_in_attempts (
    id       INTEGER PRIMARY KEY,
    key_hash TEXT NOT NULL,
    tried_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_sign_in_attempts ON sign_in_attempts(key_hash, tried_at);
"""



def migrate(conn):
    """Create the sign-in tables; add columns that came later to an existing users table."""
    if getattr(conn, "is_pg", False):
        return  # on Postgres, db.migrate() already made them (with every column)
    conn.executescript(SCHEMA)
    cols = {r[1] for r in conn.execute("PRAGMA table_info(users)")}
    if "branch" not in cols:
        conn.execute("ALTER TABLE users ADD COLUMN branch TEXT NOT NULL DEFAULT ''")
        conn.commit()


def known_branch(name):
    """The branch's proper name, or None if there is no such branch."""
    name = (name or "").strip().lower()
    return next((b for b in db.BRANCHES if b.lower() == name), None)


COOKIE = "sr_session"
IDLE = dt.timedelta(hours=float(os.environ.get("SESSION_IDLE_HOURS", 12)))
MAX_AGE = dt.timedelta(days=float(os.environ.get("SESSION_MAX_DAYS", 7)))
MIN_PASSWORD = 8
# The first ones anybody tries: these words with only digits or signs around them.
EASY_WORDS = {"password", "passwort", "qwerty", "qwertyuiop", "asdfghjkl", "welcome", "admin", "administrator", "letmein",
              "iloveyou", "abc", "abcd", "abcdef", "abcdefgh", "vikas", "vikassanitary", "vikassanitarystores", "ernakulam",
              "kakkanad", "kerala", "india", "kohler", "jaquar", "cera"}
# Staff may not use these (method, path prefix).
ADMIN_ONLY = [
    ("POST", "/api/import/"), ("POST", "/api/opening"), ("DELETE", "/api/movements/"), ("PATCH", "/api/movements/"),
    ("DELETE", "/api/barcodes/"), ("GET", "/api/users"), ("POST", "/api/users"),
    ("PATCH", "/api/users/"), ("DELETE", "/api/users/"), ("GET", "/api/auth/all-sessions"),
    ("GET", "/api/branches"), ("POST", "/api/branches"), ("PATCH", "/api/branches/"),
    ("DELETE", "/api/branches/"), ("POST", "/api/movements/delete"), ("POST", "/api/products/delete"),
    ("POST", "/api/reservations/delete"),
    ("DELETE", "/api/stock-counts/"), ("POST", "/api/gst/"), ("GET", "/api/gst/"),
    ("DELETE", "/api/gst/"), ("POST", "/api/brands"), ("DELETE", "/api/brands/"), ("GET", "/api/brand-list"),
]
# A view-only account may use nothing but these (method, whole path).
VIEWER_MAY = [
    ("GET", r"/api/config"), ("GET", r"/api/products"), ("GET", r"/api/products/\d+"),
    ("GET", r"/api/brands"),
    ("GET", r"/api/lookup"), ("POST", r"/api/auth/logout"),
]
# An accounts user may use nothing but these.
ACCOUNTS_MAY = [
    ("GET", r"/api/config"), ("POST", r"/api/gst/compare"), ("POST", r"/api/gst/history"),
    ("GET", r"/api/gst/history(/\d+(/excel)?)?"), ("POST", r"/api/auth/logout"),
    ("POST", r"/api/auth/password"), ("GET", r"/api/auth/sessions"), ("DELETE", r"/api/auth/sessions/\d+"),
    ("POST", r"/api/auth/sessions/end-others"),
]
ROLES = ("admin", "staff", "viewer", "accounts")
BAD_ROLE = "Role must be admin, staff, view only or accounts"
# Roles kept as a 'staff' row in users plus a row in their own table.
MARKED = {"viewer": "view_only", "accounts": "accounts_only"}
ROLE_MARKS = ("EXISTS (SELECT 1 FROM view_only v WHERE v.user_id = u.id) AS is_viewer, "
              "EXISTS (SELECT 1 FROM accounts_only a WHERE a.user_id = u.id) AS is_accounts")
DUMMY_HASH = generate_password_hash("not-a-real-password")
PUBLIC = {"/api/auth/status", "/api/auth/login", "/api/auth/setup"}


class AuthError(ValueError):
    pass


def now():
    return dt.datetime.now().replace(microsecond=0)


def _ts(d):
    return d.isoformat(sep=" ")


def _hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def check_password(pw, username=""):
    """For a new password. Existing ones are not checked again."""
    pw = str(pw or "")
    if len(pw) < MIN_PASSWORD:
        raise AuthError(f"Password must be at least {MIN_PASSWORD} characters")
    word = re.sub(r"[\W\d_]", "", pw.lower())
    if not word and len(pw) < 12:
        raise AuthError("This password is too easy to guess. Use letters as well as numbers.")
    if len(set(pw)) < 4 or word in EASY_WORDS or word == re.sub(r"[\W\d_]", "", (username or "").lower()) != "":
        raise AuthError("This password is too easy to guess. Use a few unrelated words, for example.")


# ------------------------------------------------------------------- users

def user_count(conn):
    return conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]


def with_role(row):
    """A users row read together with ROLE_MARKS, with its real role filled in."""
    d = dict(row)
    for role in MARKED:
        if d.pop(f"is_{role}"):
            d["role"] = role
    return d


def _mark_role(conn, user_id, role):
    for table in MARKED.values():
        conn.execute(f"DELETE FROM {table} WHERE user_id = ?", (user_id,))
    if role in MARKED:
        conn.execute(f"INSERT INTO {MARKED[role]} (user_id) VALUES (?)", (user_id,))


def public_user(row):
    return {k: row[k] for k in ("id", "username", "name", "role")} | {
        "active": bool(row["active"]), "branch": row["branch"] if row["role"] != "admin" else ""}


def _staff_branch(role, branch):
    if role in ("admin", "accounts") or (role == "viewer" and not (branch or "").strip()):
        return ""   # all branches (accounts: no stock at all)
    b = known_branch(branch)
    if b is None:
        raise AuthError("Choose the branch this account is for")
    return b


def create_user(conn, username, name, password, role="staff", branch=""):
    username = (username or "").strip()
    if not username:
        raise AuthError("Enter a username")
    if role not in ROLES:
        raise AuthError(BAD_ROLE)
    branch = _staff_branch(role, branch)
    check_password(password, username)
    if conn.execute("SELECT 1 FROM users WHERE lower(username) = lower(?)", (username,)).fetchone():
        raise AuthError(f"The username {username} is already taken")
    cur = conn.execute(
        "INSERT INTO users (username, name, password_hash, role, branch) VALUES (?,?,?,?,?)",
        (username, (name or "").strip() or username, generate_password_hash(password),
         "staff" if role in MARKED else role, branch))
    _mark_role(conn, cur.lastrowid, role)
    return cur.lastrowid


def _other_active_admins(conn, user_id):
    return conn.execute(
        "SELECT COUNT(*) FROM users WHERE role='admin' AND active=1 AND id <> ?",
        (user_id,)).fetchone()[0]


def update_user(conn, user_id, name=None, role=None, active=None, password=None, branch=None):
    u = conn.execute(f"SELECT u.*, {ROLE_MARKS} FROM users u WHERE u.id = ?", (user_id,)).fetchone()
    if u is None:
        raise AuthError("User not found")
    u = with_role(u)
    losing_admin = u["role"] == "admin" and u["active"] and (
        (role is not None and role != "admin") or (active is not None and not active))
    if losing_admin and _other_active_admins(conn, user_id) == 0:
        raise AuthError("Keep at least one active admin, or nobody can manage users")
    if role is not None and role not in ROLES:
        raise AuthError(BAD_ROLE)
    if name is not None:
        conn.execute("UPDATE users SET name = ? WHERE id = ?", (name.strip() or u["username"], user_id))
    new_role = role if role is not None else u["role"]
    if role is not None or branch is not None:
        new_branch = _staff_branch(new_role, branch if branch is not None else u["branch"])
        if (new_role != u["role"] and (new_role in MARKED or u["role"] in MARKED)) or (
                new_role == u["role"] != "admin" and new_branch != u["branch"]):
            end_sessions(conn, user_id)  # other branch or other screens: start afresh there
        conn.execute("UPDATE users SET role = ?, branch = ? WHERE id = ?",
                     ("staff" if new_role in MARKED else new_role, new_branch, user_id))
        _mark_role(conn, user_id, new_role)
    if active is not None:
        conn.execute("UPDATE users SET active = ? WHERE id = ?", (1 if active else 0, user_id))
        if not active:
            end_sessions(conn, user_id)
    if password is not None:
        check_password(password, u["username"])
        conn.execute("UPDATE users SET password_hash = ? WHERE id = ?",
                     (generate_password_hash(password), user_id))
        end_sessions(conn, user_id)  # a reset signs the user out everywhere


def delete_user(conn, user_id):
    """Remove an account for good. Stock entries and counts don't refer to
    accounts (they keep the names typed in), so nothing else changes."""
    u = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    if u is None:
        raise AuthError("User not found. They may already have been removed.")
    if u["role"] == "admin" and u["active"] and _other_active_admins(conn, user_id) == 0:
        raise AuthError("Keep at least one active admin, or nobody can manage users")
    end_sessions(conn, user_id)
    _mark_role(conn, user_id, None)
    conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
    return u["username"]


# ---------------------------------------------------------------- sessions

def start_session(conn, user_id, user_agent="", ip=""):
    token = secrets.token_urlsafe(32)
    t = now()
    conn.execute(
        "INSERT INTO sessions (token_hash, user_id, created_at, last_seen, expires_at, user_agent, ip) "
        "VALUES (?,?,?,?,?,?,?)",
        (_hash(token), user_id, _ts(t), _ts(t), _ts(t + MAX_AGE), (user_agent or "")[:200], ip or ""))
    return token


def session_for(conn, token):
    """The live session and user for a cookie token, or None. Expired ones are removed."""
    if not token:
        return None
    row = conn.execute(
        f"SELECT s.id AS sid, s.last_seen, s.expires_at, u.*, {ROLE_MARKS} FROM sessions s "
        "JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?", (_hash(token),)).fetchone()
    if row is None:
        return None
    t = now()
    expired = (not row["active"] or t >= dt.datetime.fromisoformat(row["expires_at"])
               or t - dt.datetime.fromisoformat(row["last_seen"]) >= IDLE)
    if expired:
        conn.execute("DELETE FROM sessions WHERE id = ?", (row["sid"],))
        conn.commit()
        return None
    # Record activity at most once a minute, so reads don't all write.
    if t - dt.datetime.fromisoformat(row["last_seen"]) >= dt.timedelta(minutes=1):
        conn.execute("UPDATE sessions SET last_seen = ? WHERE id = ?", (_ts(t), row["sid"]))
        conn.commit()
    return with_role(row)


def end_sessions(conn, user_id, except_id=None):
    if except_id is None:
        conn.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))
    else:
        conn.execute("DELETE FROM sessions WHERE user_id = ? AND id <> ?", (user_id, except_id))


def list_sessions(conn, user_id=None):
    t = now()
    conn.execute("DELETE FROM sessions WHERE expires_at <= ? OR last_seen <= ?",
                 (_ts(t), _ts(t - IDLE)))
    sql = ("SELECT s.id, s.user_id, u.username, u.name, u.role, u.branch, s.created_at, s.last_seen, s.user_agent, s.ip, "
           f"{ROLE_MARKS} FROM sessions s JOIN users u ON u.id = s.user_id")
    args = []
    if user_id is not None:
        sql += " WHERE s.user_id = ?"
        args.append(user_id)
    return [with_role(r) for r in conn.execute(sql + " ORDER BY s.last_seen DESC", args)]


# ------------------------------------------------------- sign-in throttling

# Wrong passwords allowed: (how many, in how many seconds). Kept in the database,
# because online each request may reach another copy of the server.
PER_NAME = (5, 60)
PER_PLACE = (30, 15 * 60)   # one internet address, any username
KEEP_ATTEMPTS = 60 * 60


def _attempt_key(kind, value):
    # Hashed: people sometimes type their password in the username box.
    return hashlib.sha256(f"{kind}:{value}".encode()).hexdigest()


def start_attempt(conn, *limits):
    """Count this try before the password is checked, so tries sent at the same
    moment are counted too. `limits`: (key, (how many, seconds)). Returns the
    seconds to wait (then nothing is counted), or 0."""
    t = time.time()
    conn.execute("DELETE FROM sign_in_attempts WHERE tried_at < ?", (t - KEEP_ATTEMPTS,))
    ids = [conn.execute("INSERT INTO sign_in_attempts (key_hash, tried_at) VALUES (?, ?)", (key, t)).lastrowid
           for key, _ in limits]
    conn.commit()
    wait = 0
    for key, (most, seconds) in limits:
        found = conn.execute("SELECT COUNT(*), MIN(tried_at) FROM sign_in_attempts WHERE key_hash = ? AND tried_at > ?",
                                (key, t - seconds)).fetchone()
        if found[0] > most:
            wait = max(wait, int(seconds - (t - found[1])) + 1)
    if wait:
        conn.execute(f"DELETE FROM sign_in_attempts WHERE id IN ({', '.join('?' * len(ids))})", ids)
        conn.commit()
    return wait


def clear_attempts(conn, *keys):
    for key in keys:
        conn.execute("DELETE FROM sign_in_attempts WHERE key_hash = ?", (key,))


# ------------------------------------------------------------------ routes

def register(app, conn, shop="", place=""):
    """Add the sign-in routes and the guard that protects every other /api route."""
    secure = os.environ.get("COOKIE_SECURE") == "1"  # also switched on by itself over https
    # On a public website, creating the first admin also needs this code, so a
    # stranger who opens the empty site first can't take it over.
    setup_code = os.environ.get("SETUP_CODE", "")

    def set_cookie(resp, token):
        resp.set_cookie(COOKIE, token, max_age=int(MAX_AGE.total_seconds()), httponly=True,
                        samesite="Lax", path="/",
                        secure=secure or request.is_secure or request.headers.get("X-Forwarded-Proto") == "https")
        return resp

    def clear_cookie(resp):
        resp.delete_cookie(COOKIE, path="/")
        return resp

    def current():
        return getattr(g, "user", None)

    @app.before_request
    def guard():
        path = request.path
        if not path.startswith("/api/"):
            return None
        # A page on another site can't use this register through the browser.
        origin = request.headers.get("Origin")
        if request.method not in ("GET", "HEAD") and origin and \
                origin.split("://", 1)[-1] != request.host:
            return jsonify(error="Request from another site was blocked"), 403
        if path in PUBLIC:
            return None
        method = "GET" if request.method == "HEAD" else request.method   # HEAD asks about the same page
        row = session_for(conn(), request.cookies.get(COOKIE))
        if row is None:
            return jsonify(error="Please sign in", signed_out=True), 401
        g.user, g.session_id = row, row["sid"]
        if row["role"] == "viewer" and not any(
                method == m and re.fullmatch(p, path) for m, p in VIEWER_MAY):
            return jsonify(error="This login can only view products and stock"), 403
        if row["role"] == "accounts":
            if not any(method == m and re.fullmatch(p, path) for m, p in ACCOUNTS_MAY):
                return jsonify(error="This login can only use the GST comparison"), 403
            g.branch = None
            return None
        if row["role"] != "admin" and any(
                method == m and path.startswith(p) for m, p in ADMIN_ONLY):
            return jsonify(error="Only an admin can do this"), 403
        # Which branch's stock this request sees. Staff: always their own.
        if row["role"] == "staff" or (row["role"] == "viewer" and row["branch"]):
            g.branch = known_branch(row["branch"])
            if g.branch is None and not path.startswith("/api/auth/"):
                return jsonify(error="Your account has no branch. Ask an admin to set it."), 403
        else:
            # Header from the screens; ?branch= for plain links such as the Excel download.
            asked = (request.headers.get("X-Branch") or request.args.get("branch") or "").strip()
            g.branch = known_branch(asked) if asked else None
            if asked and g.branch is None:
                return jsonify(error=f"There is no branch called {asked}", bad_branch=True), 400
        return None

    @app.errorhandler(AuthError)
    def _auth_error(e):
        return jsonify(error=str(e)), 400

    def body():
        b = request.get_json(force=True, silent=True)
        return b if isinstance(b, dict) else {}

    def too_many(wait):
        when = f"{wait} seconds" if wait < 90 else f"{-(-wait // 60)} minutes"
        return jsonify(error=f"Too many wrong passwords. Try again in {when}."), 429

    def me(row):
        return public_user(row) | {"session_id": row["sid"]}

    @app.get("/api/auth/status")
    def auth_status():
        c = conn()
        row = session_for(c, request.cookies.get(COOKIE))
        return jsonify(shop=shop, place=place, setup_needed=user_count(c) == 0,
                       branches=db.BRANCHES if row else [], setup_code_required=bool(setup_code),
                       branch_details=db.BRANCH_DETAILS if row and row["role"] in ("admin", "viewer") else {},
                       user=me(row) if row else None,
                       idle_hours=IDLE.total_seconds() / 3600)

    @app.post("/api/auth/setup")
    def auth_setup():
        """Create the first admin. Only possible while there are no users at all."""
        b = body()
        if setup_code and not hmac.compare_digest(str(b.get("setup_code", "")), setup_code):
            raise AuthError("Wrong setup code. It's the SETUP_CODE set for this website.")
        c = conn()
        c.execute("BEGIN IMMEDIATE")
        try:
            if user_count(c) > 0:
                raise AuthError("Setup is already done. Sign in instead.")
            uid = create_user(c, b.get("username"), b.get("name"), b.get("password"), "admin")
            token = start_session(c, uid, request.headers.get("User-Agent"), request.remote_addr)
            c.execute("COMMIT")
        except Exception:
            c.execute("ROLLBACK")
            raise
        row = session_for(c, token)
        return set_cookie(jsonify(user=me(row)), token), 201

    @app.post("/api/auth/login")
    def auth_login():
        b = body()
        username = str(b.get("username", "")).strip()
        name_key, place_key = _attempt_key("name", username.lower()), _attempt_key("place", request.remote_addr)
        c = conn()
        wait = start_attempt(c, (name_key, PER_NAME), (place_key, PER_PLACE))
        if wait:
            return too_many(wait)
        u = c.execute("SELECT * FROM users WHERE lower(username) = lower(?)", (username,)).fetchone()
        # Check a hash even for unknown names, so timing doesn't reveal which names exist.
        ok = check_password_hash(u["password_hash"] if u else DUMMY_HASH, str(b.get("password", ""))) and u is not None
        if not ok:
            return jsonify(error="Wrong username or password"), 401
        if not u["active"]:
            return jsonify(error="This account is switched off. Ask an admin."), 403
        clear_attempts(c, name_key)
        c.execute("DELETE FROM sign_in_attempts WHERE id = (SELECT MAX(id) FROM sign_in_attempts WHERE key_hash = ?)", (place_key,))
        token = start_session(c, u["id"], request.headers.get("User-Agent"), request.remote_addr)
        c.commit()
        return set_cookie(jsonify(user=me(session_for(c, token))), token)

    @app.post("/api/auth/logout")
    def auth_logout():
        c = conn()
        c.execute("DELETE FROM sessions WHERE id = ?", (g.session_id,))
        c.commit()
        return clear_cookie(jsonify(ok=True))

    @app.post("/api/auth/password")
    def auth_password():
        """Change your own password. Your other sessions are signed out."""
        b = body()
        c = conn()
        key = _attempt_key("change", current()["id"])
        wait = start_attempt(c, (key, PER_NAME))
        if wait:
            return too_many(wait)
        if not check_password_hash(current()["password_hash"], str(b.get("current", ""))):
            raise AuthError("Your current password is wrong")
        clear_attempts(c, key)
        check_password(b.get("new"), current()["username"])
        c.execute("UPDATE users SET password_hash = ? WHERE id = ?",
                  (generate_password_hash(b["new"]), current()["id"]))
        end_sessions(c, current()["id"], except_id=g.session_id)
        c.commit()
        return jsonify(ok=True)

    @app.get("/api/auth/sessions")
    def my_sessions():
        rows = list_sessions(conn(), current()["id"])
        conn().commit()
        return jsonify([r | {"current": r["id"] == g.session_id} for r in rows])

    @app.get("/api/auth/all-sessions")
    def all_sessions():
        rows = list_sessions(conn())
        conn().commit()
        return jsonify([r | {"current": r["id"] == g.session_id} for r in rows])

    @app.delete("/api/auth/sessions/<int:sid>")
    def end_one(sid):
        c = conn()
        row = c.execute("SELECT user_id FROM sessions WHERE id = ?", (sid,)).fetchone()
        if row is None:
            return jsonify(error="That session has already ended"), 404
        if row["user_id"] != current()["id"] and current()["role"] != "admin":
            return jsonify(error="Only an admin can do this"), 403
        c.execute("DELETE FROM sessions WHERE id = ?", (sid,))
        c.commit()
        return jsonify(ok=True)

    @app.post("/api/auth/sessions/end-others")
    def end_others():
        c = conn()
        end_sessions(c, current()["id"], except_id=g.session_id)
        c.commit()
        return jsonify(ok=True)

    # ------------------------------------------------------ users (admin)
    @app.get("/api/users")
    def users():
        c = conn()
        rows = c.execute(
            f"SELECT u.*, {ROLE_MARKS}, (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id) AS sessions, "
            "(SELECT MAX(last_seen) FROM sessions s WHERE s.user_id = u.id) AS last_seen "
            "FROM users u ORDER BY u.active DESC, u.name COLLATE NOCASE").fetchall()
        return jsonify([public_user(with_role(r)) | {"sessions": r["sessions"], "last_seen": r["last_seen"],
                                          "created_at": r["created_at"]} for r in rows])

    @app.post("/api/users")
    def add_user():
        b = body()
        c = conn()
        with_tx(c, lambda: create_user(c, b.get("username"), b.get("name"), b.get("password"),
                                       b.get("role") or "staff", b.get("branch") or ""))
        return jsonify(ok=True), 201

    @app.patch("/api/users/<int:uid>")
    def edit_user(uid):
        b = body()
        c = conn()
        if uid == current()["id"] and (b.get("active") is False or b.get("role") not in (None, "admin")):
            raise AuthError("You can't switch off or demote your own account")
        with_tx(c, lambda: update_user(c, uid, b.get("name"), b.get("role"), b.get("active"),
                                       b.get("password"), b.get("branch")))
        return jsonify(ok=True)

    @app.delete("/api/users/<int:uid>")
    def remove_user(uid):
        if uid == current()["id"]:
            raise AuthError("You can't remove your own account")
        c = conn()
        return jsonify(removed=with_tx(c, lambda: delete_user(c, uid)))


def with_tx(conn, fn):
    try:
        conn.execute("BEGIN")
        out = fn()
        conn.execute("COMMIT")
        return out
    except Exception:
        conn.execute("ROLLBACK")
        raise
