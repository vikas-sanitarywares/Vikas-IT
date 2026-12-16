"""Vikas Sanitary Stores - barcode stock register (web app).

Run:  python -m inventory.app      then open http://localhost:5000
"""
import datetime as dt
import io
import os

import openpyxl
from flask import Flask, g, jsonify, request, send_file, send_from_directory
from openpyxl.styles import Alignment, Font

from . import db, importers

SHOP_NAME = os.environ.get("SHOP_NAME", "Vikas Sanitary Stores")
SHOP_PLACE = os.environ.get("SHOP_PLACE", "Ernakulam")
DEFAULT_BRANCH = os.environ.get("DEFAULT_BRANCH", "Kakkanad")
# Raised whenever the API changes. The web page compares it with its own and
# asks for a restart if the running server is older than the page.
API_VERSION = 3
WEB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "web")


def create_app(db_path=None):
    app = Flask(__name__, static_folder=None)
    app.config["DB_PATH"] = db_path or db.DEFAULT_PATH
    app.config["MAX_CONTENT_LENGTH"] = 20 * 1024 * 1024

    def conn():
        if "conn" not in g:
            g.conn = db.connect(app.config["DB_PATH"])
        return g.conn

    @app.teardown_appcontext
    def _close(_exc):
        c = g.pop("conn", None)
        if c is not None:
            c.close()

    @app.errorhandler(ValueError)
    def _bad(e):
        return jsonify(error=str(e)), 400

    def body():
        return request.get_json(force=True, silent=True) or {}

    def product_json(p):
        out = dict(p)
        if "balance" not in out:
            out["balance"] = db.balance(conn(), p["id"])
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
        return jsonify(shop=SHOP_NAME, place=SHOP_PLACE, branch=DEFAULT_BRANCH,
                       today=dt.date.today().isoformat(),
                       products=db.count_products(conn()), reasons=db.REASONS,
                       api_version=API_VERSION)

    @app.get("/api/summary")
    def summary():
        today = dt.date.today().isoformat()
        return jsonify(products=db.count_products(conn()), today=today,
                       moved_today=db.today_totals(conn(), today),
                       stock=db.units_in_stock(conn()),
                       recent=db.recent_movements(conn(), int(request.args.get("limit", 8))))

    # ---------------------------------------------------------- products
    @app.get("/api/lookup")
    def lookup():
        p = db.find_product(conn(), request.args.get("code", ""))
        if p is None:
            return jsonify(error="not_found", code=request.args.get("code", "")), 404
        return jsonify(product_json(p))

    @app.get("/api/products")
    def products():
        rows = db.search_products(
            conn(), request.args.get("q", ""),
            limit=min(int(request.args.get("limit", 100)), 5000),
            offset=int(request.args.get("offset", 0)),
            in_stock_only=request.args.get("in_stock") == "1",
            stock=request.args.get("stock") or None,
        )
        return jsonify([dict(r) for r in rows])

    @app.get("/api/products/<int:pid>")
    def product(pid):
        p = db.get_product(conn(), pid)
        if p is None:
            return jsonify(error="Product not found"), 404
        out = dict(db.product_totals(conn(), pid))
        out["barcodes"] = [r[0] for r in conn().execute(
            "SELECT barcode FROM barcodes WHERE product_id = ?", (pid,))]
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
            db.upsert_product(c, code, b["description"].strip(), b.get("brand") or "Kohler",
                              b.get("unit") or "Nos")
            p = db.find_product(c, code)
            if b.get("barcode") and b["barcode"].strip().lower() != code.lower():
                db.link_barcode(c, b["barcode"], p["id"])
        return jsonify(product_json(p)), 201

    @app.patch("/api/products/<int:pid>")
    def edit_product(pid):
        b = body()
        c = conn()
        with db.tx(c):
            db.update_product(c, pid, b.get("description"), b.get("brand"))
        return jsonify(dict(db.product_totals(c, pid)))

    @app.get("/api/movements")
    def movements():
        a = request.args
        return jsonify(db.list_movements(
            conn(), a.get("from") or None, a.get("to") or None,
            int(a["product_id"]) if a.get("product_id") else None, a.get("type") or None,
            a.get("q", ""), min(int(a.get("limit", 50)), 500), int(a.get("offset", 0))))

    @app.post("/api/barcodes")
    def link_barcode():
        b = body()
        c = conn()
        if not db.get_product(c, int(b.get("product_id", 0))):
            raise ValueError("Product not found")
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
            n = c.execute("DELETE FROM barcodes WHERE barcode = ?", (barcode,)).rowcount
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
        note = db.make_note(type_, b.get("reason", ""), b.get("remarks", ""))
        c = conn()
        try:
            with db.tx(c):
                ids = [db.add_movement(c, int(it["product_id"]), date, type_, int(it["qty"]),
                                       voucher_no=b.get("voucher_no", ""),
                                       branch=b.get("branch", DEFAULT_BRANCH),
                                       party=b.get("party", ""), note=note)
                       for it in items]
        except db.StockError as e:
            return jsonify(error=str(e)), 409
        return jsonify(saved=len(ids), ids=ids), 201

    @app.get("/api/movements/recent")
    def recent():
        rows = db.recent_movements(conn(), int(request.args.get("limit", 30)),
                                   request.args.get("type") or None)
        return jsonify([dict(r) for r in rows])

    @app.delete("/api/movements/<int:mid>")
    def delete_movement(mid):
        c = conn()
        try:
            with db.tx(c):
                db.delete_movement(c, mid)
        except db.StockError as e:
            return jsonify(error=str(e)), 409
        return jsonify(ok=True)

    @app.post("/api/opening")
    def opening():
        b = body()
        c = conn()
        pid = int(b.get("product_id", 0))
        if not db.get_product(c, pid):
            raise ValueError("Product not found")
        try:
            with db.tx(c):
                db.set_opening(c, pid, b.get("date") or dt.date.today().isoformat(),
                               int(b.get("qty", 0)))
        except db.StockError as e:
            return jsonify(error=str(e)), 409
        return jsonify(product_json(db.get_product(c, pid)))

    @app.get("/api/parties")
    def parties():
        q = request.args.get("q", "")
        rows = conn().execute(
            "SELECT party, COUNT(*) n FROM movements WHERE party <> '' AND party LIKE ? "
            "GROUP BY party ORDER BY n DESC LIMIT 15", (f"%{q}%",)).fetchall()
        return jsonify([r["party"] for r in rows])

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
        data = db.ledger(conn(), p["id"], f, t, ty)
        data["product"] = dict(p)
        return jsonify(data)

    @app.get("/api/ledger.xlsx")
    def ledger_xlsx():
        p, f, t, ty = ledger_args()
        data = db.ledger(conn(), p["id"], f, t, ty)
        fmt = lambda d: dt.date.fromisoformat(d).strftime("%d-%m-%Y") if d else "-"
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Stock Ledger"
        ws.append([SHOP_NAME]); ws.append([SHOP_PLACE]); ws.append(["Stock Ledger"])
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
                       "Opening stock" if opening else r["party"], p["unit"],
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
        buf = io.BytesIO()
        wb.save(buf)
        buf.seek(0)
        return send_file(buf, as_attachment=True,
                         download_name=f"Stock Ledger {p['code']}.xlsx",
                         mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")

    # ----------------------------------------------------------- imports
    def upload():
        f = request.files.get("file")
        if f is None or not f.filename:
            raise ValueError("Choose an Excel file")
        return io.BytesIO(f.read())

    @app.post("/api/import/master")
    def imp_master():
        return jsonify(importers.import_master(conn(), upload()))

    @app.post("/api/import/ledger")
    def imp_ledger():
        return jsonify(importers.import_ledger(conn(), upload(),
                                               replace=request.form.get("replace") == "1"))

    @app.post("/api/import/opening")
    def imp_opening():
        date = request.form.get("date") or dt.date.today().isoformat()
        return jsonify(importers.import_opening(conn(), upload(), date))

    return app


if __name__ == "__main__":
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", 5000))
    print(f"Stock register running: open http://localhost:{port}")
    create_app().run(host=host, port=port, debug=False)
