# Tasks: Edit a Stock Entry

**Input**: spec.md, plan.md, research.md, data-model.md, contracts/, quickstart.md

## Phase 1: Foundation

- [X] T001 Table `movement_edits` in inventory/db.py and inventory/pg.py: `movement_edits.movement_id` (cascade), `.edited_at`, `.edited_by`, `.changes` as in data-model.md, index, `ID_TABLES` and row level security (FR-007)

## Phase 2: User Story 1 - Correct a wrong entry (P1)

**Independent test**: change bill number and quantity of a stock in; ledger, stock and history follow.

- [X] T002 [US1] Tests in tests/test_edit_entry.py: every detail, required details, below zero, future date, whole number, nothing changed, opening, count, handed over, no reason, early mark, other branch, deleted meanwhile, entered time kept (FR-001 to FR-006, FR-009, SC-002)
- [X] T003 [P] [US1] Staff, view only and accounts are refused, in tests/test_auth.py and tests/test_edit_entry.py (FR-001)
- [X] T004 [US1] `edit_movement()` in inventory/db.py, following the rules for `movements.date`, `movements.qty`, `movements.voucher_no`, `movements.party` and `movements.note` in data-model.md
- [X] T005 [US1] `PATCH /api/movements/<id>` and API_VERSION 19 in inventory/app.py; admin only in inventory/auth.py
- [X] T006 [US1] `editMovement()`, types and EXPECTED_API_VERSION 19 in frontend/src/lib/api.ts
- [X] T007 [US1] Card moved to frontend/src/components/EntryCard.tsx, with Edit details, the form, the stock after the change and the pop-up; used in frontend/src/pages/Product.tsx (FR-002, FR-003, FR-004, FR-010)

## Phase 3: User Story 2 - See what was changed (P1)

**Independent test**: edit an entry twice; the card lists both edits.

- [X] T008 [US2] Tests in tests/test_edit_entry.py: two edits newest first with old and new values and name; marks in ledger and history; edits go with the entry; a failed save keeps neither (FR-007, FR-008, SC-003)
- [X] T009 [US2] `edited` in ledger, Movement History and Overview rows, `edits` in the ledger, in inventory/db.py
- [X] T010 [US2] List of changes in frontend/src/components/EntryCard.tsx; "Edited" badge in frontend/src/components/products.tsx and the Detailed view in frontend/src/pages/Product.tsx

## Phase 4: Polish

- [X] T011 [P] README.md, docs/architecture.md, specs/README.md, specs/001-baseline-stock-register/spec.md
- [X] T012 Build into inventory/web; all tests on SQLite and Postgres; a database of the previous version; quickstart.md in the browser on a copy (SC-001)

## Phase 5: Confirm box and Movement History (added on the owner's request)

- [X] T013 [US1] Confirm box with the warning in frontend/src/components/EntryCard.tsx, test in tests/test_screens.py (FR-011)
- [X] T014 [US2] Edits in Movement History rows, Print and Excel: inventory/db.py, inventory/app.py, frontend/src/pages/History.tsx, frontend/src/components/products.tsx, test in tests/test_edit_entry.py (FR-008)

## Dependencies

T001 → T002, T003 → T004 → T005 → T006 → T007; T009 needs T001; T010 needs T007 and T009. T011 any time. T012 last.

**Parallel**: T003 with T002; T011 with anything. **MVP**: both stories, since an edit without its record breaks
principle I of the constitution.
