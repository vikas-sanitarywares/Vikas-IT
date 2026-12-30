# Vikas Sanitary Stores – Stock Register

A barcode stock register for the shop, starting with Kohler. It runs on one PC as a small web app; the barcode scanner works like a keyboard, so nothing special is needed for it.

**Balance = Opening stock + Stock In − Stock Out**, for every product, on every date.

## Start it

Needs Python 3.10 or newer. Double-click `run.bat`, or:

```powershell
python -m pip install -r requirements.txt
```

```powershell
python -m inventory.app
```

Then open <http://localhost:5000>. The data is saved in `data\inventory.db` (back this file up).

To use it from other PCs on the shop network, start it with `$env:HOST="0.0.0.0"` and open `http://<this-pc-ip>:5000` on the other PC.

## Screens

The left menu has three groups. On a phone or a small tablet it opens from the button at the top left; see [On a phone or tablet](#on-a-phone-or-tablet).

- **Overview**: number of products, units in stock, units reserved, and units received and issued today. **Reservations ending soon** lists the next reservations to end: red ends today, amber has 1 or 2 days left, green has more. Admins also get a **GST comparison** card with the last saved result. Also quick **Receive / Issue** buttons, a box to look up any product (scan or type), and the latest movements.
- **Inventory**: every product with its brand, available stock and status. Search, scan, filter by brand or stock, sort any column, and show the Opening / Stock in / Stock out columns from **Columns**. Click a product to open it.
- **Product page**: *Opening + In − Out = Available*, and the product's **stock ledger**.
  - Choose **From / To** dates or a quick range. Dates only filter what you see.
  - *Detailed* shows the same columns as the old Stock Ledger report.
  - Every entry shows its **branch**.
  - Click a row to open a card with its details: branch, quantity, balance before and after, party, bill number and remarks. An admin can correct or delete a wrong entry there.
  - **Print** and **Excel** give the report. The print fits upright A4 with every column.
- **Stock In / Stock Out**: one screen for each direction.
  - Pick *why* the stock is moving. The defaults are *New stock received* and *Customer purchase*. Only the details that reason needs are shown.
  - Scan items. Scanning the same item again adds 1, and quantities can be typed.
  - Press **Confirm** (or F2). Nothing changes until you confirm, unless *Advanced → Save each scan immediately* is turned on.
  - You can't take out more than is in stock.
  - The scanned lists are kept while you move between screens.
  - **Reserve for customer** holds the scanned products (3 days unless changed) without moving stock. **Hand over reserved stock** scans them out when the customer comes.
- **Reservations**: the Stock Reservation Report. Change, extend or cancel a reservation, and print or export the list. Inventory shows stock as total/reserved.
- **Stock count**: count one rack at a time; the balance becomes what was counted. Drafts are kept, and **Stock count history** shows every count.
- **Movement History**: every movement across all products, with stock reserved and released, filtered by date, direction or text. Print and Excel. Only an admin can delete entries.
- **GST comparison** (admin and Accounts): choose the GSTR-2B Excel file from the GST website and your own GST Input Listing for all branches. Bills are matched by supplier GSTIN, invoice number and date, and differences up to ₹3 are accepted. The result lists bills whose amounts differ, bills missing on either side, and bills that look mistyped. The B2B and Cr Nt tabs are always compared; select **B2B A** to include amended bills. Each list has its own **Print / PDF** and **Excel** buttons, and there are buttons for all lists. **Save to history** keeps the result; open it again under **GST history** (only an admin can delete one). The Excel files themselves are never kept.
- **Settings**: opening stock, product import, opening stock import, historical ledger import, barcode mapping, users, branches and brands. Anything that replaces existing data asks first and says what will change.

## On a phone or tablet

Open the same website address in the phone's browser; there is nothing to install. Every page works from the smallest phones up, upright or sideways.

- **Menu**: the button at the top left shows the branch, all pages and your account.
- **Lists**: each row is a card with the product or name on top and the other details below, each with its name. **Select all** and sorting are in the bar above the cards. The GST amount lists and the **Detailed** ledger stay tables; slide them sideways inside their card. On a tablet or a phone held sideways, the reservation report may need this too.
- **Stock In / Stock Out**: the total and **Confirm** stay at the bottom of the screen and say what is still missing. If stock is short, **See options** goes to the choices.
- **Keyboard**: it opens only when you touch a box. With a barcode scanner connected to the phone, touch the scan box once, then scan as usual.
- **Settings**: choose the section from the list at the top.
- **Print and Excel** give the same result as on a computer.

Scanning with the phone's camera is not available.

## First-time setup

Every place where a file is chosen shows **How the file should look**: the file type, the column names, which are required, and an example of each. Prepare the Excel file with those column names in one row.

1. **Inventory → Import products** (or **Settings → Product import**): choose the brand, then its file: the Kohler `stock Master.xlsx` (SNo · Short · Description · Brand) or the Cera / Jaquar / Artize list (Code number · Make · Description; other columns are ignored), as Excel or CSV. The app shows what is new, which names will change and what is left out before anything is saved. The code is what the scanner reads. A code already used by another brand is never changed, and a blank description never wipes a name typed in the app.
2. **Settings → Opening stock**: scan each product you already have and type how many. Or use **Opening stock import** with an Excel file that has *Code* and *Qty* columns.
3. Optional: **Settings → Historical ledger import** carries over a product's history from the old software.

A barcode that isn't a product code (e.g. one printed on the box) asks once which product it belongs to. After that it scans straight away.

## Sign-in and users

- **First start:** the register asks you to create the **admin** account (username and password, at least 8 characters). Your stock data is not changed.
- **Settings → Users** (admin): add staff accounts, reset a password, switch an account off, and see who is signed in on which device. You can sign out any session from there.
- **Roles:**
  - **Admin** can do everything.
  - **Staff** work in one branch only. There they can use Stock In / Stock Out, look up products, view ledgers and history, and link new barcodes. They can't import Excel files, change opening stock, delete entries, move a barcode to another product, or manage users.
  - **View only** is a login several people can share. It sees products and stock, and nothing else.
  - **Accounts** can only use the GST comparison, and has no access to stock.
- **Sessions:**
  - Each browser that signs in gets its own session.
  - A session ends after **12 hours without use** and always after **7 days**. It also ends on **Sign out**, when an admin signs it out, or when that user's password is reset or their account is switched off.
  - Scanned-but-unconfirmed items stay on screen when a session ends. Signing out on purpose clears them, after asking.
- **Settings → My account:** change your own password (your other devices are signed out) and see or sign out your sessions.
- **Forgotten password:** an admin resets it in Settings → Users.
- **Security:** passwords are stored only as salted hashes. The session cookie can't be read by page scripts, and only a hash of it is stored. After 5 wrong passwords, that username must wait a minute; after 30 from one internet connection, everyone on it waits up to 15 minutes. Easy passwords, such as the username or a common word with digits, are refused when a password is set.
- **Security checks:** `tests/test_security.py` tries real attacks on throwaway data: database commands typed as text, reading another branch, staff making themselves admin, password guessing, dangerous Excel files, and requests from other websites. Run it with `python -m pytest -q tests/test_security.py`.

Users and sessions live in their own tables (`users`, `sessions`, `view_only`, `accounts_only`) in the same database. The stock tables are unchanged.

## Branches

Each branch keeps its own stock, with the same screens and rules. Admins add, edit and remove branches in **Settings → Branches**. Each branch has a place (such as Kakkanad) and is a **warehouse** or a **store**; the branch lists are grouped by place.

- **Shared by all branches:** the product list (Stock Master) and barcode links.
- **Separate for each branch:** opening stock, Stock In, Stock Out, balances, ledgers, Movement History, the Overview and "Waiting for stock in". Stock Out can only take what is in stock **at that branch**.
- **Staff** belong to one branch, set by an admin in Settings → Users. They only see and record that branch's stock. If an admin moves them to another branch, they are signed out and start again there.
- **Admins** pick the branch in the sidebar. **All branches** shows every branch together with a Branch column, and a product page then lists its stock in each branch. To record stock or set opening stock, an admin picks one branch first.
- Imports of opening stock and old ledgers go into the branch chosen in the sidebar.
- Entries saved before branches existed belong to the default branch. They are read that way and left unchanged in the database.

The first branches come from `BRANCHES` (default `Kakkanad,Ernakulam`) when the database is new. Renaming a branch in Settings also relabels its entries, staff, counts and reservations.

## Required details

Every Stock In and Stock Out needs the details for its reason. Confirm stays disabled until they are filled in, and the server refuses a save without them.

**QR labels** (Jaquar): scan them like a barcode. The app takes the Code out of the label. If letters were lost on the way, it adds nothing and lists the products it may be. The same label read many times by one press counts once.

**Deleting a brand's products** (admin): in Inventory choose the brand, press **Delete all …** and type its name. Products with stock entries or reservations are always kept. The box at the top of the list selects every product in the view; Movement History works the same way for entries.

**Deleting old reservations** (admin): open **Reservations** and choose Collected, Cancelled or All. Select the finished ones, or all with the box at the top, and press **Delete**. They also leave Movement History; stock and stock out entries do not change. A reservation that is still open must be cancelled first.

**Price lists** (admin): Product import takes any Excel (.xlsx, .xlsb) or CSV file with a code column and a description column, such as a company price list; MRP and other columns are ignored. The check shows which columns were read. If the file has several brands, import it once for each brand.

**Brands** (admin): **Settings → Brands** lists every brand with its number of products. Add one there, or remove any brand, Kohler, Cera, Jaquar and Artize included. If it still has products, **Remove** takes you to them in Inventory: delete them first. A brand stays while any of its products has stock entries or reservations. A removed brand can be added again.

| Reason | Required |
|---|---|
| New stock received | Supplier, Bill / reference no |
| Customer return | Customer, Bill no |
| Transfer received | Received from (location) |
| Customer purchase | Customer, Bill no |
| Transfer to another location | Sent to (location) |
| Return to supplier | Supplier, Reference no |
| Damaged stock removed | What happened? |
| Other | Remarks |

Date and branch are filled in automatically. Entries saved before this rule are not changed.

## Box barcodes (1P…, 2P…)

Kohler box barcodes look like `2P33978IN-4-CP-AA`. The number before **P** is how many are in the box. Scanning one adds that many of product `33978IN-4-CP`. The end of the barcode (`-AA`) is dropped until a product code matches.

A scan is matched in this order:
1. An exact product code: 1 unit.
2. **Barcode mapping** (Settings): use this for exceptions that don't read correctly. A mapped barcode that starts with `2P` still counts 2.
3. A box barcode: the number before P, of the product code inside it.

If nothing matches, the register asks you to link or add the product, as before.

## Editing a product

Use **Edit product details** on the product page, or the pencil on its row in Inventory. You can change the description, brand (from the brand list; an admin can add a new brand), unit and extra barcodes. The product code can't change, because Excel imports find products by it. Stock and the ledger are not affected.

## Correcting a stock entry

Admin only. On the product page, click the entry in the stock ledger and press **Edit details**. You can change the date, quantity, reason, party, bill number and remarks. Before anything is saved, a box lists the changes to confirm; if the quantity changes it warns that the stock quantity of that date is being changed, with the stock before and after. Stock and all reports follow.

- Nothing is changed silently: the card lists every change with the old and new value, who made it and when, and the entry is marked **Edited** in the ledger, Movement History and Overview. Movement History, its Print and its Excel also show the old and new values.
- A change that would leave more stock going out than there was is refused.
- Opening stock: only date, quantity and remarks. Reserved stock that was handed over: not the quantity or reason. A stock count can't be edited; count the product again.
- For a wrong product, branch or direction, delete the entry and record it again.

## How reasons are stored

The database tables are unchanged. The reason is saved at the start of each movement's existing *note* field (e.g. `Damaged stock removed — box broken`). Older or imported entries without one show a dash.

## Settings

Environment variables: `SHOP_NAME`, `SHOP_PLACE`, `DEFAULT_BRANCH` (default Kakkanad: where entries without a branch belong), `BRANCHES` (default `Kakkanad,Ernakulam`), `PORT` (5000), `HOST`, `INVENTORY_DB` (database file), `SESSION_IDLE_HOURS` (12), `SESSION_MAX_DAYS` (7), `COOKIE_SECURE=1` (only when served over https), `DATABASE_URL` (Postgres / Supabase), `SETUP_CODE` (needed to create the first admin), `APP_TIMEZONE` (Asia/Kolkata).

## New versions

An open page loads a new version by itself, within about 2 minutes when nobody is using it, or as soon as you come back to the tab or open another page. Stock In, Stock Out and Stock count always wait for 30 quiet seconds, so no scan is missed. You stay signed in on the same page, and a pop-up says the app was updated. If something is unfinished (scanned items, typed text, an open window, selected rows or a chosen file), a blue bar shows instead: finish the work and it loads, or press **Load it now**.

On a PC that runs `run.bat`, also close and restart the app window when the page asks for it.

## Changing the screens

The screens are a React app in `frontend/`. The built files are in `inventory/web` and are served by the Python app, so running the shop needs only Python. Node.js is needed only to change the screens:

```powershell
cd frontend; npm install; npm run build
```

While working on them, `npm run dev` serves the screens with live reload at <http://localhost:5173>. It talks to the Python app on port 5000.

## Online: Supabase + Vercel

The register can run as a website. The database is in **Supabase** (Postgres) and the screens and API are on **Vercel**. Without `DATABASE_URL` it uses the local SQLite file `data\inventory.db`, as before.

**1. Supabase connection string.** In your Supabase project, open **Connect** (or Project Settings → Database). Copy the **Transaction pooler** string (port `6543`) and put your database password in place of `[YOUR-PASSWORD]`. The register creates its tables itself on first start.

**2. Vercel.**
- Sign up at vercel.com with GitHub. Choose **Add New → Project** and import this repository. Leave the framework as "Other"; `vercel.json` has the settings.
- Under **Environment Variables**, add:
  - `DATABASE_URL`: the Supabase string from step 1.
  - `SETUP_CODE`: a private code you choose. Creating the first admin on the empty site asks for it, so nobody else can.
  - `COOKIE_SECURE` = `1`
- Click **Deploy**. Open the site, enter the setup code, and create the admin. Then import the Stock Master and add staff.

**3. This PC (run.bat).** Copy `.env.example` to `.env` and paste the same `DATABASE_URL`. `run.bat` then shows the same stock as the website. `.env` is never committed. Remove `.env` to go back to the local file.

Later changes deploy automatically when pushed to `main`. Before pushing changes to the screens, build them (`npm run build` in `frontend`); the built files in `inventory/web` are what Vercel serves.

Notes: the server uses India time (`APP_TIMEZONE`, default Asia/Kolkata), also on Vercel. Uploads must be under 4.5 MB on Vercel; product and other Settings imports first leave the pictures out of Excel files over 3 MB, so larger price lists can still fit.

## How features are built

Features follow Spec Kit: a spec, a plan and a task list in `specs/` come before the code. See [the list of specs](specs/README.md), [the technical overview](docs/architecture.md) and [the project rules](.specify/memory/constitution.md).

## Tests

```powershell
python -m pytest -q
```

To run the same tests on Postgres, point `TEST_DATABASE_URL` at an empty, throwaway database (every test drops all its tables first; never use a real one).
