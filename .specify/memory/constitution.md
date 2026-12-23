# Vikas Stock Register Constitution

Barcode stock register for Vikas Sanitary Stores, Ernakulam (Kohler). Every
specification, plan, task list and implementation in this repository MUST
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
  Admins choose a branch before any change; "All branches" is view-only.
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
- User-facing changes MUST be checked in a browser on a running copy. Code
  that merely runs is not done.
- Commits and pushes happen only when the owner asks.

**Rationale**: the owner relies on the register daily; untested changes reach
the shop counter directly.

## Scope and Technology

- **In scope**: products, barcodes, stock in and out, opening stock, ledger,
  history, branches, users and roles, and Excel import and export.
- **Out of scope** unless a spec explicitly adds it: billing, CRM, GST,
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

1. `/speckit-specify`: describe the feature in shop terms.
2. `/speckit-clarify`: resolve open questions with the owner before planning.
3. `/speckit-plan`: the plan MUST include a Constitution Check against
   Principles I–V.
4. `/speckit-tasks`, then `/speckit-analyze` before implementing.
5. `/speckit-implement`: tests, frontend build, and browser verification are
   part of the tasks.

## Governance

This constitution overrides other practices in this repository. Amendments
require the owner's approval and a version bump:

- MAJOR: a principle is removed or redefined.
- MINOR: a principle or section is added.
- PATCH: wording only.

Plans that deviate from a principle MUST record the reason and get the
owner's approval first.

**Version**: 1.0.0 | **Ratified**: 2026-12-23 | **Last Amended**: 2026-12-23
