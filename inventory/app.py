"""Vikas Sanitary Stores - barcode stock register (web app).

Run:  python -m inventory.app      then open http://localhost:5000
"""
import datetime as dt
import io
import os
import threading
import time

import openpyxl
from flask import Flask, g, jsonify, request, send_file, send_from_directory
from openpyxl.styles import Alignment, Font

from . import auth, counts, db, gst, importers, labels, reservations

# Dates and times are the shop's (India), also on servers that run in UTC such as Vercel.
if hasattr(time, "tzset"):
    os.environ["TZ"] = os.environ.get("APP_TIMEZONE", "Asia/Kolkata")
    time.tzset()

SHOP_NAME = os.environ.get("SHOP_NAME", "Vikas Sanitary Stores")
SHOP_PLACE = os.environ.get("SHOP_PLACE", "Ernakulam")
# Raised whenever the API changes. The web page compares it with its own and
# asks for a restart if the running server is older than the page.
API_VERSION = 20
WEB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "web")


# Sent with everything. Pages may only load their own files and can't be shown
# inside another website. vercel.json repeats these for the online pages.
PROTECTION = {
    "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; "
                               "object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "same-origin",
}


def excel_file(wb):
    """The workbook as a file to send. Text people typed is never run as a formula."""
    for ws in wb.worksheets:
        for row in ws.iter_rows():
            for cell in row:
                if cell.data_type == "f":
                    cell.data_type = "s"
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf


def create_app(db_path=None):
    app = Flask(__name__, static_folder=None)
    app.config["DB_PATH"] = db_path or db.DEFAULT_PATH
    app.config["MAX_CONTENT_LENGTH"] = 20 * 1024 * 1024

    # An online (Postgres) connection takes several network round trips to open,
    # so a warm server keeps one per thread and reuses it for the next request.
    # The local SQLite file is cheap to open and is opened per request as before.
    kept = threading.local()

    def conn():
        if "conn" not in g:
            c = getattr(kept, "conn", None)
            if c is not None and c.usable:
                c.begin_request()
            else:
                c = db.connect(app.config["DB_PATH"])
                if getattr(c, "is_pg", False):
                    kept.conn = c
            g.conn = c
        return g.conn

    # The sign-in tables are new and separate; create them if missing.
    c0 = db.migrate(app.config["DB_PATH"])
    auth.migrate(c0)
    db.seed_branches(c0)
    db.fill_branch_details(c0)
    reservations.backfill(c0)
    if getattr(c0, "is_pg", False):
        kept.conn = c0   # reuse the start-up connection for the first request
    else:
        c0.close()

    @app.before_request
    def _branches():
        # The branch list can change (Settings → Branches), also on another
        # server instance: read it fresh for every API request.
        if request.path.startswith("/api/"):
            db.load_branches(conn())

    auth.register(app, conn, SHOP_NAME, SHOP_PLACE)

    @app.after_request
    def _protect(resp):
        for k, v in PROTECTION.items():
            resp.headers.setdefault(k, v)
        if request.path.startswith("/api/"):
            resp.headers["Cache-Control"] = "no-store"   # stock data isn't left in a shared computer's browser
        return resp

    @app.teardown_appcontext
    def _close(_exc):
        c = g.pop("conn", None)
        if c is None:
            return
        if getattr(c, "is_pg", False) and getattr(kept, "conn", None) is c:
            c.end_request()   # kept open for the next request
        else:
            c.close()

    @app.errorhandler(ValueError)
    def _bad(e):
        return jsonify(error=str(e)), 400

    def body():
        b = request.get_json(force=True, silent=True)
        return b if isinstance(b, dict) else {}

    def number(name, default, most):
        """A limit or offset from the address, never negative or without end."""
        return max(0, min(int(request.args.get(name, default)), most))

    def branch():
        """The branch this request works in (None = all branches, admin only)."""
        return g.get("branch")

    def need_branch():
        """Recording stock needs one branch: stock is kept per branch."""
        if not branch():
            raise ValueError("Choose a branch first: stock is kept separately for each branch")
        return branch()

    def product_json(p):
        out = dict(p)
        if "balance" not in out:
            out["balance"] = db.balance(conn(), p["id"], branch=branch())
        out["reserved"] = reservations.reserved_totals(conn(), branch()).get(p["id"], 0)
        return out

    # ------------------------------------------------------------- pages
    @app.get("/")
    def index():
        # The React app, built from frontend/ into inventory/web.
        if not os.path.exists(os.path.join(WEB, "index.html")):
            return ("The screens haven't been built yet. In the frontend folder run: "
                    "npm install, then npm run build.", 503, {"Content-Type": "text/plain; charset=utf-8"})
        resp = send_from_directory(WEB, "index.html")
        resp.headers["Cache-Control"] = "no-cache"
        return resp

    @app.get("/assets/<path:name>")
    def web_assets(name):
        return send_from_directory(os.path.join(WEB, "assets"), name)

    @app.get("/api/config")
    def config():
        return jsonify(shop=SHOP_NAME, place=SHOP_PLACE, branch=branch() or "",
                       branches=db.BRANCHES,
                       today=dt.date.today().isoformat(),
                       products=0 if g.user["role"] == "accounts" else db.count_products(conn()), reasons=db.REASONS,
                       api_version=API_VERSION)

    @app.get("/api/summary")
    def summary():
        today = dt.date.today().isoformat()
        b = branch()
        held = reservations.reserved_totals(conn(), b)
        return jsonify(products=db.count_products(conn()), today=today, branch=b or "",
                       moved_today=db.today_totals(conn(), today, b),
                       stock=db.units_in_stock(conn(), b),
                       reserved={"units": sum(held.values()), "products": len(held)},
                       recent=db.list_movements(conn(), limit=number("limit", 8, 100), branch=b)["rows"],
                       waiting=db.waiting_for_stock_in(conn(), b))

    @app.get("/api/waiting")
    def waiting():
        return jsonify(db.waiting_for_stock_in(conn(), branch()))

    # ---------------------------------------------------------- products
    @app.get("/api/lookup")
    def lookup():
        text = request.args.get("code", "")
        p, units = db.resolve_scan(conn(), text)
        if p is None and labels.is_label(text):   # a QR label: the code is inside the text
            p, code, fits = labels.read_label(conn(), text)
            units = 1
            if p is None:
                return jsonify(error="not_found", label=True, label_code=code,
                               suggestions=[product_json(f) for f in fits]), 404
        if p is None:
            return jsonify(error="not_found", code=request.args.get("code", "")), 404
        # units: how many one scan of this code stands for (a box of 2 = 2).
        return jsonify(product_json(p) | {"scan_units": units})

    @app.get("/api/products")
    def products():
        rows = db.search_products(
            conn(), request.args.get("q", ""),
            limit=number("limit", 100, 50000),
            offset=number("offset", 0, 10**9),
            in_stock_only=request.args.get("in_stock") == "1",
            stock=request.args.get("stock") or None,
            branch=branch(),
        )
        held = reservations.reserved_totals(conn(), branch())
        return jsonify([dict(r) | {"reserved": held.get(r["id"], 0)} for r in rows])

    @app.get("/api/products/<int:pid>")
    def product(pid):
        p = db.get_product(conn(), pid)
        if p is None:
            return jsonify(error="Product not found"), 404
        out = product_json(db.product_totals(conn(), pid, branch()))
        out["barcodes"] = [r[0] for r in conn().execute(
            "SELECT barcode FROM barcodes WHERE product_id = ?", (pid,))]
        if branch() is None:   # viewing all branches (staff always have one)
            held = reservations.reserved_by_branch(conn(), pid)
            out["by_branch"] = [b | {"reserved": held.get(b["branch"].lower(), 0)} for b in db.stock_by_branch(conn(), pid)]
        return jsonify(out)

    @app.post("/api/products")
    def add_product():
        b = body()
        code = str(b.get("code", "")).strip()
        if not code or not str(b.get("description", "")).strip():
            raise ValueError("Product code and description are required")
        c = conn()
        if db.find_product(c, code):
            raise ValueError(f"{code} already exists")
        with db.tx(c):
            db.upsert_product(c, code, b["description"].strip(), listed_brand(c, b.get("brand") or "Kohler"),
                              (b.get("unit") or "").strip() or "Nos")
            p = db.find_product(c, code)
            if b.get("barcode") and b["barcode"].strip().lower() != code.lower():
                db.link_barcode(c, b["barcode"], p["id"])
        return jsonify(product_json(p)), 201

    def listed_brand(c, value):
        """A brand typed for one product, as it is in the list. Only an admin adds to the list."""
        name = db.brand_name(c, value)
        if g.user["role"] != "admin" and name not in db.brands(c):
            raise ValueError(f"{name} is not in the brand list. Ask an admin to add it.")
        return name

    @app.get("/api/brands")
    def brands():
        return jsonify(db.brands(conn()))

    @app.post("/api/brands")
    def save_brand():
        c = conn()
        with db.tx(c):
            name = db.save_brand(c, body().get("name"))
        return jsonify(name=name, brands=db.brands(c)), 201

    @app.get("/api/brand-list")
    def brand_list():
        return jsonify(db.brand_list(conn()))

    @app.delete("/api/brands/<path:name>")
    def delete_brand(name):
        c = conn()
        with db.tx(c):
            name = db.delete_brand(c, name)
        return jsonify(removed=name)

    @app.get("/api/products/with-entries")
    def products_with_entries():
        return jsonify(sorted(db.products_with_entries(conn())))

    @app.post("/api/products/delete")
    def delete_products():
        """Admin: delete products that have no stock entries; others are skipped."""
        c = conn()
        with db.tx(c):
            res = db.delete_products(c, body().get("ids") or [])
        return jsonify(res)

    @app.patch("/api/products/<int:pid>")
    def edit_product(pid):
        b = body()
        c = conn()
        with db.tx(c):
            db.update_product(c, pid, b.get("description"),
                              listed_brand(c, b["brand"]) if str(b.get("brand") or "").strip() else None, b.get("unit"))
        return jsonify(product_json(db.product_totals(c, pid, branch())))

    @app.get("/api/movements")
    def movements():
        a = request.args
        return jsonify(db.list_movements(
            conn(), a.get("from") or None, a.get("to") or None,
            int(a["product_id"]) if a.get("product_id") else None, a.get("type") or None,
            a.get("q", ""), number("limit", 50, 5000), number("offset", 0, 10**9), branch()))

    @app.get("/api/movements.xlsx")
    def movements_xlsx():
        """Movement History as Excel: every movement matching the filters on screen."""
        a = request.args
        f, t, ty, q = a.get("from") or None, a.get("to") or None, a.get("type") or None, a.get("q", "")
        data = db.list_movements(conn(), f, t, None, ty, q, 100000, 0, branch())
        fmt = lambda d: dt.date.fromisoformat(d).strftime("%d-%m-%Y") if d else "-"
        shown = {"IN": "Stock in only", "OUT": "Stock out only", "EARLY": "Sold before stock-in only",
                 "COUNT": "Stock counts only", "RESERVE": "Reservations only"}.get(ty, "All movements")
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Movement History"
        ws.append([SHOP_NAME]); ws.append([f"{SHOP_PLACE} · Branch: {branch() or 'All branches'}"])
        ws.append(["Movement History"])
        ws.append([f"From: {fmt(f)} To: {fmt(t)}    {shown}" + (f"    Search: {q.strip()}" if q.strip() else "")])
        ws.append(["SNo", "Date", "Voucher No", "Branch", "Party", "Product Code", "Product Description",
                   "Reason", "Receipts Quantity", "Issues Quantity", "Remarks", "Reserved / Released", "Changes"])
        for r in range(1, 6):
            ws.cell(r, 1).font = Font(bold=True)
        for cell in ws[5]:
            cell.font = Font(bold=True)
        rec = iss = 0
        # Oldest first, like a register.
        for n, m in enumerate(reversed(data["rows"]), start=1):
            out = m["type"] == "OUT"
            held = {"RESERVED": m["qty"], "RELEASED": -m["qty"]}.get(m["type"])   # moves no stock
            rec += 0 if out or held else m["qty"]
            iss += m["qty"] if out else 0
            reason = "Opening stock" if m["type"] == "OPENING" else (m["reason"] or "")
            if m.get("early"):
                reason += " (sold before stock-in)"
            if m["handed_over"]:
                reason += " (reserved stock)"
            remarks = m["remarks"]
            if m.get("counted") is not None:
                remarks = f"Counted {m['counted']}, register showed {m['register']}" + (f" · {remarks}" if remarks else "")
            if held:
                remarks = f"Sales executive: {m['executive']} · {remarks}"
            ws.append([n, dt.date.fromisoformat(m["date"]), m["voucher_no"], m["branch"], m["party"],
                       m["code"], m["description"], reason,
                       None if out or held else m["qty"], m["qty"] if out else None, remarks, held,
                       db.edits_text(m.get("edits", [])) or None])
        ws.append([None, None, None, None, None, None, None, "Total", rec, iss, None, None, None])
        for cell in ws[ws.max_row]:
            cell.font = Font(bold=True)
        for row in ws.iter_rows(min_row=6, min_col=2, max_col=2):
            row[0].number_format = "DD-MM-YYYY"
        for col, w in zip("ABCDEFGHIJKLM", (6, 12, 12, 12, 28, 16, 40, 26, 12, 12, 34, 12, 60)):
            ws.column_dimensions[col].width = w
        buf = excel_file(wb)
        name = f"Movement History {branch() or 'All branches'}" + (f" {f} to {t}" if f and t else "")
        return send_file(buf, as_attachment=True, download_name=f"{name}.xlsx",
                         mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")

    @app.post("/api/barcodes")
    def link_barcode():
        b = body()
        c = conn()
        if not db.get_product(c, int(b.get("product_id", 0))):
            raise ValueError("Product not found")
        if b.get("move") and g.user["role"] != "admin":
            return jsonify(error="Only an admin can move a barcode from one product to another"), 403
        try:
            with db.tx(c):
                db.link_barcode(c, str(b.get("barcode", "")), int(b["product_id"]),
                                move=bool(b.get("move")))
        except db.BarcodeInUse as e:
            return jsonify(error=str(e), in_use=True, current=dict(e.current)), 409
        return jsonify(product_json(db.get_product(c, int(b["product_id"]))))

    @app.get("/api/barcodes")
    def list_barcodes():
        rows = conn().execute(
            "SELECT b.barcode, p.id AS product_id, p.code, p.description FROM barcodes b "
            "JOIN products p ON p.id = b.product_id ORDER BY p.description, b.barcode").fetchall()
        return jsonify([dict(r) for r in rows])

    @app.delete("/api/barcodes/<path:barcode>")
    def unlink_barcode(barcode):
        c = conn()
        with db.tx(c):
            n = c.execute("DELETE FROM barcodes WHERE lower(barcode) = lower(?)", (barcode,)).rowcount
        if not n:
            return jsonify(error="Barcode link not found"), 404
        return jsonify(ok=True)

    # --------------------------------------------------------- movements
    @app.post("/api/movements")
    def post_movements():
        """Save one scanning session (stock in or stock out) as a single batch."""
        b = body()
        type_ = b.get("type")
        if type_ not in ("IN", "OUT"):
            raise ValueError("type must be IN or OUT")
        date = b.get("date") or dt.date.today().isoformat()
        items = b.get("items") or []
        if not items:
            raise ValueError("Scan at least one product")
        # "Sell anyway": stock has arrived but isn't entered yet. Only for stock out,
        # only when asked for, and marked in the remarks so the ledger shows it.
        early = bool(b.get("early")) and type_ == "OUT"
        remarks = (b.get("remarks") or "").strip()
        db.check_details(type_, b.get("reason", ""), b)
        if early:
            remarks = db.EARLY_NOTE + (f" · {remarks}" if remarks else "")
        where = need_branch()  # never taken from the request body
        reason = b.get("reason", "")
        note = db.make_note(type_, reason, remarks)
        # The reservation being collected, and whether other customers' reserved
        # stock may be used (asked for on the screen, and noted in the remarks).
        no = int(b["reservation"]) if type_ == "OUT" and b.get("reservation") else None
        used_note = db.make_note(type_, reason, remarks + (" · " if remarks else "") + "Used reserved stock")
        c = conn()
        try:
            with db.tx(c):
                held = reservations.check_free(c, items, where, no) if type_ == "OUT" else []
                if held and not b.get("use_reserved"):
                    raise reservations.ReservedStock(held)
                used = {h["product_id"] for h in held}
                ids = [db.add_movement(c, int(it["product_id"]), date, type_, int(it["qty"]),
                                       voucher_no=str(b.get("voucher_no", "")).strip(),
                                       branch=where,
                                       party=str(b.get("party", "")).strip(),
                                       note=used_note if int(it["product_id"]) in used else note,
                                       allow_negative=early)
                       for it in items]
                if no:
                    reservations.collect(c, no, where, [(m, int(it["product_id"]), int(it["qty"])) for m, it in zip(ids, items)])
        except reservations.ReservedStock as e:
            return jsonify(error=str(e), reserved=e.items), 409
        except db.StockError as e:
            return jsonify(error=str(e)), 409
        return jsonify(saved=len(ids), ids=ids), 201

    # ------------------------------------------------------- reservations
    def me():
        return g.user["name"] or g.user["username"]

    def reservation_rows():
        a = request.args
        return reservations.listing(conn(), branch(), a.get("state", ""), a.get("q", ""), a.get("from") or None,
                                    a.get("to") or None, int(a["product_id"]) if a.get("product_id") else None)

    @app.get("/api/reservations")
    def list_reservations():
        return jsonify(reservation_rows())

    @app.post("/api/reservations")
    def reserve():
        b = body()
        where = need_branch()
        c = conn()
        try:
            with db.tx(c):
                no = reservations.create(c, where, b.get("items") or [], b.get("customer"), b.get("executive"),
                                         b.get("reserved_until"), b.get("remarks"), me())
        except db.StockError as e:
            return jsonify(error=str(e)), 409
        return jsonify(no=no), 201

    @app.patch("/api/reservations/<int:rid>")
    def edit_reservation(rid):
        c = conn()
        try:
            with db.tx(c):
                reservations.edit(c, rid, branch(), body(), me())
        except db.StockError as e:
            return jsonify(error=str(e)), 409
        return jsonify(ok=True)

    @app.post("/api/reservations/<int:rid>/cancel")
    def cancel_reservation(rid):
        c = conn()
        with db.tx(c):
            reservations.cancel(c, rid, branch(), me())
        return jsonify(ok=True)

    @app.post("/api/reservations/delete")
    def delete_reservations():
        """Admin: delete the selected finished reservations. Open ones are kept."""
        c = conn()
        with db.tx(c):
            res = reservations.delete(c, body().get("ids") or [], branch())
        return jsonify(res)

    @app.get("/api/reservations.xlsx")
    def reservations_xlsx():
        """Stock Reservation Report as Excel: the rows matching the filters on screen."""
        rows = reservation_rows()
        a = request.args
        fmt = lambda d: dt.date.fromisoformat(d).strftime("%d-%m-%Y") if d else "-"
        shown = {"open": "Reserved now", "overdue": "Date passed", "collected": "Collected",
                 "cancelled": "Cancelled"}.get(a.get("state"), "All reservations")
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Stock Reservation Report"
        ws.append([SHOP_NAME]); ws.append([f"{SHOP_PLACE} · Branch: {branch() or 'All branches'}"])
        ws.append(["Stock Reservation Report"])
        q = a.get("q", "").strip()
        ws.append([f"Reserved from: {fmt(a.get('from'))} To: {fmt(a.get('to'))}    {shown}" + (f"    Search: {q}" if q else "")])
        ws.append(["SNo", "Sales Executive", "Customer", "Reserved On", "Reserved Until", "Period (days)", "Product Code",
                   "Product Description", "Branch", "Quantity Reserved", "Collected", "Still Reserved", "Status", "Remarks"])
        for r in range(1, 6):
            ws.cell(r, 1).font = Font(bold=True)
        for cell in ws[5]:
            cell.font = Font(bold=True)
        label = {"active": "Reserved", "overdue": "Date passed", "collected": "Collected", "cancelled": "Cancelled"}
        for n, r in enumerate(rows, start=1):
            ws.append([n, r["executive"], r["customer"], dt.date.fromisoformat(r["reserved_on"]),
                       dt.date.fromisoformat(r["reserved_until"]), r["days"], r["code"], r["description"], r["branch"],
                       r["qty"], r["taken"], r["remaining"],
                       label[r["state"]] + (f" (short {r['short']})" if r["short"] else ""), r["remarks"]])
        ws.append([None] * 8 + ["Total"] + [sum(r[k] for r in rows) for k in ("qty", "taken", "remaining")])
        for cell in ws[ws.max_row]:
            cell.font = Font(bold=True)
        for row in ws.iter_rows(min_row=6, min_col=4, max_col=5):
            for cell in row:
                cell.number_format = "DD-MM-YYYY"
        for col, w in zip("ABCDEFGHIJKLMN", (6, 20, 26, 13, 14, 13, 16, 40, 18, 12, 11, 13, 20, 26)):
            ws.column_dimensions[col].width = w
        buf = excel_file(wb)
        return send_file(buf, as_attachment=True,
                         download_name=f"Stock Reservation Report {branch() or 'All branches'}.xlsx",
                         mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")

    # ------------------------------------------------------- stock counts
    @app.errorhandler(counts.Conflict)
    def _conflict(e):
        return jsonify(error=str(e)), 409

    @app.get("/api/stock-count")
    def stock_count_overview():
        return jsonify(counts.overview(conn(), need_branch()))

    @app.post("/api/stock-count")
    def stock_count():
        """Save what was counted on one rack: one adjustment per product that
        differs from the register. Everyone, for their own branch."""
        b, where, c = body(), need_branch(), conn()
        if (b.get("date") or "") > dt.date.today().isoformat():
            raise ValueError("The count date can't be in the future")
        with db.tx(c):
            return jsonify(counts.save(c, where, b)), 201

    @app.post("/api/stock-count/new")
    def stock_count_new():
        where, c = need_branch(), conn()
        with db.tx(c):
            counts.start_new(c, where)
        return jsonify(counts.overview(c, where)), 201

    @app.post("/api/stock-count/drafts")
    @app.put("/api/stock-count/drafts/<int:cid>")
    def stock_count_draft(cid=None):
        where, c = need_branch(), conn()
        with db.tx(c):
            return jsonify(counts.save_draft(c, where, body(), cid)), 200 if cid else 201

    @app.delete("/api/stock-count/drafts/<int:cid>")
    def stock_count_discard(cid):
        where, c = need_branch(), conn()
        with db.tx(c):
            counts.discard_draft(c, cid, where)
        return jsonify(ok=True)

    @app.get("/api/stock-counts")
    def stock_count_history():
        a = request.args
        return jsonify(counts.history(conn(), branch(), a.get("from", ""), a.get("to", ""), a.get("q", ""),
                                      max(1, number("page", 1, 10**6))))

    @app.get("/api/stock-counts/<int:cid>")
    def stock_count_detail(cid):
        r = counts.detail(conn(), cid, branch())
        return jsonify(r) if r else (jsonify(error="Stock count not found"), 404)

    @app.delete("/api/stock-counts/<int:cid>")
    def stock_count_delete(cid):
        c = conn()   # admins only, see auth.ADMIN_ONLY
        try:
            with db.tx(c):
                return jsonify(counts.delete_count(c, cid, branch()))
        except db.StockError as e:
            return jsonify(error=str(e)), 409

    @app.get("/api/movements/recent")
    def recent():
        rows = db.recent_movements(conn(), number("limit", 30, 1000),
                                   request.args.get("type") or None, branch())
        return jsonify([dict(r) for r in rows])

    @app.delete("/api/movements/<int:mid>")
    def delete_movement(mid):
        c = conn()
        row = c.execute("SELECT branch FROM movements WHERE id = ?", (mid,)).fetchone()
        if row and branch() and db.branch_of(row).lower() != branch().lower():
            return jsonify(error="That entry belongs to another branch"), 403
        try:
            with db.tx(c):
                db.delete_movement(c, mid)
        except db.StockError as e:
            return jsonify(error=str(e)), 409
        return jsonify(ok=True)

    @app.patch("/api/movements/<int:mid>")
    def edit_movement(mid):
        """Admin: correct a saved entry. The old values are kept (movement_edits)."""
        c = conn()
        row = c.execute("SELECT branch FROM movements WHERE id = ?", (mid,)).fetchone()
        if row and branch() and db.branch_of(row).lower() != branch().lower():
            return jsonify(error="That entry belongs to another branch"), 403
        try:
            with db.tx(c):
                changed = db.edit_movement(c, mid, body(), me())
        except db.StockError as e:
            return jsonify(error=str(e)), 409
        return jsonify(changed=changed)

    @app.post("/api/movements/delete")
    def delete_movements_bulk():
        """Admin: delete the selected entries together, or none of them."""
        ids = body().get("ids") or []
        c = conn()
        try:
            with db.tx(c):
                res = db.delete_movements(c, ids, branch())
        except db.StockError as e:
            return jsonify(error=str(e)), 409
        return jsonify(res)

    @app.post("/api/opening")
    def opening():
        b = body()
        c = conn()
        pid = int(b.get("product_id", 0))
        if not db.get_product(c, pid):
            raise ValueError("Product not found")
        where = need_branch()
        try:
            with db.tx(c):
                db.set_opening(c, pid, b.get("date") or dt.date.today().isoformat(),
                               int(b.get("qty", 0)), branch=where)
        except db.StockError as e:
            return jsonify(error=str(e)), 409
        return jsonify(product_json(db.get_product(c, pid)))

    # ---------------------------------------------------------- branches
    @app.get("/api/branches")
    def branches():
        return jsonify(db.list_branches(conn()))

    @app.post("/api/branches")
    def add_branch():
        c, b = conn(), body()
        with db.tx(c):
            name = db.add_branch(c, b.get("name"), b.get("place"), b.get("kind"))
        return jsonify(name=name), 201

    @app.patch("/api/branches/<int:bid>")
    def update_branch(bid):
        c = conn()
        with db.tx(c):
            old, new, n = db.update_branch(c, bid, body())
        return jsonify(old=old, name=new, relabelled=n)

    @app.delete("/api/branches/<int:bid>")
    def delete_branch(bid):
        c = conn()
        with db.tx(c):
            name = db.delete_branch(c, bid)
        return jsonify(removed=name)

    # Which reasons' party names to suggest for each kind of field.
    PARTY_KINDS = {
        "supplier": ["New stock received", "Return to supplier"],
        "customer": ["Customer purchase", "Customer return"],
        "location": ["Transfer received", "Transfer to another location"],
    }

    @app.get("/api/parties")
    def parties():
        """Names typed before, most used first (then most recent). With `kind`,
        only names used for that kind (suppliers, customers or locations), from
        every branch; without it, any name used in this branch."""
        q = request.args.get("q", "").strip()
        kind = request.args.get("kind", "")
        booked = []   # names typed on reservations
        if kind in ("customer", "executive"):
            col = "customer" if kind == "customer" else "executive"
            booked = [r["name"] for r in conn().execute(
                f"SELECT {col} AS name, COUNT(*) n FROM reservations WHERE {col} LIKE ? GROUP BY {col} ORDER BY n DESC, {col} LIMIT 20",
                (f"%{q}%",)).fetchall()]
            if kind == "executive":
                return jsonify(booked)
        reasons = PARTY_KINDS.get(kind)
        args = [f"%{q}%"]
        if reasons:
            where = " AND (" + " OR ".join(["m.note LIKE ?"] * len(reasons)) + ")"
            args += [f"{r}%" for r in reasons]
        else:
            bw, ba = db.where_branch(branch())
            where = f" AND NOT {db.IS_COUNT}{bw}"
            args += ba
        rows = conn().execute(
            f"SELECT party, COUNT(*) n, MAX(m.id) last FROM movements m WHERE party <> '' AND party LIKE ?{where} "
            "GROUP BY party ORDER BY n DESC, last DESC LIMIT 20", args).fetchall()
        return jsonify(list(dict.fromkeys([r["party"] for r in rows] + booked))[:20])

    # ------------------------------------------------------------ ledger
    def ledger_args():
        pid = int(request.args.get("product_id", 0))
        p = db.get_product(conn(), pid)
        if p is None:
            raise ValueError("Choose a product")
        return p, request.args.get("from") or None, request.args.get("to") or None, \
            request.args.get("type") or None

    @app.get("/api/ledger")
    def ledger():
        p, f, t, ty = ledger_args()
        data = db.ledger(conn(), p["id"], f, t, ty, branch())
        data["product"] = dict(p)
        return jsonify(data)

    @app.get("/api/ledger.xlsx")
    def ledger_xlsx():
        p, f, t, ty = ledger_args()
        data = db.ledger(conn(), p["id"], f, t, ty, branch())
        fmt = lambda d: dt.date.fromisoformat(d).strftime("%d-%m-%Y") if d else "-"
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Stock Ledger"
        ws.append([SHOP_NAME]); ws.append([f"{SHOP_PLACE} · Branch: {branch() or 'All branches'}"])
        ws.append(["Stock Ledger"])
        ws.append([f"From: {fmt(f)} To: {fmt(t)}    Product: {p['description']} [{p['code']}]"])
        ws.append(["SNo", "Date", "Voucher No", "Branch", "Party", "SKU",
                   "Receipts Quantity", "Issues Quantity", "Balance"])
        for r in range(1, 6):
            ws.cell(r, 1).font = Font(bold=True)
        for cell in ws[5]:
            cell.font = Font(bold=True)
        sno = 1
        rows = data["rows"]
        if f and not (data["balance_bf"] == 0 and rows and rows[0]["type"] == "OPENING"):
            ws.append([sno, dt.date.fromisoformat(f), None, None, None, "Balance b/f",
                       data["balance_bf"], None, data["balance_bf"]])
            sno += 1
        for r in data["rows"]:
            opening = r["type"] == "OPENING"
            ws.append([sno, dt.date.fromisoformat(r["date"]), r["voucher_no"], r["branch"],
                       "Opening stock" if opening else
                       (f"Stock count by {r['party']}: counted {r['counted']}" if r.get("counted") is not None else
                        f"{r['party']} (sold before stock-in)".lstrip() if r.get("early") else r["party"]),
                       p["unit"],
                       None if r["type"] == "OUT" else r["qty"],
                       r["qty"] if r["type"] == "OUT" else None, r["balance"]])
            sno += 1
        ws.append([None, None, None, None, "Total", None, data["total_receipts"],
                   data["total_issues"], data["closing"]])
        for cell in ws[ws.max_row]:
            cell.font = Font(bold=True)
        for row in ws.iter_rows(min_row=6, min_col=2, max_col=2):
            row[0].number_format = "DD-MM-YYYY"
        for col, w in zip("ABCDEFGHI", (6, 12, 12, 12, 40, 12, 12, 12, 10)):
            ws.column_dimensions[col].width = w
        ws["A4"].alignment = Alignment(wrap_text=False)
        buf = excel_file(wb)
        return send_file(buf, as_attachment=True,
                         download_name=f"Stock Ledger {p['code']} {branch() or 'All branches'}.xlsx",
                         mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")

    # ----------------------------------------------------------- imports
    def upload():
        f = request.files.get("file")
        if f is None or not f.filename:
            raise ValueError("Choose a file")
        return io.BytesIO(f.read())

    @app.post("/api/import/master")
    def imp_master():
        """A brand's product list. Without apply=1 it only checks the file."""
        return jsonify(importers.import_master(conn(), upload(), request.form.get("brand"),
                                               apply=request.form.get("apply") == "1"))

    @app.post("/api/import/ledger")
    def imp_ledger():
        return jsonify(importers.import_ledger(conn(), upload(), replace=request.form.get("replace") == "1",
                                               branch=need_branch()))

    @app.post("/api/import/barcodes")
    def imp_barcodes():
        """Barcode mappings from Excel. Without apply=1 it only checks the file."""
        import json
        move = json.loads(request.form.get("move") or "[]")
        return jsonify(importers.import_barcodes(conn(), upload(), apply=request.form.get("apply") == "1",
                                                 move=[str(m) for m in move]))

    @app.post("/api/import/opening")
    def imp_opening():
        date = request.form.get("date") or dt.date.today().isoformat()
        return jsonify(importers.import_opening(conn(), upload(), date, need_branch()))

    # ---------------------------------------------------- GST comparison
    def gst_run():
        """Compare the two uploaded files: (result, their names, whether amended bills are included)."""
        files = []
        for field, label in (("official", "the official GST listing"), ("own", "your GST Input Listing")):
            f = request.files.get(field)
            if f is None or not f.filename:
                raise ValueError(f"Choose {label}")
            files.append(f)
        amended = request.form.get("amended") == "1"
        return gst.run(*(f.read() for f in files), amended), [f.filename for f in files], amended

    def gst_excel(result, a):
        """The whole result, or one list (group) with only the rows matching q."""
        group = a.get("group") or None
        if group and group not in gst.GROUPS:
            raise ValueError("There is no such list")
        buf = io.BytesIO()
        gst.workbook(result, SHOP_NAME, group, a.get("q", "") if group else "").save(buf)
        buf.seek(0)
        return send_file(buf, as_attachment=True, download_name=f"GST comparison{' - ' + gst.TITLES[group] if group else ''}.xlsx",
                         mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")

    @app.post("/api/gst/compare")
    def gst_compare():
        """Official GST listing against the shop's own. Nothing is saved: the
        Excel download sends the same two files again with excel=1."""
        result = gst_run()[0]
        return gst_excel(result, request.form) if request.form.get("excel") == "1" else jsonify(result)

    @app.post("/api/gst/history")
    def gst_save():
        """Compare the two files again and keep the result (the files are not kept)."""
        result, names, amended = gst_run()
        return jsonify(gst.save(conn(), result, *names, amended, g.user["name"] or g.user["username"])), 201

    @app.get("/api/gst/history")
    def gst_history():
        return jsonify(gst.history(conn()))

    GST_GONE = "This comparison is no longer in the history. An admin may have removed it."

    @app.get("/api/gst/history/<int:cid>")
    def gst_saved(cid):
        r = gst.load(conn(), cid)
        return jsonify(r) if r else (jsonify(error=GST_GONE), 404)

    @app.get("/api/gst/history/<int:cid>/excel")
    def gst_saved_excel(cid):
        r = gst.load(conn(), cid)
        return gst_excel(r["result"], request.args) if r else (jsonify(error=GST_GONE), 404)

    @app.delete("/api/gst/history/<int:cid>")
    def gst_remove(cid):   # admins only: not in auth.ACCOUNTS_MAY
        return jsonify(ok=True) if gst.remove(conn(), cid) else (jsonify(error=GST_GONE), 404)

    return app


def load_env_file(path=os.path.join(os.path.dirname(WEB), "..", ".env")):
    """Read KEY=value lines from .env next to run.bat (e.g. DATABASE_URL for Supabase).
    Values already set in the environment win."""
    path = os.path.normpath(path)
    if not os.path.exists(path):
        return
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


if __name__ == "__main__":
    load_env_file()
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", 5000))
    print(f"Stock register running: open http://localhost:{port}")
    url = os.environ.get("DATABASE_URL")
    print("Database:", "Supabase / Postgres" if url else db.DEFAULT_PATH)
    create_app(url or None).run(host=host, port=port, debug=False)
