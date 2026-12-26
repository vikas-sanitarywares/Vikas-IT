# Tasks: QR Label Scanning

- [X] T001 [US1] Tests with the owner's samples in tests/test_labels.py (SC-001, SC-002, FR-001, FR-002, FR-005)
- [X] T002 [US1] Read and rank labels in inventory/labels.py; `GET /api/lookup` in inventory/app.py
- [X] T003 [US1] Found / choose / unknown / repeat in frontend/src/lib/qr.ts and components/QrChoices.tsx (FR-003, FR-004)
- [X] T004 [US1] Stock In, Stock Out and reservations in pages/StockMovement.tsx
- [X] T005 [US2] Shared search box in components/products.tsx, and pages/Inventory.tsx
- [X] T006 Tests on both databases; browser check on a copy with fast typing
- [X] T007 README.md, docs/architecture.md, specs/README.md
- [X] T008 [US2] Inventory search lost letters at scanner speed (it wrote the page address on every letter): `useTyped` in lib/qr.ts
- [X] T009 [US2] Every other box a code can be scanned into: components/ScanInput.tsx (FR-001, FR-002)
