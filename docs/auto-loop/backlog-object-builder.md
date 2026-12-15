# Object Builder — Path to First Users

Branch: `feature/world-editors` (merged from `feature/object-builder`)  
Date: 2026-06-17

---

## Current State

A browser-based 3D assembly builder at `/builder`. Five parametric part types ship in `part-schema.js`: frame, arm, camera_hood, battery, foot. The assembly model (`assembly.js`) tracks placed parts, anchor bindings, and validates symmetry (1 frame + 4 arms, positions sum < 1 mm). The compile bridge (`compile-to-drone.js`) produces valid Rust-compatible drone JSON by overriding motor positions and mass on an ft5_mkii base; 16 unit tests including motor-position cross-check all pass. The "Test Fly" button compiles, stores the result in `sessionStorage.builder_test_drone`, and navigates to `/?builder_test=1` — but the main sim never reads that key (deferred, `builder/main.js` lines 318–332 + sprint doc §Deferred #1). Parts are placed with slight random offset near the origin (`main.js` line 143); `trySnap()` in `assembly.js` is implemented but the gizmo `onChange` callback is not wired to call it, so snap-to-anchor never fires during drag. Meshes are Three.js primitives (boxes/cylinders). The builder has no in-page physics preview.

---

## Gaps vs the Owner's Vision

| Vision item | Gap |
|---|---|
| "Build in-game ASSETS as well as drone frames" | Only drone sub-parts ship; no prop, motor, or world-asset part types |
| "Assemble the drone fitting parameters" | Part params are default-only; no UI to tweak (wheelbase, arm length, battery cells, etc.) |
| "Test-fly the assembled drone in-game" | Main sim ignores `?builder_test=1` — test-fly button navigates but nothing loads |
| "Test-fly in the map editor" | No bridge between builder and map editor at all |
| "Snap assembly" | `trySnap()` exists but is never called from the drag loop |
| Symmetric arm placement | Validate catches it but placement is freeform; users have no live feedback |
| Visual fidelity | All meshes are primitives; no motor geometry, no propeller, no ESC/camera |
| GLB export | Export produces drone JSON only; no 3D model for external use |
| Prop / motor part type | Motor positions compile correctly but no Motor part exists in `part-schema.js` |

---

## Prioritized Next Features

| Priority | Feature | Why it matters for first users | Effort | Model |
|---|---|---|---|---|
| **P0** | Wire `?builder_test=1` in main sim | Test Fly button navigates but nothing happens — the headline feature is dead | s | haiku |
| **P0** | In-builder snap-on-drag | Parts need to lock to anchor points; `trySnap()` already exists in `assembly.js` — wire gizmo `onChange` in `builder/main.js` | s | haiku |
| **P0** | Live assembly validation feedback | Validate is a button; users need inline errors as they build (e.g. "needs 4 arms") | s | haiku |
| **P1** | Part parameter editor UI | All parts default to ft5_mkii values; users need to change wheelbase/arm length/cell count to build a different drone | m | sonnet |
| **P1** | Symmetric arm placement guide | Validate catches asymmetry after the fact; a snap-to-symmetry helper or live highlight makes building tractable | m | sonnet |
| **P1** | Motor part type in `part-schema.js` | The motor position math compiles correctly but there's no Motor to place — the assembly doesn't represent a real drone | s | haiku |
| **P1** | Prop part type | Props are the most visually distinctive drone feature; their absence makes the builder feel toy-like | s | haiku |
| **P2** | In-page physics preview (minimal) | No way to check if the compiled drone actually flies before leaving the builder | l | sonnet |
| **P2** | Part thumbnail icons in the picker | `part-library.js` renders text buttons; icons make part identification faster | s | haiku |
| **P2** | Delete selected part (keyboard + button) | No way to remove a placed part; assembly mistakes require New Assembly | xs | haiku |
| **P2** | GLB / 3D model export | Drone JSON export works; GLB lets users share the visual model | l | sonnet |
| **P2** | World-asset part types (gate, pylon, container) | Vision: build in-game ASSETS; these are distinct from drone parts but share the same builder UX | m | sonnet |

---

## First-Users Readiness Checklist

- [x] `?builder_test=1` handler wired in main sim — test-fly round-trip end-to-end verified — DONE
- [x] Snap-on-drag wired via gizmo `onChange` callback in `builder/main.js` — DONE
- [x] Live validate errors visible during assembly (not just on button press) — DONE
- [ ] At least one part parameter is editable in-page (wheelbase slider for frame)
- [ ] Delete selected part supported (keyboard `Delete` key + UI button)
- [ ] Assembly can produce a flyable drone that diverges from ft5_mkii defaults (e.g. 3" frame compiles with correct motor positions)
- [ ] No console errors on a fresh load → add frame → add 4 arms → validate → export → test-fly loop

---

## Cross-Tool Synergy

The builder already writes the compiled drone JSON to `sessionStorage.builder_test_drone` before navigating away (`builder/main.js` lines 324–329). Two integration points exist:

1. **Main sim** (`/?builder_test=1`): read the sessionStorage key, call `add_drone_from_json(json)` then `registerNewDrone()`. This is P0 — it's the only way to verify the physics compile is actually correct.

2. **Map editor test-fly** (`/maps/editor`): `test-fly.js` spawns `cinelog35` hardcoded at line 73. A small addition reads `sessionStorage.builder_test_drone` first (if present) and passes it to `add_drone_from_json` instead, letting a pilot test their custom build on their custom terrain. This requires both P0 items above to be complete first.
