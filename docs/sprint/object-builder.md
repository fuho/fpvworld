# Object Builder — Sprint Feature Log

Branch: `feature/object-builder`  
Base: spine @ `299befc` (feature/world-editors)  
Date: 2026-06-17

---

## What Ships

A browser-based 3D drone assembly builder at `/builder`. The user selects parts
from a palette, places them in a Three.js scene, validates the assembly, exports
a drone JSON (compatible with the Rust physics core), and can navigate to the
main sim to test-fly.

---

## Files Created

| File | Role |
|------|------|
| `frontend/src/builder/part-schema.js` | Parametric Part type — 5 types, meshFactory, colliders |
| `frontend/src/builder/part-schema.test.js` | Unit tests for schema + mount points |
| `frontend/src/builder/assembly.js` | Assembly: placed parts, anchor binding, snap, validate |
| `frontend/src/builder/assembly.test.js` | Unit tests for binding/validation logic |
| `frontend/src/builder/compile-to-drone.js` | THE BRIDGE: assembly → valid drone JSON |
| `frontend/src/builder/compile-to-drone.test.js` | 16 unit tests incl. motor position cross-check |
| `frontend/src/builder/part-library.js` | In-memory registry + DOM part picker |
| `frontend/src/builder/main.js` | Full shell (replaces spine stub) |
| `frontend/builder.html` | Updated UI (parts panel, validate, export, test-fly) |
| `tools/e2e/smoke.mjs` | Added /builder smoke case (no errors + part buttons present) |

---

## Base Craft: ft5_mkii.json

**Choice rationale**: 5" X-config freestyle quad — the most representative "standard"
drone in the fleet. Well-understood geometry, mid-range mass, no exotic airframe.

All non-overridable fields are inherited from ft5_mkii inline in `compile-to-drone.js`:
- `props`, `esc`, `fc` (rates/pid/airmode), `drag_*`, `avionics_power_w`, `camera`
- Per-motor: `kv=1950`, `max_thrust=14.57 N`, `weight_g=32`, electrical + inertia params

To swap the base craft: change the `BASE` const in `compile-to-drone.js`.

---

## Motor Position Derivation

X-config at 45°, symmetric. For a given `wheelbase_m`:

```
half  = wheelbase_m / 2
e45   = half * cos(π/4)   // = half / √2 ≈ half × 0.70711
```

Quadrant order (matches every shipped drone JSON + the schema test):

| Index | Quadrant | x    | y    | z | Direction |
|-------|----------|------|------|---|-----------|
| 0     | FR       | +e45 | +e45 | 0 | 1 (CW)    |
| 1     | FL       | -e45 | +e45 | 0 | -1 (CCW)  |
| 2     | RL       | -e45 | -e45 | 0 | 1 (CW)    |
| 3     | RR       | +e45 | -e45 | 0 | -1 (CCW)  |

**Cross-check**: ft5_mkii has `wheelbase_m = 0.232`, so:
- `half = 0.116`, `e45 = 0.116 × cos(45°) = 0.082024...`
- ft5_mkii motor[0].position = `[0.082024, 0.082024, 0.0]` ✓
- Compiled output for wheelbase=0.232 produces identical positions within 1e-4 ✓
- Positions sum to `[0, 0, 0]` (symmetric) ✓

---

## Test-Fly Flow

The "Test Fly" button:
1. Calls `compileToDrone(assembly)` + `validateCompiledDrone()`
2. Stores the compiled JSON in `sessionStorage` as `builder_test_drone`
3. Navigates to `/?builder_test=1`

The main sim's `main.js` can detect `?builder_test=1` and load the drone from
`sessionStorage` via `add_drone_from_json`. This hook is a **deferred item** —
the main sim integration is not wired in this sprint (see Deferred below).

---

## Green Gates

| Gate | Status |
|------|--------|
| `npm test` | All tests pass (part-schema, assembly, compile-to-drone + all pre-existing) |
| `npm run build` | Clean build, no TS/lint errors |
| `npm run e2e` | /builder case: page loads, part buttons present, no console errors |

---

## Deferred / Uncertain Items

1. **Test-fly main sim integration**: The compiled JSON is stored in sessionStorage.
   Main sim needs a `?builder_test=1` handler to load it via `add_drone_from_json` +
   `registerNewDrone`. Not wired — requires touching `main.js` in the main checkout
   (outside this feature's scope). Trivial to add post-merge.

2. **Anchor snap on drag**: The assembly `trySnap()` is implemented but the builder
   main.js does not yet wire drag events to call it. The gizmo's `onChange` callback
   would be the hook point. Parts can be placed anywhere; snap validates geometry
   but does not auto-snap during drag. Post-merge UX improvement.

3. **Symmetric arm placement enforcement**: `assembly.validate()` checks symmetry
   but does not enforce it during placement. Users can place arms asymmetrically;
   the validate button will catch it.

4. **Part mesh LOD / visual fidelity**: Meshes are Three.js primitives (boxes,
   cylinders). Replacing with parametric forms or GLB parts is a future task.

5. **GLB export**: The export button produces drone JSON (physics-compatible).
   GLB 3D model export (for sharing) is future work.

6. **drone-json-schema.test.js "ships exactly 11 drones" test**: The compiled
   custom drone is NOT written to `frontend/drones/` — it remains in-memory.
   The schema test's exact-count assertion is unaffected.
