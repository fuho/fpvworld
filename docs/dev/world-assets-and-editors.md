# World Assets & Editors (Dev)

Developer reference for the procedural asset/world pipeline, Blender part library,
map-editor architecture, and JS→Rust porting candidates.

---

## Procedural world-asset generators

### Category modules

Ten generator modules live in `frontend/src/assets/`. Each exports one or more
`create*` functions. A shared helper (`_kit.js`) provides the seeded RNG, flat-shaded
material palette, mesh factory, and the `placeColliders` transform.

| Module | Representative generators |
|--------|---------------------------|
| `bando.js` | `createConcreteColumn`, `createMetalGirder`, `createWarehouseShell` |
| `dressing.js` | `createBarrels`, `createPallets`, `createDumpster`, `createBillboard`, `createRoadSign` |
| `freestyle.js` | `createBandoWall`, `createDiveTube` |
| `infrastructure.js` | `createPowerPole`, `createWireSpan`, `createFence`, `createWaterTower`, `createBridge`, `createPipeTunnel`, `createStreetlight` |
| `island.js` | `createPalmTree`, `createDock`, `createSmallBoat`, `createLighthouse` |
| `nature.js` | `createTree`, `createRocks`, `createGrassField`, `createHayBales` |
| `props.js` | `createCrate`, `createFencePanel`, `createLampPost`, `createTyreStack` |
| `race.js` | `createSquareGate`, `createFlagPylon`, `createHoopGate`, `createLadderGate`, `createLimboGate` |
| `structures.js` | `createBuilding`, `createContainer`, `createCar` |
| `verticality.js` | `createChimney`, `createSmokestack`, `createAntennaTower`, `createCrane`, `createWindTurbine`, `createDutchWindmill` |

### Generator contract

Every generator returns `{ group, colliders }`:

- **`group`** — `THREE.Group` in the three.js frame (Y-up), local origin at ground
  level, facing −Z by default. Drop it directly into the scene and set
  `position` / `rotation.y` / `scale`.
- **`colliders`** — array of primitive shapes in the **physics frame** (X east, Y
  north, Z up), expressed relative to the asset origin:
  ```js
  { type: 'cylinder', a: [x,y,z], b: [x,y,z], radius, inner_radius: 0 }
  { type: 'capsule', a: [x,y,z], b: [x,y,z], radius }
  { type: 'sphere',  center: [x,y,z], radius }
  { type: 'box',     center: [x,y,z], half: [hx,hy,hz], yaw }
  ```

All randomness runs through a seeded mulberry32 RNG (exported as `makeRng` from
`_kit.js`), so an asset instance is fully described by `(generator, seed, params)`.

### Inspecting models

Open `/library` in Vite or `/assets.html` on a static host. Use ↑ and ↓ to
browse, / to filter, Space to orbit, F to frame, R to re-roll and 0 to reset.
Model (M) and Colliders (C) are independent. Click a type in the inspector
to isolate it and click again to restore all shapes. Press I to reopen the inspector.
The library uses the shared simulator window chrome and a single OrbitControls
camera. No generator or collision transform changes during automatic orbit.

The catalog marks four fixed previews (wire span, launch signpost, lake surface
and streetlight). A seeded generator may vary just paint or other details.
Dimensions are width × height × depth in metres. Each mesh, line or point node
counts as a component. Instances count the repeated copies of an instanced mesh.
Triangle and vertex counts include those copies. The preview triangles describe
the tessellated debug wires. Rust evaluates analytic solids, with no polygon mesh.
Bounds overhang measures maximum axis-aligned protrusion in metres, so also
inspect openings and recessed parts with the overlay. Some decorations and
turbine blades are fly-through. Gates used in races have separate scoring logic.

Choose boxes for rectangular solids, spheres for rounded volumes, capsules for
beams and cables, and finite cylinders for flat ends. A nonzero `inner_radius`
makes a cylinder into a pipe. Both endpoints lie at the centres of the flat
faces. Group primitives to form concave openings and tapered structures.
When adding a generator, register it in asset-catalog.js and run
`node tools/e2e/library.mjs` after building the frontend.

### How colliders reach the Rust sim

1. `world-layout.js` builds the full scene and accumulates a flat `colliders[]`
   array. For each placed asset it calls `placeColliders(asset.colliders, [px,py,z],
   yaw, scale)` (from `_kit.js`) to rotate and translate asset-local colliders into
   world coordinates.
2. `main.js` hands the array to Rust:
   ```js
   sim.set_world_colliders(JSON.stringify(layout.colliders));
   ```
   The call is guarded — if the method is missing from the WASM build a warning is
   logged and the sim degrades gracefully (no world colliders, drone still flies).
3. On the Rust side, `WasmSimulation::set_world_colliders` in `rust/src/lib.rs`
   (line 313) deserialises the JSON string and forwards the shapes to
   `Simulation::set_world_colliders` in `rust/src/simulation.rs` (line 185).

World helpers used during layout build:

- **`resample`** / **`footprintOf`** — extracted from `world-layout.js` into
  `frontend/src/world-layout-helpers.js` (clean seam; both ported candidates, see
  §JS→Rust below).
- **`sample_height(x, y)`** — bilinear height lookup, shipped in Rust as
  `WasmSimulation::sample_height` (`rust/src/lib.rs:432`); `world-layout.js`
  delegates to it via `simRef.sample_height(x, y)` when a sim reference is
  available, falling back to a JS bilinear closure for filterlab/standalone paths.

### Terrain handoff (map editor path)

The map editor uses a separate contract: `toTerrainSpec(doc)` → `set_terrain_from_json`
(Rust: `rust/src/lib.rs:401`). This replaces the heightfield in the physics world at
runtime and does not go through `set_world_colliders`. See
`frontend/src/WORLD-EDITORS-INTERFACE.md` for the full `TerrainSpec` JSON shape and
the `set_terrain_from_json` Rust signature.

---

## Asset wishlist / sourcing tags

**Source tags:**
- `[B]` — model parametrically in Blender (`assets/blender/parts/*.py`), export to
  `frontend/public/models/`.
- `[K]` — pull from a CC0 game kit (Kenney Nature Kit / Survival Kit / etc.).
  Do **not** hand-model these.

### Drone parts `[B]`

**Propellers** — all share `_prop.make_prop` (belly chord curve, pitch washout,
backward scimitar sweep via `SWEEP_DEG`/`SWEEP_EXP`, `TIP_CHORD_FRAC`):

| Status | File | Notes |
|--------|------|-------|
| Done | `prop_2blade.glb` | No current preset uses it; kept for racing |
| Done | `prop_3blade.glb` | Most presets (Air65, CineLog35, FT5 MKII, Nazgul5, Chimera7 Pro, Evoque F6, etc.) — 3 blades is the default; micro_whoop uses 4 |
| Done | `prop_4blade.glb` | Bullnose whoop type: blunt tip, mild sweep |
| Open | Whoop tri-blade variant | 31 mm blunt — Air65 |
| Open | Blur disc | Motion-blur swap for high-RPM rendering |

CW vs CCW props = same mesh mirrored (negative scale or spin direction); no separate
model needed.

**Motors:**

| Status | File | Notes |
|--------|------|-------|
| Done | `motor.glb` | Generic outrunner, origin at mounting base (sits at z=0, body extends +Z) |
| Open | Whoop motor variant | 0802/0803, bottom-mounted; scaling may suffice |

**Ducts / guards:**

| Status | File | Notes |
|--------|------|-------|
| Done | `duct.glb` | Revolved profile + intake lip; `DEPTH` param spans shallow whoop ring → deeper cinewhoop duct |
| Open | Prop guards / bumpers | Open-frame whoop option |

**Frame / structure** (all open — body + arms currently stay procedural):

- Whoop frame (injection-moulded, integrated ducts)
- 5" freestyle frame (carbon bottom plate + flat arms)
- 7" long-range frame (stretched-X carbon)
- Electronics stack (FC/ESC PCB sandwich + standoffs)

**Payload / electronics** (all open): LiPo pack, FPV camera + lens, camera
hood/canopy, VTX antenna, action cam, GPS module, XT30/XT60 connector, buzzer/capacitor.

### Track & gates `[B]` (all open)

Square race gate, round/hoop gate on stand, flag/banner gate, start/finish arch,
slalom pole + pennant, air gate (inflatable arch), tunnel/pipe, track markers
(arrows, numbered), safety netting, timing/launch tower.

### Environment props

**Course furniture / bando** `[K]`/`[B]`:
- `[K]` Wooden fencing + posts, pallets, crates, barrels, traffic cones, tires,
  shipping container, scaffolding/pipes
- `[B]` Bando shells — walls with window/door openings, graffiti/sponsor banner planes

**Nature scatter** `[K]` (Kenney Nature Kit — never hand-model): trees (pine +
deciduous), bushes/shrubs, grass tufts, rocks/boulders, logs/stumps.

**Scene / lighting**: sky HDRI/environment map, human figure for scale, picnic
table/bench.

---

## Blender parametric part-library

### File layout

```
assets/blender/
  parts/
    _prop.py          # shared make_prop helper (planform, washout, sweep, tip)
    prop_2blade.py
    prop_3blade.py
    prop_4blade.py
    duct.py
    motor.py
```

Source files are committed here; they are **not** shipped to the browser. Exported
`.glb` files land in `frontend/public/models/`, served by Vite at `/models/*` and
copied into `dist/` automatically. Currently exported:
`duct.glb`, `motor.glb`, `prop_2blade.glb`, `prop_3blade.glb`, `prop_4blade.glb`.

### Conventions

The renderer's drone `THREE.Group` is authored in the **physics body frame**
(`x = right`, `y = forward`, `z = up`). Parts must match:

- **Z-up.** Model Z-up in Blender and export glTF with Y-up conversion **off**
  (`export_yup=False`). The `.glb` keeps Blender's Z-up = physics body frame;
  three.js needs no per-part rotation fixup on load.
- **Meters.** Real-world scale.
- **Unit nominals** so the renderer can scale each part from config:
  - **Prop** — `1.0 m` diameter, lying in the XY plane, hub centred at the origin.
    The renderer scales by `prop.diameter_m` (× `RENDER_SCALE`).
  - **Motor** — modelled at nominal real size, origin at the **mounting base**
    (sits at `z = 0`, body extends +Z). The renderer scales uniformly to the
    wheelbase-derived motor size and places it at each motor position.
- **Apply transforms** before export. One root object per part, named for the file.

### Export flow

Each part script is self-contained: open the script in Blender's Scripting workspace
and press **Run Script** — the part appears in the viewport and the `.glb` is
(re)written in one go.

### Headless regeneration (CI-friendly)

```sh
/Applications/Blender.app/Contents/MacOS/Blender --background \
  --python assets/blender/parts/prop_3blade.py
```

Substitute the target script. No display required; safe to run in CI.

### Preview

```sh
blender --python assets/blender/render_preview.py
```

`render_preview.py` compensates the glTF importer's Y-up rotation so the top-down
view is correct. three.js loads Z-up data as-is at runtime — the preview script
correction is display-only.

---

## Map-editor / builder code map

Two editor pages share a frozen interface contract defined in
`frontend/src/WORLD-EDITORS-INTERFACE.md`.

| Page | Entry HTML | Main JS | URL |
|------|-----------|---------|-----|
| Map Editor | `frontend/maps/editor.html` | `frontend/src/maps-editor/main.js` | `/maps/editor` |
| 3D Object Builder | `frontend/builder.html` | `frontend/src/builder/main.js` | `/builder` |

**Directory ownership:**

```
frontend/src/
  maps-editor/    ← Map Editor team owns this
    main.js       (bootstrap — extend, do not replace)
    map-doc.js    (MapDoc model — frozen API)
  builder/        ← Builder team owns this
  edit-core/      ← Spine owns; neither team edits
    edit-core.js  (shared primitives — frozen API)
```

**`vite.config.js` is frozen** — routing and inputs must not be changed by either
team.

**`edit-core` public API** (see interface contract for full signatures):
`createOrbitRig`, `pick`, `createTransformGizmo`, `snapToGrid`, `snapToAnchor`,
`ndcFromEvent`.

**MapDoc** (`src/maps-editor/map-doc.js`) is the authoritative data model. Key API:
`createMap`, `idx`, `getHeight`/`setHeight`, `getZone`/`setZone`, `addObject`,
`removeObject`, `updateObject`, `toJSON`/`fromJSON`, `saveLocal`/`loadLocal`,
`toFile`/`fromFile`, `toTerrainSpec`.

For the full `MapDoc` shape, `ZONE` enum, `TerrainSpec` JSON contract, and Rust
`set_terrain_from_json` signature see
**[`frontend/src/WORLD-EDITORS-INTERFACE.md`](../../frontend/src/WORLD-EDITORS-INTERFACE.md)**.

---

## JS→Rust porting candidates

> Maintained as a live engineering candidate list. Human decision required before any
> port. Last updated: 2026-06-18.

### Ranked candidates

| Rank | Slug | Location | Status |
|------|------|----------|--------|
| 1 | `groundH-sampler` | `frontend/src/world-layout.js:60–66` | **SHIPPED** — `WasmSimulation::sample_height(x,y) -> f32` (`rust/src/lib.rs:432`); JS delegates to it when a sim ref is available, JS bilinear fallback retained for filterlab/standalone |
| 2 | `resample` | `frontend/src/world-layout-helpers.js` | Deferred — low urgency |
| 3 | `footprintOf` | `frontend/src/world-layout-helpers.js` | Deferred — bundle with collider pipeline if that ships |
| 4 | `placeColliders` | `frontend/src/assets/_kit.js:97` | Deferred — destabilising mid-loop |

### Candidate detail

**`groundH-sampler` (SHIPPED, wave 2, `42acd96`).**
Pure bilinear interpolation on `Float32Array` heightmap. WASM boundary cost is
near-zero (single `f32×2 → f32`, no array transfer). Terrain grid already held in
Rust (`heights`, `spacing_m`, `cols`, `width_m`). ~15 Rust lines.
Result: 2–5× faster layout build (~18 ms → ~4–9 ms median).

**`resample`.**
Piecewise arc-length integration. Pure float arithmetic; already extracted into
`world-layout-helpers.js` (clean seam). Primary benefit would be consolidating
procedural geometry math into Rust for eventual headless layout generation. Risk:
boundary requires `[[x,y]]` spline points — typed-array transfer or JSON
serialisation whose cost may erase the speed win.

**`footprintOf`.**
AABB from collider list. Negligible runtime win. Only useful if the entire collider
pipeline moves to Rust (`set_world_colliders` JSON round-trip eliminated).

**`placeColliders`.**
2D rigid-body transform (cos/sin per collider) at ~200–500 calls per layout. Current
layout time (~18 ms) is not a bottleneck. Moving it would require all 15 asset
generators to produce Rust-native collider lists or keep a JSON intermediary, and
would destabilise the asset pipeline unless done as a full collider-pipeline
migration.

### WASM boundary notes (apply to all candidates)

- **Rebuild cost:** every Rust change requires `wasm-pack build` in `rust/` to
  regenerate `rust/pkg/` (~30–90 s). JS hot-reload is lost for any moved code.
- **Debug ergonomics:** Rust panics surface as opaque WASM traps. `console_error_panic_hook`
  helps but is less ergonomic than JS stack traces.
- **Serialisation tax:** candidates that cross the boundary with arrays pay a
  per-call JSON or typed-array copy. For `groundH` (scalar args) this is zero cost.
  For `resample` (array of points) it must be measured before claiming a win.

## Painted land use and Alder Valley

Open /maps/editor.html and choose **File → Load built-in map ▸ Alder Valley**.
This editable 384 × 288 m example includes a carved river, two villages, a farm,
a depot and 13 ordered race frames. **File → Send to Race** stores it in My Courses.
Open /?customCourse=Alder%20Valley on the same origin to fly it.

* Press **U** to paint land use independently of terrain surfaces. On a blank map,
  try the example layout or paint two separate villages about 25 m in radius.
  A connected patch becomes a district. Reserve flight corridors between gates.
* Change seed, road style, density or power, then **Preview**. Use **Tab** to
  inspect the result in 3D. Apply or discard before saving or flying.
  Ctrl+Z / Ctrl+Y step through land paint and generated layers only.
* **Save** and **Open saved map** use browser storage keyed by name. Export
  JSON for a portable copy. Older maps open with empty land paint. Sculpting,
  surface changes and resizing invalidate the generated layer. Rebuild after
  terrain edits or moving manual objects. Check clearances in Test Fly.

The planner uses up to 16 settlement regions and 32 road searches, with dry
routing first and crossings up to 38 m. A failed connection produces a warning.
Placement and clearance checks are sampled. Painted water excludes development,
while the actual water plane depends on elevation. A gate reserves its vicinity,
not an entire flight leg. Explicitly paint the desired flight path to keep it clear.
The applied plan stores coordinates alongside the input paint so loading does
not require planning again. The editor and simulator share infrastructure-layout.js.

After building frontend/dist, run the following from the repository root.

    node tools/e2e/land-use.mjs
    node tools/e2e/fps.mjs
    node tools/e2e/fps.mjs alder

The FPS runs use fresh Chromium profiles. Each camera warms up for four seconds,
then records ten seconds of render intervals. The flyover moves the camera.
The separate flight-replay.test.js drives real controller inputs against WASM.
