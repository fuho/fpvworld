# Sprint: Inland Water — Phase 1 (one mountain lake)

Branch: `sprint/inland-water`  
Base: `integration` @ `325fe0e`  
Author: Manager I (Wave 3)  
Date: 2026-06-16

---

## What was built

One inland mountain lake at its own local elevation, proving the concept that
each water body can sit at an independent level decoupled from the global ocean
plane.

### Physics (`rust/src/world.rs`, `rust/src/physics/realistic.rs`)

**`LakeRegion` struct** (world.rs)  
A circular disk in the x-y plane with its own `surface_z`:

```
cx: f64, cy: f64   — centre (physics frame, x east, y north)
radius_m: f64      — disk radius
surface_z: f64     — water surface elevation, independent of water_level_m
```

**`Terrain::splash_level_at(x, y) -> f64`** (world.rs)  
Returns the effective water surface at a contact point: `lake.surface_z` inside
any `LakeRegion`, `water_level_m` everywhere else.  This is the only physics
change to the existing ocean logic — the global check is untouched.

**`apply_ground_contact` update** (realistic.rs)  
One line changed: `ground < self.terrain.water_level_m` becomes
`ground < self.terrain.splash_level_at(world.x, world.y)`.  The additive design
means the ocean behavior is a strict subset of the new rule.

**One lake baked into `Terrain::generate()`**  
Basin at physics `(-96, -108)` — a real closed bowl in the generated terrain
(floor ≈ 0.08 m, r = 144 m, well inside the rim).  `surface_z = 0.33 m`
(0.25 m above floor to give the render mesh a geometric gap and avoid
z-fighting).  `radius_m = 14 m` covers the contiguous sub-0.5 m basin area.

### Render (`frontend/src/assets/island.js`, `frontend/src/world-layout.js`)

**`createLakeSurface({ cx, cy, surfaceZ, radius, segments })`** (island.js)  
Procedural circular water disk using `LAKE_MAT` (0x2e6f9e, transparent 0.82,
polygon-offset) — identical material to the sea plane and rivers.  No physics
colliders; crash detection is handled by `LakeRegion`.

**`LAKE_MAT`** exported from island.js and re-used by the barrel
(`world-assets.js` already does `export * from './assets/island.js'`).

**Placement** (world-layout.js)  
Lake added after the main layout pass.  Returned as `inlandLakes: [...]` in the
`buildWorldLayout()` result — separate from `group` so the transparent mesh
bypasses the static-mesh merge bucket and renders after the opaque terrain.

**Scene attachment** (main.js, filterlab/main.js)  
Both callers check `layout.inlandLakes` and add each lake group directly to
`renderer.scene`.

---

## Quality gates

| Gate | Result |
|------|--------|
| `cargo test` | **314 passed, 0 failed** |
| `npm test` (vitest) | **872 passed, 0 failed** |
| `npm run build` | **clean** (0 errors, 0 warnings) |

---

## New tests

**world.rs (6 new):**
- `test_lake_region_contains` — contains/boundary/outside logic
- `test_splash_level_at_returns_ocean_outside_lake` — ocean fallback
- `test_splash_level_at_returns_lake_surface_inside` — lake surface returned inside disk, ocean outside
- `test_lake_surface_above_basin_floor` — surface_z invariant
- `test_lake_is_inland_not_open_sea` — r < SHORE_START_M, not deep seafloor
- `test_flat_terrain_has_no_lakes` — flat() has no lake regions

**realistic.rs (3 new):**
- `test_inland_lake_soft_touch_crashes` — 0.5 m/s landing in the lake crashes
- `test_outside_lake_soft_touch_survives` — same speed on spawn pad does not crash
- `test_ocean_splash_still_crashes` — regression for existing ocean behavior

---

## Goldens re-pinned

None.  The `Terrain` heights grid is unchanged (no modification to
`analytic_height`); only the `lakes` field added to the serialized struct.
`Terrain::generate()` is deterministic as before (`test_terrain_is_deterministic`
passes).  No fingerprint or world-collision goldens were touched.

---

## Sea/ocean behavior preserved

- `water_level_m` is still the fallback in `splash_level_at` for all points
  outside a lake disk.
- The `test_splashdown_always_crashes` existing test (open sea at `(0, 295)`)
  passes unchanged.
- The new `test_ocean_splash_still_crashes` test covers the same regression
  explicitly from the per-lake test suite.

---

## Commits

| Hash | Summary |
|------|---------|
| `beddf4e` | feat(inland-water): add LakeRegion physics + per-lake splash detection |
| `a30725e` | feat(inland-water): render one inland lake at its own local level |
| `9f887f0` | test(inland-water): integration tests for lake splash in realistic physics |

---

## Deferred (phase 2+)

- Rivers flowing into the lake
- Multiple lakes at different elevations
- Waterfalls
- Lake shoreline dressing (reeds, rocks, dock placement)
- Dynamic lake fill based on terrain basin detection rather than baked constants
