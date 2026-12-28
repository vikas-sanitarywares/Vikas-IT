# Implementation Plan: Automatic Refresh After an Update

**Branch**: `main` (folder `014-auto-refresh`) | **Date**: 2026-12-28 | **Spec**: [spec.md](./spec.md)

## Summary

`lib/update.ts` reads the site's start page (`/`) every minute, on return to the tab and when another page is
opened, and compares its built file names with the ones this page was loaded with. When they differ and nothing
is unfinished, it reloads. No server, API or database change.

## Technical Context

**Language/Version**: TypeScript 5

**Primary Dependencies**: React 19, React Router, zustand, sonner (all already used)

**Storage**: the tab's session storage, for the last refresh only

**Testing**: pytest checks on the screen source and the served page; browser on a copy with a second build

**Target Platform**: Chrome or Edge, on the live site and the shop PC

**Project Type**: web application

**Performance Goals**: one request of under 1 KB a minute per visible tab, answered by Vercel's file cache

**Constraints**: never lose unfinished work; never refresh in a loop

**Scale/Scope**: one new file, a bar in the page frame, marks where work is held in memory

## Constitution Check

| Principle | Result |
|---|---|
| I. Existing data untouchable | Pass. No data is read or changed. |
| II. No stored secrets | Pass. |
| III. Stock always derivable | Pass. Not touched. A running save holds the refresh back, so none is cut off. |
| IV. Simple for staff | Pass. Nothing to learn; one plain bar and one pop-up. |
| V. Verified before done | Source tests, all suites, browser on a copy. |
| VI. Specification first | This folder. |

Checked again after the design: no change.

## Design

See [research.md](./research.md) for the choices. There are no entities and no new interface, so there is no
data model or contract.

**Unfinished work** (`unfinished()` in `lib/update.ts`) is any of:

- an element marked `data-keep`: a chosen file, an import result, scanned lines, a count, a GST result
- an open window, menu or list
- selected rows in a table
- a field the user typed in that still has text, unless the text is in the page address
- a request that changes something, or a GST file request, still running
- an Excel download started in the last 30 seconds

## Project Structure

```text
frontend/src/lib/update.ts               # new: check, unfinished(), refresh
frontend/src/main.tsx                    # start it; tell it when a page opens
frontend/src/lib/api.ts                  # count running requests
frontend/src/components/AppShell.tsx     # the bar; server notice only for an older server
frontend/src/components/FilePick.tsx, ProductImport.tsx
frontend/src/pages/Settings.tsx, StockMovement.tsx, StockCount.tsx   # data-keep
tests/test_screens.py
README.md, docs/architecture.md, specs/README.md
```

**Structure Decision**: the existing layout; browser helpers live in `lib/`.
