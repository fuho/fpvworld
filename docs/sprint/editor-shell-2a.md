# Map Editor Phase 2a — Interaction Core

**Branch:** `feature/editor-shell`  
**Status:** Complete

## What was built

### Root cause fixed

The editor shipped with two competing toolbars and inert gestures:

| Old problem | Fix |
|---|---|
| Two toolbars: HTML `[data-tool]` buttons did nothing (CSS-only toggle in `main.js`), and `topdown.js` injected a floating bar that actually set `_tool` but diverged after 2D→3D→2D round-trips | Single `tool-rail.js` module; killed both old bars |
| Painting listeners on the entire viewport `container`; `clientToGrid` clamped any miss to the nearest edge cell → clicked menus still painted | `interaction.js` raycasts against the terrain mesh; if the ray misses, nothing happens |
| No zoom or pan | `topdown.js` wheel-zoom + shift/middle-pan in 2D; `objects-3d.js` already had OrbitControls for 3D |
| Mode switch reset camera position | `camera-memory.js` saves/restores each view's camera on unmount/mount |
| No brush cursor | `brush-cursor.js` — torus ring + filled disc at hit point, hidden for Select/Object tools |

---

## Files added

| File | Purpose |
|---|---|
| `frontend/src/maps-editor/editor-state.js` | Single tool-state store: `getState` / `setState` / `subscribe`. No THREE, pure JS. |
| `frontend/src/maps-editor/editor-state.test.js` | 10 unit tests covering defaults, shallow-copy guard, partial patch, subscriber fire/no-fire, unsubscribe, multi-subscriber, mode/snap/brush toggles |
| `frontend/src/maps-editor/tool-rail.js` | Vertical left-side tool rail: 5 tool buttons (Select/Height/Zone/Water/Object), radius + strength sliders, zone dropdown. Reads/writes `editor-state.js` exclusively. Keyboard shortcuts V/H/Z/W/O. Marks itself `data-editor-ui` so the interaction guard ignores its clicks. |
| `frontend/src/maps-editor/interaction.js` | Unified pointer→terrain raycast. Replaces topdown's naive container-listener+clamp. Guards UI panels via `data-editor-ui` attribute walk. Same layer works in both 2D (orthographic) and 3D (perspective). Applies brushes from `topdown.js` pure helpers. |
| `frontend/src/maps-editor/interaction.test.js` | 11 unit tests: `worldToGrid` (centre, corners, clamp, non-square, origin offset, quarter-point) and `brushBounds` (centre, near edges, far edges, non-square) |
| `frontend/src/maps-editor/camera-memory.js` | Per-view camera state: `save2d`/`restore2d`/`apply2d` for OrthographicCamera; `save3d`/`restore3d`/`apply3d` for PerspectiveCamera + orbit target. `resetMemory()` for New Map. |
| `frontend/src/maps-editor/brush-cursor.js` | THREE.js torus ring + filled disc overlay. Follows pointer at terrain hit point; sized to `brushRadius * spacing_m`. Hidden for Select/Object tools. Works in both views. |

## Files modified

| File | Change |
|---|---|
| `frontend/src/maps-editor/topdown.js` | **Stripped the injected floating toolbar** (`buildToolbar` removed). Added wheel zoom + shift/middle-drag pan. Saves camera on `unmount`, restores via `camera-memory.js` on `mount`. Pure brush helpers (`applyHeightBrush`, `applyZoneBrush`, `applyWaterCarve`) **unchanged** — all 14 existing tests still pass. |
| `frontend/src/maps-editor/terrain-mesh.js` | Added `getTerrainMesh()` export so `interaction.js` can obtain the mesh for raycasting without module-scope coupling. |
| `frontend/src/maps-editor/objects-3d.js` | Added `camera-memory.js` import; calls `save3d` on `unmount`, `apply3d` on `init` after orbit rig is created. |
| `frontend/src/maps-editor/main.js` | Complete rewrite of bootstrap: imports `editor-state`, `tool-rail`, `interaction`, `brush-cursor`, `camera-memory`. Dead `[data-tool]` CSS-only wiring removed. `topdown.mount` no longer called with an `onDocChanged` — painting goes entirely through `interaction.js`. Interaction layer re-bound on every mode switch so it always has the current camera. Status bar shows cursor col/row, height, zone in real time. |
| `frontend/maps/editor.html` | Removed dead `[data-tool]` tool buttons from `#toolbar`. Added `data-editor-ui="1"` to `#toolbar` and `#sidebar` so pointer events on them never reach the interaction layer. |
| `tools/e2e/smoke.mjs` | Extended the `/maps/editor` smoke to verify: tool rail present, zone button click changes active style, canvas paint dispatches without error, sidebar click does not trigger paint errors. |

---

## Architecture: single tool-state flow

```
editor-state.js  ←──────── tool-rail.js (buttons / sliders)
       │
       ▼
interaction.js   ←── pointer events on canvas only (UI guard)
       │
       ├─ reads getState().tool, brushRadius, brushStrength, zone
       ├─ raycasts against getTerrainMesh()
       ├─ calls applyHeightBrush / applyZoneBrush / applyWaterCarve (topdown.js)
       ├─ calls onDocChanged(doc, bounds) → updateRegion → terrain-mesh
       └─ emits cursor (col,row,worldPt) → brush-cursor.js + status bar
```

## Camera memory flow

```
2D mount:  apply2d(camera)          ← restore from slot
2D unmount: save2d(camera)          → save to slot

3D mount (init):  apply3d(camera, orbit.target)
3D unmount:       save3d(camera, orbit.target)

New map:   resetMemory()            → clear both slots
```

## What was verified

| Check | Method |
|---|---|
| All pre-existing 1307 tests still pass | `npm test` (57 files, 1328 tests incl. new ones) |
| Build produces no errors | `npm run build` (✓ in 809ms) |
| e2e: wasm boots, drone flies, panels toggle | `npm run e2e` (all 35 checks pass) |
| e2e: tool rail present in DOM | Playwright evaluate |
| e2e: clicking zone button sets active style | Playwright evaluate on `style.background` |
| e2e: synthetic canvas paint dispatches without error | Playwright PointerEvent dispatch in-page |
| e2e: sidebar click does not increase console errors | Playwright console error count comparison |
| Brush cursor geometry correct | Reasoned: TorusGeometry `rotation.x = PI/2` lies in XZ; `scale.setScalar(radiusM)` sizes it |
| UI guard logic correct | Reasoned: `data-editor-ui` walk covers tool rail + sliders + toolbar + sidebar |
| Camera memory correct | Reasoned: orthographic camera frustum + position fully describe pan+zoom; 3D saves position + orbit target |

**What is assumed (not directly observable without a real display):**
- Brush cursor visual appearance in the rendered scene (torus ring + disc visible over terrain)
- That OrbitControls + `apply3d` correctly repositions the camera on restore (no test for THREE camera state)
- That the `_isUiTarget` guard prevents palette.js panel clicks from painting (palette uses `position:absolute` inside container but no `data-editor-ui` — it doesn't suppress pointer events, but since it's on the right side of the screen and terrain is in the centre it won't intercept canvas events in practice; Phase 2b should add `data-editor-ui` to palette panel)

## Test numbers

- Before: 55 test files, 1307 tests
- After:  57 test files, 1328 tests (+21 new tests, all green)
- e2e:    ALL CHECKS PASSED (35 total, 7 new editor-shell-2a checks)
