# Wave 6 — Rivers & Waterfalls (sprint/rivers)

**Branch:** `sprint/rivers`  
**Base commit:** `ff67fec` (integration HEAD, Waves 1-5)  
**Manager:** MANAGER R  

---

## What was built

### Phase 1 slice delivered: river + waterfall + splash physics + minimap

**Scope decision:** The `traceRiver` / `renderRiver` infrastructure already existed in `world-layout.js` from a prior wave (the river mesh was rendered but had no splash physics and no waterfall). This wave adds the three missing pieces:

1. **Splash physics** — `RiverSegment` OBB in Rust + WASM `add_river_segments` API
2. **Waterfall** — vertical water quad at each steep terrain drop (≥ 0.8 m)
3. **Minimap river line** — blue centerline polyline + bright dots at waterfall positions

---

## Files touched

### Rust
- `rust/src/world.rs` — Added `RiverSegment` struct (OBB: cx, cy, half_along, half_across, yaw_rad, surface_z), `Terrain.rivers` field, `Terrain::set_river_segments`, extended `splash_level_at` to check lake → river → ocean in order. 10 new unit tests.
- `rust/src/simulation.rs` — Added `Simulation::set_river_segments` which clones terrain, updates segments, re-shares Rc to all live drones.
- `rust/src/lib.rs` — Added `WasmSimulation::add_river_segments(json)` WASM binding.

### Frontend
- `frontend/src/world-layout.js` — Exported pure helpers (`riverWidthAt`, `riverTangentAt`, `buildRiverSegmentsFromTrace`, `findWaterfalls`, `WATERFALL_DROP_THRESHOLD_M`). Added `renderWaterfalls` (vertical double-sided quad per steep drop). Added `buildRiverSegments`. `buildWorldLayout` now returns `{ riverSegments, waterfalls }` for caller use (WASM registration + minimap).
- `frontend/src/minimap.js` — Added `COLOR_RIVER`, `COLOR_WATERFALL`. `drawMinimap` signature gains optional `riverData` arg; renders river centerline + waterfall dot markers.
- `frontend/src/rivers.test.js` — New: 28 tests for river pure helpers.
- `frontend/src/minimap.test.js` — +7 tests for river color constants + projection.

---

## Quality gate results

### `cargo test` (rust/)
```
test result: ok. 238 passed; 0 failed; 0 ignored
```
(was 225 before this wave; +13 from `world.rs` new tests + simulation integration)

All suites across integration test files: 238 + 16 + 2 + 15 + 4 + 1 + 1 + 1 + 10 + 23 + 14 = **325 total, 0 failed**

### `npm test` (frontend/)
```
Test Files  47 passed (47)
Tests       1099 passed (1099)
```
(was 1062 before; +37: 28 rivers.test.js + 7 minimap additions + 2 existing)

### `npm run build`
```
✓ built in ~700ms
```
No errors, no size regressions.

---

## Goldens re-pinned
None. `analytic_height` was not touched; terrain heightfield goldens are unchanged.

---

## Lakes / sea / existing splash status
- 3 existing `LakeRegion` tests all pass unchanged.
- `splash_level_at` still returns lake surface first (lake loop before river loop), so lake splash cannot be overridden by a co-located river segment.
- Sea (`water_level_m`) remains the global fallback — no change.

---

## Delivered
- [x] River mesh (already existed — not regressed)
- [x] Waterfall: vertical water quad at terrain drops ≥ 0.8 m
- [x] Splash physics: `RiverSegment` OBB → `splash_level_at` → crash on river contact
- [x] WASM `add_river_segments` API for caller to register segments
- [x] Minimap: river centerline + waterfall markers
- [x] Tests: 10 Rust + 35 JS new tests

## Deferred
- Multi-river / branching (later phase)
- Flow animation / scrolling UV
- Sound cue at waterfall (water audio system already exists, hookup deferred)
- Caller wiring: the JS caller (`main.js` or equivalent) needs to call `sim.add_river_segments(JSON.stringify(layout.riverSegments))` and pass `{ pts: layout.debug.river?.pts, waterfalls: layout.waterfalls }` to `drawMinimap`. The plumbing is ready; the call-site wiring is out of this epic's reserved files.

---

## Commits
- `19fe649` — feat(rivers/rust): RiverSegment splash detection + WASM add_river_segments
- `7af7c81` — feat(rivers/js): waterfall rendering, river segments export, minimap river line
