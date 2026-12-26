# Data model

`gst_comparisons`, never updated after it is written:

| Column | Holds |
|---|---|
| `id` | |
| `period` | Month of most bills on the GST website, `YYYY-MM` |
| `official_name`, `own_name` | Names of the two files |
| `amended` | 1 if the B2B A tab was included |
| `counts` | JSON: number of transactions in each list |
| `result` | JSON: the answer of `POST /api/gst/compare` |
| `saved_by` | Name of the user, as text, so it stays when the user is removed |
| `saved_at` | India time |
