# Implementation Plan: Edit a Stock Entry

**Branch**: `main` (folder `015-edit-stock-entry`) | **Date**: 2026-12-28 | **Spec**: [spec.md](./spec.md)

## Summary

`db.edit_movement()` changes one row of `movements` and writes the old and new values to a new table
`movement_edits` in the same transaction. `PATCH /api/movements/<id>` (admin) calls it. The entry card on the
product page gets an edit form and a list of edits; edited entries carry an "Edited" badge.

## Technical Context

**Language/Version**: Python 3.14 locally, Vercel's Python online; TypeScript 5

**Primary Dependencies**: Flask, psycopg; React 19, TanStack Query, Tailwind

**Storage**: SQLite locally, Supabase Postgres online; one new table, no change to existing ones

**Testing**: pytest on SQLite and a throwaway Postgres; browser on a copy

**Target Platform**: Windows PC (local server) and Vercel

**Project Type**: web application

**Performance Goals**: saving feels instant (one entry, a handful of queries)

**Constraints**: 30 s per request online; the ledger reads all edits of a product in one query

**Scale/Scope**: one card, one endpoint, one table

## Constitution Check

| Principle | Result |
|---|---|
| I. Existing data untouchable | Pass. New table only. A record changes only when an admin saves the form, and never silently: old values, name and time are kept and shown. |
| II. No stored secrets | Pass. |
| III. Stock always derivable | Pass. Balances stay computed from `movements`; the below-zero rule is the one deleting uses; the entry stays in its branch; required details are checked by the same function. |
| IV. Simple for staff | Pass. Same labels as Stock In and Stock Out; the card says what the stock becomes before saving. Staff see no new button. |
| V. Verified before done | Both databases, a database of the previous version, browser on a copy. Row level security on the new table. |
| VI. Specification first | This folder. |

Checked again after the design: no change.

## Project Structure

### Documentation (this feature)

```text
specs/015-edit-stock-entry/
├── spec.md, plan.md, research.md, data-model.md, quickstart.md, tasks.md
├── checklists/requirements.md
└── contracts/edit-movement.md
```

### Source Code (repository root)

```text
inventory/db.py, inventory/pg.py        # table movement_edits; edit_movement(), edits in ledger()
inventory/app.py                        # PATCH /api/movements/<id>, API_VERSION 19
inventory/auth.py                       # admin only
frontend/src/lib/api.ts                 # editMovement(), types, EXPECTED_API_VERSION 19
frontend/src/components/EntryCard.tsx   # the card (moved out of Product.tsx), form, list of edits
frontend/src/components/products.tsx    # "Edited" badge in ReasonText
frontend/src/pages/Product.tsx
tests/test_edit_entry.py, tests/test_auth.py, tests/test_screens.py
README.md, docs/architecture.md, specs/README.md
```

**Structure Decision**: the existing layout. The card gets its own file because the form makes it large.
