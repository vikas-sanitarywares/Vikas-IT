# Technical overview

How the Vikas ERP is put together. Plans for new features start here. What each
feature does for the shop is in [the specs](../specs/README.md); the rules are in
[the constitution](../.specify/memory/constitution.md).

Update this file in the same commit when a table, role, module or deployment step
changes.

## The parts

```mermaid
flowchart LR
  U["Browser + barcode scanner"] --> S["React screens<br/>frontend/ → inventory/web"]
  S -->|"/api/… JSON, session cookie, X-Branch"| A["Flask API<br/>inventory/"]
  A -->|online| P[("Supabase Postgres")]
  A -->|"on the shop PC"| L[("SQLite<br/>data/inventory.db")]
```

The scanner works as a keyboard: it types the code and presses Enter. Online, Vercel
serves the screens as files and runs the API as one function (`api/index.py`). On a
PC, `run.bat` starts the same Flask app, which serves both.

### Server: `inventory/`

| File | Job |
|---|---|
| `app.py` | Every stock API route, Excel downloads, start-up |
| `auth.py` | Sign-in, sessions, users, and the role check before every API request |
| `db.py` | SQLite tables; products, barcodes, movements, balances, ledger, branches |
| `pg.py` | Postgres tables, and translation of the SQLite-style SQL |
| `counts.py` | Stock count: racks, numbering, drafts, history |
| `reservations.py` | Reserve, change, cancel, collect, reservation log |
| `gst.py` | GST comparison: reads two Excel files, pairs the bills, makes the Excel, keeps saved results |
| `xlsb.py` | Reads the values of an .xlsb workbook, which openpyxl can't open |
| `importers.py` | Imports: products by brand (any Excel or CSV list with a code and a description), opening stock, old ledgers, barcodes |
| `labels.py` | QR labels: the product code out of the text, and products that fit a damaged one |

SQL is written once, for SQLite. `pg.translate()` converts it for Postgres, so every
query must work on both.

### Screens: `frontend/src/`

| Place | Job |
|---|---|
| `pages/` | One file per screen (Settings has three) |
| `components/` | Shared parts: menu and page frame, sign-in, product and reservation dialogs |
| `lib/api.ts` | The only place that calls the server; also the data types |
| `lib/queries.ts` | Loading and refreshing data (TanStack Query) |
| `lib/movement.ts` | Fields for each reason; the unconfirmed Stock In / Out lists |
| `lib/branch.ts` | The branch an admin has chosen, and grouping branches by place |
| `lib/notify.ts` | The pop-up after every action: `done(title, details)` and `failed(error)`. New actions use these |
| `lib/qr.ts` | QR labels: found, choose, unknown or repeated read; `useTyped` for searches kept in the page address |

After anything that changes stock, a screen calls `useRefreshStock()`.

## Database

```mermaid
erDiagram
  products ||--o{ barcodes : "extra barcodes"
  products ||--o{ movements : "stock in and out"
  products ||--o{ reservations : "held for customers"
  reservations ||--o{ reservation_moves : "collected by"
  movements ||--o{ reservation_moves : "stock out"
  reservations ||--o{ reservation_log : "reserved, released"
  stock_takings ||--o{ stock_counts : "racks counted"
  stock_counts ||--o{ stock_count_items : "products counted"
  products ||--o{ stock_count_items : ""
  movements |o--o| stock_count_items : "adjustment"
  users ||--o{ sessions : "signed-in devices"
  users ||--o| view_only : "view only login"
  users ||--o| accounts_only : "accounts login"
  branches {
    text name "linked by name, not id"
  }
```

| Table | Holds |
|---|---|
| `products` | Code (unique, any letter case), description, brand, unit |
| `barcodes` | A barcode that is not the product code, and its product |
| `movements` | **The stock.** Date, `OPENING`, `IN` or `OUT`, quantity, branch, party, voucher number, note |
| `branches` | Branch names, and which one is the default |
| `branch_details` | Place (such as Kakkanad) and type (warehouse or store) of a branch, only for grouping the lists. Known branches are filled in once at start-up |
| `saved_brands` | Brands the admin added to the list used by product import |
| `stock_takings`, `stock_counts`, `stock_count_items` | Each full count, its racks and its products |
| `reservations` | Product, customer, sales executive, quantity, dates, active or cancelled |
| `reservation_moves` | Which stock out collected which reservation |
| `reservation_log` | Every reserve and release, for Movement History |
| `users`, `sessions` | Accounts and signed-in devices |
| `view_only`, `accounts_only` | Which accounts have the View only or Accounts role |
| `gst_comparisons` | Saved GST comparisons: month, file names, who and when, and the whole result as JSON. Never updated; not linked to stock |

### Rules that are easy to break

- **No balance is stored.** Stock = opening + in − out, added up from `movements`.
  Reserved = reservations − collected. Free = stock − reserved.
- **Branch is stored as its name** in `movements`, `users`, `stock_takings`,
  `stock_counts` and `reservations`. `db.rename_branch()` relabels all of them, so a
  new table with a branch must be added there and in `db.delete_branch()`. A movement
  with an empty branch belongs to the default branch.
- **The reason is the start of `movements.note`**, e.g. `Customer purchase — remarks`.
  Read it with `split_note()` and write it with `make_note()`. The first words "Stock
  count" mark a count, and "Sold before stock was entered" in the remarks marks "Sell
  anyway".
- **Deleting a movement** goes through `db.delete_movement()` or
  `db.delete_movements()`, which also undo its link to a count or reservation.
- **Reservation rows in Movement History** have negative ids. They are not movements
  and stay out of totals and the ledger.
- **View only and Accounts users** are a `staff` row in `users` plus a row in
  `view_only` or `accounts_only`, so the original table did not change. Read roles
  with `ROLE_MARKS` and `with_role()`, never from `users.role` alone.

### Adding a table

1. Add it to `SCHEMA` in both `db.py` and `pg.py`, with `CREATE TABLE IF NOT EXISTS`.
2. In `pg.py`, add it to the row level security list, and to `ID_TABLES` if it has an
   `id`.
3. If it holds a branch name, add it to the branch rename and delete functions.
4. If older data needs filling in, do it once at start-up in a way that is safe to
   repeat (see `reservations.backfill()`).

Missing tables are created when the app starts, so a deployment needs no manual
database step. Existing tables are never dropped or rebuilt; the only change ever made
to one is adding `users.branch` to PC databases older than branches.

## Who can do what

| | Admin | Staff | View only |
|---|---|---|---|
| Branch | Any, or all together | Their own | All, or one set by the admin |
| See products and stock | ✓ | ✓ | ✓ |
| See ledger, history, customer names | ✓ | ✓ | – |
| Stock in, stock out, stock count | ✓ | ✓ | – |
| Reserve, change, cancel, hand over | ✓ | ✓ | – |
| Add or edit a product, link a barcode | ✓ | ✓ | – |
| Move or remove a barcode link | ✓ | – | – |
| Opening stock, Excel imports | ✓ | – | – |
| Delete entries, counts, products or finished reservations | ✓ | – | – |
| Users and branches | ✓ | – | – |
| GST comparison and its history | ✓ | – | – |

A fourth role, **Accounts**, has only the GST comparison, its history (without
removing) and its own password and sessions: no branch, no stock.

The check runs on the server before every `/api/` request, in `auth.py`:

- `ADMIN_ONLY` lists what staff may **not** use. A new admin feature must be added.
- `VIEWER_MAY` and `ACCOUNTS_MAY` list the only requests those logins **may** use.
- `branch()` in `app.py` gives the branch of the request. For staff it always comes
  from their account, never from what the browser sends. `need_branch()` refuses to
  record stock when no branch is chosen.

**Sign-in:** passwords are stored as salted hashes. The browser holds a random session
token in a cookie that page scripts can't read, and the database holds only its hash.
A session ends after 12 hours without use, or 7 days.

## Going live

1. Build the screens in `frontend/`: `npx tsc -b`, then `npx vite build`. The result in
   `inventory/web` is committed; Vercel does not build it.
2. Run the tests on SQLite and on a throwaway Postgres.
3. Commit and push to `main` when the owner asks. Vercel deploys it automatically, in
   Mumbai (`bom1`), close to the database.
4. Check that the live site serves the new `index-….js`, and that new tables exist
   with row level security on.

- **API version:** the page compares its `EXPECTED_API_VERSION` with the server's
  `API_VERSION` and asks for a reload when they differ. Raise both when the API changes.
- **Settings** are environment variables, set by the owner and never written in this
  repository: `DATABASE_URL`, `SETUP_CODE`, `COOKIE_SECURE`. The full list is in
  [the README](../README.md#settings).
- **Connections:** a running server keeps its Postgres connection between requests and
  reconnects if it was closed.
- **Dates and times** are India time, also on Vercel.

## Tests

| File | Covers |
|---|---|
| `tests/test_inventory.py` | Products, scanning, movements, ledger, counts, imports, Excel |
| `tests/test_auth.py` | Sign-in, sessions, users |
| `tests/test_branches.py` | Branch separation, roles, counts by rack, deleting |
| `tests/test_gst.py` | GST comparison, and what an accounts login may reach |
| `tests/test_reservations.py` | Reservations, report, history |
| `tests/test_pg_connection.py` | Reconnecting to Postgres (Postgres only) |

With `TEST_DATABASE_URL` set, every test **drops all tables** in that database first.
There are no automatic tests for the screens; they are checked in a browser on a copy.

## Known limits

- Excel uploads must be under 4.5 MB online.
- The app has no backup feature of its own. Online data depends on the Supabase plan's
  backups; on a PC, copy `data/inventory.db`.
