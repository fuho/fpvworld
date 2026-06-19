# Test Audit — Chuck Candidates

**Date:** 2026-06-19  
**Scope:** 142 test files, ~71 k lines. Lens: low-value / deletable / mergeable.

---

## Category 1 — Pure "does-not-throw" smoke tests (no behavioral assertion)

These files contain tests whose only assertion is `expect(fn()).not.toThrow()`. They confirm the module loads without crashing in Node, but assert nothing about the outputs. A single positive path test per function would accomplish the same thing with far less noise.

### A. `signal-vfx.test.js` (51 lines, 10 tests) — **CHUCK or gut-to-1**
- Every single test is `expect(() => updateSignalVfx(...)).not.toThrow()` with varying input variants.
- The module guards `typeof window/document`, so of course it no-ops in Node. All 10 tests are "module doesn't crash in Node."
- No behavioral output is asserted. Zero protection against logic regressions.
- **Risk of removal: LOW.**

### B. `battery-callout.test.js` lines 65–98 (last `describe` block) — **gut that block**
- `describe('checkBatteryCallout + resetCallouts')` has 4 tests, all `not.toThrow()`.
- `describe('barColor')` contains `expect(true).toBe(true)` — a literal no-op placeholder.
- The first two `describe` blocks (threshold values, mute toggle) are real and worth keeping.
- **Risk of removal: LOW** (keep threshold + mute tests, delete the two bottom blocks).

---

## Category 2 — Framework behavior / trivial identity tests (testing JS, not app)

### C. `renderer-alloc.test.js` (130 lines, ~12 `test()` calls) — **CHUCK**
- Tests that `THREE.Color.setRGB()` in-place gives the same float result as allocating a new `THREE.Color()`. This is testing Three.js library semantics, not any app logic.
- The "scratch identity is stable" tests assert `scratch === ref` — confirming JS doesn't change object identity. Again, not app code.
- These were written as "acceptance proof" of a refactor that is now 2+ sprints old. The refactor is done; the proof has no ongoing regression value.
- **Risk of removal: LOW.**

### D. `maps-editor/terrain-mesh.test.js` `describe('grid index math')` block (lines 56–78) — **gut that describe block**
- Five tests of `row * samples + col` integer arithmetic: `expect(0 * 3 + 0).toBe(0)`, etc.
- The code under test is the literal JS expression `r * cols + c`, not even a function call. Testing that JS multiplication works.
- **Risk of removal: LOW.**

### E. `renderer-sun-alloc.test.js` (137 lines) — **MERGE into `renderer-terrain-sun.test.js`, then DELETE**
- Has two kinds of content: (1) struct checks that static Color fields exist on `Renderer` (useful, but 5 of those are duplicated in `renderer-terrain-sun.test.js` section 8 "scratch Color constants"); (2) an "old vs new allocation count" proof that a refactor from 2 sprints ago changed `new Color()` calls per frame from 6 to 0.
- The sun-color correctness cases (midday/horizon/night) ARE in `renderer-terrain-sun.test.js` sections 5–6 already.
- Merging is the safer path: delete the refactor-proof block; keep the struct-check and palette tests by pointing them at `renderer-terrain-sun.js`. Net: -137 lines, -~20 tests.
- **Risk of removal: LOW.**

---

## Category 3 — Regression tests whose bug is now ancient / structural source-grep tests

### F. `course-picker-double-listener.test.js` (123 lines) — **CHUCK**
- Tests that `_renderEmpty` does NOT contain `addEventListener` for tab buttons — it does this by reading the source file text via `readFileSync` and asserting the function body string does not contain certain patterns.
- Source-grep tests are inherently brittle (break on any innocent refactor) and give false confidence (they test the text, not the runtime behavior).
- The actual bug (double tab-click listener) should be covered by a DOM interaction test or by the existing double-render protection. It is not.
- The duplicate-check at lines 109–122 is a copy of the check at lines 71–96.
- **Risk of removal: LOW-MED** (no runtime behavior is lost; fragile).

### G. `course-picker-error-order.test.js` — **PARTIAL CHUCK** (source-grep half)
- Has two kinds of content: (1) source-grep tests asserting `panelEl.appendChild(errLine)` appears before `addEventListener` in the source text — same fragile pattern as F; (2) behavioral DOM mock tests verifying that "append-before-listener" works correctly (tests 2–3). 
- Keep the DOM mock tests (behavioral), delete only the `readFileSync`/source-text-position tests.
- **Risk of removal: LOW** for the grep portions.

---

## Category 4 — Split files that are redundant with their sibling

### H. `course-store-edge-cases.test.js` (62 lines) — **MERGE into `course-store.test.js`**
- `course-store.test.js` already tests invalid inputs (`rejects invalid inputs` case at line 55). `course-store-edge-cases.test.js` adds: negative times, `Infinity/-Infinity/NaN`, null/undefined/non-numeric, null course/drone names, boundary times, equal-time comparison, and corrupt localStorage.
- These ARE distinct from the main file's coverage but the split has no organizational justification — they test the same module and the same function (`saveBestLap`). Together they're only 125 lines.
- **Risk of removal: LOW** (merge, no logic lost).

### I. `tune-store-edge-cases.test.js` (part) + `tune-store-roundtrip.test.js` — **MERGE into `tune-store.test.js`**
- Three files test a single module (`tune-store.js`): 60 + ~110 + ~130 lines.
- `tune-store.test.js` already covers the main CRUD path. `edge-cases` adds setActiveIndex boundary tests, deleteTune index-shift, cycleActiveTune wrap, import resilience — all legitimate. `roundtrip` adds export/import fidelity and deep-clone isolation — also legitimate.
- The split adds friction: jumping three files to understand one module's coverage.
- Consolidated into one file: ~300 lines, cleaner.
- **Risk of removal: LOW** (merge only).

---

## Category 5 — Tests that over-assert the shape of a simple getter

### J. `physics-overrides.test.js` (100 lines, 15 tests) — **halve it**
- Tests `getPhysicsOverride()` with: not set, null, undefined, non-object string, non-object number, missing key, key present, another key, value is 0, value is false. Then `getPhysicsOverrides()` with: not set, null, non-object, set, multiple keys.
- This is an exhaustive input-type matrix for what is essentially `obj && typeof obj === 'object' ? obj[key] ?? null : null`.
- The null/undefined/non-object cases are 5 separate `it` blocks testing the same guard. Collapse to 2 parametric tests.
- `feel-overrides.test.js` tests an identical access pattern (`getFeelOverride`) with an overlapping input matrix (15+ similar cases).
- **Risk of removal: LOW-MED** (reduce, don't delete; the guard does exist in production code).

---

## Category 6 — Three-way renderer tests with overlapping sun-color math

### K. `renderer-terrain-sun.test.js` sections 5–6 overlap `renderer-sun-alloc.test.js` — covered by E above.

---

## Ranked Recommendations (highest bang-per-removal first)

1. **DELETE `renderer-alloc.test.js`** — 130 lines of Three.js library tests + stale refactor proof. Zero app regression risk.
2. **DELETE `signal-vfx.test.js`** — 51 lines of "Node no-crash" assertions. No behavior tested.
3. **MERGE `course-store-edge-cases.test.js` into `course-store.test.js`** — eliminates a split with no organizational reason.
4. **MERGE `tune-store-roundtrip.test.js` + `tune-store-edge-cases.test.js` into `tune-store.test.js`** — consolidates 3-file sprawl on one module.
5. **MERGE `renderer-sun-alloc.test.js` into `renderer-terrain-sun.test.js`** (delete refactor-proof block, move palette-hex block) — 137 lines → ~15 lines of new additions.
6. **GUT `battery-callout.test.js`** bottom two `describe` blocks (lines 65–98): delete the `not.toThrow` block and the `expect(true).toBe(true)` placeholder.
7. **DELETE `course-picker-double-listener.test.js`** — source-text-grep test with no runtime value, fragile, fully duplicated assertion.
8. **GUT `course-picker-error-order.test.js`** source-grep portion — keep the DOM mock behavioral tests, delete the `readFileSync`/source-position assertions.
9. **GUT `maps-editor/terrain-mesh.test.js`** `describe('grid index math')` block (lines 56–78) — tests JS `*` and `+` operators.
10. **HALVE `physics-overrides.test.js`** — collapse the 5-variant null/undefined/non-object guard into 1–2 parametric tests.

**Estimated savings if all done:** ~700 lines, ~70 test cases — roughly 10% of the suite — with zero loss of meaningful regression coverage.

---

## What NOT to chuck (looked plausible but are fine)

- `ui-bus.test.js` (35 lines) — tiny but tests the actual pub/sub contract including error isolation. Keep.
- `audio-master.test.js` (39 lines) — tests localStorage persistence + toggle; real behavior.
- `calibration-wizard.test.js` (41 lines) — tests `detectPeakAxis` pure math; real behavior.
- `spectral-view.test.js` (80 lines) — the single test is specifically a crash-regression for a real bug (`getFrames()` throwing on init). Ugly but justified.
- `motor-audio-nonfinite.test.js` — uses an adversarial AudioParam stub that throws on non-finite values; this is the only file that can catch the "NaN reaches WebAudio" class of bug. Keep.
- `course-picker-double-listener.test.js` behavioral DOM mock tests — keep these, delete only the source-grep half.
