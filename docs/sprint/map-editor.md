# Sprint: Map Editor

Branch: `feature/map-editor`  
Based on: `feature/world-editors` spine @ `299befc`  
Date: 2026-06-17

---

## What shipped

Full end-to-end map editor at `/maps/editor`:

| Capability | Module | Notes |
|---|---|---|
| MapDoc model — heightfield + zones + objects + JSON I/O | `src/maps-editor/map-doc.js` | Interface frozen on spine; full test suite in `map-doc.test.js` |
| Terrain mesh builder | `src/maps-editor/terrain-mesh.js` | THREE PlaneGeometry, vertex-colour zone painting, partial `updateRegion()` for perf |
| Top-down 2D editor | `src/maps-editor/topdown.js` | Orthographic camera, height-raise/lower/flatten brush, zone paint brush, water-carve brush |
| 3D object placement | `src/maps-editor/objects-3d.js` | Perspective orbit camera via edit-core, click-to-place, gizmo attach on select, T/R/S key mode switch, Delete to remove |
| Asset palette | `src/maps-editor/palette.js` | 7 generators: tree, rocks, building, container, square gate, hoop gate, flag pylon |
| Test-fly mode | `src/maps-editor/test-fly.js` | Pushes terrain via `set_terrain_from_json`, spawns **cinelog35** drone at 10 m, 1 kHz physics loop, Esc to return |
| Page shell | `frontend/maps/editor.html` | Dark-theme header + toolbar + viewport + sidebar + status bar |
| Bootstrap / orchestrator | `src/maps-editor/main.js` | 2D/3D toggle, New/Save/Export/Load file I/O, hide edit UI during test-fly |
| Rust WASM terrain setter | `rust/src/lib.rs` line 351, `rust/src/simulation.rs`, `rust/src/world.rs` | `set_terrain_from_json(&str) -> Result<(), JsValue>` — mirrors `set_world_colliders` |
| E2E smoke | `tools/e2e/smoke.mjs` | Added `/maps/editor` page load + no-console-error assertion + screenshot artifact |

---

## Files changed / added

```
rust/src/lib.rs            set_terrain_from_json wasm binding
rust/src/simulation.rs     Simulation::set_terrain_from_json impl
rust/src/world.rs          World terrain setter (stores heightfield + water level)
rust/pkg/                  wasm-pack output (pre-built; do not rebuild unless rust changes)

frontend/maps/editor.html  map editor HTML shell
frontend/src/maps-editor/
  main.js                  page bootstrap / orchestrator
  map-doc.js               MapDoc data model (frozen interface)
  map-doc.test.js          MapDoc unit tests (34 tests)
  terrain-mesh.js          THREE.js terrain + water plane builder
  terrain-mesh.test.js     pure-helper unit tests (9 tests)
  topdown.js               2D brush tools + orthographic camera + toolbar
  topdown.test.js          brush unit tests (10 tests)
  objects-3d.js            3D placement + orbit camera + gizmo
  palette.js               generator palette panel
  test-fly.js              physics loop + drone spawn + Esc overlay

tools/e2e/smoke.mjs        added map editor smoke section
```

---

## Test-fly craft

**cinelog35** — a stable cinewoop-style quad with forgiving rates, chosen because it
hovers predictably and is unlikely to flip on the first throttle input. This makes
test-fly immediately usable without any controller tuning.

The craft is referenced as a string id in `test-fly.js`; the Rust sim resolves it
through the existing drone library.

---

## Decisions

- **Rust WASM already rebuilt** — `rust/pkg/` contains the wasm-pack output from the
  prior agent run. Do not re-run `wasm-pack build` unless `rust/src/` changes.
- **No-forking rule upheld** — neither `edit-core/` nor `vite.config.js` was modified.
  Palette imports go through `../assets/` (spine's existing generators).
- **Uniform scale only** — gizmo `scale` mode in objects-3d.js is wired to the
  edit-core `createTransformGizmo` which only exposes uniform scale. The `scale`
  field in MapDoc is a single float per the frozen interface.
- **Collider extraction deferred** — `test-fly.js` passes an empty collider array;
  per-object collision hulls are a future enhancement (noted in source comment).
- **Visual drone readback deferred** — the test-fly physics loop advances the sim but
  does not update a renderer (the editor page has no Renderer instance). A future pass
  can wire `renderer.updateDrone` once the editor owns one.

---

## Follow-ups

- Wire drone position readback in test-fly into a mini HUD (position.z altitude strip).
- Implement right-click = lower in topdown.js height brush (currently only raise).
- Drag-to-transform in objects-3d (gizmo visual is attached; drag handler is not).
- Collider extraction from placed objects for test-fly physics.
- Undo/redo stack (edit-core has no history primitive yet; file an issue against spine).
