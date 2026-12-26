# Implementation Plan: GST Comparison History

**Branch**: `main` | **Date**: 2026-12-26 | **Spec**: [spec.md](./spec.md)

## Summary

One new table holds each saved result as JSON. Saving sends the two files again and the
server works the result out itself. The result screen becomes a shared component for a new
and a saved comparison.

## Technical Context

**Language/Version**: Python 3 (Flask), TypeScript with React 19

**Primary Dependencies**: none new

**Storage**: new table `gst_comparisons` (SQLite and Postgres)

**Testing**: pytest on SQLite and a throwaway Postgres; browser check on a copy

**Target Platform**: Vercel function (30 s, 4.5 MB request and response) and the shop PC

**Project Type**: web application

**Performance Goals**: a month (about 375 KB of JSON) opens in under 5 s

**Constraints**: existing tables unchanged

**Scale/Scope**: a few comparisons a month; two pages

## Constitution Check

| Principle | Result |
|---|---|
| I. Existing data untouchable | Pass. One new table, nothing altered. |
| II. No stored secrets | Pass. Tax data is stored only in the shop's database, never in the repository. |
| III. Stock always derivable | Pass. No movements read or written. |
| IV. Simple for staff | Pass. One Save button, one history list; removing asks first. |
| V. Verified before done | Both databases, upgrade check, browser check with the owner's files. |
| VI. Specification first | This folder; spec 005 updated for its changed parts. |

## Decisions

- **JSON in one row, not a row per bill**: a saved result is only ever read whole and never
  changes. Rejected: a transactions table, about 800 rows a month with nothing to query.
- **Save button, not automatic**: trial runs with wrong files would fill the history.
- **Files sent again on save**: a result sent by the browser could have been altered.

## Project Structure

```text
inventory/db.py, pg.py                    table gst_comparisons, row level security
inventory/gst.py                          month, tabs, save / list / load / remove
inventory/app.py, auth.py                 /api/gst/history; API_VERSION 11
frontend/src/components/GstResult.tsx     new: result lists, download, print
frontend/src/pages/GstCompare.tsx         files, B2B A choice, save
frontend/src/pages/GstHistory.tsx         new: list and one saved comparison
frontend/src/components/AppShell.tsx, main.tsx, lib/api.ts
tests/test_gst.py
```
