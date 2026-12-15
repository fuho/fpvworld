# Map Editor and the MapDoc Format

The map editor (`/maps/editor`, HTML at `frontend/maps/editor.html`) is a
browser-based terrain sculpting and object placement tool. It operates on a
single in-memory document (`MapDoc`) that is the sole source of truth for all
editor state, is handed off verbatim to the Rust sim, and serialises to a
portable JSON file.

Source files covered:

- `frontend/src/maps-editor/map-doc.js` — MapDoc model and I/O
- `frontend/src/maps-editor/main.js` — editor bootstrap and orchestration
- `frontend/src/maps-editor/interaction.js` — pointer→terrain raycast painting
- `frontend/src/maps-editor/objects-3d.js` — 3D gizmo and object placement
- `frontend/src/maps-editor/procedural-to-mapdoc.js` — built-in world converters
- `frontend/src/maps-editor/send-to-race.js` — MapDoc → race course export
- `frontend/src/maps-editor/proc-gen.js` — procedural terrain fBm generator

---

## MapDoc model (`map-doc.js`)

### Schema

`createMap(opts)` returns a plain JS object with these fields (all locked by
`WORLD-EDITORS-INTERFACE.md`):

| Field | Type | Description |
|---|---|---|
| `name` | `string` | Human-readable map name. Default `'Untitled'`. |
| `origin` | `{lat, lon, alt_m, x_m, y_m}` | Geo/local-frame origin. Unused fields default to `null`/`0`. |
| `width_m` | `number` | Map width in metres along the east (X) axis. Default 512. |
| `height_m` | `number` | Map depth in metres along the north (Z) axis. Default 512. |
| `spacing_m` | `number` | Distance between adjacent grid samples. Default 2. |
| `cols` | `number` | `Math.round(width_m / spacing_m) + 1` |
| `rows` | `number` | `Math.round(height_m / spacing_m) + 1` |
| `heights` | `Float32Array` | Row-major `cols × rows` array of altitude values in metres. All zeros on construction. |
| `zones` | `Uint8Array` | Same length as `heights`. Each cell is a `ZONE` enum value. All `GRASS (0)` on construction. |
| `water_level_m` | `number` | Altitude of the water plane. Default 0. |
| `objects` | `Object[]` | World objects placed on the map. |

#### Grid indexing

Col 0 is the west edge (negative-X world). Flat index:
`idx(doc, col, row) = row * doc.cols + col` (map-doc.js:109).

**Row 0 convention:** `map-doc.js` documents row 0 as the north edge, but
`proc-gen.js` and `procedural-to-mapdoc.js` both compute row 0 as the south
edge (`wy = -halfH + r * spacing_m`, so row 0 → southernmost latitude).
Callers should treat row 0 as the **south** edge to match the generator and
converter code.

#### ZONE values

```js
ZONE = { GRASS: 0, SAND: 1, WATER: 2, GRAVEL: 3, ROCKS: 4 }
```

#### Object record shape

```js
{
  generator: string,   // world-asset generator id (e.g. 'building', 'square_gate')
  seed:      number,   // integer, makes the generator deterministic
  params:    Object,   // generator-specific overrides (may be {})
  x:         number,   // physics east (metres)
  y:         number,   // physics north (metres)
  z:         number,   // physics altitude (metres)
  yaw:       number,   // rotation about up-axis (radians)
  scale:     number,   // uniform scale factor
}
```

Object CRUD is via `addObject`, `removeObject`, `updateObject`
(map-doc.js:172–196). `removeObject` splices the array, which shifts all
subsequent indices — callers that hold cached indices must refresh them.

### JSON and file I/O

`toJSON(doc)` produces a version-tagged plain object (version 2). Typed arrays
(`Float32Array`, `Uint8Array`) are serialised as regular JS arrays via
`Array.from`. `fromJSON(raw)` reconstructs typed arrays and validates length.

**v1 → v2 migration** (map-doc.js:239): v1 documents carry `size_m` +
`samples` (square-only). Migration promotes them to `width_m = height_m =
size_m` and `cols = rows = samples`, inserting a default-zero origin. Any
other version throws.

- `saveLocal(doc, key?)` — writes to `localStorage` under the key
  `fpvsim.mapdoc.<key|doc.name>`. Returns `false` on quota/block failure.
- `loadLocal(key)` — reads and deserialises; returns `null` on missing key or
  corrupt JSON.
- `toFile(doc, filename?)` — triggers a browser download named
  `<doc.name>.map.json` (or the supplied name).
- `fromFile(file)` — reads a `File` object asynchronously; returns
  `Promise<MapDoc>`.

### `toTerrainSpec` — handoff to Rust

`toTerrainSpec(doc)` (map-doc.js:393) converts a MapDoc to the shape that
the Rust `set_terrain_from_json` function accepts:

```
{
  width_m, height_m, spacing_m, cols, rows,
  heights: number[],    // row-major, metres
  water_level_m: number,
  origin: { lat, lon, alt_m, x_m, y_m },
  lakes:   [],          // reserved (always empty)
  rivers:  [],          // reserved (always empty)
}
```

The `zones` array is intentionally omitted from `TerrainSpec` — zones are
editor-only metadata for painting and zone-autoassignment; the Rust sim uses
heights and water level only.

---

## Procedural terrain generator (`proc-gen.js`)

`generateTerrain(doc, params)` is a pure function that produces new
`Float32Array` (heights) and `Uint8Array` (zones) without mutating the doc.
`applyProcGen(doc, params)` writes the result into the doc in-place and also
updates `doc.water_level_m`.

### Algorithm

Fractional Brownian motion (fBm) over a 256×256 value-noise lattice. The
lattice uses xorshift32 seeded with `seed ^ 0xdeadbeef`, and bicubic Hermite
interpolation for C1 continuity (proc-gen.js:74). The fBm accumulates
`octaves` layers, each at `lacunarity × frequency` and `persistence × amplitude`,
then normalises to ~`[-1, 1]`.

Output mapping:  
`h = water_level_m + (fbm_sample + 1) * 0.5 * amplitude`

### Beach flattening

When `flatten_beach: true`, cells in the 0–3 m band above `water_level_m` are
compressed to 0–1.2 m using a quadratic ease (`above² × (1.2/9)`), giving a
gradual shoreline instead of cliff edges (proc-gen.js:191).

### Auto-zone assignment

When `zone_auto: true`, zones are assigned by altitude above `water_level_m`:

| Condition | Zone |
|---|---|
| at or below `water_level_m` | WATER |
| < 1.5 m above | SAND |
| < 8.0 m above | GRASS |
| < 18.0 m above | GRAVEL |
| >= 18.0 m above | ROCKS |

### Default parameters

```js
DEFAULT_PROC_PARAMS = {
  seed: 42, frequency: 0.004, octaves: 5,
  persistence: 0.5, lacunarity: 2.0, amplitude: 28,
  water_level_m: -1.0, flatten_beach: true, zone_auto: true,
}
```

At default frequency `0.004` and map size 512 m, the base noise has a period
of ~250 m.

---

## Editor bootstrap (`main.js`)

`init(opts)` is called immediately when the module is imported (main.js:703).
The editor is structured around a single module-level `activeDoc` (the live
MapDoc) and a `mode` variable (`'2d'` | `'3d'`).

### Startup sequence

1. **Scene setup** — `THREE.Scene` with fog `(0x050709, 800, 2000)`, ambient
   + directional light, and a `GridHelper (size 512, 64 divisions)` with
   `depthTest:false` / `renderOrder:999` so it floats above terrain. Grid
   visibility is persisted in `localStorage` at key `fpvsim.editor.grid`.

2. **Renderer** — `THREE.WebGLRenderer` with `antialias:true`, pixel ratio
   clamped to 2, shadow maps enabled.

3. **Default document** — `createMap({ name:'New Map', width_m:512,
   height_m:512, spacing_m:2 })`.

4. **Terrain mesh** — `rebuild(activeDoc, scene)` (terrain-mesh.js). The
   terrain mesh is the sole raycasting target for all painting.

5. **2D mode** — `TopDown.mount(container, activeDoc, scene, null)` as the
   initial view. The ortho camera is owned by topdown.js.

6. **Unified interaction** — `mountInteraction(...)` binds pointer listeners
   and connects `_onDocChanged`.

7. **Palette** — `Palette.buildPalette(container)` constructs the object
   generator palette and registers it with objects-3d via
   `Objects3D.registerPalette(Palette)`.

8. **Side panels** — toolbar buttons, menu bar, map-properties panel,
   proc-gen panel, object outliner, and help panel are all mounted in `init`.

9. **Render loop** — `_animate()` runs `requestAnimationFrame` indefinitely.
   In 2D mode it renders `TopDown.getCamera()`; in 3D it calls
   `Objects3D.update()` (which ticks orbit controls + gizmo) then renders
   `Objects3D.getCamera()`.

### `_setMode(container, newMode)`

Switching modes (main.js:459):

1. Unmount the old camera system (TopDown or Objects3D).
2. Set `mode` and call `setState({ mode })`.
3. Mount the new system. In 3D mode `Objects3D.mount` is passed the shared
   `renderer` so orbit controls can attach to its DOM element.
4. Call `_mountInteraction(container)` to rebind interaction to the new
   camera.
5. Call `_applyOrbitMode()` to set the left-drag orbit state for the current
   tool.

### `_onDocChanged(doc, dirtyBounds?)`

Called by the interaction layer after every paint stroke (main.js:443).

- If `dirtyBounds` is present, calls `updateRegion(doc, scene, dirtyBounds)`
  (partial terrain-mesh update, cheaper than a full rebuild).
- Otherwise calls `rebuild(doc, scene)` (full rebuild).
- Updates the terrain mesh reference in `_interaction` and `Objects3D` after
  every call (both partial and full), because `rebuild` may replace the mesh object.

### `_wireToolbar`

Wires six HTML buttons:

- **New** — creates a fresh 512×512 m doc, clears objects, rebuilds terrain,
  remounts TopDown if in 2D, refreshes all panels.
- **Save** — calls `saveLocal(activeDoc)`, shows a toast.
- **Export** — calls `toFile(activeDoc)`.
- **Load** — hidden `<input type="file" accept=".json,.map.json">`. On change,
  calls `fromFile(file)`, rebuilds terrain, respawns objects via
  `Objects3D.spawnFromDoc`, refreshes panels.
- **Toggle Mode** — switches between `'2d'` and `'3d'` by calling `_setMode`.
- **Test Fly** — hides editor UI (`#toolbar`, `#sidebar`, `#editor-menu-bar`,
  `[data-editor-ui]`), cancels the render loop, and calls `startTestFly`.
  On exit, restores the UI and restarts `_animate`.

### Orbit-vs-paint arbitration

Paint tools (`raise`, `lower`, `flatten`, `smooth`, `plateau`, `zone`) must
own the left mouse button. Object/select/scatter tools restore left-drag orbit.
`_applyOrbitMode()` (main.js:319) calls `Objects3D.setLeftDragOrbit(bool)`.
This sets `orbitControls.mouseButtons.LEFT` to `THREE.MOUSE.ROTATE` or `null`
rather than disabling controls entirely, avoiding a race with OrbitControls'
own `pointerdown` listener and preserving right/middle-button orbit at all
times.

### Coordinate conversion: MapDoc ↔ Three.js

Throughout main.js and objects-3d.js, the physics frame (MapDoc) maps to
Three.js as follows:

| MapDoc (physics) | Three.js |
|---|---|
| `x` (east) | `position.x` |
| `y` (north) | `position.z` (negated: `y = -position.z`) |
| `z` (altitude) | `position.y` |

Placing an object: `docObj.x = pt.x`, `docObj.y = -pt.z`, `docObj.z = pt.y`
(objects-3d.js:241–243). Loading back: `pos = new THREE.Vector3(o.x, o.z, -o.y)`
(objects-3d.js:340). Focusing in 2D camera: `wx = obj.x, wz = -obj.y`
(main.js:348).

---

## Painting and interaction (`interaction.js`)

`mountInteraction(canvas, doc, scene, terrainMesh, camera, onDocChanged, opts)`
installs pointer listeners on the canvas and returns a handle with
`{ updateCamera, updateDoc, updateTerrain, dispose }`. It supports both
`OrthographicCamera` (2D mode) and `PerspectiveCamera` (3D mode) with
identical pointer event wiring.

### Raycast unification

`_raycastHit(e)` (interaction.js:334) detects the camera type:

- **OrthographicCamera** — uses `_raycastGroundPlaneOrtho`: unprojecting the
  NDC point to world space on the near plane, then solving for `Y = 0` (the
  ground plane), and sampling the heightfield at the resulting `(col, row)` to
  lift the Y coordinate above terrain. This is O(1) vs. the O(triangles) mesh
  raycast and avoids perspective distortion in the top-down view.
- **PerspectiveCamera** — uses `raycastTerrain(ndc, camera, mesh, rc)`, a
  standard `THREE.Raycaster.intersectObject` against the terrain mesh.

UI panels are excluded via `_isUiTarget(e.target)`: the listener walks the DOM
ancestor chain looking for `[data-editor-ui]` and discards events that hit
editor chrome.

### Paint stroke lifecycle

- `pointerdown` (left button only) sets `_painting = true` and calls
  `_handlePointer`.
- `pointermove` while `_painting` calls `_handlePointer` directly (for
  responsiveness). When not painting, cursor-only updates are throttled to
  one `requestAnimationFrame` per batch of `mousemove` micro-events
  (interaction.js:163).
- `pointerup` / `pointerleave` sets `_painting = false` and calls
  `_onOrbitEnable?.()` to hand orbit control back to Objects3D.

### Flatten stroke state

At `pointerdown` with the `flatten` tool, a mode is chosen and frozen for the
whole stroke (interaction.js:131):

- **Shift held** → `_flattenRolling = true`: `applyFlattenBrush` uses a
  rolling brush-average each call (null target).
- **Shift not held** → `_flattenRolling = false`: the height at the first
  sample is frozen as `_flattenTarget` and passed to every subsequent call in
  the stroke.

### Plateau eyedropper

`Ctrl/Cmd + click` in plateau tool mode samples the terrain height at the
cursor into `editor-state.brushTargetHeight` without starting a paint stroke
(interaction.js:121). Normal clicks then paint the stored target.

### Brush bounds

`brushBounds(doc, col, row, radius)` (interaction.js:303) returns
`{ colMin, colMax, rowMin, rowMax }` clamped to grid edges. Passed as
`dirtyBounds` to `onDocChanged` so the terrain mesh can do a partial update.

### Object and scatter tools

- **object** tool: fires `onObjectPlace(worldPoint)` only once per click (not
  per drag). Sets `_painting = false` immediately after to prevent
  repeats (interaction.js:405).
- **scatter** tool: calls `computeScatterPoints(cx, cz, radius, density, seed)`
  (from scatter.js) with a fresh random seed per click, then fires
  `onScatterPlace(worldPoint, pts)`. Also fires only once per click
  (interaction.js:416).

### Exported pure helpers (unit-testable, no DOM)

- `snapAxis(value, origin, spacing_m)` — snaps one coordinate to the nearest
  grid multiple.
- `snapToGrid(point, doc)` — snaps XZ in-place; Y is not modified.
- `worldToGrid(worldPoint, doc)` — converts world-space XZ to
  `{ col, row }`, clamped to `[0, cols-1]` × `[0, rows-1]`.
- `raycastTerrain(ndc, camera, mesh, rc)` — thin wrapper around
  `Raycaster.intersectObject`.
- `brushBounds(doc, col, row, radius)` — dirty region for partial mesh updates.

---

## 3D object transform (`objects-3d.js`)

### Lifecycle

- `mount(container, doc, scene, camera, renderer)` — creates a 60° perspective
  camera at `(0, 120, 200)`, an OrbitControls rig (max distance 2000 m),
  restores the camera from `camera-memory.js`, and wires click + keydown
  listeners and gizmo drag handlers.
- `unmount()` — saves camera state to `camera-memory.js`, removes listeners,
  clears `_dragState`.
- `setDoc(doc)` / `setTerrainMesh(mesh)` — keep module refs current even when
  the 3D scene is not mounted (2D placement + delete go through this module).

### Gizmo drag state machine

The transform gizmo is a Three.js scene object created by
`createTransformGizmo` (edit-core.js). Dragging a handle:

1. `_onGizmoPointerDown` raycasts against `_gizmo.root` children. Handles are
   identified by their material hex color:
   - `0xff3333` → X translate
   - `0x33ff33` → Y translate
   - `0x3399ff` → Z translate
   - `0xffff00` → yaw rotate
   - `0xffffff` → scale
2. On hit, the DOM element captures the pointer (`setPointerCapture`), orbit is
   disabled (`_orbitRig.controls.enabled = false`), and `_dragState` is set
   with the handle name and last cursor position.
3. `_onGizmoPointerMove` accumulates pixel deltas and fires
   `_gizmo._fireChange(type, delta)`:
   - Translate: 0.5 world units / pixel.
   - Rotate: 0.01 radians / pixel (horizontal only).
   - Scale: 0.005 scale units / pixel (diagonal: `dx - dy`).
4. `_onGizmoPointerUp` clears `_dragState` and re-enables orbit.

`_gizmo.onChange(type, delta)` applies the delta to the selected group's
transform and writes back to `doc.objects[_selectedIndex]` via `updateObject`
(objects-3d.js:100–128). The Three.js↔physics frame conversion for translate:
`docObj.x = group.position.x`, `docObj.y = -group.position.z`,
`docObj.z = group.position.y`.

### Object placement

`placeObjectAt(position, doc, scene)` (called by the 2D interaction layer) and
the `_onClick` handler (in 3D mode) both:

1. Query `getActiveGenerator()` from the registered palette.
2. Optionally snap `position.xz` to the grid via `snapToGrid`.
3. Build a `docObj` record, call `addObject(doc, docObj)`, then `_spawnGroup`.
4. Return the new doc index.

### `_spawnGroup`

Creates a `THREE.Group` containing the generator's output object (or an orange
fallback box on failure), positions it, stamps `userData.docIndex` on the group
and all descendants for hit-testing, and adds it to the scene. Keeps a
`_objectGroups: Map<docIndex, { group }>` registry.

### Index re-keying after delete

`_deleteAt(index)` calls `removeObject(doc, index)` (which splices the array),
then `_rebuildIndexMap()`. The re-key matches each group to its new doc index
by comparing `group.position` against `doc.objects[i].x` and `doc.objects[i].z`
(within 0.01 m tolerance). This works because positions are
authoritative and not reused. Groups that fail to match are orphaned silently.

### Key bindings (in 3D mode)

`T` → translate gizmo, `R` → rotate gizmo, `S` → scale gizmo,
`Delete`/`Backspace` → delete selected object. Ignored when focus is inside
`INPUT`, `TEXTAREA`, or `SELECT`.

### `setLeftDragOrbit(enabled)`

Sets `_orbitRig.controls.mouseButtons.LEFT` to `THREE.MOUSE.ROTATE` (enabled)
or `null` (disabled). Does not touch `controls.enabled`, so right/middle orbit
and pan remain available during painting.

---

## Procedural → MapDoc (`procedural-to-mapdoc.js`)

### Three built-in worlds

`loadBuiltInWorld(worldId, sim)` dispatches to one of:

| `worldId` | Function | Terrain source |
|---|---|---|
| `'world'` | `convertWorld(sim)` | `sim.get_terrain()` (Rust WASM) |
| `'bando'` | `convertBando()` | Flat (all zeros), 400 × 400 m |
| `'canyon'` | `convertCanyon()` | Flat (all zeros), 300 × 300 m |

### `convertWorld(sim)` — Island World

Creates a 512 × 512 m doc (`spacing_m: 2`, `water_level_m: -1.0`) and then:

1. **Heights** — calls `sim.get_terrain()` (serialised from Rust via
   `serde_wasm_bindgen`) and passes the result to `applySimTerrain`. The Rust
   noise is authoritative; heights are never regenerated in JS.

2. **Bilinear resampling** (procedural-to-mapdoc.js:92) — if the sim terrain
   grid differs from the doc grid (different `cols`/`rows` or `spacing_m`),
   each doc grid point is mapped to fractional sim-grid coordinates and
   bilinearly interpolated from the four surrounding sim samples. Both grids
   are centred on `(0, 0)` in the physics frame.

3. **Zone hints** — three inland lakes (`cx/cy` in physics metres, radius in
   metres) are painted as `ZONE.WATER` circles:
   - `(-96, -108, r=14)`
   - `(30, 120, r=12)`
   - `(150, 104, r=10)`

4. **Objects** — settlements, gates, flag pylons, water towers, containers,
   pipe tunnels, and a launch signpost are added as MapDoc object records
   mirroring the hardcoded layout in `world-layout.js`. Z values for most
   ground-level objects are 0 (the editor re-drapes them on load). Stacked
   objects carry their true lift (e.g. `z: 2.59` for a container stacked on
   another).

If `sim` is null or `sim.get_terrain()` throws, heights remain zero and a
warning is logged. The caller in main.js reads `window.__fpvSim` lazily to
avoid a hard WASM dependency at editor startup.

### `convertBando()` / `convertCanyon()`

Both call `makeFlatDoc` (zero heights) and populate `doc.objects` with static
records. Canyon gates are placed at `z: 3` (above flat ground); bando objects
are at `z: 0` except stacked containers (`z: 2.59`). Canyon tree groves use a
phyllotaxis spiral (`a = i * 2.39996`, `r = sqrt((i+0.5)/count) * radius`) for
even radial distribution.

---

## Send-to-race (`send-to-race.js`)

### Gate generator map

Three MapDoc object generators are recognised as race gates:

| Generator | Default `radius_m` | Default `tube_radius_m` | Role |
|---|---|---|---|
| `square_gate` | 1.5 | 0.08 | fly-through |
| `hoop_gate` | 1.5 | 0.08 | fly-through |
| `flag_pylon` | 0.3 | 0.05 | turn marker (`turnMarker: true`) |

### Validation (`validateMapForRace`)

Pure function (no DOM/WASM). Returns `{ ok: true }` or
`{ ok: false, reason: string }`. Rejection rules:

1. `doc.objects` is absent or empty of gate-generator objects.
2. Any gate object has a non-finite position component.
3. Fewer than `MIN_GATE_COUNT` (2) fly-through gates (turn markers excluded
   from count).

### Gate conversion (`mapDocToGates`)

Iterates `doc.objects` in insertion order (no spatial reordering). For each
gate-generator object:

- `center: [obj.x, obj.y, obj.z]` — MapDoc physics frame passed through
  unchanged (no coordinate transform needed; same frame as the race engine).
- `yaw_rad: obj.yaw` (defaults to 0 if non-finite).
- `type: 'flag'` for turn markers, `'square'` otherwise.
- Turn markers get `side: 'right'` (pilot can adjust in gate-editor after
  loading).

### Serialisation and persistence (`sendToRace`)

1. Validates via `validateMapForRace`.
2. Calls `buildRaceCourse(doc)` → `serializeCourse(name, gates)` from
   `gate-editor.js`, guaranteeing the envelope round-trips through
   `deserializeCourse`.
3. Reads the existing courses map from `localStorage[STORAGE_KEY]`, upserts
   the new course by name, and writes back. Upsert-by-name means re-sending
   the same map name overwrites the previous entry.
4. Returns `{ ok: true, courseName }` or `{ ok: false, reason }`.

In main.js, `sendToRace` is called from the menu bar's `onSendToRace` handler.
On success, a toast instructs the pilot to open the race picker (R key in the
sim) to start the course. The `store` parameter is injectable for unit tests.

---

## Cross-cutting invariants

- **Typed-array discipline** — `doc.heights` and `doc.zones` are always
  `Float32Array` and `Uint8Array` in memory. JSON round-trips go through
  `Array.from` on serialise and `.set(raw.heights)` on deserialise.
- **Doc identity** — the `activeDoc` variable in main.js is always replaced
  (never mutated structurally) on New/Load/LoadBuiltIn. All sub-modules receive
  the new reference via `Objects3D.setDoc` / `_interaction.updateDoc` /
  `_interaction.updateTerrain`.
- **No terrain-mesh caching beyond one frame** — after every `rebuild` or
  `updateRegion`, main.js calls `_interaction.updateTerrain(getTerrainMesh())`
  and `Objects3D.setTerrainMesh(getTerrainMesh())` because `rebuild` may
  replace the mesh object.
- **Test Fly isolation** — during Test Fly, `cancelAnimationFrame` stops the
  editor loop and `startTestFly` takes ownership of the shared renderer canvas.
  The editor loop is restarted in the `startTestFly` completion callback.
