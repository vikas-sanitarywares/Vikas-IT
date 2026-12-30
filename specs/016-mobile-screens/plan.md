# Implementation Plan: Phone and Tablet Screens

**Branch**: `main` (folder `016-mobile-screens`) | **Date**: 2026-12-30 | **Spec**: [spec.md](./spec.md)

## Summary

The shared parts (frame, page header, table, window, button, field) learn to be small, so every page follows. Pages
then only name their columns and adjust what is special to them. Screens only: no server or database change.

## Technical Context

**Language/Version**: TypeScript 5

**Primary Dependencies**: React 19, Tailwind 4, Radix (its Dialog is the menu drawer); nothing new

**Storage**: none

**Testing**: pytest rules on the source (`tests/test_screens.py`); browser on a copy at six sizes

**Target Platform**: Chrome and Safari on phones and tablets; computers unchanged

**Project Type**: web application

**Constraints**: paper is about as wide as a phone breakpoint, so row cards apply to `screen` only

**Scale/Scope**: 15 pages, about 20 lists

## Constitution Check

| Principle | Result |
|---|---|
| I. Existing data untouchable | Pass. No data is involved. |
| II. No stored secrets | Pass. |
| III. Stock always derivable | Pass. Confirm at the bottom calls the same function as before. |
| IV. Simple for staff | Pass. Same words and order; scanning stays first. |
| V. Verified before done | Browser at six sizes and on a computer, on a copy. |
| VI. Specification first | This folder. |

Checked again after the design: no change.

## Decisions

| Decision | Why | Instead of |
|---|---|---|
| Row cards by CSS on the same table (`<Table stack>`, `<TD label="Qty">`) | one source for computer, phone and print | a second list component per page |
| Header row stays on phones only for cells marked `data-keep` (sort, select all) | nothing is lost | a separate sort menu |
| Drawer below 1024, cards below 768 | an upright tablet has room for a table but not also for the menu | one breakpoint for both |
| No automatic focus when the main pointer is a finger (`lib/touch.ts`) | it opens the keyboard over the page | never focusing, which breaks scanning on the PC |
| Fixed confirm bar on Stock In / Out below 1024 | a long list hides the summary | a shorter summary |

## Project Structure

```text
frontend/src/index.css                    # phone rules: row cards, text size, window height
frontend/src/lib/touch.ts                 # is the main pointer a finger?
frontend/src/components/AppShell.tsx      # drawer, page header, banners
frontend/src/components/ui/*.tsx          # table, windows, buttons, fields
frontend/src/components/*.tsx, frontend/src/pages/*.tsx
tests/test_screens.py
README.md, docs/architecture.md, specs/README.md
```

**Structure Decision**: the existing layout. No data model, contract or research file: there is no data, no
interface and no open question; the decisions are above.
