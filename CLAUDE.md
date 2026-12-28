# Vikas ERP

Stock register / ERP for Vikas Sanitary Stores. Flask API in `inventory/`, React
screens in `frontend/` (built into `inventory/web`), SQLite locally and Supabase
Postgres online. Pushing to `main` deploys to the live site.

## Read first

- `.specify/memory/constitution.md`: binding rules (data safety, no secrets,
  testing, scope). They override convenience.
- `docs/architecture.md`: tables, modules, roles, deployment. Base every plan on it
  and update it when one of those changes.
- `specs/README.md`: index of what exists and where each part is specified.

## Building features: Spec Kit, always

The owner only describes what they want. Run the Spec Kit skills yourself, in
this order; never ask the owner to type a command:

1. `speckit-specify`: create `specs/NNN-short-name/spec.md`.
2. `speckit-clarify`: only when an answer changes what gets built. Ask in plain
   shop language, with a recommended choice. Skip it if nothing is open.
3. `speckit-plan`: includes the Constitution Check.
4. `speckit-tasks`, then `speckit-analyze`. Fix what it finds in the documents.
5. `speckit-implement`: tick tasks off as they are really done.
6. `speckit-converge`: compare with the spec, finish gaps, set the spec's Status
   to Implemented, update `specs/README.md`.

Do not stop between steps for approval unless a question is open or the plan
breaks a constitution rule. Tell the owner the result in plain language and link
the spec.

Small changes (label, layout, bug fix): no new spec. Add a test, and update the
affected spec if its behaviour changes.

Several features in one message: one spec each, in dependency order.

## Documentation: part of every change

A feature, fix or other change is not done until its documents match it. Before
reporting it finished, update what applies, in the same commit:

- `README.md`: anything a user sees or does differently, and settings.
- `docs/architecture.md`: files, screens, tables, roles, deployment, tests, limits.
- The feature's spec, any older spec whose behaviour changed, and `specs/README.md`.

`tests/test_docs.py` checks files, tables, screens, specs and links. It can't check
wording, so also read the parts about what changed. Tell the owner which documents
were updated.

## Working rules

- Work on `main`. Commit and push only when the owner asks.
- Never open the live `data/inventory.db` or Supabase for testing. Use a copy and
  a throwaway Postgres.
- Never write passwords, connection strings, keys or tokens anywhere.
- Do not commit `.env`, `data/`, `.vercel` or `.claude/launch.json`.

## Commands

- Tests: `python -m pytest -q` (Postgres: set `TEST_DATABASE_URL` to an empty
  throwaway database; tests drop its tables).
- Screens: in `frontend/`, `npx tsc -b` then `npx vite build`.
- When the API changes, raise `API_VERSION` (`inventory/app.py`) and
  `EXPECTED_API_VERSION` (`frontend/src/lib/api.ts`) together.
- New table: add it to the schema in both `inventory/db.py` and
  `inventory/pg.py`, plus `ID_TABLES` and the row level security list in `pg.py`.
