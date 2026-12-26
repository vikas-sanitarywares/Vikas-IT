# Tasks: GST Comparison History

**Input**: [spec.md](./spec.md), [plan.md](./plan.md), [data-model.md](./data-model.md),
[contracts/api.md](./contracts/api.md). Includes the changes to spec 005 asked for in the
same message (B2B A choice, position of the download buttons).

## Phase 1: Setup

- [X] T001 Table `gst_comparisons` in inventory/db.py and inventory/pg.py, with ID_TABLES and row level security

## Phase 2: Changes to 005

- [X] T002 Tests in tests/test_gst.py: B2B A left out unless asked for, tabs counted, a missing B2B or Cr Nt tab reported
- [X] T003 `amended` choice, tab counts and month in inventory/gst.py and inventory/app.py
- [X] T004 Move the result lists to frontend/src/components/GstResult.tsx, with the download buttons on the list they belong to

## Phase 3: User Story 1 and 2 - Save and open (P1)

- [X] T005 [US1] Tests in tests/test_gst.py: save, list, open, Excel of a saved one; staff and viewer refused (FR-005)
- [X] T006 [US1] Save, list and load in inventory/gst.py; routes in inventory/app.py; access in inventory/auth.py
- [X] T007 [US1] Save button in frontend/src/pages/GstCompare.tsx
- [X] T008 [US2] frontend/src/pages/GstHistory.tsx, menu and routes in AppShell.tsx and main.tsx

## Phase 4: User Story 3 - Remove (P2)

- [X] T009 [US3] Test and route: admin only; confirmation on the page

## Phase 5: Finish

- [X] T010 Full tests on SQLite and a throwaway Postgres; open a database made by the live version (SC-002)
- [X] T011 Follow quickstart.md in the browser on a copy with the November 2026 files
- [X] T012 Update docs/architecture.md, README.md and specs/README.md

## Dependencies

T001 before T006. T003 before T006. T004 before T007 and T008.
