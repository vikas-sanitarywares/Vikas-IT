# Research: Delete Reservation History

- **Decision**: delete the rows. **Rationale**: the owner asked to delete, as with stock entries and products.
  **Alternative**: a hidden flag needs a new column and keeps customer names nobody can see.
- **Decision**: the server works out again which are finished, and keeps open ones. **Rationale**: a deleted stock
  out can reopen a reservation while the page is open. **Alternative**: refusing the whole delete for one row.
- **Decision**: `reservation_moves` and `reservation_log` rows go first. **Rationale**: both refer to the reservation.
- **Numbers**: a reservation's number is the id of its first line. SQLite may reuse the highest id after a delete.
  A line left under number N has an id above N, so N can't be given out while any line still uses it.
