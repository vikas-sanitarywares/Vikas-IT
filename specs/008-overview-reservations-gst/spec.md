# Feature Specification: Reservations and GST on the Overview

**Feature Branch**: `main` (folder `008-overview-reservations-gst`)

**Created**: 2026-12-26

**Status**: Implemented

**Input**: Owner: "add gst comparison option to the overview/dashboard ... show the number of
reserved stocks as the cards ... also add a side card to show the small list of reserved
products which are near to the reservation end date (with a small indicator)". Builds on
[003](../003-stock-reservations/spec.md) and [006](../006-gst-comparison-history/spec.md).

## User Scenarios & Testing

### User Story 1 - Reserved stock at a glance (Priority: P1)

**Why this priority**: reserved stock can't be sold, so it belongs beside the stock figures.

**Independent Test**: reserve 3 of one product and 2 of another; the card shows 5.

**Acceptance Scenarios**:

1. **Given** open reservations, **Then** a "Reserved" card shows the units still held and how
   many products they are, for the branch shown or for all branches.
2. **Given** some are collected or released, **Then** they no longer count.
3. **Given** the card is pressed, **Then** the reservations page opens.

### User Story 2 - Reservations ending soon (Priority: P1)

**Why this priority**: staff can call the customer before the date passes.

**Independent Test**: reservations ending today, in 2 days and in 10 days, in that order.

**Acceptance Scenarios**:

1. **Given** reservations that have not ended, **Then** a side card lists the next ones to end,
   soonest first, with product, customer, quantity and the time left in words.
2. **Then** each has a coloured dot: red ends today, amber 1 or 2 days left, green 3 days or more.
3. **Given** the date has passed, **Then** it is in the existing question at the top of the page
   ("Does the customer still want these?"), not in this card.

### User Story 3 - GST comparison from the Overview (Priority: P2)

**Why this priority**: a shortcut to a feature that already exists.

**Independent Test**: as admin, open the comparison from the Overview.

**Acceptance Scenarios**:

1. **Given** an admin, **Then** a GST card has a button for a new comparison and shows the last
   saved one with its number of missing and differing bills.
2. **Given** a staff user, **Then** the GST card is not shown.

### Edge Cases

- No reservations: the side card says so.
- More than fit in the card: the rest are counted, with a link to all.

## Requirements

- **FR-001**: Reserved units MUST be worked out from the reservations, as on the other pages.
- **FR-002**: Staff MUST see only their own branch's reservations.
- **FR-003**: The time left MUST be readable without the colour.

## Success Criteria

- **SC-001**: The Reserved card equals the total held on the reservations page.

## Assumptions

- The card shows up to 6 reservations.
- "Number of reserved stocks" means units, like "Units in stock".
