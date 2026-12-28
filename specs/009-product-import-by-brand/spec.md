# Feature Specification: Product Import by Brand

**Feature Branch**: `main` (folder `009-product-import-by-brand`)

**Created**: 2026-12-26

**Status**: Implemented (file formats and removing a brand: see [012](../012-any-price-list/spec.md))

**Input**: Owner: "when a product master is imported ask for the brand, we followed the kohler
brand excel format till now, now if I am uploading the cera, jaquar or artize I should be able
to upload the data in the format I've been given in those csv files."

## User Scenarios & Testing

### User Story 1 - Import a brand's product list in its own format (Priority: P1)

The admin chooses the brand, then the file, and the products are added under that brand.

**Why this priority**: without it Cera, Jaquar and Artize products can't be loaded.

**Independent Test**: import each of the three given files and the Kohler Stock Master.

**Acceptance Scenarios**:

1. **Given** Product import, **Then** the brand is asked first, in a drop-down that also offers
   "Other brand", and nothing can be checked without it.
2. **Given** the given CSV format (Code number, Make, Description and other columns), **Then**
   code, description and brand are read, and the other columns are ignored.
3. **Given** the Kohler Stock Master Excel (Short, Description, Brand), **Then** it works as before.
4. **Given** either format saved as Excel or as CSV, **Then** it is accepted.
5. **Given** "Other brand", **When** the admin types a name and presses Save brand, **Then** it is
   chosen, and stays in the drop-down from then on. A brand already there is not added twice.
6. **Given** a file of another brand, **Then** it is refused with a message naming that brand.

7. **Given** an admin on the Inventory page, **When** they press Import products, **Then** the same
   import opens in a window, and the list shows the new products once they are saved. Staff and
   view-only users do not see the button.

### User Story 2 - See what will happen before saving (Priority: P1)

**Why this priority**: a wrong file could rename many products.

**Independent Test**: check a file; the product list is unchanged until Import is pressed.

**Acceptance Scenarios**:

1. **Given** a chosen file, **Then** the screen shows how many products are new, which names will
   change (old and new), how many are unchanged, and which rows are left out and why.
2. **Given** the check, **When** the admin presses Import, **Then** the same result is saved in full
   or not at all.

### User Story 3 - The same brand list everywhere (Priority: P2)

**Why this priority**: a brand typed in different ways splits its products in the filter.

**Independent Test**: save a brand in Product import, then use it on the other pages.

**Acceptance Scenarios**:

1. **Given** Add product or Edit product (from any page), **Then** the brand is chosen from the
   same drop-down, and a new product has no brand chosen for it.
2. **Given** a saved brand, **Then** it is in the Inventory brand filter, also before it has products.
3. **Given** a member of staff, **Then** they choose from the list; only an admin adds to it.
4. **Given** a product search box, **Then** each result shows its brand.

### Edge Cases

- The same code twice in a file: the first row is used and the others are listed. A space before
  or after a code does not make it different.
- A code that already belongs to another brand, or is a barcode linked to another product: left
  out and listed; the existing product is not changed.
- A row without a code: left out and listed.
- A code that Excel turned into a number such as 1.23E+10: left out and listed.
- A blank description never removes a name already in the app.

## Requirements

- **FR-001**: The import MUST never change stock, or a product of another brand.
- **FR-002**: Nothing MUST be saved by checking a file.
- **FR-003**: Extra spaces and line breaks in codes and descriptions MUST be tidied.
- **FR-004**: The brand MUST be saved with one spelling (CERA and Cera are the same brand).
- **FR-005**: Inventory MUST list every product when all four brands are loaded (about 6,500).
- **FR-006**: Only an admin MAY import.

## Success Criteria

- **SC-001**: Each given file imports with every different code in it, under the right brand.
- **SC-002**: Kohler products and all stock are the same before and after importing the others.

## Assumptions

- Kohler, Cera, Jaquar and Artize are offered until removed (spec 012); other brands can be added to the list.
- MRP, picture, rate and quantity in the files are not kept: the app has no place for them, and
  the owner has not asked for them. Products start with no stock.
