# POST /api/reservations/delete

Admin only (others: 403). Works within the branch in `X-Branch`; without one, in all branches.

Request: `{"ids": [12, 15]}`

- 200: `{"deleted": 1, "kept": 1}`. `kept` counts reservations that are still open.
- 400: no ids. Ids that don't exist, or belong to another branch, are ignored and not counted.
