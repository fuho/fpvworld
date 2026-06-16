# Sprint: Orientation & Onboarding (Wave 4, Manager L)

Branch: `sprint/orientation`  
Base: `60a9d5e` (integration HEAD, Waves 1–3)

## Features shipped

### #3 — Spawn-area signposting + minimap POIs

**Problem.** Cold-start: the pilot spawns at the pad and has no idea what the grey minimap squares represent or where anything is.

**What was built:**

- `world-layout.js` — `export const WORLD_POIS` (6 entries: `launch`, `settle`, `hamlet_a`, `hamlet_b`, `lake`, `depot`) placed at module level before `buildWorldLayout`. Positions sourced directly from the hardcoded placements in that file.
- `minimap.js` — `drawMinimap` accepts an optional 5th arg `pois`. When provided, renders labeled dot for each POI: launch pad gets a larger green dot (COLOR_POI_LAUNCH), others amber (COLOR_POI). Labels rendered in 6 px monospace just above each dot. Three new palette constants: `COLOR_POI`, `COLOR_POI_LAUNCH`, `COLOR_POI_LABEL`.
- `assets/infrastructure.js` — new `export function createLaunchSignpost(seed, {postH})`: a grey post + green sign board + white arrow triangle. Single capsule collider. No changes to the barrel (wildcard export picks it up).
- `world-layout.js` — `createLaunchSignpost` added to the import list; one instance placed at `(6, 8)` with yaw `Math.atan2(-8, -6)` so it faces pad centre (0,0).

**Tests added (minimap.test.js):** 3 new cases — WORLD_POIS structural contract (2) + `drawMinimap` POI arg smoke test (1).

**Commits:** `6b7f4ae`

---

### #6 — Controller-detection first-run branch

**Problem.** Keyboard-only users hit the first-run landing card and see "Connect a gamepad and press any button" in the controller panel — no reassurance that they can actually fly without hardware.

**What was built:**

- `input.js` — `export function detectInputMode()`: pure helper (not in the hot `readInput` path) that calls `navigator.getGamepads()`, returns `'gamepad'` if any `gp.connected` entry exists, else `'keyboard'`. Fully guarded: try/catch covers missing API or exceptions.
- `tutorial.js` — imports `detectInputMode` from `input.js`. `maybeShowFirstRun()` passes `detectInputMode()` to `_showLandingCard(inputMode)`. The landing card now branches:
  - **keyboard mode**: sub-text "No radio needed — keyboard controls work out of the box!" + a `lc-keyboard-hint` bar showing W/S / Arrows / A/D / Space chips.
  - **gamepad mode**: sub-text "Radio detected — how do you want to start?" (no hint bar, pilot already knows their sticks).
  - New CSS rules for `.lc-keyboard-hint` and `.lc-kbd` added to `_injectLandingStyles`.
- `controller-mapping.js` — `showNoController()` panel HTML extended with a third section: "Flying without a radio? The keyboard works — W/S throttle, Arrows pitch/roll, Space arm." Inline-styled `<kbd>` chips matching the HUD palette. Change is purely additive (extra div appended, no existing structure altered).

**Tests added:** `input.test.js` (new file, 5 cases: API absent, empty list, connected gamepad, null slots, API throws). `tutorial.test.js` (2 new cases: `hasSeenTutorial` with/without flag).

**Commits:** `3382af2`

---

## Quality gates

| Gate | Result |
|------|--------|
| `npm test` (baseline) | 43 files, 920 tests |
| `npm test` (final) | **44 files, 930 tests** — all green |
| `npm run build` | **pass** — 679 ms, no warnings |

## Files touched

| File | Nature of change |
|------|-----------------|
| `frontend/src/world-layout.js` | +WORLD_POIS export, +signpost import + placement |
| `frontend/src/minimap.js` | +POI loop, +3 color constants, signature +pois |
| `frontend/src/assets/infrastructure.js` | +createLaunchSignpost |
| `frontend/src/input.js` | +detectInputMode export |
| `frontend/src/tutorial.js` | +import detectInputMode, +branch in _showLandingCard |
| `frontend/src/controller-mapping.js` | showNoController — additive keyboard-hint div |
| `frontend/src/minimap.test.js` | +3 tests |
| `frontend/src/tutorial.test.js` | +2 tests |
| `frontend/src/input.test.js` | new file, 5 tests |

## controller-mapping.js change note (for parallel merge tracking)
Only `showNoController` was modified (line 542): extended the `panel.innerHTML` assignment from one div to three divs — the new third div is purely additive. `ROLE_ACTIONS` was NOT touched. Manager K's role-line additions will land cleanly above the `showNoController` function.

## main.js touch
NOT touched. The signpost placement is inside `buildWorldLayout` (world-layout.js). The POI dots are a caller-side opt-in via the 5th arg to `drawMinimap` — when main.js wants to wire them, it passes `WORLD_POIS` as the 5th argument; until then the map renders exactly as before.
