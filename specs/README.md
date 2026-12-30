# Specifications

What the ERP does and where each part is described. New features take the next
number. The rules every spec follows are in
[the constitution](../.specify/memory/constitution.md); how the system is built is in
[the technical overview](../docs/architecture.md).

| No | Feature | Status |
|---|---|---|
| [001](001-baseline-stock-register/spec.md) | Baseline stock register: scanning, ledger, history, branches, imports | Implemented |
| [002](002-stock-count/spec.md) | Stock count: racks, numbering, drafts, history | Implemented |
| [003](003-stock-reservations/spec.md) | Stock reservations, report, and reservations in Movement History | Implemented |
| [004](004-accounts-and-branches/spec.md) | View only login, user removal, stock per branch, admin clean-up | Implemented |
| [005](005-gst-input-comparison/spec.md) | GST input comparison and the Accounts login | Implemented |
| [006](006-gst-comparison-history/spec.md) | Saved history of GST comparisons | Implemented |
| [007](007-branch-places/spec.md) | Branches grouped by place, each a warehouse or a store | Implemented |
| [008](008-overview-reservations-gst/spec.md) | Overview: reserved stock, reservations ending soon, GST comparison | Implemented |
| [009](009-product-import-by-brand/spec.md) | Product import by brand, from the Kohler Excel or the Cera / Jaquar / Artize list | Implemented |
| [010](010-qr-label-scanning/spec.md) | QR label scanning: the product code out of a long label text | Implemented |
| [011](011-delete-brand-products/spec.md) | Select all on Inventory, and delete all products of a brand | Implemented |
| [012](012-any-price-list/spec.md) | Import any company price list (.xlsx, .xlsb, .csv), and remove a brand | Implemented |
| [013](013-delete-reservation-history/spec.md) | Delete finished reservations (admin) | Implemented |
| [014](014-auto-refresh/spec.md) | Automatic refresh when a new version is published | Implemented |
| [015](015-edit-stock-entry/spec.md) | Correct a stock entry (admin), with a record of every change | Implemented |
| [016](016-mobile-screens/spec.md) | Phone and tablet screens: menu, lists as cards, stock entry by touch | Implemented |

001 to 004 were written after the code ("as built"), so they have no plan or task
list. From 005 on, each folder also holds `plan.md` and `tasks.md`, written before
the code.

**Status**: Draft → Planned → In progress → Implemented.
