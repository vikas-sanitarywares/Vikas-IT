# Research

Taken from the owner's November 2026 files (read on a copy; none of it is stored here).

## Finding the columns

- **Decision**: find columns by header name on every tab, not by position or tab name.
- **Rationale**: the official file has two header rows, and separate tabs for invoices,
  amended invoices ("Original Details" before "Revised Details") and credit/debit notes.
  Tab names differ between downloads.
- **Rejected**: fixed columns; they break when the portal adds one.

## Identifying a transaction

- **Decision**: GSTIN + number + date after removing spaces and ignoring letter case. Then
  a second pass proposes pairs among what is left ("Check details").
- **Rationale**: the shop's export pads GSTINs and bill numbers with spaces. Strict
  matching pairs most bills; the leftovers include real typing differences.
- **Rejected**: counting loose matches as matched. The owner defined the date as part of
  the identity, so a person must confirm.

## Credit notes and returns

- **Decision**: official credit notes become negative, and positive and negative shop rows
  are never added together.
- **Rationale**: some purchase returns carry the original bill's number and date. Adding
  them up reported correct bills as different.

## Accepted difference

- **Decision**: each amount may differ by up to ₹3.00, after rounding to paise.
- **Rationale**: covers the owner's rules 5 and 6 together: two amounts with the same whole
  rupees are always less than ₹1 apart.

## The role

- **Decision**: a `staff` row plus a row in `accounts_only`, like `view_only`.
- **Rationale**: the `users` table only allows admin and staff, and must not be changed. An
  older server would treat the account as staff with no branch, which is refused.

## Keeping results

- **Decision**: none are kept by comparing. Excel sends the two files again. (Changed by 006:
  a result can be saved to the history.)
- **Rationale**: least exposure of tax data; the same files always give the same result.
