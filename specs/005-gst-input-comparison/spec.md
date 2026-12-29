# Feature Specification: GST Input Comparison and Accounts Login

**Feature Branch**: `main` (folder `005-gst-input-comparison`)

**Created**: 2026-12-26

**Status**: Implemented

**Input**: Owner: "a separate login for the user role: accounts ... only to compare the
gst sheet and the input gst listing of all the branches ... upload two sheets, one is the
gst official listing downloaded from the gst website and other excel sheet of their own
input gst listings ... compare each transaction for any missing values or amount
mismatches." The official sheet is the key file.

## User Scenarios & Testing

### User Story 1 - Compare the two sheets (Priority: P1)

The accounts user chooses the official GST sheet and the shop's GST Input Listing,
presses Compare, and gets the list of transactions that need attention.

**Why this priority**: this is the whole purpose of the feature.

**Independent Test**: compare two small sheets with one known problem of each kind; each
problem appears once, in the right group.

**Acceptance Scenarios**:

1. **Given** the same supplier GSTIN, invoice number and invoice date in both sheets,
   **When** every amount is within ₹3, **Then** the transaction is counted as matched.
2. **Given** the same transaction, **When** the taxable value, IGST, CGST or SGST differs
   by more than ₹3 either way, **Then** it is listed under "Amounts differ" with both
   values and the difference.
3. **Given** amounts of 1500.10 and 1500.95, **Then** they are treated as equal.
4. **Given** a transaction with only IGST, **When** the shop's sheet leaves CGST and SGST
   empty, **Then** empty counts as 0 and it matches.
5. **Given** an official transaction that the shop's sheet does not have, **Then** it is
   listed under "Not in our listing".
6. **Given** a transaction only in the shop's sheet, **Then** it is listed under "Not on
   GST website".

### User Story 2 - Separate accounts login (Priority: P1)

An admin creates a user with the role Accounts. That person sees only the GST comparison.

**Why this priority**: the owner wants this person kept out of stock.

**Independent Test**: sign in as an accounts user and try every other part of the system.

**Acceptance Scenarios**:

1. **Given** an accounts user, **When** they sign in, **Then** the GST comparison opens and
   no stock screen is offered.
2. **Given** an accounts user, **When** anything about stock, users or branches is requested
   directly, **Then** the server refuses.
3. **Given** a staff or view only user, **Then** they cannot use the GST comparison.
4. **Given** an admin, **Then** they can also use the GST comparison.
5. **Given** an accounts user, **Then** they can change their own password and sign out.

### User Story 3 - Find bills that were typed differently (Priority: P2)

A bill typed as `BB8305` in the shop's sheet and `BB8305/2026-27` on the GST website is
shown once, side by side, instead of as two missing bills.

**Why this priority**: it saves searching both lists by hand.

**Independent Test**: change only the number, only the date, or only the GSTIN of a bill.

**Acceptance Scenarios**:

1. **Given** the same supplier and invoice number but another date, **Then** it is listed
   under "Check details" and says the date differs.
2. **Given** the same supplier, date and amounts but another number, **Then** it is listed
   there and says the invoice number differs.
3. **Given** the same number, date and amounts but another GSTIN, **Then** it is listed
   there and says the GSTIN differs.
4. **Given** a return entered under the original bill's number, **When** the GST website has
   a credit note from that supplier for the same amounts (within ₹1), **Then** the two are
   listed there together.

### User Story 4 - Download or print the list (Priority: P2)

The accounts user downloads or prints the result, as PDF or Excel, to follow up with
suppliers. Keeping results in the system is [006](../006-gst-comparison-history/spec.md).

**Why this priority**: the follow-up happens outside the system.

**Independent Test**: the file or printout has the same transactions as the screen.

**Acceptance Scenarios**:

1. **Given** a finished comparison, **When** all lists are saved as Excel, **Then** a file
   downloads with a summary and one sheet for each group.
2. **Given** one list on screen, **When** it is saved as Excel or printed, **Then** only that
   list is included, and only the transactions matching the search if there is one.
3. **Given** a list or all lists, **When** Print or PDF is chosen, **Then** the print window
   opens with the shop's name, the two file names, the date and totals, and the list can be
   printed or saved as PDF. Every transaction is included, not only those shown so far.
4. **Given** a list on screen, **Then** its own Print and Excel buttons are on that list and
   name it; the buttons for all lists are apart, above.

### Edge Cases

- **Credit notes**: the official sheet lists them separately as positive amounts; the
  shop's sheet has them as negative amounts. They are compared with each other.
- **Purchase returns** entered under the original bill number do not reduce that bill.
- **One bill in several rows** (two branches or two tax rates): the rows are added up.
- **Reverse charge** bills that are not in the shop's sheet have their own group, so they
  do not hide the ordinary missing bills.
- **Tabs of the official workbook**: B2B (invoices) and Cr Nt (credit and debit notes) are
  always compared. B2B A (amended invoices) is not updated regularly, so it is compared only
  when the user selects it; its bills are then marked "Amended". The number of bills in each tab
  is shown, with the tabs left out named as not included.
- **No B2B or Cr Nt tab** in the official file: the user is warned.
- Spaces and capital or small letters in GSTINs and invoice numbers are ignored.
- The two files chosen in the wrong boxes, a file that is not Excel, or a sheet without
  the needed columns: a plain message says what is wrong.
- A row whose GSTIN, number or date is missing or unreadable is reported, never dropped
  silently.

## Requirements

### Functional Requirements

- **FR-001**: The official sheet MUST be the reference: differences are shown as shop
  value minus official value.
- **FR-002**: Transactions MUST be identified by supplier GSTIN + invoice number + invoice
  date (shop: PartyGSTIN + Supplier Bill No + Supplier Bill Date).
- **FR-003**: Taxable Value, Integrated, Central and State/UT Tax MUST be compared with
  Taxable Value, IGST, CGST and SGST, each on its own.
- **FR-004**: A difference of ₹3.00 or less, either way, MUST be accepted. Differences only
  in the decimals are therefore always accepted.
- **FR-005**: Every transaction in either sheet MUST appear in exactly one group.
- **FR-006**: "Check details" MUST only suggest a pair; it MUST NOT count it as matched.
- **FR-007**: The comparison MUST cover all branches in the shop's sheet and show the
  branch and voucher number of each shop entry.
- **FR-008**: Accounts users MUST be limited on the server to the comparison and their own
  sign-in details.
- **FR-009**: The uploaded sheets MUST NOT be saved in the system, comparing alone MUST NOT
  save anything, and stock MUST NOT change. (A result is kept only as described in 006.)
- **FR-010**: Both file boxes MUST show the columns their file needs (see FR-007 of spec 001).

### Key Entities

- **Official transaction**: supplier GSTIN and name, invoice or note number, date, taxable
  value, three taxes, reverse charge, invoice / credit note / amended.
- **Shop transaction**: the same details, with voucher number, branch and party.
- **Accounts user**: a sign-in with no branch and no access to stock.

## Success Criteria

- **SC-001**: A month of about 850 official and 560 shop transactions is compared in under
  15 seconds.
- **SC-002**: The groups together add up to all transactions in both sheets.
- **SC-003**: For the November 2026 sheets, no credit note recorded in both is reported as
  missing or different.
- **SC-004**: An accounts user can reach no stock information.

## Assumptions

- "Error difference of at least 3 rupees" means differences up to ₹3 are acceptable, for
  each amount separately.
- Comparing the same two files again gives the same answer.
- Cess is not compared, as it was not asked for.
- Import of goods, ISD and e-commerce operator tabs of the official file are not compared.
