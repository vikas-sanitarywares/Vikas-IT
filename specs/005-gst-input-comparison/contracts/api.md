# POST /api/gst/compare

Admin and accounts only. Multipart form: `official` and `own` (.xlsx), `amended=1` to include
the amended tabs, and `excel=1` for the workbook instead of JSON. With `excel=1`, `group` limits the workbook to one group and `q`
to the transactions containing every word of the search.

```json
{
  "period": "2026-11",
  "official": {"count": 0, "tabs": [{"name": "B2B", "count": 0, "used": true, "kind": "invoices"}]},
  "own": {"count": 0, "sheets": ["Sheet"]},
  "groups": {
    "differ": [{
      "kind": "invoice", "reverse": false, "reason": "",
      "official": {"gstin": "", "name": "", "number": "", "date": "2026-11-01",
                   "taxable": 0, "igst": 0, "cgst": 0, "sgst": 0},
      "own": {"...": "same fields", "vouchers": [""], "branches": [""]},
      "diff": {"taxable": 0, "igst": 0, "cgst": 0, "sgst": 0}
    }],
    "missing": [], "reverse": [], "check": [], "extra": [], "matched": []
  },
  "skipped": [{"file": "official", "sheet": "B2B", "row": 9, "why": ""}]
}
```

`official` or `own` is null when that side has none; `diff` is then null.

**Errors (400)**: a file missing, not .xlsx, without the needed columns, or the two swapped.
**403** for staff and view only users.

`kind` of a tab: `invoices`, `notes` or `amended`.

An accounts user may use only this, `/api/gst/history` (see 006), `/api/config` (without the product count), and the
sign-out, password and own-session requests.
