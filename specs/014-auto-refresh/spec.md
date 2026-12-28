# Feature Specification: Automatic Refresh After an Update

**Feature Branch**: `main` (folder `014-auto-refresh`)

**Created**: 2026-12-28

**Status**: Implemented

**Input**: Owner: "add auto refresh option each time I've updated the website, otherwise currently I need
to manually refresh every time the features are added; sometimes I don't see the new features because it
was not reloaded in the browser".

## User Scenarios & Testing

### User Story 1 - The new version loads by itself (Priority: P1)

**Why this priority**: it is the whole request.

**Independent Test**: leave the app open, publish a new version, touch nothing: the new version appears.

**Acceptance Scenarios**:

1. **Given** the app is open and nobody is using it, **When** a new version is published, **Then** it
   loads by itself within 2 minutes, on the same page, with the user still signed in.
2. **Given** the app is in a background tab, **When** the user comes back to it, **Then** the new version
   loads within a few seconds.
3. **Given** someone is using the app and has nothing unfinished, **When** they open another page from the
   menu, **Then** that page opens in the new version.
4. **Given** the new version has loaded, **Then** a pop-up says the app was updated.

### User Story 2 - Work in progress is never lost (Priority: P1)

**Why this priority**: a refresh in the middle of scanning would lose scans.

**Independent Test**: scan items without confirming, publish a new version: the page stays until confirmed.

**Acceptance Scenarios**:

1. **Given** there are scanned items not yet confirmed, a text typed in a form, an open window, selected
   rows, a chosen file, an import result or an unsaved GST result on the page, **When** a new version is
   published, **Then** the page does not refresh by itself.
2. **Given** the refresh is waiting, **Then** a bar says a new version is ready and will load when the work
   is finished, with a button to load it now.
3. **Given** the work is confirmed, saved or cleared, **Then** the new version loads by itself.
4. **Given** a save, import or download is running, **Then** the page does not refresh until it ends.

### Edge Cases

- No internet, or the server doesn't answer: nothing happens, and it is tried again later.
- The old version is still served just after publishing: the page refreshes at most once in 5 minutes for
  the same version, so it can't keep refreshing.
- On the shop PC new screens can arrive before the app window (run.bat) is restarted: the screens refresh,
  and the existing notice asks to restart the app window.
- Scanned items in Stock In or Stock Out, when another page is open: they are kept through the refresh.
- A search or filter that is part of the page address is kept and doesn't hold the refresh back.

- Stock In, Stock Out and Stock count: a scan can come right after opening the page or coming back to it, so
  there the refresh always waits for 30 seconds without a scan, key or click.

## Requirements

### Functional Requirements

- **FR-001**: An open page MUST find out by itself that a new version is published.
- **FR-002**: It MUST load the new version when nobody is using the page, on return to the tab, or on
  opening another page. On the scanning screens only the first of these applies.
- **FR-003**: It MUST NOT refresh by itself while there is unfinished work on the page (User Story 2).
- **FR-004**: While waiting, it MUST show a bar with a button to load the new version now.
- **FR-005**: The user MUST stay signed in, on the same page and branch.
- **FR-006**: A pop-up MUST say that the app was updated.
- **FR-007**: It MUST work for every role and on the sign-in page, online and on the shop PC.
- **FR-008**: It MUST NOT refresh repeatedly for the same version.

## Success Criteria

### Measurable Outcomes

- **SC-001**: An idle open page shows the new version within 2 minutes of publishing.
- **SC-002**: No scanned item, typed text or chosen file is lost by an automatic refresh.
- **SC-003**: Nobody has to refresh by hand to see a new feature.

## Assumptions

- It is always on; a switch to turn it off isn't needed because it never interrupts work.
- "Nobody is using the page" means no click, key or scan for 30 seconds.
- A scan made in the second or so while an idle page reloads can be missed; it is then not in the list.
- Pages opened before this feature was published need one last refresh by hand.
