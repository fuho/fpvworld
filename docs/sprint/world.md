# EPIC-WORLD Sprint Changelog

## 2026-06-14 01:35 — Warehouse Bando scene + scene picker

### New files
- `frontend/src/assets/bando.js` — 5 new procedural generators:
  - `createConcreteColumn(seed, {height, radius})` — tapered column with plinth/capital + capsule collider
  - `createMetalGirder(seed, {length, height, width})` — I-beam running along Z, box collider
  - `createWarehouseShell(seed, {w, d, wallH, roofH})` — large warehouse shell with fly-through openings (front 50% wide, back 30% wide), 3 window holes per side wall, partially-collapsed roof (8×8 missing section), ridge beam, fascia beams; all structural elements collide
  - `createRustedPipe(seed, {length, radius})` — horizontal pipe prop on ground, capsule collider
  - `createDebrisPile(seed, {count, spread})` — scattered concrete/metal chunks, per-piece box colliders
- `frontend/src/bando-layout.js` — Warehouse Bando scene layout:
  - Flat ground (no terrain), 200×200 m compound centered on origin
  - 40×60 m warehouse shell + 8 interior concrete columns (2 rows of 4)
  - Race obstacles: 2 hoop gates, 1 square gate, 4 bando walls, 3 suspended metal girders at 2.5–4 m altitude
  - Perimeter chain-link fence (100×80 m), stacked containers, debris piles, dumpsters, barrels, pallets, traffic cones, rusted pipes, corner flag pylons
  - Returns `{ group, colliders, debug }` — all structural colliders registered
- `frontend/src/bando-layout.test.js` — 24 vitest tests:
  - `placeColliders` frame-transform math (4 tests)
  - `makeRng` determinism (3 tests)
  - All 5 bando generators: colliders present, correct frame conversions (10 tests)
  - `buildBandoLayout` integration: colliders > 0, valid shapes, substantial count ≥ 50 (5 tests)

### Modified files
- `frontend/src/world-assets.js` — added `export * from './assets/bando.js'` (barrel re-export)
- `frontend/src/asset-gallery.js` — registered 5 bando generators in new `bando` category, added `bando` to `CAT_ORDER`
- `frontend/src/main.js` — 2 additive lines: import `buildBandoLayout`; scene dispatch via `?scene=` URL param (default: island)
- `frontend/src/menu-bar.js` — added Scene picker items to World menu (`Scene: Island` / `Scene: Warehouse Bando`); onClick-only items navigate same tab
- `frontend/src/menu-bar.test.js` — updated test to allow `onClick`-only menu items (no action/href required)

### Acceptance verified
- New scene selectable at runtime: `World > Scene: Warehouse Bando` in menu reloads `?scene=bando`
- Bando scene renders via `buildBandoLayout` path in main.js
- Collider count > 0 confirmed by test (`buildBandoLayout` returns ≥ 50 colliders including warehouse walls, columns, gates, fences, props)
- `set_world_colliders` receives JSON of all colliders via existing path (no change to wasm-bridge)
- 5 new generators appear in `/library` gallery under `bando` category
- All 528 tests pass (23 test files including new bando-layout.test.js)
