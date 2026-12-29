# Contract: `PATCH /api/movements/<id>` (admin)

Body: any of `date`, `qty`, `reason`, `party`, `voucher_no`, `remarks`. What is left out stays.

| Answer | When |
|---|---|
| 200 `{"changed": ["qty", ...]}` | saved |
| 400 `{"error"}` | a detail is missing or not valid, nothing changed, or this kind of entry can't be changed that way |
| 403 | not an admin, or the entry belongs to another branch than the one being viewed |
| 409 `{"error"}` | stock would go below zero, or the entry no longer exists |

`GET /api/ledger`, `GET /api/movements` and the Overview: each row has `edited` (yes / no) and, if edited, `edits`: newest first,
`{"at", "by", "changes": {"qty": [3, 5]}}`. The Movement
History Excel has them in its last column, "Changes".
