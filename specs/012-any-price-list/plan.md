# Implementation Plan: Import Any Price List, and Remove a Brand

**Branch**: `main` | **Date**: 2026-12-26 | **Spec**: [spec.md](./spec.md)

## Summary

`inventory/xlsb.py` reads .xlsb values without a new dependency. `importers.py` opens every upload through
one reader and finds columns by known names, then by likely words. `frontend/src/lib/slimExcel.ts` removes
unneeded parts from a large workbook in the browser. New `GET /api/brand-list` and
`DELETE /api/brands/<name>`; API version 15. No table change. Since 2026-12-28 main brands can
be removed too: a new table `removed_brands` remembers which; API version 17.

## Constitution Check

| Principle | Result |
|---|---|
| I. Existing data untouchable | Pass. Import only adds or renames after a check; a brand in use can't be removed. |
| II. No stored secrets | Pass. The price lists are not put in the repository. |
| III. Stock always derivable | Pass. Stock is not touched. |
| IV. Simple for staff | Pass. Same screens; admin only. |
| V. Verified before done | Both databases, both real files on a copy, browser. |
| VI. Specification first | This folder. |
