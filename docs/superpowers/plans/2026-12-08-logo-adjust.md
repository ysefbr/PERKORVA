# Logo adjust step Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Let the owner zoom, position, fit and set a background for a logo before it is uploaded.

**Architecture:** Pure crop geometry in `@lp/ui` (`logo-crop.ts`, unit-tested); a `LogoAdjustDialog` in the
dashboard renders the frame and exports a 512×512 image with canvas, then reuses the upload mutation.

**Tech Stack:** React 19, Tailwind v4, canvas 2D, vitest.

**Spec:** `docs/superpowers/specs/2026-12-08-logo-adjust-design.md`

## Global Constraints
- Output 512×512, ≤ 512 KB, WebP or JPEG; accepted input PNG/JPEG/WebP ≤ 10 MB.
- No server change. fr/ar/en strings; no trade words (forbidden-terms test).

## Review Focus
- Very wide or tall logos (e.g. 2000×200): Fit shows the whole logo; drag cannot push it out of the frame.
- Zooming after a drag keeps the image inside the limits.
- A file that is not a decodable image shows an error instead of an empty dialog.
- Safari without WebP encoding still uploads (JPEG fallback).
- Arabic (RTL) dialog: controls readable, drag direction follows the pointer.

### Task 1: Crop geometry (`packages/ui/src/logo-crop.ts`, test `packages/ui/test/logo-crop.test.ts`)
Produces: `type CropState = { scale: number; dx: number; dy: number }` (dx/dy = image centre offset from
frame centre, frame px); `coverScale(w,h,frame)`, `containScale(w,h,frame)`, `zoomLimits(w,h,frame) → {min,max}`
(min = contain, max = 4 × cover), `initialCrop`, `fitCrop`, `clampCrop(w,h,frame,s)` (|dx| ≤ |w·scale − frame|/2,
same for dy), `zoomCrop(w,h,frame,s,scale)` (zoom about the frame centre, then clamp),
`cropDrawRect(w,h,frame,s,out) → {x,y,width,height}`.
- [ ] Write tests (fill, fit, clamp both directions, zoom keeps limits, draw rect maps to 512), watch RED.
- [ ] Implement, GREEN; export from `@lp/ui` index. Commit `feat(ui): logo crop geometry`.

### Task 2: Dialog and Settings wiring (`apps/web/src/features/settings/LogoAdjustDialog.tsx`, `Settings.tsx`, locales)
Consumes Task 1. Settings `onFile` checks type and ≤ 10 MB, opens the dialog; Save → canvas export →
`uploadLogo.mutate(b64)`; dialog closes on success, shows the error on failure.
- [ ] Implement; lint + typecheck + `npm test`.
- [ ] Browser check (fr and ar): open dialog, zoom, drag, fit, background, save → logo shows in Settings.
- [ ] Commit `feat(web): adjust the logo before uploading it`.
