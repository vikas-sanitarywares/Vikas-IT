# Implementation Plan: Branches Grouped by Place

**Branch**: `main` | **Date**: 2026-12-26 | **Spec**: [spec.md](./spec.md)

## Summary

A new table `branch_details` holds place and type per branch. It is read together with the
branch list in the same query, so a request makes no extra round trip. The screens group by it.

## Technical Context

**Language/Version**: Python 3 (Flask), TypeScript with React 19. **Dependencies**: none new

**Storage**: `branch_details` (`branch_id` primary key, `place`, `kind` warehouse or store)

**Testing**: pytest on SQLite and a throwaway Postgres; browser check on a copy

**Constraints**: `branches` unchanged; branch names stay the key in stock tables

## Constitution Check

| Principle | Result |
|---|---|
| I. Existing data untouchable | Pass. New table only. Known branches get their details once, where none exist. |
| II. No stored secrets | Pass. |
| III. Stock always derivable | Pass. Stock still belongs to a branch name; place is only a label. |
| IV. Simple for staff | Pass. Same choosers, with headings. |
| V. Verified before done | Both databases, upgrade check, browser. |
| VI. Specification first | This folder. |

## Decisions

- **New table, not columns on `branches`**: the owner's rule for existing tables.
- **The five live names are filled in at start-up** when they have no details yet. An admin's
  later choice is never overwritten.
- **API**: `POST /api/branches` needs `name`, `place`, `kind`; `PATCH` takes any of them;
  `GET /api/branches` and, for admins and view only users, `/api/auth/status`
  (`branch_details`) return them.

## Project Structure

```text
inventory/db.py, pg.py, app.py, auth.py
frontend/src/lib/branch.ts                      grouping
frontend/src/components/AppShell.tsx, ChooseBranch.tsx, AuthGate.tsx, BranchIcon.tsx
frontend/src/pages/SettingsBranches.tsx
tests/test_branches.py
```
