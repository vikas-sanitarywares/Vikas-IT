# Implementation Plan: QR Label Scanning

**Branch**: `main` | **Date**: 2026-12-26 | **Spec**: [spec.md](./spec.md)

## Summary

`inventory/labels.py` reads the code out of a label and ranks products for a damaged one.
`GET /api/lookup` uses it: found gives the product as before; not found adds `label`, `label_code` and
`suggestions` to the 404 reply. In the screens one hook (`lib/qr.ts`) decides what a read means
(found, choose, unknown, repeat) for both scan boxes.

## Constitution Check

| Principle | Result |
|---|---|
| I. Existing data untouchable | Pass. Read only; no table changes. |
| II. No stored secrets | Pass. |
| III. Stock always derivable | Pass. Entries are saved as before. |
| IV. Simple for staff | Pass. Same scan box; a list only when the read was damaged. |
| V. Verified before done | Owner's samples as tests, both databases, browser on a copy. |
| VI. Specification first | This folder. |

## Decisions

- **Letters are lost, never added**: a damaged code is the real one with letters missing, so a product
  fits when the read letters appear in its code in the same order and make up at least half of it.
- **Whole code, damaged surroundings**: accepted only if no other product code is that code plus 1 to 3 letters.
- **API_VERSION** 14.

## Project Structure

```text
inventory/labels.py, app.py
frontend/src/lib/qr.ts, lib/api.ts, components/QrChoices.tsx, components/products.tsx
frontend/src/pages/StockMovement.tsx, pages/Inventory.tsx
tests/test_labels.py
```
