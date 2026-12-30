# Feature Specification: Phone and Tablet Screens

**Feature Branch**: `main` (folder `016-mobile-screens`)

**Created**: 2026-12-30

**Status**: Implemented

**Input**: Owner: "Make the entire System mobile responsive, for almost every mobile screen"

## User Scenarios & Testing

### User Story 1 - Open any page on a phone (Priority: P1)

Someone opens the website on a phone and reaches every page they are allowed to see.

**Why this priority**: today the menu takes two thirds of a phone's width, so no page can be used.

**Independent Test**: at 360 wide, open each page from the menu; nothing is cut off and the page never moves sideways.

**Acceptance Scenarios**:

1. **Given** a phone or an upright tablet, **When** a page opens, **Then** it uses the full width and the menu is
   behind a button at the top left.
2. **Given** the menu is opened, **Then** it shows the branch, the same pages as on a computer and the account; choosing
   a page, touching outside or Close puts it away.
3. **Given** any page, **Then** the page itself never scrolls sideways.
4. **Given** a phone, **Then** the page's own buttons (such as Add product) stay reachable with their full names.

### User Story 2 - Read the lists on a phone (Priority: P1)

**Why this priority**: stock, movements and reservations are lists; wide tables can't be read on a phone.

**Independent Test**: at 360 wide, Inventory, Movement History, Reservations and a product's ledger show every
detail of a row without moving sideways.

**Acceptance Scenarios**:

1. **Given** a phone, **When** a list opens, **Then** each row is a card: the product or name on top, the other details
   below with their names.
2. **Given** a list that can be sorted or selected on a computer, **Then** both are possible on the phone.
3. **Given** Print or Excel is used, **Then** the result is the same as before, whatever the screen.

### User Story 3 - Record stock on a phone (Priority: P1)

**Why this priority**: receiving, issuing and counting happen away from the desk.

**Independent Test**: at 360 wide, search a product, set its quantity, fill in the details and confirm a stock in.

**Acceptance Scenarios**:

1. **Given** products on the Stock In or Stock Out list, **Then** the total and the Confirm button stay visible at the
   bottom of the screen, and say what is still missing.
2. **Given** a touch screen, **Then** opening a page or choosing a reason doesn't bring up the keyboard by itself.
3. **Given** someone touches a box to type, **Then** the page doesn't zoom in.
4. **Given** a pop-up window taller than the screen, **Then** it scrolls inside and its buttons stay visible.

### Edge Cases

- Very small phones (320 wide) and phones held sideways (little height).
- Long product names, branch names and codes wrap or shorten; they never push the page wide.
- A barcode scanner connected to a phone: touch the scan box once, then scan as usual.
- A very wide table made for the accountant (GST amounts, Detailed ledger) may scroll sideways inside its own card.
- Turning the phone keeps what was typed and scanned.

## Requirements

### Functional Requirements

- **FR-001**: Every page MUST fit screens from 320 wide upwards without the page scrolling sideways.
- **FR-002**: Below 1024 wide the menu MUST open from a button and show the same items, counts, branch and account as on
  a computer.
- **FR-003**: Below 768 wide, lists MUST show each row as a card with the name of each detail. GST amount lists, the
  Detailed ledger and, on a tablet or a phone held sideways, the reservation report may scroll sideways inside their card.
- **FR-004**: Sorting on Inventory and "Select all" MUST stay available on phones.
- **FR-005**: Buttons and boxes that are touched MUST be at least 40 high on phones. Small boxes to select a row MUST have
  a touch area of that size.
- **FR-006**: Touching a box to type MUST NOT zoom the page.
- **FR-007**: On touch screens the keyboard MUST NOT open by itself when a page opens.
- **FR-008**: On Stock In and Stock Out below 1024 wide, the total and Confirm MUST stay visible while products are
  listed, and say what is missing.
- **FR-009**: Windows MUST fit the screen, scroll inside, and keep their buttons visible.
- **FR-010**: On a computer (1024 and wider, with a mouse) the screens MUST look and work as before. (The reservation
  report's columns were also evened out, because product names were squeezed on ordinary screens.)
- **FR-011**: Print and Excel MUST NOT change. (The ledger's print was corrected separately; see spec 001.)

## Success Criteria

### Measurable Outcomes

- **SC-001**: At 320, 360, 390, 430, 768 and 844 × 390 (sideways), 0 pages scroll sideways.
- **SC-002**: A stock in of one product can be recorded on a 360 wide phone without moving the page sideways.
- **SC-003**: Every menu page allowed to a login can be reached in 2 touches from any other.

## Assumptions

- The website stays one website, opened in the phone's browser; there is no app to install.
- Scanning with the phone's camera is not part of this; it would be its own feature.
- Nothing about roles, branches or stock changes.
