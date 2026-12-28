# Tasks: Automatic Refresh After an Update

**Input**: spec.md, plan.md, research.md, quickstart.md

No setup or shared groundwork is needed.

## Phase 1: User Story 1 - The new version loads by itself (P1)

**Independent test**: leave the app open, build a new version: it appears.

- [X] T001 [US1] Tests in tests/test_screens.py: the served page names its built files in the form the check reads and is not cached (FR-001, FR-007)
- [X] T002 [US1] Check, refresh, once-per-version limit and pop-up in frontend/src/lib/update.ts (FR-001, FR-002, FR-005, FR-006, FR-008, SC-001, SC-003)
- [X] T003 [US1] Start it and report opened pages in frontend/src/main.tsx (FR-002, FR-007)

## Phase 2: User Story 2 - Work in progress is never lost (P1)

**Independent test**: scan without confirming, build a new version: the page stays until confirmed.

- [X] T004 [US2] Tests in tests/test_screens.py: every file picker, import result and in-memory list is marked (FR-003, SC-002)
- [X] T005 [US2] `unfinished()` in frontend/src/lib/update.ts; count running requests in frontend/src/lib/api.ts (FR-003)
- [X] T006 [P] [US2] `data-keep` in frontend/src/components/FilePick.tsx, ProductImport.tsx and frontend/src/pages/Settings.tsx, StockMovement.tsx, StockCount.tsx (FR-003); the GST result is covered by its file boxes
- [X] T007 [US2] The bar with "Load it now", and the server notice only for an older server, in frontend/src/components/AppShell.tsx (FR-004)

- [X] T010 [US2] Scanning screens (`data-scan`) refresh only after the quiet time, in frontend/src/lib/update.ts, StockMovement.tsx and StockCount.tsx (FR-002, SC-002)

## Phase 3: Polish

- [X] T008 [P] Update README.md, docs/architecture.md and specs/README.md
- [X] T009 Build into inventory/web; all tests on SQLite and Postgres; quickstart.md in the browser on a copy

## Dependencies

T001 → T002 → T003; T004 → T005 → T007; T006 any time after T004; T009 last.

**MVP**: Phases 1 and 2 together. Phase 1 alone could lose work, so it isn't released by itself.
