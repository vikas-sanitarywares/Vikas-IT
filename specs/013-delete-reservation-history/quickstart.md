# Quickstart: Delete Reservation History

1. `python -m pytest -q tests/test_reservations.py tests/test_auth.py`, also with `TEST_DATABASE_URL`.
2. Run the app on a copy of the database. Make an open, a collected and a cancelled reservation.
3. As admin open Reservations, All: the open one is greyed out. Click the top box, Delete, confirm.
4. The open one is left. Movement History keeps the stock out; Inventory shows the same stock.
5. As staff: no boxes.
