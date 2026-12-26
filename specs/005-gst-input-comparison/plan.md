# Implementation Plan: GST Input Comparison and Accounts Login

**Branch**: `main` | **Date**: 2026-12-26 | **Spec**: [spec.md](./spec.md)

## Summary

A new role, Accounts, whose only screen is a comparison of two Excel files. The server
reads both files in memory, pairs the transactions, sorts them into groups and returns
them. Nothing is stored. The Excel download sends the same files again and gets a workbook.

## Technical Context

**Language/Version**: Python 3 (Flask), TypeScript with React 19

**Primary Dependencies**: openpyxl (already used for imports). No new packages.

**Storage**: one new table, `accounts_only`, for the role. No uploaded data is stored.

**Testing**: pytest on SQLite and a throwaway Postgres; browser check on a copy

**Target Platform**: Vercel function (30 s, 4.5 MB upload) and the shop PC

**Project Type**: web application

**Performance Goals**: about 1,400 transactions in under 15 s

**Constraints**: existing tables unchanged; view of stock impossible for this role

**Scale/Scope**: one endpoint, one screen, one role

## Constitution Check

| Principle | Result |
|---|---|
| I. Existing data untouchable | Pass. One new table; `users` is not altered. Uploads never touch stock. |
| II. No stored secrets | Pass. No real GST data in the repository; tests use invented suppliers. |
| III. Stock always derivable | Pass. No movements read or written. |
| IV. Simple for staff | Pass. Two boxes, one button, groups named in plain words. |
| V. Verified before done | Tests on both databases, upgrade check, browser check, owner's real files. |
| VI. Specification first | This folder. GST comparison is added to scope by the spec, as the owner asked. |

Checked again after design: no change.

## Project Structure

```text
inventory/gst.py                 new: read, pair, group, Excel
inventory/app.py                 POST /api/gst/compare; API_VERSION 10
inventory/auth.py, pg.py         accounts role and its table
frontend/src/pages/GstCompare.tsx          new screen
frontend/src/components/FilePick.tsx       moved out of Settings.tsx to share it
frontend/src/components/AppShell.tsx, AuthGate.tsx, pages/SettingsUsers.tsx, main.tsx, lib/api.ts
tests/test_gst.py                new
```

**Structure Decision**: the comparison is its own module with no database access, so it can
be tested with small workbooks alone.
