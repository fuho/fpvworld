# Sprint: Water World

Wave 5 epic — extends phase-1 inland water (single lake, `LakeRegion` physics) with two
additional lakes and minimap rendering for all inland water bodies.

## Features shipped

### #7 — 2 additional inland lakes (Rust + frontend)

Three `LakeRegion` entries now live in `Terrain::generate()` (`rust/src/world.rs`):

| # | Physics center (x, y) | radius_m | surface_z | Visual radius |
|---|----------------------|----------|-----------|---------------|
| 1 (phase-1) | (-96, -108) | 14 m | 0.33 m | 16 m |
| 2 (new) | (30, 120)   | 12 m | 0.61 m | 14 m |
| 3 (new) | (150, 104)  | 10 m | 2.86 m | 12 m |

Basin selection: probed `analytic_height` at candidate grids across the interior; chose
bowls where the terrain floor is above sea level (inland), well inside the shore rim
(r < 235 m), and has an adequate closed-bowl radius. `analytic_height` was NOT altered —
lakes sit in existing terrain basins only, so no heightfield golden moves.

`frontend/src/world-layout.js`: added `lake2Surface` and `lake3Surface` via `createLakeSurface`,
each group positioned in three.js frame (cx, surfaceZ, -cy). `WORLD_POIS` gained entries
`{ id: 'lake2', label: 'Lake 2', ... }` and `{ id: 'lake3', label: 'Lake 3', ... }`.

### #5 — Minimap lake rendering

`frontend/src/minimap.js`:
- `drawMinimap` gains a 6th parameter `lakes = []` (array of `{cx, cy, radius_m}`).
- Lakes render as filled disks (`COLOR_LAKE = 'rgba(30, 110, 180, 0.55)'`) with a shore
  stroke (`COLOR_LAKE_SHORE = 'rgba(60, 180, 255, 0.50)'`), drawn before gates so they
  don't occlude gate rings.
- Both color constants are exported for testability.
- Scales correctly for any number of lakes.

## Tests

### Rust (`cargo test`) — 316 passed, 0 failed
New tests added in `rust/src/world.rs`:
- `test_splash_level_lake2_inside` — splash at (30, 120) returns 0.61 m surface.
- `test_splash_level_lake3_inside` — splash at (150, 104) returns 2.86 m surface.
Updated:
- `test_splash_level_at_returns_lake_surface_inside`: count assert changed from `== 1`
  to `>= 3`; comment updated.
- A pre-existing assert in `rust/src/physics/realistic.rs` also said `== 1`; updated to
  `>= 1` (it only tested that lakes exist, not the count).

### Frontend (vitest) — 1037 passed, 0 failed
New tests in `frontend/src/minimap.test.js`:
- `lake minimap constants` suite: `COLOR_LAKE` and `COLOR_LAKE_SHORE` are valid rgba strings.
- `lake projection on minimap` suite: lake-1 at (-96, -108) projects south-west of center;
  lake pixel radius scales correctly and fits the map.
- WORLD_POIS contract test updated to include lake2 and lake3 inline entries.

### Build — pass (687 ms, 0 warnings)

## Commits

| Hash | Message |
|------|---------|
| `6510d28` | feat(world): add 2 inland lakes (lake2 at 30,120; lake3 at 150,104) |
| `c00eca9` | feat(layout): add lake2/lake3 meshes and WORLD_POIS entries |
| `6016b0a` | feat(minimap): render inland lakes as filled disks on radar |

## Regression check
- Phase-1 lake (-96, -108): untouched, all existing splash tests pass.
- Sea plane + global `WATER_LEVEL_M`: unchanged; `test_splash_level_at_returns_ocean_outside_lake` green.
- `flat()` terrain: still has no lakes.
- No determinism goldeners re-pinned (analytic_height unchanged).

## Files touched
- `rust/src/world.rs`
- `frontend/src/world-layout.js`
- `frontend/src/minimap.js`
- `frontend/src/minimap.test.js`
- `docs/sprint/water-world.md` (this file)
