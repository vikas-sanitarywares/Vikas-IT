# Implementation Plan: Product Import by Brand

**Branch**: `main` | **Date**: 2026-12-26 | **Spec**: [spec.md](./spec.md)

## Summary

`importers.import_master()` takes the chosen brand, reads .xlsx or .csv, finds the columns by
name in either format, and sorts the rows into groups. Without `apply` it only reports them,
the same way the barcode import works.

## Technical Context

**Language/Version**: Python 3 (Flask, openpyxl, csv), TypeScript with React 19. **Dependencies**: none new

**Storage**: new table `saved_brands` (name) for brands added by the admin; no change to existing tables. **Testing**: pytest on both databases; the
owner's files on a copy (not added to the repository)

**Constraints**: 30 seconds and 4.5 MB per request online; inserts stay in batches

## Constitution Check

| Principle | Result |
|---|---|
| I. Existing data untouchable | Pass. One new table, existing tables unchanged; products of other brands are never changed; name changes are shown first. |
| II. No stored secrets | Pass. |
| III. Stock always derivable | Pass. Stock is not touched. |
| IV. Simple for staff | Pass. Brand, file, check, import. |
| V. Verified before done | Both databases, the real files on a copy, browser. |
| VI. Specification first | This folder. |

## Decisions

- **First row wins** when a code is repeated: the given files list the newest first.
- **API**: `POST /api/import/master` needs `brand`; saves only with `apply=1`. `GET /api/brands`
  lists the brands and `POST /api/brands` (admin) adds one. API_VERSION 13.
- **Product list limit** raised from 5,000 to 50,000 rows; the page already shows it in parts.

## Project Structure

```text
inventory/importers.py, db.py, app.py
frontend/src/components/FilePick.tsx, ProductImport.tsx, BrandSelect.tsx, products.tsx
frontend/src/pages/Settings.tsx, frontend/src/lib/api.ts
tests/test_product_import.py
```
