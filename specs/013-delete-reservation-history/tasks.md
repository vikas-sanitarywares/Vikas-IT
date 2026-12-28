# Tasks: Delete Reservation History

**Input**: spec.md, plan.md, research.md, data-model.md, contracts/, quickstart.md

No setup or shared groundwork is needed: tables, page and confirmation window exist.

## Phase 1: User Story 1 - Delete finished reservations (P1)

**Independent test**: delete one collected and one cancelled reservation; both gone, stock the same.

- [X] T001 [US1] Tests for finished, open, partly collected, other branch, history lines, stock unchanged, half-way failure and 2,000 at once in tests/test_reservations.py (FR-002, FR-003, FR-004, FR-006, SC-002, SC-003)
- [X] T002 [P] [US1] Test that staff, view only and accounts are refused in tests/test_auth.py and tests/test_reservations.py (FR-001)
- [X] T003 [US1] `delete()` in batches in inventory/reservations.py, as in data-model.md
- [X] T004 [US1] `POST /api/reservations/delete` and API_VERSION 16 in inventory/app.py; admin only in inventory/auth.py
- [X] T005 [US1] `deleteReservations()` and EXPECTED_API_VERSION 16 in frontend/src/lib/api.ts
- [X] T006 [US1] Boxes, bar, confirmation and pop-up in frontend/src/pages/Reservations.tsx (FR-005, FR-007)

## Phase 2: User Story 2 - Select all (P2)

**Independent test**: filter by Cancelled, click the top box, delete.

- [X] T007 [US2] Top box, greyed boxes for open ones, selection cleared when filters or branch change in frontend/src/pages/Reservations.tsx

## Phase 3: Polish

- [X] T008 [P] Update README.md, docs/architecture.md, specs/README.md, specs/003-stock-reservations/spec.md and specs/011-delete-brand-products/spec.md
- [X] T009 Build frontend into inventory/web; all tests on SQLite and Postgres; quickstart.md in the browser on a copy (SC-001)

## Dependencies

T001, T002 → T003 → T004 → T005 → T006 → T007 → T009. T008 any time.

**Parallel**: T002 with T001; T008 with anything. **MVP**: Phase 1.

## Phase 4: Convergence

- [X] T010 Test that view only and accounts are refused, in tests/test_reservations.py per FR-001 (partial)
