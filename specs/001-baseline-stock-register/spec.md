# Feature Specification: Baseline Stock Register (as built)

**Feature Branch**: `main` (already built; this documents the existing system)

**Created**: 2026-12-23

**Status**: Implemented

**Input**: The existing register for Vikas Sanitary Stores, documented so that
new specs build on it. Updated 2026-12-26; later features are in 002 to 004.

## User Scenarios & Testing

### User Story 1 - Scan stock in and out (Priority: P1)

Counter staff scan barcodes to record stock received (Stock In) and stock
issued (Stock Out) for their branch, with the reason and required details.

**Acceptance Scenarios**:

1. **Given** a product code barcode, **When** it is scanned, **Then** that
   product is added with quantity 1.
2. **Given** a pack barcode `2P33978IN-4-CP-AA`, **When** it is scanned,
   **Then** product `33978IN-4-CP` is added with quantity 2.
3. **Given** a barcode in Barcode mapping, **When** it is scanned, **Then** the
   mapped product is used. Mappings take priority over pack parsing.
4. **Given** a Stock Out larger than the branch's stock, **When** it is
   confirmed, **Then** it is blocked. "Sell anyway" records it as sold before
   stock-in.
5. **Given** missing required details, **When** Confirm is pressed, **Then**
   saving is blocked and the missing fields are named.
6. **Given** the supplier, customer or location box, **When** it is clicked,
   **Then** names used before are suggested. A Remarks box is always available.
7. **Given** a product name or code is typed instead of scanned, **Then** matching
   products are listed to choose from.

### User Story 2 - See stock and history (Priority: P1)

Staff and admins see current stock per product, recent movements, and a
product ledger with a date filter (opening, in, out, closing), exportable to
Excel.

**Acceptance Scenarios**:

1. **Given** movements, **When** a product's ledger is opened, **Then** closing
   = opening + in − out for the chosen dates and branch.
2. **Given** filters in Movement History, **When** Print or Excel is used, **Then**
   every matching movement is included, oldest first.
3. **Given** a product's ledger, **Then** every entry shows its branch in the list, without
   opening it (since 2026-12-28).
4. **Given** a ledger entry, **When** it is clicked, **Then** its details open in a card; the
   list itself does not expand (since 2026-12-28). An admin can correct it there (spec 015).
5. **Given** a product's ledger, **When** it is printed on upright A4, **Then** every column is
   complete, in Simple and Detailed (since 2026-12-30).

### User Story 3 - Branches and roles (Priority: P1)

Each branch keeps separate stock. Branches are managed in Settings, and one is the
default. Staff are locked to their branch. Admins switch branches, view "All
branches" together, and manage users and branches.

**Acceptance Scenarios**:

1. **Given** a staff member, **When** they sign in, **Then** they see and change
   only their own branch's stock.
2. **Given** an admin viewing All branches, **When** they try to record stock,
   **Then** they are asked to choose a branch first.
3. **Given** an admin in Settings → Branches, **When** they add, rename or
   remove a branch, **Then** renaming relabels that branch's entries and staff,
   and removal is allowed only when nothing belongs to it (see 004).

### User Story 4 - Set up and maintain products (Priority: P2)

Admins import product lists by brand (see 009), opening stock and historical ledgers,
edit product details (description, brand, unit, barcodes) and manage barcode
mappings.

### Edge Cases

- Older entries saved without a branch belong to the default branch. They are
  read that way and never rewritten.
- Codes, barcodes and usernames are matched case-insensitively.
- First-admin setup on a public site needs `SETUP_CODE`.

## Requirements

### Functional Requirements

- **FR-001**: Stock MUST be computed from movements (OPENING, IN, OUT) per
  product and branch.
- **FR-002**: Required details per reason (see `REQUIRED` in
  `inventory/db.py`) MUST be enforced on both the server and the screens.
- **FR-003**: Sign-in uses server-side sessions with admin, staff and view only roles.
  Passwords are stored only as hashes.
- **FR-004**: The system MUST run on SQLite (local) or Postgres (Supabase, via
  `DATABASE_URL`) with the same behaviour.
- **FR-005**: Dates MUST be India time.
- **FR-006**: Every action (add, change, delete, save, import, download, sign in or out)
  MUST end with a pop-up saying what was done, or why it failed.
- **FR-007**: Every file upload in the system MUST show the file types, column names (required or optional) and an
  example of each, before a file is chosen (`frontend/src/lib/fileFormats.json`; added 2026-12-29).

### Key Entities

- **Product**: code, description, brand, unit.
- **Barcode**: barcode, linked to a product.
- **Movement**: product, date, type, qty, branch, party, voucher number, note.
- **User**: username, name, role, branch, active, password hash.
- **Session**: a signed-in device.
- **Branch**: name, and whether it is the default.

## Success Criteria

- **SC-001**: The automated tests pass on SQLite and on a throwaway Postgres.
- **SC-002**: Staff can record a scanned Stock In or Stock Out without
  training beyond the screen's own labels.
