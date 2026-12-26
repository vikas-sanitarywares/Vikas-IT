# Feature Specification: Branches Grouped by Place

**Feature Branch**: `main` (folder `007-branch-places`)

**Created**: 2026-12-26

**Status**: Implemented

**Input**: Owner: "for the admin give me branches view like this: Branches: Kakkanad:
warehouse, store; Ernakulam: kasba, thammanam, ekm ho. So when the admin adds a new branch
it should ask whether the location is warehouse or a store."

## User Scenarios & Testing

### User Story 1 - See branches under their place (Priority: P1)

The admin sees the branches grouped by place wherever a branch is chosen or managed.

**Why this priority**: it is what the owner asked for.

**Independent Test**: with the five live branches, two groups are shown with the right ones.

**Acceptance Scenarios**:

1. **Given** the five existing branches, **When** the update is installed, **Then** KKD - GODOWN
   and KKD - CP STORE are under Kakkanad, and EKM - KASBA, THAMMANAM and EKM - HO are under
   Ernakulam, without anyone typing it in.
2. **Given** the branch chooser, "Choose a branch" and Settings → Branches, **Then** each
   shows the places with their branches below, marked Warehouse or Store.
3. **Given** a branch without a place, **Then** it is still shown and can be chosen, under
   "Place not set".

### User Story 2 - Add a branch with its place and type (Priority: P1)

**Why this priority**: new branches must fall in the right group.

**Independent Test**: add a branch; it cannot be saved without a place and a type.

**Acceptance Scenarios**:

1. **Given** Add branch, **Then** the name, the place (an existing one or a new one) and
   Warehouse or Store are asked, and all are needed.
2. **Given** an existing branch, **When** it is edited, **Then** its name, place and type can
   be changed.

### Edge Cases

- A place typed with other capitals or extra spaces joins the existing place.
- A place disappears when its last branch is moved or removed.

## Requirements

### Functional Requirements

- **FR-001**: Place and type MUST NOT change stock, entries, staff or branch names.
- **FR-002**: The server MUST refuse a new branch without a name, place or valid type.
- **FR-003**: Only an admin MAY change a branch's place or type.
- **FR-004**: The existing branches table MUST NOT be altered.

### Key Entities

- **Branch details**: for one branch, its place and whether it is a warehouse or a store.

## Success Criteria

- **SC-001**: After the update every live branch is in the group the owner listed.
- **SC-002**: Stock per branch is the same before and after.

## Assumptions

- EKM - KASBA, THAMMANAM and EKM - HO are stores; the owner did not say. An admin can change it.
- A place is a heading, not something to choose: stock is shown per branch or for all together.
- Staff see only their own branch, so nothing changes for them.
