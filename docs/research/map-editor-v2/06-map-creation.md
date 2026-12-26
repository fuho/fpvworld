# World Studio V2 · Map creation plan and precision audit

**16 December 2026** · Working tree based on `6408e1c`, including local edits · Recipe v2, generator 3 · [Repeat the measurements](precision-probe.mjs)

[Decision map](#decision-map) · [Project plan](#project-plan) · [Precision audit](#precision-audit) · [Ten operating steps](#ten-operating-steps) · [Technical contracts](#technical-contracts) · [Delivery backlog](#delivery-backlog) · [Verification](#verification)

**Choose spacing before committing to a town or a course.** Valley 42 produced 33 houses at 4 m spacing and 16 at 8 m with the same four requested sites. At maximum Map zoom an author can see nearly 149 screen pixels across a single 4 m interval in the example below. A small brush can still change zero heights. The first improvement should tell the author **what the next click will change**.

This guide covers `/maps/editor?v2`. It supersedes the older [six-tab walkthrough](04-workflow.md) for this checkout. Seven tabs edit one recipe. Steps 01, 02 and 10 cover work outside those tabs. The order and review criteria below are a suggested production process. The editor allows revisiting any stage. A **bake** is the generated landscape and plan for one recipe.

## Decision map

Read down for the usual path. Follow the return arrows when a test fails. The numbered sections below include a separate decision chart for each step.

```mermaid
flowchart TD
  A["01 · Start or recover project"] --> B["02 · Choose size and spacing"]
  B --> C["03 · Shape terrain"]
  C --> D["04 · Check drainage or choose dry land"]
  D --> E{"Room for the intended route?"}
  E -->|Wrong scale| B
  E -->|Wrong relief| C
  E -->|Yes| F["05 · Set habitat"]
  F --> G{"06 · Develop sites?"}
  G -->|Yes| H["Choose sites, routes and lots"]
  H --> I{"Access and capacity accepted?"}
  I -->|No| H
  G -->|Wilderness| J["07 · Apply local edits as needed"]
  I -->|Yes| J
  J -->|Changes relief or water| D
  J -->|Changes habitat or access| F
  J -->|Effects verified| K["08 · Review at map and flight scales"]
  K --> L{"09 · Intended flight?"}
  L -->|Free| M["Check free pad"]
  L -->|Timed| N["Check race start and gates"]
  M --> O{"Mode checks pass?"}
  N --> O
  O -->|No| L
  O -->|Yes| P["10 · Checkpoint, fly and reopen"]
  P -->|Route fails in flight| L
  P -->|Replay matches| Q(["Accepted revision + JSON"])
```

## Project plan

**Brief to agree before editing** — flight mode, smallest feature that must affect physics, desired flight corridor, water and settlement requirements, target hardware, and acceptable exceptions. For example, a 2 m wide painted trail and a 2 m wide drivable strip require different evidence. Record the center, two edges and a point off the strip for the driving test.

| Milestone | Responsible role | Depends on | Output and review decision |
|---|---|---|---|
| A · Scope and scale, 01–02 | Map author | Brief and starting recipe | Save the fitted dimensions and spacing. Test the smallest physical feature at a vertex and between vertices. Branch if it fails. |
| B · Landscape, 03–05 | Terrain author | A | Save the chosen landform, drainage and habitat. Inspect the flight corridor in plan and cross section. Identify dry launch candidates and crossings. |
| C · Occupation, 06–07 | Level designer | B | Save either wilderness or a reviewed network. Record disconnected sites, accepted housing shortfalls, obstructions and local edits. Recheck affected earlier decisions. |
| D · Playability, 08–09 | Level designer and test pilot | C | Review at ground height and full extent. Record device and frame rate. Pass the selected mode’s preflight and inspect the whole route. |
| E · Handoff, 10 | Test pilot and reviewer | D | Save and export the accepted recipe. Reopen, verify the revision, and repeat the flight or timed lap. Keep any accepted exceptions alongside the file. |

One person can fill all roles. Use **Save** at each accepted milestone. Use a separate branch for changes in spacing, landform or extent. Include name, revision, seed, generator, actual dimensions, spacing, feature switches, flight mode and test observations in the handoff. A local draft may contain work that has never flown.

## Precision audit

### Why zoom stops helping

The example uses a **1,024 × 1,024 m** map, **4 m** grid and **1,200 × 800 CSS pixel** scene. These are computed camera scales, not measurements of a particular display. **Map** resets to 1×. The orthographic controller allows 0.65–60×. Perspective uses distance to the picked pivot, with a 2 m minimum, so these zoom numbers apply only to Map.

| Map zoom | Vertical span | Ground per screen pixel | Pixels per 4 m cell | Suggested use |
|---:|---:|---:|---:|---|
| 1× | 1,290.24 m | 1.6128 m | 2.48 | Catchments, extent, settlement pattern |
| 4× | 322.56 m | 0.4032 m | 9.92 | Default 260 m diameter town, roads, alternatives |
| 12× | 107.52 m | 0.1344 m | 29.76 | Junction, crossing, brush footprint |
| 16× | 80.64 m | 0.1008 m | 39.68 | Pad or gate placement near the input increment |
| 60× | 21.50 m | 0.02688 m | 148.81 | Inspect a rim or texture. Only 5.38 grid intervals fit vertically. |

For a scene of width `w` and height `h` in CSS pixels and map dimensions `W,D` in metres, **metres per pixel = 1.26 × max(W/w, D/h) ÷ zoom**. For a required context diameter `C`, use a zoom no higher than `1.26 × max(W/(w/h), D) ÷ C` to fit it vertically. Also check the horizontal span for portrait scenes.

* **Input limit.** The terrain ray hit rounds east and north to 0.1 m each. At 16.13× in this example, a 0.1 m change spans one pixel. At 60× it spans 3.72 pixels. Higher zoom still helps aim and inspect objects. It adds no new click coordinates. Imported values and interpolated stroke points can be finer.
* **Context limit.** The default 18 m radius brush needs 36 m of vertical space, so its entire ring stops fitting beyond 35.84× even when centered. A 130 m radius district stops fitting at 4.96×. At 60× even a 50 m guide can disappear from the view. Fit the decision’s footprint before refining its center.
* **Large-world limit.** At 8,192 × 4,096 m in the same viewport, 60× gives 0.14336 m/px. A single fixed zoom cap can be excessive for one task and insufficient for another. Show actual scale and support numeric placement.

Sources · [Map fit and presets](../../../frontend/src/maps-editor/v2/views.js) · [Zoom around the pointer](../../../frontend/src/maps-editor/v2/navigation.js) · [Limits, hit and focus](../../../frontend/src/maps-editor/v2/studio.js)

### Which precision applies?

| Author’s decision | Implementation today | Practical risk and check |
|---|---|---|
| Pick a point or measure distance | Terrain hit rounded to tenths, planar endpoint distance shown to tenths. Worst coordinate rounding is 0.05 m per axis, up to 0.071 m per endpoint. | A decimal readout cannot establish slope length or vertical clearance. Inspect the profile and actual geometry. |
| Read height versus habitat | Ground and water use triangle interpolation. Slope, suitability, rejection reasons and runoff start use the nearest grid sample. | On a 4 m square cell the nearest vertex can be 2.83 m away. A dry click and a rejected wet center can coexist. Check adjacent samples near banks. |
| Raise ground or apply a mask | Smooth falloff is evaluated at vertices. No positive weight at the exact radius. | For spacing **s**, a single dab needs radius **greater than s/√2** to guarantee any positive coverage anywhere inside a cell. This guarantees neither full strength nor a useful footprint. |
| Paint color or traction | Separate color atlas. Traction uses circular zones painted onto the terrain sample grid, then nearest-sample lookup. | A visible stripe can have no grip change. Count affected samples and test across both edges. Diagnostics counts submitted traction dabs. |
| Read a long profile | 101 points regardless of length, plus a deck approximation within 3.8 m of a bridge axis. | A 1,024 m section samples every 10.24 m. Use additional short sections across the feature. At 4 m spacing, a 200 m section gives 2 m intervals. |
| Review plan and clearance | Pins retain coordinates while site tests and route endpoints use grid indices. Preflight samples actual geometry locally. | A precise center cannot guarantee a valid road, lot or complete flight leg. Check Diagnostics, then fly. |

### Measured evidence

**A. The same Raise dab can disappear.** Dry Valley 42, wilderness, grid 4 m, strength and falloff 1. Water and development are disabled here to isolate sculpting. The inspector advertises a +6 m peak.

| Click east, north | Radius | Vertices changed | Height change at click |
|---|---:|---:|---:|
| 0, 0 · vertex | 1 m | 1 | +6.000 m |
| 2, 2 · cell center | 1 m | 0 | 0 m |
| 2, 2 | 2 m | 0 | 0 m |
| 2, 2 | 3 m | 4 | +0.057 m |
| 2, 2 | 4 m | 4 | +1.243 m |
| 2, 2 | 8 m | 12 | +4.280 m |

The four nearest vertices are 2.828 m from the center. A 3 m brush barely reaches them. **For an author today**, enlarge the brush if the footprint allows it, or branch to a finer grid and compare. For a narrow feature whose width matters, widening the brush changes the design.

**B. The profile can miss real geometry.** On the default wet, developed Valley 42, take a section from (−512, 0) to (+512, 0). At (384, 0), the plotted green polyline interpolates to **151.72 m** and the graded terrain is **153.59 m**. The **1.87 m** gap is the largest on this line. It comes from sampling the graph. The collision terrain was unchanged. This value is computed before screen rasterization.

**C. Changing spacing changes the design.** Only spacing varies in this second Valley 42 experiment. Automatic placement stays enabled. Counts are generated outcomes, not a universal trend. Memory is the estimator in `gridSpec`, not observed RAM.

| Spacing | Samples | Estimated MiB | Sites | Roads | Bridges | Houses | Trees |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 m | 1,050,625 | 500 | 4 | 11 | 3 | 46 | 3,343 |
| 2 m | 263,169 | 185 | 4 | 11 | 5 | 37 | 3,406 |
| 4 m | 66,049 | 106 | 4 | 11 | 5 | 33 | 3,579 |
| 8 m | 16,641 | 86 | 4 | 10 | 9 | 16 | 3,367 |
| 16 m | 4,225 | 81 | 4 | 9 | 7 | 1 | 1,197 |

**D. Automatic sizing can reduce two resolutions at once.** With a target of 1 paint pixel/m, Auto chooses 4 m terrain and a 1,024² atlas for the default square. A 4,096 m square gets 8 m terrain and a 2,897² atlas, about 0.707 px/m. At 8,192 × 4,096 m it chooses 16 m terrain and a 4,096 × 2,048 atlas, 0.5 px/m. A 2 m wide path then spans about one texture pixel and one eighth of a terrain interval.

## Ten operating steps

### 01 · Start or recover a project

```mermaid
flowchart TD
  A{"Starting material?"} -->|New| B["File → New world · name, frame, seed, settlements"]
  A -->|Existing| C["Projects · draft, checkpoint, pin or history"]
  A -->|Portable| D["File → Import recipe"]
  D --> E{"File and revision valid?"}
  E -->|No| F["Keep active project and correct the file"]
  F --> D
  E -->|Yes| G["Open as a separate project"]
  B --> H{"Preserve earlier work?"}
  C --> H
  G --> H
  H -->|Yes| I["Save or branch before replacement"]
  H -->|No prior work| J["02 · Verify scale"]
  I --> J
```

**Input and output.** Record the intended activity, smallest critical feature and required surroundings. Start at `/maps/editor?v2`. Studio can resume the latest nondeleted project, preferring its draft. On a fresh start the default is Valley 42. A new world combines steps 01 and 02 in one dialog. Choose Automatic or Wilderness there. Manual placement is available later.

**Review.** Confirm the name and recipe before shuffling. Pin a promising candidate. Save a baseline. A seed omits painted edits, scale, sites, switches, pad and gates. Import rejects files over 4,000,000 bytes. Keep the active recipe if validation fails. The preservation prompt occurs before replacement.

[Project UI and guard](../../../frontend/src/maps-editor/v2/library.js) · [IndexedDB revisions](../../../frontend/src/maps-editor/v2/projects.js) · [Recipe validator](../../../frontend/src/maps-editor/v2/recipe.js)

### 02 · Choose extent and spacing

```mermaid
flowchart TD
  A["Enter width, depth and Auto or manual spacing"] --> B{"Fitted grid valid?"}
  B -->|No| C["Reduce extent or choose coarser spacing"]
  C --> A
  B -->|Yes| D{"Fits memory and smallest required feature?"}
  D -->|No| E["Try finer spacing or reduce the playable area"]
  E --> A
  D -->|Yes| F{"Resize loses landmarks?"}
  F -->|Yes| G{"Accept loss in a copy?"}
  G -->|No| A
  G -->|Yes| H["Branch and inspect removed items"]
  F -->|No or new| I["Create or Apply"]
  H --> J["03 · Recheck terrain and downstream work"]
  I --> J
```

**Input and output.** Read the fitted dimensions, pitch, cell count, estimated memory and paint density. Auto scores candidates, preferring suitable exact fits. Interactive requests can round dimensions upward and replace an invalid manual choice. An imported grid must already be valid.

**Review.** Use Map to verify the whole field. Test the smallest **physical** mark between samples. Resize has center and edge anchors. The preview lists lost sites, waypoints, strokes, gates and pad. One outside point can remove the entire stroke in a branch. Apply is disabled on listed loss. “All landmarks fit” covers coordinates, not regenerated roads, wetness, capacity or clearance.

[Fit rules](../../../frontend/src/maps-editor/v2/sizing.js) · [Anchor and loss handling](../../../frontend/src/maps-editor/v2/analysis.js) · [Resize dialog](../../../frontend/src/maps-editor/v2/studio.js)

### 03 · Shape terrain

```mermaid
flowchart TD
  A{"Landform?"} -->|Valley| B["Floor, wall, gradient, basin and sill"]
  A -->|Island| C["Aspect, coast and shelf"]
  A -->|Continental| D["Broad relief and ridge pattern"]
  B --> E["Tune feature scale, uplift, ridge and drop"]
  C --> E
  D --> E
  E --> F{"Corridor and relief fit?"}
  F -->|Extent wrong| G["02 · Resize"]
  F -->|Regional shape wrong| E
  F -->|Local obstruction| H["07 · Sculpt and resample"]
  H --> F
  F -->|Yes| I["04 · Test water"]
```

**Input and output.** Use Map for footprint and Aerial for relief. Set regional shape before local strokes. Feature scale stretches patterns inside the existing boundary. Drop controls the initial elevation span. Erosion, sculpting and grading can move the final extremes. Basin east is relative to the bent valley axis.

**Review.** Measure horizontal distances, inspect Elevation and Slope, then take short sections at ridges and crossings. The elevation legend spans 0–130 m. Colors saturate near its ends, so inspect values on high ridges. The grid guides offer 10, 50, 100 m and chunk seams. None directly shows the default 4 m sample lattice.

[Terrain controls](../../../frontend/src/maps-editor/v2/panels.js) · [Relief generation](../../../rust/src/world_gen/mod.rs) · [Profiles and readouts](../../../frontend/src/maps-editor/v2/analysis.js)

### 04 · Resolve water and erosion

```mermaid
flowchart TD
  A{"Include Water?"} -->|No| B["Skip erosion and generate dry surfaces"]
  A -->|Yes| C["Set passes, rain, infiltration and outlets"]
  C --> D["Tune streamflow, sea, drawdown and bends"]
  D --> E{"Trace reaches intended outlet?"}
  E -->|No| F["Adjust outlet, basin or sill"]
  F --> C
  E -->|Yes| G{"Pad, banks and crossings viable?"}
  G -->|No| H["Revise relief, flow or route"]
  H --> D
  G -->|Yes| I["05 · Review habitat"]
  B --> I
```

**Input and output.** Separate erosion history from present channel flow and high-flow flood risk. Trace runoff from the contributing area. Compare Flow, Water depth and Flood risk. A drawdown can expose the bed while receivers still describe overflow at full storage.

**Review.** Inspect the entire catchment before a bank close-up. Return after roads are graded and check Diagnostics → Drainage audit for culverts and blocked reaches. The worker adjusts dry margins to graded ground while retaining wet heights. A dry-looking road alone cannot establish that runoff still exits.

[Drainage and sculpt order](../../../rust/src/world_gen/drainage.rs) · [Worker water adjustment](../../../frontend/src/maps-editor/v2/genesis.worker.js) · [Catchment tracing](../../../frontend/src/maps-editor/v2/analysis.js)

### 05 · Set habitat and flora

```mermaid
flowchart TD
  A["Inspect moisture, fertility, slope and exposure"] --> B{"Pattern wrong across the map?"}
  B -->|Yes| C["Adjust density, temperature, mixing and regrowth"]
  B -->|No| D{"Local clearing or planting needed?"}
  C --> D
  D -->|Yes| E["07 · Paint forest, moisture or clearing"]
  D -->|No| F["Review canopy and ground cover separately"]
  E --> F
  F --> G{"Route remains open after development?"}
  G -->|No| E
  G -->|Yes or pending towns| H["06 · Review land use"]
```

**Input and output.** Set habitat before selecting towns. Final trees and cover are scattered after roads and lots reserve space. Tree candidates use continuous positions but check nearby grid samples. Regrowth zero suppresses even painted forest. Ground cover and canopy have different rules.

**Review.** Use Map for continuity and Grove for eye-level inspection when trees exist. Revisit the actual corridor after towns and clearing strokes. Counts describe the whole map. Check trunk positions and colliders along the route even if the global count barely changes.

[Habitat model](../../../rust/src/world_gen/ecology.rs) · [Final scatter](../../../rust/src/world_gen/planning.rs) · [Scene objects](../../../frontend/src/maps-editor/v2/scenery.js)

### 06 · Plan towns, transport and lots

```mermaid
flowchart TD
  A{"Develop the map?"} -->|No| B["Choose Wilderness → 07"]
  A -->|Yes| C["Enable roads and desired buildings"]
  C --> D{"How to place centers?"}
  D -->|Automatic| E["Set count, settlement seed and density"]
  D -->|Manual| F["Add dry centers or lock and suggest others"]
  E --> G{"Centers accepted by planner?"}
  F --> G
  G -->|No| F
  G -->|Yes| H["Choose connection class and inspect routes"]
  H --> I{"Required sites connected and drained?"}
  I -->|No| J["Move site, add waypoint or change corridor"]
  J --> H
  I -->|Yes| K{"Housing target met or shortfall accepted?"}
  K -->|No| L["Review rejected lots, radius, units and demand"]
  L --> H
  K -->|Yes| M["Record locks and recheck flora → 07"]
```

**Input and output.** Roads off suppresses settlements and buildings. Wilderness skips planning. Automatic can find fewer sites than requested. Editing an automatic center copies the generated set into Manual. Lock centers before **Suggest sites**. Support up to 12 centers and 16 waypoints per site. The planner ranks potential connections, finds routes, grades terrain and tests frontage.

**Review.** Start in Map with both endpoints visible. Use Focus, Bridge or Tunnel for individual failures. Check connected components, route failures, turn and grade flags, blocked drainage and rejected lots. The local capacity estimate counts suitable area near roads, then uses a 224 m² allowance. The settlement report uses built units, household size and vacancy. Record a shortfall explicitly. Plan and building locks detect changed geometry by fingerprint and can report conflicts after regeneration.

[Planning and grading](../../../rust/src/world_gen/planning.rs) · [Districts](../../../frontend/src/maps-editor/v2/districts.js) · [Census, route audits and locks](../../../frontend/src/maps-editor/v2/analysis.js)

### 07 · Apply local paint or sculpting

```mermaid
flowchart TD
  A{"What must change?"} -->|Color| B["Choose surface and check atlas density"]
  A -->|Grip| C["Choose supported layer and enable Traction"]
  A -->|Terrain or water| D["Choose geology or sculpt layer"]
  A -->|Habitat or planning| E["Choose mask or Clear plants"]
  B --> F["Inspect color at intended distance"]
  C --> G{"Footprint reaches required samples?"}
  D --> G
  E --> G
  G -->|No| H["Move, enlarge or branch to finer spacing"]
  H --> G
  G -->|Yes| I["Commit stroke and inspect actual effect"]
  I -->|Relief or drainage| J["Revisit 03–06"]
  I -->|Flora or lots| K["Revisit 05–06"]
  I -->|Grip| L["Check contacts in simulator"]
  F --> M["08 · Review display and scale"]
  J --> M
  K --> M
  L --> M
```

**Input and output.** Brush radius is 1–96 m. Keep the whole ring and surrounding context visible. A hit comes from the ground mesh even when water or a bridge is in front. Raise and Lower apply a weighted 6 m change per unit strength. Flatten takes its target from the first bed point. Grade uses the first and last bed heights. The bed used here precedes settlement grading.

**Review.** Pure surface color can repaint immediately. Traction adds contact zones for supported materials. Clear plants also requests a clearing mask. Erase affects color, so hide or remove the original stroke to undo its physical effect. Check the committed result after channel adjustment. The cut/fill readout is an estimate. A recorded stroke or a nonzero dab count does not prove a vertex changed.

[Hit, dab and commit](../../../frontend/src/maps-editor/v2/studio.js) · [Mask weights](../../../rust/src/world_gen/mod.rs) · [Surface zones](../../../frontend/src/maps-editor/v2/recipe.js) · [Physics lookup](../../../rust/src/world.rs)

### 08 · Review rendering and scale

```mermaid
flowchart TD
  A["Fit Map, then inspect Aerial and launch height"] --> B{"What looks wrong?"}
  B -->|Lost surroundings| C["Fit the decision area and recheck the full route"]
  B -->|Blocky color| D["Check actual atlas and target paint density"]
  B -->|Coarse terrain or wrong contacts| E["02 or 07 · Check spacing and footprint"]
  B -->|Distance detail or speed| F["Compare overlay, chunk size, detail and FPS"]
  C --> G{"Acceptable at flight height and in plan?"}
  D --> G
  E --> G
  F --> G
  B -->|Looks correct| G
  G -->|No| A
  G -->|Yes| H["09 · Check launch and course"]
```

**Input and output.** Chunk and Detail control rendering. Texture changes visible material frequency. Target paint px/m controls the color atlas within its limits. Record actual sample and atlas dimensions in Rendering. Record frame rate for the same route, scene size and device before comparing settings.

**Review.** Map zoom changes projection. Terrain simplification uses camera-to-tile distance. A high, zoomed-in Map camera can still draw simplified dry patches in Landscape. A data overlay requests full terrain triangles and picking uses the full mesh. Compare both views before modifying relief. Perspective Focus uses fixed offsets for towns and gates, independent of district radius and gate size. Refit the surroundings after close inspection.

**Important distinction.** The analysis layer and grid are visual aids. In this working tree, viewport feature switches, **Terrain only** and **Show all objects** update saved recipe features. Turning off Water also disables erosion. Turning off Roads removes generated settlement work. Turning off Gates excludes the course from preflight. Use Undo or a saved branch to restore an earlier mix.

[Terrain draw ranges and picking](../../../frontend/src/maps-editor/v2/terrain.js) · [Simplification criteria](../../../frontend/src/maps-editor/v2/detail.js) · [Feature changes](../../../frontend/src/maps-editor/v2/studio.js)

### 09 · Check launch and optional race

```mermaid
flowchart TD
  A{"Intended mode?"} -->|Free flight| B["Street or suitability fallback, or custom pad"]
  B --> C{"Pad and departure clear?"}
  C -->|No| D["Use clear pad, move or rotate"]
  D --> C
  C -->|Yes| E["10 · Fly in main sim"]
  A -->|Timed race| F["Enable gates and add or auto-route"]
  F --> G{"At least two resolved gates?"}
  G -->|No| F
  G -->|Yes| H{"Openings, rims and approaches clear?"}
  H -->|No| I["Focus, move, re-anchor or repair unlocked gates"]
  I --> G
  H -->|Yes| J{"Race pad and first approach clear?"}
  J -->|No| K["Relocate start or first gate"]
  K --> G
  J -->|Yes| L["Review leg warnings → 10 · Send to Race"]
```

**Input and output.** Free flight checks its own spawn. Race uses a custom pad or a start behind gate one. It requires two or more included gates, no gate issues and no race-start block. A free pad can pass while a race fails, or the reverse. Up to 128 gates are supported. Add or move with the pointer. The gate fields use 0.1 m steps for radius and elevation, 1° for heading. Absolute elevation edits remove the existing anchor.

**Review.** Terrain, water, bridge and bore anchors resolve against the new bake. Missing supports are flagged. Fix gate heights can convert unlocked gates to absolute levels. Verify the intended relationship again after edits. Pad checks sample a vertical climb and 3 m departure. Gate checks sample the disk, rim and ±4 m along its normal. For starts more than 24 m away, the first-gate check inspects only the last 6 m along that normal. **Race ready** leaves the intervening legs and actual lap for the pilot to test.

[Gate and spawn tests](../../../frontend/src/maps-editor/v2/preflight.js) · [Course generation](../../../frontend/src/maps-editor/v2/course.js) · [Start pose](../../../frontend/src/race-start.js) · [Field increments](../../../frontend/src/maps-editor/v2/panels.js)

### 10 · Save, fly and verify handoff

```mermaid
flowchart TD
  A{"Current complete bake and mode checks pass?"} -->|No| B["Wait, retry, revert or return to 09"]
  B --> A
  A -->|Yes| C["Optional assisted preview, then main or race launch"]
  C --> D{"Checkpoint saved?"}
  D -->|Yes| E["Simulator loads revision"]
  D -->|Session copy only| F["Export JSON and retry save or fork"]
  F --> C
  E --> G{"Rebuild and preflight pass?"}
  G -->|No| H["Check recipe, feature switches and start"]
  H --> A
  G -->|Yes| I{"Intended route or timed lap works?"}
  I -->|No| J["Return to affected stage and retest"]
  J --> A
  I -->|Yes| K["Export JSON and reopen a copy"]
  K --> L{"Scale, contacts, pad and course match?"}
  L -->|No| H
  L -->|Yes| M(["Release tested revision and observations"])
```

**Input and output.** Wait for the complete committed bake. Assisted preview runs in the editor with keyboard assistance. Without a custom pad, Tunnel view can start it near a portal. Main and race launch open a tab, attempt a checkpoint, then pass a revision ID or a session copy. The simulator validates, regenerates and runs preflight again.

**Review.** A session-only launch can work despite failed durable storage. Save or fork and export before calling it a handoff. If the tab never opens, check popup status. Reopen an exported copy, compare terrain and water at known coordinates, included features, site and gate counts, pad heading and a sample traction boundary. Fly the route in the intended mode. Record the revision and result.

[Launch logic](../../../frontend/src/maps-editor/v2/studio.js) · [Runtime rebuild](../../../frontend/src/maps-editor/v2/runtime.js) · [Assisted preview](../../../frontend/src/maps-editor/test-fly.js) · [Main simulator](../../../frontend/src/main.js)

## Technical contracts

### What recomputes after an edit?

The recommended authoring order differs from execution order. On a new world, one generation request builds all enabled systems. A tab change alone does not advance the generator.

```mermaid
flowchart TD
  A["Proposed recipe"] --> B{"Slider still held?"}
  B -->|Yes| C["Short stage sketch or longer full preview"]
  C -->|Cancel| D["Restore committed scene"]
  C -->|Apply| E["Commit one edit and queue draft save"]
  B -->|Committed change| E
  E --> F{"Earliest changed dependency?"}
  F -->|Frame, grid, geology, erosion| G["Build relief and run erosion passes"]
  G --> H["Checkpoint bed and sediment"]
  F -->|Sculpt, flow, drawdown, bends| I["Restore erosion checkpoint if available"]
  H --> J["Apply sculpting and resolve water"]
  I --> J
  F -->|Habitat, sites, planning| K["Compute habitat and suitability"]
  J --> K
  K --> L["Route, grade, place lots, audit and scatter"]
  L --> M["Build scene, contacts and colliders"]
  F -->|Layout unchanged| M
  F -->|Color, pad or course only| N["Refresh paint, zones or gates in place"]
  M --> O["Resolve anchors and run preflight"]
  N --> O
  O --> P["Ready for mode-specific review"]
```

* **Interaction.** A pause schedules a partial sketch at 65 ms where supported and a full preview at 950 ms. Those are timers, excluding generation time. Release over the slider applies one edit. Escape or release outside cancels. Undo retains up to 48 snapshots. Brush gestures commit separately on pointer release.
* **Worker.** The editor can reuse a matching staged preview or scene. Otherwise request IDs reject stale replies. The worker advances erosion in batches of up to four passes, then reuses compatible checkpoints. Failed generation offers Retry or Revert. A saved draft and a successfully rendered revision are separate states.
* **Coordinates.** Authoring uses metres east, north, up. Three.js uses east, up, negative north. Samples start at the northwest corner and run east, then south. Columns and rows are `1 + extent / spacing`. Ground and water share the southwest–northeast triangle split. Physics reverses row order for both fields.
* **Limits.** Grid spacing is an integer from 1 to 64 m. Each side requires 4–4,095 whole cells and the product of sample dimensions cannot exceed 1,100,000. Paint density is the minimum of the request, `4096 / max(W,D)` and `sqrt(8388608 / (W × D))`, with atlas dimensions rounded up. Up to 1,024 strokes and 50,000 total points are accepted.
* **Data lineage.** The worker exposes original post-erosion heights, bed after sculpting and channels, graded ground, lake and combined water fields, flow, receivers, habitat layers, risks, rejection reasons, plan and vegetation. JS adds district details, render meshes, contact zones and colliders. Each stage should name the field it is inspecting.

[Preview scheduling](../../../frontend/src/maps-editor/v2/preview.js) · [Cache keys and sampling](../../../frontend/src/maps-editor/v2/recipe.js) · [Worker](../../../frontend/src/maps-editor/v2/genesis.worker.js) · [Physics conversion](../../../frontend/src/maps-editor/map-doc.js)

## Delivery backlog

Proposed sequence for the editor team. P0 protects author intent, P1 improves measurement and placement, P2 improves review. These are engineering proposals. No runtime change is included in this audit.

| Order and owner | Change and dependency | Acceptance test |
|---|---|---|
| P0.1 · Editor and generator | Show effective sample footprint before sculpt, mask and traction commits. Distinguish dabs, covered vertices and actual deltas. | Repeat the six dabs above. Flag both zero cases before commit. Distinguish a 0.057 m result from the nominal 6 m peak. Check drags, edges and subtractive masks. |
| P0.2 · Editor UX | Separate temporary visibility from generation membership. Label persistent changes and affected downstream systems. | Hiding roads for inspection preserves recipe hash, lots, contacts and preflight. Excluding roads intentionally changes them and Undo restores the previous recipe. |
| P1.1 · Terrain tools | Sample profiles at triangle crossings and bridge limits. Preserve extrema when reducing points for display. | The centerline at 384 E agrees with graded terrain to within a proposed 0.01 m. Include a short oblique section, narrow water crossing and bridge edge. |
| P1.2 · Navigation and tools | Add live m/px, sample grid, clicked versus nearest-sample marker and numeric east/north placement. Fit the brush, district or gate and approach. Use P0.1’s footprint. | On the example canvas show 0.02688 m/px at 60×. Fit a 36 m brush without cropping. Keep both route endpoints visible in route review. Repeat on a portrait rectangle. |
| P1.3 · World setup | Compare a proposed resize with the baseline before acceptance. Include actual spacing, atlas, changed sites, drainage, buildings and preflight. | A 4→8 m Valley 42 comparison shows 33→16 houses even if every explicit landmark fits. Cancel preserves the original revision. |
| P2 · Renderer and QA | Use projected error for Map detail and show actual chunk boundaries. Test critical routes at flight height. | At 5 m pitch and 128 m requested chunks on a small grid, show 26-cell, 130 m seams. Confirm zoomed Landscape and full-mesh picking agree within a chosen screen tolerance. |

**Review priority.** For a first iteration, reproduce P0.1 and P1.1 with the probe and keep the existing world generator fixed. This separates misleading feedback from changes to the underlying landscape. Decide whether finer local terrain is worth its memory cost only after authors can see which required features still fail.

## Verification

Run from the repository root with frontend dependencies installed.

```sh
node docs/research/map-editor-v2/precision-probe.mjs
(cd frontend && node_modules/.bin/vitest run src/maps-editor/v2)
```

The [probe](precision-probe.mjs) uses the local browser WASM and editor helpers without changing a project. The run used SHA-256 `d4019e3f79d41ac56fd40b3227207d7a99368fcde215d8d15568e8058ce6fba3`. The [replay tests](../../../frontend/src/maps-editor/v2/replay.test.js) include a Valley-to-Island substitution that leaves twelve original gate centers in terrain, plus disabled features and rectangular wilderness. The v2 suite passed 55 tests across seven files in this checkout.

**Scope.** The numerical findings cover this build and these fixtures. Camera spans and brush thresholds are computed. Focus and context judgments are review recommendations. No pilot session, browser performance benchmark or end-to-end lap was measured. For field validation, log the tool, viewport dimensions, visible span, intended footprint, affected samples, corrective zooms and any undo for each task. Compare a default valley, a rectangular wilderness and a large developed map before setting default zoom behavior.
