# Data Model: Delete Reservation History

No table or column is added.

| Table | On delete |
|---|---|
| `reservations` | The selected finished lines are removed |
| `reservation_log` | Their reserved and released lines are removed (Movement History reads these) |
| `reservation_moves` | Their links to stock outs are removed |
| `movements` | Never touched |

Finished: `status = 'cancelled'`, or collected quantity (sum of `reservation_moves.qty`) is at least `qty`.
