# Research: Edit a Stock Entry

- **Keeping the old values. Decision**: a table `movement_edits`, one row per save, with the changes as JSON
  (`{"qty": [3, 5]}`). **Rationale**: additive, readable per entry, movements stay the only source of stock.
  **Alternatives**: a reversing entry plus a new one (fills the ledger with lines that never happened); a note in
  the remarks (mixes with what the user typed, and can be edited away).
- **Below zero. Decision**: compare `lowest_running` before and after, as deleting does. **Rationale**: entries
  sold before stock-in may already be below zero; an edit must only not make it worse.
- **Removing edits with their entry. Decision**: foreign key with `ON DELETE CASCADE`. **Rationale**: entries are
  deleted in several places, and SQLite can give a deleted id to a new entry, which must not inherit old edits.
  Foreign keys are on for every SQLite connection.
- **Stock counts. Decision**: not editable. **Rationale**: the entry is the difference found by a count, and the
  count history refers to it.
- **Reserved stock handed over. Decision**: quantity and reason locked. **Rationale**: `reservation_moves` holds
  how many of the reservation were collected.
- **"Sold before stock-in". Decision**: the mark at the start of the note is put back when the note is rewritten.
