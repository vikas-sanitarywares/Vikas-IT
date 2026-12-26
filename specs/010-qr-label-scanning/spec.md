# Feature Specification: QR Label Scanning

**Created**: 2026-12-26 | **Status**: Implemented

**Input**: "when I scan Jaquar products it doesn't have a barcode, it has a QR code … I need only the
Code from the whole details … match it with the data, either as suggestions of matching products."

A Jaquar QR label holds: `Item Id: 397986821,Code: SHA-BCH-566S,Desc: …,Name: JCPL-UN-1,Vendor Code: ,Month: Oct,Year: 2026,Qty: 1`.
The shop's scanner loses letters while typing such a long text, in different places each time, and
one press can type it many times. The scanner stays as it is.

## User Scenarios & Testing

### User Story 1 - Scan a QR label like a barcode (Priority: P1)

1. **Given** the product is in the list, **When** its QR is scanned and the Code arrives whole,
   **Then** the product is added at once, exactly as with a barcode.
2. **Given** letters are missing from the Code, **When** it is scanned, **Then** nothing is added; the
   products that fit what was read are listed, best match first, and staff choose one or scan again.
3. **Given** one press types the label ten times, **Then** the product is counted once.
4. **Given** the Code was read but no product fits it, **Then** the usual "Barcode not recognised"
   window opens with the Code only, not the whole text.

### User Story 2 - Same in every scan box (Priority: P2)

1. Stock In, Stock Out, reservations, Stock count, Overview, Settings and Inventory all accept a QR label.
2. Searches (Movement History, Reservations, Stock count history, the scanned list, choosing a
   reservation, linked barcodes) put the product's code in the box; a damaged read shows the closest match and says so.
3. Boxes whose code is saved (Add product, Extra barcodes, Link a barcode) take the code only when it was
   read whole; otherwise they stay empty and ask for another scan.

### Edge Cases

- Vendor Code, Item Id, Name, Year are never taken for the product code.
- Lost Shift key (`code; sha-bch-566s`) reads the same as `Code: SHA-BCH-566S`.
- Text around the Code is damaged and the Code could be a shortened form of another product's code:
  choose from the list, do not add by itself.
- Two reads joined without Enter, or no Enter at the end: still read.
- Too little was read: "scan it again".
- Other label layouts: a part of the text that is exactly a product code is suggested.

## Requirements

- **FR-001**: The system MUST take the product code out of a QR label and look it up as a barcode.
- **FR-002**: The system MUST NOT add a product by itself unless its code was read whole.
- **FR-003**: A damaged read MUST list matching products; reads that follow at once are used together.
- **FR-004**: The same label repeated within 0.8 seconds MUST count once.
- **FR-006**: Search boxes MUST keep every letter typed at scanner speed.
- **FR-005**: Ordinary barcodes, box barcodes and typing a name MUST work as before.

## Success Criteria

- **SC-001**: The owner's complete label finds SHA-BCH-566S.
- **SC-002**: Each of the owner's damaged samples that still holds most of the code lists SHA-BCH-566S
  first (or tied with its closest twin), and none adds a wrong product.

## Assumptions

- One scan is one unit; the label's Qty is not used, because a damaged number would enter wrong stock.
- No Cera QR sample was given, so only the general rule for other layouts applies to it.
