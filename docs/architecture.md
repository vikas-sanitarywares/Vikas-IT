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

### Folders

```text
api/index.py        Vercel's entry point; starts the same Flask app
inventory/          server (Python); inventory/web holds the built screens
frontend/           source of the screens (React, TypeScript)
tests/              automatic tests
docs/               this overview
specs/              one folder per feature: what it does, and how it was planned
.specify/           Spec Kit: project rules (memory/constitution.md), templates, scripts
.claude/skills/     Spec Kit steps for Claude Code
CLAUDE.md           instructions Claude Code follows in this project
README.md           how to install and use the register
run.bat             starts the register on a PC
vercel.json         how Vercel runs it; .vercelignore lists what is not uploaded
.env.example        settings to copy into .env
data/, .env         the PC's own data and settings; never committed
```

### Server: `inventory/`

| File | Job |
|---|---|
| `app.py` | Every stock API route, Excel downloads, start-up |
| `auth.py` | Sign-in, sessions, users and their SQLite tables, and the role check before every API request |
| `db.py` | SQLite tables; products, barcodes, movements, balances, ledger, branches |
| `pg.py` | Postgres tables, and translation of the SQLite-style SQL |
| `counts.py` | Stock count: racks, numbering, drafts, history |
| `reservations.py` | Reserve, change, cancel, collect, delete finished ones, reservation log |
| `gst.py` | GST comparison: reads two Excel files, pairs the bills, makes the Excel, keeps saved results |
| `xlsb.py` | Reads the values of an .xlsb workbook, which openpyxl can't open |
| `importers.py` | Imports: products by brand (any Excel or CSV list with a code and a description), opening stock, old ledgers, barcodes |
| `labels.py` | QR labels: the product code out of the text, and products that fit a damaged one |

SQL is written once, for SQLite. `pg.translate()` converts it for Postgres, so every
query must work on both.

### Screens: `frontend/src/`

| Place | Job |
|---|---|
| `pages/` | One file per screen, listed below (Settings has four) |
| `components/` | Shared parts: menu and page frame, sign-in, product and reservation dialogs |
| `lib/api.ts` | The only place that calls the server; also the data types |
| `lib/queries.ts` | Loading and refreshing data (TanStack Query) |
| `lib/movement.ts` | Fields for each reason; the unconfirmed Stock In / Out lists |
| `lib/branch.ts` | The branch an admin has chosen, and grouping branches by place |
| `lib/notify.ts` | The pop-up after every action: `done(title, details)` and `failed(error)`. New actions use these |
| `lib/update.ts` | Loads a published version by itself, unless work is unfinished |
| `lib/fileFormats.json` | File types and column names of every upload, shown by `components/FilePick.tsx`. Change it together with `importers.py` or `gst.py` |
| `lib/slimExcel.ts` | Leaves pictures and linked workbooks out of Excel files over 3 MB before a Settings import |
| `lib/touch.ts` | `isTouch()`: a touch screen, where nothing may open the keyboard by itself |
| `lib/utils.ts` | Dates, numbers and class names |
| `lib/qr.ts` | QR labels: found, choose, unknown or repeated read; `useTyped` for searches kept in the page address |

| Address | File in `pages/` | Specs |
|---|---|---|
| `/` | `Overview.tsx` | 001, 008 |
| `/inventory` | `Inventory.tsx` | 001, 009, 011 |
| `/inventory/:id` | `Product.tsx`, with `components/EntryCard.tsx` | 001, 003, 015 |
| `/stock-in`, `/stock-out` | `StockMovement.tsx` | 001, 003, 010 |
| `/reservations` | `Reservations.tsx` | 003, 013 |
| `/stock-count` | `StockCount.tsx` | 002 |
| `/stock-count/history` | `CountHistory.tsx` | 002 |
| `/history` | `History.tsx` | 001, 003, 011 |
| `/gst` | `GstCompare.tsx` | 005 |
| `/gst/history` | `GstHistory.tsx` | 006 |
| `/settings` | `Settings.tsx`, `SettingsUsers.tsx`, `SettingsBranches.tsx`, `SettingsBrands.tsx` | 001, 004, 007, 009, 012 |

After anything that changes stock, a screen calls `useRefreshStock()`.

**Phones and tablets** (spec 016). There is one set of screens; styles adapt it:

- Below 1024 wide the menu is a drawer (`components/AppShell.tsx`) and Stock In / Out get a
  Confirm bar at the bottom. Below 768 lists are cards. Below 640 fields and buttons take
  the full width. The style prefix `small:` means below 1024 wide or 500 high.
- Every `<Table>` says `stack` (rows become cards) or `scroll` (moves sideways in its card).
  In a `stack` list each `<TD>` has a `label`, or a `cell`: `title`, `pick` (select box),
  `corner` (one icon button), `wide` (own line) or `plain` (needs no name). `<TH keep>`
  stays above the cards, for Select all and sorting. The card rules are in `index.css`,
  for the screen only, because paper is as narrow as a phone. The `@media print` rules
  there make a printed list fit upright A4 (about 718 px); anything wider is cut off.
- What is touched is at least 40 high on phones, and text boxes use 16 px text (smaller
  text makes a phone zoom in).
- `Input autoFocus` does nothing on touch screens; anything else that focuses a box checks
  `isTouch()`.

**Automatic refresh:** every minute an open page compares its own built files with those
the site serves now, and loads the new version when nobody is using it. It waits for
typed text, open windows, selected rows and running saves on any screen. Work held only
in memory (scanned lines, a chosen file, an import result) needs `data-keep` on its
element, so add that on a new screen that holds such work, and `data-scan` on one made for
scanning.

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
  movements ||--o{ movement_edits : "corrected by an admin"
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
| `movement_edits` | Every correction of an entry: who, when, and old and new values as JSON. Deleted with its entry |
| `branches` | Branch names, and which one is the default |
| `branch_details` | Place (such as Kakkanad) and type (warehouse or store) of a branch, only for grouping the lists. Known branches are filled in once at start-up |
| `saved_brands` | Brands the admin added to the list used by product import |
| `removed_brands` | Main brands (Kohler, Cera, Jaquar, Artize) an admin took out of the list. One that has products is listed anyway |
| `stock_takings`, `stock_counts`, `stock_count_items` | Each full count, its racks and its products |
| `reservations` | Product, customer, sales executive, quantity, dates, active or cancelled |
| `reservation_moves` | Which stock out collected which reservation |
| `reservation_log` | Every reserve and release, for Movement History |
| `users`, `sessions` | Accounts and signed-in devices |
| `sign_in_attempts` | Recent password tries, as a hash of the username or internet address; deleted after an hour |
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
- **Changing a movement** goes through `db.edit_movement()` only, which checks the balance
  and records the old values in `movement_edits`. Product, branch and direction never change.
- **Deleting a movement** goes through `db.delete_movement()` or
  `db.delete_movements()`, which also undo its link to a count or reservation.
- **Reservation rows in Movement History** have negative ids. They are not movements
  and stay out of totals and the ledger. They go only with their reservation, through
  `reservations.delete()`, which never touches `movements`.
- **View only and Accounts users** are a `staff` row in `users` plus a row in
  `view_only` or `accounts_only`, so the original table did not change. Read roles
  with `ROLE_MARKS` and `with_role()`, never from `users.role` alone.

### Adding a table

1. Add it to `SCHEMA` in both `db.py` (sign-in tables: `auth.py`) and `pg.py`, with `CREATE TABLE IF NOT EXISTS`.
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
| Correct a stock entry | ✓ | – | – |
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

**Protections:** every answer has a Content-Security-Policy (only the site's own files), and can't be
shown inside another website (`PROTECTION` in `app.py`; `vercel.json` repeats it for the static
pages, and a test keeps them equal). API answers are never cached. Text people typed is never a
formula in an Excel download (`excel_file`). Uploaded files are measured before they are unpacked
(`check_unpacked`). The online database connection must be encrypted (`ssl_mode`). Wrong passwords
are counted in `sign_in_attempts`, so the limit holds across all copies of the online server.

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

- **Open pages** load the new version by themselves (`lib/update.ts`).
- **API version:** the page compares its `EXPECTED_API_VERSION` with the server's
  `API_VERSION` and says so when the server is older (the app window on a PC). Raise both when the API changes.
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
| `tests/test_edit_entry.py` | Correcting a stock entry: limits, below zero, record of changes |
| `tests/test_branches.py` | Branch separation, roles, counts by rack, deleting |
| `tests/test_gst.py` | GST comparison, and what an accounts login may reach |
| `tests/test_reservations.py` | Reservations, report, history |
| `tests/test_product_import.py` | Product import by brand, the brand list, deleting a brand's products |
| `tests/test_price_lists.py` | Price lists in any format, removing a brand |
| `tests/test_file_formats.py` | The file formats shown at each upload are the ones the server really reads |
| `tests/test_security.py` | Attacks: permissions of every route for every role, injection, password guessing, dangerous files, browser protections. A new route must be added to its list on purpose |
| `tests/test_labels.py` | QR labels, whole and damaged |
| `tests/test_screens.py` | Rules checked in the source of the screens: pop-ups, search boxes, wording, phone rules |
| `tests/test_docs.py` | These documents: every file, table, screen and spec is listed, and links work |
| `tests/test_pg_connection.py` | Reconnecting to Postgres (Postgres only) |

With `TEST_DATABASE_URL` set, every test **drops all tables** in that database first.
No automatic test opens the screens; they are checked in a browser on a copy.

## Known limits

- Scanning uses a barcode scanner; the phone's camera is not used.
- Uploads must be under 4.5 MB online. Settings imports first drop the pictures from
  files over 3 MB, so a larger price list can still fit.
- The app has no backup feature of its own. Online data depends on the Supabase plan's
  backups; on a PC, copy `data/inventory.db`.
