# Feature Specification: GST Comparison History

**Feature Branch**: `main` (folder `006-gst-comparison-history`)

**Created**: 2026-12-26

**Status**: Implemented

**Input**: Owner: "when i meant save i mean it to be saved in the system itself as a
history and print / save as excel means download option". Builds on
[005](../005-gst-input-comparison/spec.md).

## User Scenarios & Testing

### User Story 1 - Save a comparison (Priority: P1)

After comparing two files, the accounts user presses "Save to history" and the result is
kept in the system.

**Why this priority**: without it the result is gone when the page is closed.

**Independent Test**: compare, save, sign in again, and open the saved comparison.

**Acceptance Scenarios**:

1. **Given** a finished comparison, **When** Save to history is pressed, **Then** the whole
   result is kept with the month, the two file names, who saved it and when.
2. **Given** a comparison that has not been saved, **Then** the page says so.
3. **Given** a comparison just saved, **Then** the button shows it is saved and it cannot be
   saved twice by pressing again.

### User Story 2 - Open an old comparison (Priority: P1)

The user opens GST history, picks a comparison and sees the same lists as on the day it was
saved.

**Why this priority**: this is what the history is for.

**Independent Test**: the opened lists are the same as when saved, without the two files.

**Acceptance Scenarios**:

1. **Given** saved comparisons, **Then** the history lists them newest first, with the month,
   files, number of bills in each list, who saved it and when.
2. **Given** a saved comparison, **When** it is opened, **Then** every list can be read,
   searched, printed and downloaded as Excel like a new one.

### User Story 3 - Remove a comparison (Priority: P2)

An admin removes a comparison saved by mistake.

**Why this priority**: wrong files get compared now and then.

**Independent Test**: remove one; the others stay.

**Acceptance Scenarios**:

1. **Given** an admin, **When** they press Delete, in the history list or on an opened
   comparison, and confirm, **Then** it is gone.
2. **Given** an accounts user, **Then** no Delete is shown and the server refuses it.

### Edge Cases

- The same month saved twice: both are kept, told apart by when they were saved.
- The person who saved it is later removed as a user: the comparison keeps their name.
- A saved comparison that someone else has removed: a plain message says so.

## Requirements

### Functional Requirements

- **FR-001**: Saving MUST happen only when the user asks for it.
- **FR-002**: The result MUST be worked out by the system from the two files when saving, not
  taken from the browser.
- **FR-003**: A saved comparison MUST NOT change afterwards.
- **FR-004**: The two Excel files themselves MUST NOT be kept.
- **FR-005**: Only admin and accounts users MAY see the history. Only an admin MAY remove
  from it.
- **FR-006**: Saving, opening and removing MUST NOT change stock.

### Key Entities

- **Saved comparison**: month, file names, whether B2B A was included, number of bills in each
  list, every transaction in the result, who saved it and when.

## Success Criteria

- **SC-001**: A saved comparison opens in under 5 seconds with the same number of
  transactions in every list as when it was saved.
- **SC-002**: Existing data is unchanged after the update.

## Assumptions

- The month is the one most of the bills on the GST website belong to.
- A saved comparison keeps its B2B A choice. To change it, compare the two files again.
