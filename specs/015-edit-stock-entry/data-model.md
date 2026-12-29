# Data Model: Edit a Stock Entry

## New table `movement_edits`

| Column | Meaning |
|---|---|
| `id` | key |
| `movement_id` | the entry; deleted with it |
| `edited_at` | India time |
| `edited_by` | name of the admin |
| `changes` | JSON: detail → [old, new] for each of `date`, `qty`, `reason`, `party`, `voucher_no`, `remarks` that changed |

Index on `movement_id`. Row level security on Postgres.

## Rules for the change in `movements`

- Written columns: `date`, `qty`, `voucher_no`, `party`, `note`. Never `product_id`, `branch`, `type`, `created_at`.
- `note` is rebuilt from reason and remarks only if one of them changed.
- Opening stock: only `date`, `qty`, remarks. Handed over: not `qty`, not reason. Stock count: nothing.
- `qty` ≥ 1; a changed `date` is a valid day, not in the future.
- `lowest_running(product, branch)` after the change must not be lower than before.
