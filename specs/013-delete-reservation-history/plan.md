# Implementation Plan: Delete Reservation History

**Branch**: `main` (folder `013-delete-reservation-history`) | **Date**: 2026-12-28 | **Spec**: [spec.md](./spec.md)

## Summary

`reservations.delete()` removes finished reservations in batches with their log and collection links, in one
transaction. `POST /api/reservations/delete` (admin) calls it. The Reservations page gets the select all box,
the red bar and the shared `ConfirmDialog` that Inventory and Movement History use.

## Technical Context

**Language/Version**: Python 3.14 locally, Vercel's Python online; TypeScript 5

**Primary Dependencies**: Flask, psycopg; React 19, TanStack Query, Tailwind

**Storage**: SQLite locally, Supabase Postgres online; no schema change

**Testing**: pytest on SQLite and a throwaway Postgres; browser on a copy

**Target Platform**: Windows PC (local server) and Vercel

**Project Type**: web application

**Performance Goals**: 2,000 reservations in one request (SC-003)

**Constraints**: 30 s per request online, so no query per reservation

**Scale/Scope**: one page, one endpoint

## Constitution Check

| Principle | Result |
|---|---|
| I. Existing data untouchable | Pass. No table change. Records go only when an admin selects and confirms. |
| II. No stored secrets | Pass. |
| III. Stock always derivable | Pass. `movements` is not touched; finished reservations hold nothing, so free stock is the same. Branch rule kept. |
| IV. Simple for staff | Pass. Same box, bar and window as the other pages; staff see no change. |
| V. Verified before done | Both databases, browser on a copy. |
| VI. Specification first | This folder. Specs 003 and 011 updated where behaviour changes. |

Checked again after the design: no change.

## Project Structure

### Documentation (this feature)

```text
specs/013-delete-reservation-history/
├── spec.md, plan.md, research.md, data-model.md, quickstart.md, tasks.md
├── checklists/requirements.md
└── contracts/delete-reservations.md
```

### Source Code (repository root)

```text
inventory/reservations.py            # delete()
inventory/app.py                     # POST /api/reservations/delete, API_VERSION 16
inventory/auth.py                    # admin only
frontend/src/lib/api.ts              # deleteReservations(), EXPECTED_API_VERSION 16
frontend/src/pages/Reservations.tsx  # boxes, bar, confirmation
tests/test_reservations.py, tests/test_auth.py
README.md, docs/architecture.md, specs/README.md, specs/003, specs/011
```

**Structure Decision**: the existing layout; no new source file.
