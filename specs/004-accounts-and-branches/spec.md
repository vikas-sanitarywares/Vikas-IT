# Feature Specification: Accounts, Branches and Admin Clean-up (as built)

**Feature Branch**: `main` (already built; this documents the existing behaviour)

**Created**: 2026-12-26

**Status**: Implemented (commits e8e7748, bf74381, 99631b4, a149a7e, feb2656)

**Input**: Owner: five branches, staff see only their own, admin sees all with a per-branch count; a shared view only login; admin can remove users and delete wrong entries.

**Code**: `inventory/auth.py`, `inventory/db.py`, `SettingsUsers.tsx`, `SettingsBranches.tsx`, `Product.tsx`; tests in `tests/test_auth.py` and `tests/test_branches.py`

## User Scenarios & Testing

### User Story 1 - Stock in each branch (Priority: P1)

**Acceptance Scenarios**:

1. **Given** an admin with All branches selected, **When** they open a product,
   **Then** a table shows in, out, reserved and stock for every branch.
2. **Given** one branch is selected, **Then** the table is not shown.
3. **Given** staff, **Then** they see only their own branch.

### User Story 2 - View only login (Priority: P2)

One login shared by many people that can only look at products and stock.

**Acceptance Scenarios**:

1. **Given** a view only login, **When** it asks for anything other than products and
   stock, **Then** the server refuses.
2. **Given** a view only login, **Then** it cannot change its password.

### User Story 3 - Admin clean-up (Priority: P2)

**Acceptance Scenarios**:

1. **Given** an admin, **When** they remove a user, **Then** that user is signed out
   everywhere and the entries they made stay.
2. **Given** selected entries in Movement History, **When** deleting them would leave
   stock below zero, **Then** nothing is deleted and the products are named.
3. **Given** a product with entries or reservations, **Then** it cannot be deleted.
4. **Given** staff, **Then** they cannot delete entries, counts, products or users.

### Edge Cases

- A branch can be removed only when it has no entries, staff, counts or reservations.
- Renaming a branch relabels its entries, staff, counts and reservations.

## Requirements

### Functional Requirements

- **FR-001**: Role checks MUST be made on the server, not only on the screens.
- **FR-002**: A view only account MUST be limited to a fixed list of allowed requests.
- **FR-003**: Every deletion MUST ask for confirmation first.
- **FR-004**: Wrong passwords MUST be limited per username and per internet address, on every copy of the server
  together, also when changing one's own password (added 2026-12-30).
- **FR-005**: A new password MUST NOT be the username or a common word with digits (added 2026-12-30).
- **FR-006**: Before signing in, the site MUST NOT show branch names or whether a username exists (added 2026-12-30).

### Key Entities

- **Role**: admin, staff (one branch), view only, or accounts (see 005).
- **Branch**: name, and whether it is the default.

## Success Criteria

- **SC-001**: No staff or view only account can reach another branch's stock changes.
- **SC-002**: An admin can see one product's stock in all branches on one page.
