# Vikas ERP Constitution

ERP for Vikas Sanitary Stores, Ernakulam, starting with the barcode stock
register (Kohler). Every specification, plan, task list and implementation in this repository MUST
comply with the principles below.

## Core Principles

### I. Existing Data Is Untouchable

- Existing table structures MUST NOT be changed. Schema changes are additive
  only: new tables, or new columns with safe defaults.
- Databases MUST NOT be reset or recreated. Historical records MUST NOT be
  modified silently.
- Every migration MUST be backward-compatible and run safely on both the local
  SQLite file and Supabase Postgres.
- Unknown products MUST NOT be created automatically. Barcode mappings MUST NOT
  be overwritten without the user's confirmation.
- Development and testing MUST use copies or throwaway databases, never the
  live `data/inventory.db` or the live Supabase project.

**Rationale**: the register is the shop's stock record; a lost or altered
entry is a real-world stock error.

### II. No Stored Secrets (NON-NEGOTIABLE)

- Passwords, database connection strings, API keys and tokens MUST NOT appear
  in source files, commits, specs, plans, tasks, logs or chat.
- Secrets live only in environment variables the user sets themselves: Vercel
  environment variables, or a local `.env` that git ignores.
- User passwords are stored only as one-way hashes.
- Documentation uses placeholders such as `[YOUR-DATABASE-PASSWORD]`. Test
  code may use obviously fake values (e.g. `admin-test-pass`) against
  throwaway databases only.

**Rationale**: the owner's explicit rule; a leaked database URL exposes all
stock and user data.

### III. Stock Is Always Derivable

- Closing stock = opening + stock in − stock out, per product and per branch,
  computed from movements. No stored running totals.
- Each branch keeps its own stock. Staff see and change only their own branch.
  Admins choose a branch before recording stock; from "All branches" they can
  only correct or remove existing records, each in its own branch.
- View only accounts MUST NOT change anything, and MUST NOT see customer names.
- Reserving holds stock but does not move it. Free stock = total − reserved.
- Stock In and Stock Out MUST capture the required details for each reason
  (party, bill or reference number, location or remarks).

**Rationale**: a register that can always be recomputed can always be audited.

### IV. Simple for Shop Staff

- Screens use plain shop language, with no technical terms.
- Scanning is the main input. Pack barcodes (`2P<code>-AA` = 2 units of
  `<code>`) resolve automatically; barcode mappings handle exceptions.
- Every action that loses or changes data asks for confirmation and explains
  what will happen.

**Rationale**: the users are counter and store staff, not IT staff.

### V. Verified Before Done

- Every change keeps the automated test suite green on SQLite. Database
  changes are also run against a throwaway Postgres (`TEST_DATABASE_URL`).
- A change to stored data MUST be checked by opening a database made with the
  previous version. New Postgres tables MUST have row level security on.
- User-facing changes MUST be checked in a browser on a running copy. Code
  that merely runs is not done.
- Commits and pushes happen only when the owner asks.

**Rationale**: the owner relies on the register daily; untested changes reach
the shop counter directly.

### VI. Specification First

- Every new feature MUST have a spec, plan and task list in `specs/NNN-name/`
  before its code is written.
- The spec describes what the shop needs, in shop language, with acceptance
  scenarios that can be tested. Technical choices belong in the plan.
- Open questions that change what gets built MUST be answered by the owner
  before planning. Other gaps get a sensible default, listed as an assumption.
- When behaviour changes, the spec that describes it MUST be updated in the
  same commit.

**Rationale**: the owner describes needs in plain words; the spec is the record
of what was agreed and the reference for whatever is built next.

## Scope and Technology

- **In scope**: products, barcodes, stock in and out, opening stock, ledger,
  history, stock counts, reservations, branches, users and roles, reports, and
  Excel import and export.
- **Out of scope** until the owner asks for it and a spec adds it: billing, CRM, GST,
  accounting, orders and payments.
- **Stack**:
  - Server: Python Flask.
  - Database: SQLite locally, or Postgres on Supabase when `DATABASE_URL` is set.
  - Frontend: React, Vite, TypeScript and Tailwind. The build is committed to
    `inventory/web`.
  - Hosting: Vercel (`api/index.py` and `vercel.json`).
- **Time zone**: dates are India time (Asia/Kolkata), also on UTC servers.
- **Versioning**: `API_VERSION` in `inventory/app.py` and
  `EXPECTED_API_VERSION` in `frontend/src/lib/api.ts` change together.

## Development Workflow

The owner describes the need in a normal message. Whoever builds it runs the
steps; the owner does not have to type any command.

1. `/speckit-specify`: describe the feature in shop terms.
2. `/speckit-clarify`: resolve open questions with the owner before planning.
3. `/speckit-plan`: the plan MUST include a Constitution Check against
   Principles I–VI.
4. `/speckit-tasks`, then `/speckit-analyze` before implementing.
5. `/speckit-implement`: tests, frontend build, and browser verification are
   part of the tasks.
6. `/speckit-converge`: compare the result with the spec, finish what is
   missing, then mark the spec Implemented and update `specs/README.md`.

**Small changes** (a label, a layout fix, a bug that breaks an existing spec)
do not need a new spec. Fix them with a test and update the affected spec if
its described behaviour changes. When unsure, treat the change as a feature.

## Governance

This constitution overrides other practices in this repository. Amendments
require the owner's approval and a version bump:

- MAJOR: a principle is removed or redefined.
- MINOR: a principle or section is added.
- PATCH: wording only.

Every plan and every `/speckit-analyze` run checks compliance with these
principles. Plans that deviate from a principle MUST record the reason and get the
owner's approval first.

**Version**: 1.1.0 | **Ratified**: 2026-12-23 | **Last Amended**: 2026-12-26
