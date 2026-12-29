# Feature Specification: Edit a Stock Entry

**Feature Branch**: `main` (folder `015-edit-stock-entry`)

**Created**: 2026-12-28

**Status**: Implemented

**Input**: Owner, about the entry card on the product page: "in here also add edit details which is only for admin".
Then: the edited information should be shown in the movement history, and before saving a confirm box should make
the user aware that the stock quantity of that particular time is being changed.

## User Scenarios & Testing

### User Story 1 - Correct a wrong entry (Priority: P1)

An admin opens a stock entry's card, presses **Edit details**, corrects it and saves.

**Why this priority**: it is the request. Today a wrong bill number means deleting the entry and typing it again.

**Independent Test**: change the bill number and quantity of a stock in; the ledger, the stock and Movement
History show the new values.

**Acceptance Scenarios**:

1. **Given** an admin with a stock in or stock out card open, **When** they press Edit details, **Then** they can
   change the date, quantity, reason, party, bill number and remarks, filled in with the present values.
2. **Given** they change the quantity, **Then** the card says what the stock becomes before they save.
3. **Given** they save, **Then** the ledger, the product's stock, Movement History and the Overview follow, and a
   pop-up confirms it.
4. **Given** a reason, **Then** its details are required exactly as in Stock In and Stock Out.
5. **Given** a change that would leave less stock than was already sold, **Then** it is refused, the message says
   why, and nothing changes.
6. **Given** valid changes, **When** Save changes is pressed, **Then** a confirm box lists each old and new value and
   nothing is saved until it is confirmed. If the quantity changes, it warns that the stock quantity of that date is
   being changed, and shows the stock before and after; Back returns to the form with everything still filled in.
7. **Given** staff, view only or Accounts users, **Then** they see no Edit details and can't change an entry.

### User Story 2 - See what was changed (Priority: P1)

**Why this priority**: the register must stay trustworthy; records are never changed silently.

**Independent Test**: edit an entry twice; its card lists both edits with old and new values, name and time.

**Acceptance Scenarios**:

1. **Given** an edited entry, **When** its card is opened by anyone who may see the ledger, **Then** it shows who
   changed what, from what to what, and when; newest first.
2. **Given** an edited entry, **Then** the product ledger and Movement History mark it "Edited".
3. **Given** an edited entry, **Then** its row in Movement History also shows what was changed, by whom and when, on
   screen, in Print and in Excel.

### Edge Cases

- Opening stock: only date, quantity and remarks can be changed.
- A stock count entry can't be edited: its quantity is the result of the count. The card says to count again.
- Reserved stock handed over: date, party, bill number and remarks can be changed; quantity and reason can't,
  because the reservation counts on them. The card says so.
- An old or imported entry without a reason may stay without one.
- "Sold before stock-in" stays marked after an edit.
- Nothing changed: Save is not possible.
- The entry was deleted meanwhile: the message says so.
- Deleting an entry also deletes its list of edits.

## Requirements

### Functional Requirements

- **FR-001**: Only an admin MUST be able to edit an entry; one working in a single branch only that branch's.
- **FR-002**: Date, quantity, reason, party, bill number and remarks MUST be editable, with the limits above.
- **FR-003**: Product, branch and direction (in or out) MUST NOT be editable.
- **FR-004**: The required details of a reason MUST be the same as when recording stock.
- **FR-005**: An edit MUST be refused if any balance of that product and branch would go below zero, or further
  below than it already is.
- **FR-006**: A quantity MUST be a whole number of at least 1, and a new date MUST NOT be in the future.
- **FR-007**: Every edit MUST keep the old and new values, the name of the admin and the time, saved together with
  the change or not at all.
- **FR-008**: The edits MUST be shown on the card, and edited entries MUST be marked in the ledger and Movement History.
  Movement History, its Print and its Excel MUST also show the old and new values.
- **FR-009**: The time an entry was first entered MUST NOT change.
- **FR-010**: Before saving, the form MUST say what the stock becomes if the quantity changes, and that the old
  details stay visible.
- **FR-011**: Nothing MUST be saved before the admin confirms a box listing the changes. A changed quantity or date MUST
  carry a warning naming the date of the entry.

### Key Entities

- **Stock entry**: as in spec 001.
- **Edit**: belongs to one stock entry: who, when, and each changed detail with its old and new value.

## Success Criteria

### Measurable Outcomes

- **SC-001**: An admin corrects a bill number in under 20 seconds, without deleting the entry.
- **SC-002**: After any edit, closing stock = opening + in − out, for every product and branch.
- **SC-003**: For every edited entry the original values can be read back from its card.

## Assumptions

- "Edit details" includes the quantity and date, since these are typed wrongly too.
- A wrong product, branch or direction is corrected by deleting the entry and recording it again.
- An earlier stock count is not recalculated when an entry before it is edited, the same as with deleting.
- Editing may leave less stock than is reserved; the reservation then shows as short, the same as with deleting.
- Print and Excel of the product ledger show the present values only; those of Movement History also show the edits.
- Movement History rows open the product page, where the card is; there is no second edit button there.
