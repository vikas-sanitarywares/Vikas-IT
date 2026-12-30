# Tasks: Phone and Tablet Screens

**Input**: spec.md, plan.md

## Phase 1: Foundation

- [X] T001 Rules in tests/test_screens.py: every list is a card list or says why not, every cell of a card list is named, no automatic focus outside lib/touch.ts, card rules only on screen (FR-003, FR-007, FR-011)
- [X] T002 Row cards, text size and window height in frontend/src/index.css; `stack` and `label` in frontend/src/components/ui/table.tsx (FR-003, FR-006, FR-011)
- [X] T003 [P] Touch sizes and full-width fields in frontend/src/components/ui/button.tsx and frontend/src/components/ui/primitives.tsx; windows, lists and menus in frontend/src/components/ui/overlays.tsx (FR-005, FR-009)
- [X] T004 [P] frontend/src/lib/touch.ts (FR-007)

## Phase 2: User Story 1 - Open any page on a phone (P1)

**Independent test**: open each page from the menu at 360 wide.

- [X] T005 [US1] Drawer, page header and banners in frontend/src/components/AppShell.tsx (FR-001, FR-002)
- [X] T006 [US1] Section tabs in frontend/src/pages/Settings.tsx (FR-001)

## Phase 3: User Story 2 - Read the lists on a phone (P1)

**Independent test**: every detail of a row is readable at 360 wide.

- [X] T007 [US2] Lists in frontend/src/pages/: Inventory, History, Reservations, Product, Overview, CountHistory, GstHistory, Settings, SettingsBranches, SettingsBrands, SettingsUsers (FR-003, FR-004)
- [X] T008 [US2] Lists in frontend/src/components/: reservations, ImportList, ProductImport, GstResult (FR-003)

## Phase 4: User Story 3 - Record stock on a phone (P1)

**Independent test**: record a stock in at 360 wide.

- [X] T009 [US3] Scanned list, search results and confirm bar in frontend/src/pages/StockMovement.tsx (FR-008)
- [X] T010 [US3] Counted list in frontend/src/pages/StockCount.tsx (FR-003, FR-005)
- [X] T011 [US3] No automatic focus on touch screens, in all files that focus (FR-007)

## Phase 5: Polish

- [X] T012 Build into inventory/web; all pages at 320, 360, 390, 430, 768 and 844 × 390, windows, a stock in, and a computer screen and print, on a copy (FR-010, FR-011, SC-001 to SC-003)
- [X] T013 [P] README.md, docs/architecture.md, specs/README.md

## Dependencies

T001 to T004 first. Then US1, US2 and US3 in any order. T012 last.

**Parallel**: T003 with T004; T007 with T008; T013 with anything. **MVP**: US1 and US2.
