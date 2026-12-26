# Checking it

1. `python -m pytest -q tests/test_gst.py`, also with `TEST_DATABASE_URL`.
2. Start a copy of the register. As admin, add a user with the role Accounts.
3. Sign in as that user: only "GST comparison" is in the menu; `#/inventory` leads back to it.
4. Choose the official file and the shop's listing and press Compare. The groups add up to
   the two totals shown.
5. Press Excel: the summary sheet has the same counts.
6. Choose the files in the wrong boxes: the message says they look swapped.
