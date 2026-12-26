# Implementation Plan: Select All and Delete a Brand's Products

**Branch**: `main` | **Date**: 2026-12-26 | **Spec**: [spec.md](./spec.md)

## Summary

`db.delete_products()` deletes in batches instead of one by one. The Inventory page gets a tick box in
the list header and a brand delete; both use the existing `POST /api/products/delete`. No API or table change.

## Constitution Check

| Principle | Result |
|---|---|
| I. Existing data untouchable | Pass. Products with entries are always kept; admin confirms by typing. |
| II. No stored secrets | Pass. |
| III. Stock always derivable | Pass. No stock entry is removed. |
| IV. Simple for staff | Pass. Admin only; staff see no change. |
| V. Verified before done | Both databases, browser on a copy. |
| VI. Specification first | This folder. |

## Project Structure

```text
inventory/db.py, frontend/src/pages/Inventory.tsx, frontend/src/components/ui/primitives.tsx
tests/test_product_import.py
```
