# Implementation Plan: Reservations and GST on the Overview

**Branch**: `main` | **Date**: 2026-12-26 | **Spec**: [spec.md](./spec.md)

## Summary

`GET /api/summary` also returns `reserved: {units, products}`, from the same function the other
pages use. The side card uses the existing reservations list, the GST card the existing history.

## Technical Context

**Language/Version**: Python 3 (Flask), TypeScript with React 19. **Dependencies**: none new

**Storage**: none. **Testing**: pytest on both databases; browser check on a copy

## Constitution Check

I to VI pass: nothing is stored or changed, the reserved figure is computed, texts are plain,
and access rules stay as they are.

## Project Structure

```text
inventory/app.py                          summary; API_VERSION 12 (shared with 007)
frontend/src/pages/Overview.tsx           fifth card, side column, narrower movements table
tests/test_reservations.py
```
