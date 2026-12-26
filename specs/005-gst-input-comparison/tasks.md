# Tasks: GST Input Comparison and Accounts Login

**Input**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md),
[data-model.md](./data-model.md), [contracts/api.md](./contracts/api.md)

**Tests**: required by constitution principle V. Test files use invented suppliers only.

## Phase 1: Setup

- [X] T001 [P] Move the file picker from frontend/src/pages/Settings.tsx to frontend/src/components/FilePick.tsx

## Phase 2: Foundational

- [X] T002 Add table `accounts_only` (data-model.md, `accounts_only.user_id`) in inventory/auth.py and inventory/pg.py, with row level security

## Phase 3: User Story 1 - Compare the two sheets (P1)

**Goal**: the groups of transactions. **Independent test**: one known problem of each kind.

- [X] T003 [P] [US1] Tests in tests/test_gst.py: ₹3 limit, decimals, IGST only, missing, extra, credit notes, returns, split bills, reverse charge, amended, unreadable rows, swapped files, totals add up (FR-001 to FR-005, FR-007, SC-002)
- [X] T004 [US1] Read both files by header name in inventory/gst.py
- [X] T005 [US1] Pair and group transactions in inventory/gst.py
- [X] T006 [US1] Add POST /api/gst/compare in inventory/app.py, saving nothing (FR-009), and raise API_VERSION to 10
- [X] T007 [US1] Add types and call in frontend/src/lib/api.ts and raise EXPECTED_API_VERSION to 10
- [X] T008 [US1] Build the screen in frontend/src/pages/GstCompare.tsx and its route in frontend/src/main.tsx

## Phase 4: User Story 2 - Separate accounts login (P1)

**Goal**: a login that reaches only the comparison. **Independent test**: try everything else.

- [X] T009 [P] [US2] Tests in tests/test_gst.py: every other route refused, staff and viewer refused, own password, role changes, database from the previous version (FR-008, SC-004)
- [X] T010 [US2] Add role `accounts` and its allowed requests in inventory/auth.py; leave the product count out of /api/config in inventory/app.py
- [X] T011 [US2] Limit menu and pages in frontend/src/components/AppShell.tsx and AuthGate.tsx
- [X] T012 [US2] Offer the role in frontend/src/pages/SettingsUsers.tsx

## Phase 5: User Story 3 - Bills typed differently (P2)

- [X] T013 [P] [US3] Tests in tests/test_gst.py: number, date or GSTIN differs; never counted as matched (FR-006)
- [X] T014 [US3] Suggest pairs among the leftovers in inventory/gst.py

## Phase 6: User Story 4 - Excel (P2)

- [X] T015 [P] [US4] Test in tests/test_gst.py: the workbook has the same transactions
- [X] T016 [US4] Build the workbook in inventory/gst.py and the button in frontend/src/pages/GstCompare.tsx

## Phase 7: Finish

- [X] T017 Full test suite on SQLite and a throwaway Postgres
- [X] T018 Build into inventory/web and follow quickstart.md in the browser on a copy
- [X] T019 Compare the owner's November 2026 files on a copy: time (SC-001) and credit notes (SC-003)
- [X] T020 Update docs/architecture.md, README.md, specs/README.md and the roles in specs/004-accounts-and-branches/spec.md

## Phase 8: Save and print (US4, added 2026-12-26)

- [X] T021 [US4] Test in tests/test_gst.py: Excel of one list, with and without a search
- [X] T022 [US4] Accept `group` and `q` in POST /api/gst/compare (inventory/app.py, inventory/gst.py)
- [X] T023 [US4] Save / Print menu and printed view in frontend/src/pages/GstCompare.tsx
- [X] T024 [US4] Check the printed pages and both Excel files in the browser on a copy

## Dependencies

T002 before US2. T004 and T005 before T006, T014 and T016. US1 is the smallest useful
version, but goes live only together with US2.
