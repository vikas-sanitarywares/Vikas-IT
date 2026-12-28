# Feature Specification: Delete Reservation History

**Feature Branch**: `main` (folder `013-delete-reservation-history`)

**Created**: 2026-12-28

**Status**: Implemented

**Input**: Owner: "where can I view and delete reservations history", then "build it".

## User Scenarios & Testing

### User Story 1 - Delete finished reservations (Priority: P1)

An admin clears old reservations that are collected or cancelled from the Stock Reservation Report.

**Why this priority**: it is the whole request; without it the list only grows.

**Independent Test**: delete one collected and one cancelled reservation; both are gone, stock is the same.

**Acceptance Scenarios**:

1. **Given** an admin on the Reservations page, **When** they select collected or cancelled reservations
   and press Delete, **Then** a window says how many go and what stays, before anything happens.
2. **Given** they confirm, **Then** those reservations are gone from the page, and their reserved and
   released lines are gone from Movement History.
3. **Given** a collected reservation is deleted, **Then** its stock out entry stays in Movement History and
   the ledger, and total, reserved and free stock are the same as before.
4. **Given** more than 25 are selected, **Then** the word DELETE must be typed first.
5. **Given** staff, view only or Accounts users, **Then** they see no boxes and can't delete.

### User Story 2 - Select all (Priority: P2)

**Why this priority**: clearing a year of history one by one is slow.

**Independent Test**: filter by Cancelled and a period, click the top box, delete.

**Acceptance Scenarios**:

1. **Given** any filters, **When** the box at the top is clicked, **Then** every finished reservation in
   the list is selected; clicking it again clears the selection.
2. **Given** a reservation that is reserved now or past its date, **Then** its box is greyed out and says
   to cancel it first.
3. **Given** the filters, search or branch change, **Then** the selection is cleared.

### Edge Cases

- A reservation of several products: each product is its own line, and only the selected lines go.
- A reservation cancelled after part was collected: deleted; the stock out of the collected part stays.
- A reservation that became open again meanwhile (its stock out was deleted): kept, and the message says so.
- A stock out whose reservation was deleted is later deleted too: the stock comes back as free stock,
  since there is no reservation left to give it back to.
- An admin working in one branch can delete only that branch's reservations.

## Requirements

### Functional Requirements

- **FR-001**: Only an admin MUST be able to delete reservations.
- **FR-002**: Only collected or cancelled reservations MUST be deletable. Open ones MUST be kept.
- **FR-003**: Deleting MUST NOT change any stock entry, or the total, reserved or free stock of a product.
- **FR-004**: Deleting MUST remove the reservation's lines from Movement History, its print and its Excel.
- **FR-005**: Every delete MUST be confirmed first; more than 25 MUST need the word DELETE typed.
- **FR-006**: If a delete fails half way, nothing MUST be deleted.
- **FR-007**: A pop-up MUST say how many were deleted and how many were kept.

### Key Entities

- **Reservation**: as in spec 003. Finished means fully collected, or cancelled.
- **Reservation log**: the reserved and released lines in Movement History; goes with its reservation.

## Success Criteria

### Measurable Outcomes

- **SC-001**: An admin clears a whole year's finished reservations in under one minute.
- **SC-002**: After any delete, stock figures of every product are identical to before.
- **SC-003**: 2,000 finished reservations are deleted in one go within 30 seconds.

## Assumptions

- Single reserved or released lines can't be deleted in Movement History: that would leave a wrong story of
  the reservation. The whole reservation is deleted on the Reservations page instead.
- The "handed over" mark on a stock out goes with the reservation; its customer and bill details stay.
- There is no undo. Print or Excel on the same page keeps a copy.
