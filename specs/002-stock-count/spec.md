# Feature Specification: Stock Count (as built)

**Feature Branch**: `main` (already built; this documents the existing behaviour)

**Created**: 2026-12-26

**Status**: Implemented (commits c4cfb64, b4c07bf, 99631b4)

**Input**: Owner: count what is on the shelf rack by rack, number every saved count, keep drafts, and show when and what was counted.

**Code**: `inventory/counts.py`, `StockCount.tsx`, `CountHistory.tsx`; tests in `tests/test_inventory.py` and `tests/test_branches.py`

## User Scenarios & Testing

### User Story 1 - Count a rack (Priority: P1)

Staff scan or search products on one rack, type how many are there, and save.
The register's balance becomes the counted figure.

**Acceptance Scenarios**:

1. **Given** the register shows 30, **When** 27 are counted and saved, **Then**
   an entry of 3 out with the reason "Stock count" is added and the balance is 27.
2. **Given** a product on racks A and B, **When** both racks are counted, **Then**
   the balance is the two counts added together.
3. **Given** rack A was already counted, **When** it is counted again, **Then** the
   new figure replaces rack A's earlier one.
4. **Given** the count matches the register, **When** it is saved, **Then** no
   stock entry is added, and the count still appears in the history.

### User Story 2 - Drafts (Priority: P2)

An unfinished count is saved automatically, or by a button, and can be continued
later or on another device.

**Acceptance Scenarios**:

1. **Given** two people open the same draft, **When** the second saves over newer
   changes, **Then** the save is refused and nothing is overwritten.

### User Story 3 - Stock count history (Priority: P2)

Everyone sees when each rack was counted, by whom, and the difference found.

**Acceptance Scenarios**:

1. **Given** a new stock-taking is started, **When** counts are saved, **Then**
   they are numbered 1, 2, 3 … from the start for that branch.
2. **Given** an admin, **When** they delete a count, **Then** its stock entries are
   removed. Staff cannot delete one.

### Edge Cases

- A balance never goes below what was counted on the rack being saved.
- Refused: a future date, a negative count, no counter's name, or a date before the
  product's latest entry.
- Sales between two rack counts are assumed to come from racks already counted.
- Counts saved before the history existed are not listed in it.

## Requirements

### Functional Requirements

- **FR-001**: A count MUST belong to one branch, one stock-taking and one rack.
- **FR-002**: A count MUST change stock only by adding a normal in or out entry;
  earlier entries MUST NOT change.
- **FR-003**: Staff MUST be able to count only in their own branch.
- **FR-004**: The history MUST stay readable after a product is deleted.

### Key Entities

- **Stock-taking**: branch, number, start time.
- **Stock count**: stock-taking, rack, number, date, counted by, draft or saved.
- **Count item**: product, counted, register before, difference, balance after.

## Success Criteria

- **SC-001**: After every rack is counted, each counted product's balance equals the
  number on the shelves.
- **SC-002**: For any past count, the date, rack, person and differences can be found.
