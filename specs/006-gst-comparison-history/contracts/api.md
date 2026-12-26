# /api/gst/history

Admin and accounts only, except DELETE (admin only).

| Request | Does |
|---|---|
| `POST /api/gst/history` | Same form as `/api/gst/compare`. Compares, saves, answers 201 with the entry |
| `GET /api/gst/history` | `[{id, period, official_name, own_name, amended, counts, saved_by, saved_at}]`, newest first |
| `GET /api/gst/history/<id>` | One entry with `result` |
| `GET /api/gst/history/<id>/excel?group=&q=` | The workbook, limited like `/api/gst/compare` |
| `DELETE /api/gst/history/<id>` | Removes it |

**404** when it was removed. **403** for staff and view only users.
