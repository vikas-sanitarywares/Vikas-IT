# Feature Specification: Select All and Delete a Brand's Products

**Created**: 2026-12-26 | **Status**: Implemented

**Input**: "how can I remove all products of the same brand together" and "when I select a product it
shows untick all … there is no select all".

## User Scenarios & Testing

### User Story 1 - Delete a whole brand (Priority: P1)

1. **Given** an admin has chosen a brand in the Inventory filter, **When** they press Delete all of that
   brand, **Then** they see how many products will be deleted and how many are kept, before anything happens.
2. **Given** that window, **When** they type the brand name and confirm, **Then** the brand's products
   without stock entries are deleted, with their linked barcodes.
3. **Given** products of the brand with stock entries or reservations, **Then** they stay, with their history.

### User Story 2 - Select all (Priority: P1)

1. **Given** an admin on Inventory, **When** they click the box at the top of the list, **Then** every
   product matching the search and filters is selected, on all pages; clicking it again clears the selection.
2. There is no separate link to clear the selection.
3. Movement History works the same way for stock entries, and Reservations for finished reservations (spec 013).
4. The app says "select" everywhere, never "tick" or "untick".

## Requirements

- **FR-001**: Only admins see and can use both.
- **FR-002**: Products with stock entries or reservations in any branch MUST never be deleted.
- **FR-003**: Deleting a brand MUST need its name typed; deleting more than 25 selected products or stock entries MUST need the word DELETE.
- **FR-004**: The brand delete covers the whole brand, whatever is in the search box or stock filter.
- **FR-005**: Everything is deleted, or nothing if it fails half way.

## Success Criteria

- **SC-001**: 2,000 products are deleted within the live site's 30 seconds per request.

## Assumptions

- The brand itself stays in the brand list, so its file can be imported again.
