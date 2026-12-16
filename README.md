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

The left menu has three groups.

- **Overview**: number of products, units in stock, units received and issued today. Also quick **Receive / Issue** buttons, a box to look up any product (scan or type), and the latest movements.
- **Inventory**: every product with its brand, available stock and status. Search, scan, filter by brand or stock, sort any column, and show the Opening / Stock in / Stock out columns from **Columns**. Click a product to open it.
- **Product page**: *Opening + In − Out = Available*, and the product's **stock ledger**.
  - Choose **From / To** dates or a quick range. Dates only filter what you see.
  - *Detailed* shows the same columns as the old Stock Ledger report.
  - Click a row for its details, or to delete a wrong entry.
  - **Print** and **Excel** give the report.
- **Stock In / Stock Out**: one screen for each direction.
  - Pick *why* the stock is moving. The defaults are *New stock received* and *Customer purchase*. Only the details that reason needs are shown.
  - Scan items. Scanning the same item again adds 1, and quantities can be typed.
  - Press **Confirm** (or F2). Nothing changes until you confirm, unless *Advanced → Save each scan immediately* is turned on.
  - You can't take out more than is in stock.
  - The scanned lists are kept while you move between screens.
- **Movement History**: every movement across all products, filtered by date, direction or text. Read-only.
- **Settings**: opening stock, product import, opening stock import, historical ledger import, and barcode mapping. Anything that replaces existing data asks first and says what will change.

## First-time setup

1. **Settings → Product import**: your `stock Master.xlsx` (SNo · Short · Description · Brand). The **Short** code is what the scanner reads. Re-importing updates names and brands. A blank description in the file never wipes a name typed in the app.
2. **Settings → Opening stock**: scan each product you already have and type how many. Or use **Opening stock import** with an Excel file that has *Code* and *Qty* columns.
3. Optional: **Settings → Historical ledger import** carries over a product's history from the old software.

A barcode that isn't a product code (e.g. one printed on the box) asks once which product it belongs to. After that it scans straight away.

## How reasons are stored

The database tables are unchanged. The reason is saved at the start of each movement's existing *note* field (e.g. `Damaged stock removed — box broken`). Older or imported entries without one show a dash.

## Settings

Environment variables: `SHOP_NAME`, `SHOP_PLACE`, `DEFAULT_BRANCH` (default Kakkanad), `PORT` (5000), `HOST`, `INVENTORY_DB` (database file).

## Changing the screens

The screens are a React app in `frontend/`. The built files are in `inventory/web` and are served by the Python app, so running the shop needs only Python. Node.js is needed only to change the screens:

```powershell
cd frontend; npm install; npm run build
```

While working on them, `npm run dev` serves the screens with live reload at <http://localhost:5173>. It talks to the Python app on port 5000.

## Tests

```powershell
python -m pytest -q
```
