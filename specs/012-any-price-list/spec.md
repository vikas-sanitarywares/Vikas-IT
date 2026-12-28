# Feature Specification: Import Any Price List, and Remove a Brand

**Created**: 2026-12-26 | **Status**: Implemented

**Input**: "whichever excel I upload take the necessary details … take only the data which is needed"
and "I asked you to add an option to add new brand but how can I delete it".

## User Scenarios & Testing

### User Story 1 - Import a company price list as it comes (Priority: P1)

1. **Given** the Cera price list (.xlsb: Material Code, MRP, Material Desc, groups), **When** it is checked
   for Cera, **Then** only code and description are read, and every product is listed.
2. **Given** the Jaquar price list (ItemCode, FullDescription, BRAND and 15 other columns), **When** it is
   checked for Jaquar, **Then** the "JAQUAR FAUCET" rows are read, and the screen says how many products of
   other brands (Artize, Essco) the file also holds, which can be added by choosing that brand.
3. **Given** any check, **Then** the screen shows which sheet and columns were read.
4. **Given** a file without usable columns, **Then** the message names the columns that were found.
5. **Given** a large file, **Then** the parts not needed (pictures, links to other workbooks) are not uploaded.

### User Story 2 - Remove a brand (Priority: P1)

1. **Given** any brand with no products, Kohler, Cera, Jaquar and Artize included, **When** they remove it (Settings, Brands, or
   beside the brand drop-down), **Then** it is gone from every brand list.
2. **Given** a brand with products, **When** they press Remove, **Then** it stays, and the screen says how many it has and
   leads to them in Inventory.
3. **Given** a removed brand, **When** it is added again in any spelling, **Then** it is back under its own name.

## Requirements

- **FR-001**: The rules of spec 009 (check first, other brands never changed, stock never changed) MUST hold.
- **FR-002**: Excel (.xlsx, .xlsm, .xlsb) MUST be accepted by every import in Settings; CSV by Product import.
- **FR-003**: "JAQUAR FAUCET" MUST count as Jaquar: the file's brand starts with the brand's name.
- **FR-004**: Only an admin MAY remove a brand, and any brand without products can be removed (changed 2026-12-28:
  Kohler, Cera, Jaquar and Artize used to stay always). A brand with products is always listed.

## Success Criteria

- **SC-001**: Both given files import completely: Cera 6,809; Jaquar 5,431; Artize 3,520; Essco 467.
- **SC-002**: The given 6 MB file uploads within the live site's 4.5 MB request limit.

## Assumptions

- MRP, group, colour and HSN are not kept: the app has no place for them.
- Only one sheet is read: the first visible one with the needed columns. The screen names the others.
