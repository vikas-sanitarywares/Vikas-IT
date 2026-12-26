# Data model

## Stored

`accounts_only`: `user_id` (primary key, refers to `users`, removed with the user).

## In memory only (saved results: see 006)

**Transaction**: `gstin`, `number`, `date`, `name`, `kind` (invoice, credit note, debit note,
amended), `reverse` (official only), `taxable`, `igst`, `cgst`, `sgst`, and for the shop
`vouchers` and `branches`. Rows with the same identity and the same sign are one transaction.

**Groups**: every transaction is in exactly one.

| Group | Official | Shop | When |
|---|---|---|---|
| `matched` | ✓ | ✓ | Same identity, all amounts within ₹3 |
| `differ` | ✓ | ✓ | Same identity, an amount is off by more than ₹3 |
| `check` | ✓ | ✓ | Not the same identity, but probably the same bill |
| `missing` | ✓ | – | Not in the shop's listing |
| `reverse` | ✓ | – | The same, but a reverse charge bill |
| `extra` | – | ✓ | Not on the GST website |

**Skipped rows**: sheet, row number and reason, for rows that cannot be identified.
