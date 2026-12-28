# Feature Specification: Stock Reservations (as built)

**Feature Branch**: `main` (already built; this documents the existing behaviour)

**Created**: 2026-12-26

**Status**: Implemented (commits eb9378a, 771baa7)

**Input**: Owner: hold stock for a customer who will collect it later, show it as total/reserved, let staff change it, and give a Stock Reservation Report. Then: show reservations in stock movements.

**Code**: `inventory/reservations.py`, `StockMovement.tsx`, `Reservations.tsx`, `components/reservations.tsx`; tests in `tests/test_reservations.py`

## User Scenarios & Testing

### User Story 1 - Reserve and see reserved stock (Priority: P1)

On Stock Out, staff choose "Reserve for customer", scan the products, and enter the
customer and sales executive. Inventory shows stock as total/reserved, e.g. 10/2.

**Acceptance Scenarios**:

1. **Given** 20 in stock, **When** 10 are reserved, **Then** the total stays 20, 10
   show as reserved, and the date is 3 days ahead unless changed.
2. **Given** a reserved number, **When** it is clicked, **Then** the customer, sales
   executive, quantity and reserved-until date are shown.
3. **Given** 10 free, **When** 11 are reserved, **Then** it is refused.

### User Story 2 - Hand over (Priority: P1)

When the customer comes, staff choose the reservation and scan the products again.

**Acceptance Scenarios**:

1. **Given** 10 reserved, **When** 4 are scanned and confirmed, **Then** stock drops by
   4 and 6 stay reserved.
2. **Given** a hand-over entry is deleted by an admin, **Then** that quantity is
   reserved again.

### User Story 3 - Change, cancel, or use for someone else (Priority: P1)

**Acceptance Scenarios**:

1. **Given** 4 reserved, **When** changed to 2, **Then** 2 are free to sell at once.
2. **Given** all 4 in stock are reserved, **When** 2 are sold to another customer,
   **Then** staff see who holds them and must confirm. The reservation stays 4 and
   shows "Short by 2" until new stock arrives.
3. **Given** the reserved date has passed, **Then** the stock stays held and the
   Overview asks whether to continue 3 days or release.

### User Story 4 - Report and history (Priority: P2)

The Stock Reservation Report lists sales executive, customer, period, product and
quantities, with filters, print and Excel. Movement History shows stock reserved,
released and handed over.

**Acceptance Scenarios**:

1. **Given** a quantity is changed from 10 to 6, **Then** Movement History keeps the
   10 reserved and adds 4 released.
2. **Given** reservation rows in Movement History, **Then** they are left out of the
   receipts and issues totals and cannot be deleted there. An admin deletes a finished
   reservation, with its rows, on the Reservations page (see spec 013).

### Edge Cases

- Selling more than the register shows still also needs "Sell anyway".
- Short stock is covered oldest reservation first.
- Extending only the date is not listed in Movement History.

## Requirements

### Functional Requirements

- **FR-001**: Reserving MUST NOT change stock; only a stock out does.
- **FR-002**: Two people MUST NOT be able to reserve the same last piece.
- **FR-003**: Customer and sales executive MUST be filled in.
- **FR-004**: Staff MUST work only with their own branch's reservations.
- **FR-005**: View only accounts MUST see the reserved number, not the customer.
- **FR-006**: The product ledger MUST list only real stock movements.

### Key Entities

- **Reservation**: number, branch, product, customer, sales executive, quantity,
  reserved on, reserved until, remarks, active or cancelled. Products reserved
  together share the number.
- **Collection**: links a reservation to the stock out that collected it.
- **Reservation log**: each reserve and release, with quantity, date and person.

## Success Criteria

- **SC-001**: For every product, free stock = total − reserved on every screen.
- **SC-002**: Staff can tell who holds reserved stock in one click from Inventory.
