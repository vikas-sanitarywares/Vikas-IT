# Quickstart: Automatic Refresh After an Update

1. `python -m pytest -q tests/test_screens.py`, then the whole suite.
2. Run the app on a copy of the database and sign in. Keep the page open.
3. Publish a "new version": build the screens again with a visible change.
4. Untouched for 30 seconds: the page refreshes by itself, same page, signed in, with the pop-up.
5. Repeat with scanned items, typed text, an open window and selected rows: the page stays and the bar shows.
6. Clear the work: it refreshes. Open another page with nothing unfinished: it refreshes at once.
