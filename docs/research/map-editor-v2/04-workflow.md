# World Studio v2 · From seed to flight

> **Historical snapshot.** For the seven-stage editor, project storage, generation switches and measured zoom limits, see the [current map creation plan and precision audit](06-map-creation.md).

**Workflow audit · 16 December 2026** · [100 proposed changes and delivery order](05-improvements.md) · [Measured map sequence](valley-42.png) · [Run the generator checks](workflow-probe.mjs)

World Studio generates a complete landscape on entry. The six tabs let you edit that landscape in any order. They do **not** represent six successive saves. The main design problem is that an edit can change the ground beneath work you thought was finished. The app preserves a gate's coordinates, for example, even when a new mountain occupies those coordinates.

**Three decisions matter most.** Keep a recoverable project before exploring. Let the author choose the physical scale and understand what can fit. After every change, show which decisions still hold and which need attention. The tests below explain why.

![The same valley at six stages. Read across the top then back along the bottom. Relief gives rise to drainage, suitable sites, roads and houses, forest clearings and a course.](valley-42.png)

*Generated from this checkout's WASM output, north up. The plates isolate stages of the same map, not six UI screens. Terrain shading and symbol sizes aid reading. Points and connecting lines in the last plate show gate order, not a tested flight path. Only Auto-route requires an additional user action to produce this sequence from the default world.*

## Walkthrough in the current editor

1. **Enter or resume.** Start the frontend and visit [World Studio](http://localhost:3000/maps/editor?v2) on the default dev port, or use World Studio ↗ in Classic. The new tab starts on valley seed 42. The top bar's **Open** reads a v2 recipe JSON file. **Save recipe** downloads `world-<seed>.json`. A seed alone cannot restore custom settings. Download before leaving or reloading. There is no v2 project browser, pin list or persistent autosave. Classic's stored courses use a different path.
2. **01 Terrain.** Enter an unsigned 32-bit seed, shuffle, or choose valley, island or continental. Uplift controls relief, Feature scale changes noise wavelength and Ridge intensity shapes folds. Expand Weathering for rock resistance, wind strength and direction. Island tunnel preset replaces the recipe with defaults, island, seed 1. Undo can reverse it in this session. The footer's 1,024 m square is fixed.
3. **02 Water.** Choose 0–48 erosion passes and rainfall 0–2. Watch temporary height previews during erosion. Inspect Flow and Hardness, then return to Landscape for water geometry. Flow is log-scaled runoff. The standing water model fills basins to their outlets, so even zero rainfall is not a request to drain all water.
4. **03 Flora.** Inspect Moisture and Fertility. Tree density changes the canopy distribution. Local forest and moisture edits live in Paint. Land suitability is already calculated here, but trees are placed after roads and lots claim land.
5. **04 Towns.** Inspect Suitability and Road cost. Select a numbered pin or Add on dry ground, up to 12 explicit centers. Set village, hamlet, harbor, yard or outpost, population and growth rate. Expand Architecture & roads for style, radius and reuse. Growth timeline affects all sites. Lock guards a center's location. Suggest keeps locked centers and tries to fill up to four. Roads, spans, tunnels and frontage are generated implicitly. A dry click alone does not guarantee a house.
6. **05 Paint.** Drag a surface brush for immediate visual changes. Erase removes surface paint. Raise/lower, uplift, erosion, forest, moisture and no-build act at different points in generation on release. Undo removes a stroke. For predictable results, do major earthworks before choosing sites, then check those sites after masks. Painted asphalt does not create a route in the road graph.
7. **Inspect and iterate.** Orbit by dragging, pan with right drag and zoom with the wheel. Aerial, Valley, Street, Grove and conditional Tunnel jump to features. Analysis layers hide scenery and water. Switching to Paint or Race resets the layer. Escape leaves edit mode. Undo/redo operate on recipe snapshots, with up to 48 undo entries. Recheck places that matter after a rebuild.
8. **06 Race, if wanted.** Add ordered round gates manually or replace the sequence with Auto-route scenic course. Select a pin for heading, absolute elevation and radius. Move recomputes ground-relative placement while preserving heading and radius. Up to 128 gates are accepted. Auto-route uses the first tunnel or a street, optionally a bridge bay, then samples the longest river reach by point count. Check transitions between features yourself.
9. **Test and deliver.** Test Fly is available after a bake, even without gates. It reuses the scene, starts on a street or the selected tunnel approach and uses ground-following assist. W/S adjusts clearance, A/D turns, arrows pitch and roll, Escape returns. Fly in Main Sim opens free flight. Send to Race opens a time trial with at least two gates. Both live under Race. Download the final recipe separately if you want to return later. Sharing the simulation URL alone does not transfer it.

## What actually runs

The [entry point](../../../frontend/maps/editor.html) selects v2 by query parameter. [Studio](../../../frontend/src/maps-editor/v2/studio.js) owns edit state. The [recipe](../../../frontend/src/maps-editor/v2/recipe.js) contains controls, sparse strokes, sites and optional gates. A **bake** is the generated data used to build the scene. The recipe is editable, the bake disposable.

```mermaid
flowchart TD
  A["Defaults · JSON Open · Undo / Redo"] --> B["Recipe in memory"]
  B -->|Save recipe| D["JSON download"]
  B -->|Relief, weather, uplift or erosion mask| C["Bedrock + sediment → erode in batches"]
  C --> E["Erosion checkpoint"]
  B -->|Raise / lower only| E
  E --> F["Sculpt → drainage, lakes, channels"]
  F --> G["Habitat + suitability + routing cost"]
  B -->|Forest, moisture, no-build, towns| G
  G --> H["Sites → demand → trunks and lanes"]
  H --> I["Grade a copy → bridge anchors → validate tunnels"]
  I --> J["Terrace lots → houses → cover and trees"]
  J --> K["Meshes + colliders + spawn"]
  B -->|Surface strokes| L["Paint texture"]
  L --> K
  K --> M["Editor scene"]
  M -->|Optional scenic route| N["Gate list in recipe"]
  B -->|Manual gates| N
  N -->|Markers only| M
  M --> T["Test Fly in place → Escape"]
  B -->|Main or Race| S["Session copy in new tab"]
  S --> R["Validate → regenerate → install world"]
  R --> U["Free flight or timed race"]
```

**Read the arrows as dependencies.** Surface strokes update the existing texture in place. Gate edits update markers. Neither requires new terrain. Main and Race regenerate from the recipe, while Test Fly takes the current bake. The second tab does not follow later edits.

| Pass | Decision and output | Where to inspect |
|---|---|---|
| Schedule | Assign a request ID, disable Test Fly, ignore stale replies. The worker yields between batches of up to four passes and transfers height previews. The main thread swaps in the final scene. | [Worker](../../../frontend/src/maps-editor/v2/genesis.worker.js) and Studio's generate, onmessage and shiftHistory |
| Relief | Sample seeded fields on a fixed grid. Shape a bent valley with a basin, radial island or continental relief. Add sediment, local uplift and dipping hardness bands. | [Genesis build and refresh](../../../rust/src/world_gen/mod.rs) |
| Erosion | Flood from the edges, route to eight neighbors with flat handling, accumulate rainfall, transport sediment, incise rock, slump steep material and move loose cover downwind. Save bed and sediment. | [Drainage and erosion](../../../rust/src/world_gen/drainage.rs) |
| Final water | Apply final raise/lower, flood again, trace reaches and cut channels. Keep lake geometry, combined water surface and runoff distinct. The worker later adjusts dry margins to graded ground. | [Channels and reaches](../../../rust/src/world_gen/drainage.rs) and [water rendering](../../../frontend/src/maps-editor/v2/water.js) |
| Land | Estimate water distance, slope, sun, exposure, moisture, fertility, cost and biome. Water, no-build, proximity under 14 m to water, elevation below 2 m or slope over 0.24 remove suitability. | [Habitats](../../../rust/src/world_gen/ecology.rs) |
| Settlement | Empty sites or Suggest trigger automatic placement. Score local benches, keep 255 m spacing and stay within ±414 m on both axes. With explicit sites the list is reused. Wet or blocked centers and zero growth skip development. | [Suggest and plan](../../../rust/src/world_gen/planning.rs) |
| Network | Each eligible center tries to connect to the nearest earlier eligible center. Dijkstra prices grade, land, bridge crossings and prior route reuse. Two local street attempts follow the cheapest of eight axes. Grade a copy, pin spans and evaluate ridge shortcuts against actual cover. | [Route, grade and bores](../../../rust/src/world_gen/planning.rs) |
| Occupation | Scan road runs in reverse order. Try lots 12 m either side, assign nearest center, test demand, radius, clearance, suitability and adjacent heights. Terrace accepted lots. Reserve space, then sample herbaceous cover and trees. | [Plan](../../../rust/src/world_gen/planning.rs) and [scenery](../../../frontend/src/maps-editor/v2/scenery.js) |
| Display | Build graded terrain, lake and river surfaces, road ribbons, tunnel portals, buildings, plants, paint and contacts. Derive camera targets and a street spawn with a suitability fallback. | [Terrain](../../../frontend/src/maps-editor/v2/terrain.js), [views](../../../frontend/src/maps-editor/v2/views.js), [runtime](../../../frontend/src/maps-editor/v2/runtime.js) |
| Flight | Authoring uses east, north and up. Three uses east, up and negative north. Physics receives reversed raster rows for ground and water, plus colliders and ordered gates. Main reads `fpv.studio.v2` from sessionStorage, validates and rebuilds. | [MapDoc](../../../frontend/src/maps-editor/map-doc.js), [Test Fly](../../../frontend/src/maps-editor/test-fly.js), [course](../../../frontend/src/maps-editor/v2/course.js), [main](../../../frontend/src/main.js) |

### What survives an edit

| Action | Work repeated | Consequence worth making visible |
|---|---|---|
| Orbit, camera or layer | Display only | The underlying data stays the same. |
| Material stroke or gate | Texture or markers | The worker revision stays unchanged. Erase cannot undo terrain masks. |
| Growth, site, style, tree density or habitat mask | Reuse hydrology, rerun habitats through scene assembly | Even changing a façade style pays for planning. |
| Raise or lower | Restore erosion checkpoint, redo channels onward | Undo can restore the old drainage. Uplift acts much earlier. |
| Weather, seed, frame, uplift or erosion | Full generation | The old gates and strokes remain at their world coordinates. |
| Change Setting | Full generation plus re-suggestion around locked sites | Unlocked manual sites go away. Changing seed alone keeps explicit sites. |
| Island tunnel preset | Replace the whole recipe | Also clears gates, strokes and locks. |
| Open file | Validate then replace recipe with history entry | A valid file may still describe a physically impossible course. |
| Refresh | Start from defaults | The download and the temporary simulator copy do not auto-resume. |

A subtle state change happens on the first site edit. With `sites: []`, the apparent pins come from the bake. Editing one copies **all** current sites into the recipe. That changes subsequent seed behavior. Removing the last explicit pin returns to automatic placement. An empty list cannot express an intentionally empty map. Global Growth 0 hides development but keeps sites.

## Tests that changed the priorities

### More population can produce fewer houses

For dry, unblocked centers the approximate house budget is the floor of `population × archetype factor × clamp(speed × growth × (0.32 + suitability), 0, 1) × 0.22`. The table uses the four original villages at the same positions and default growth 0.8. Each row sets **every** site's target to the value shown. Demand is reconstructed from suitability. Placed houses come directly from WASM.

| Target per village | House demand across four | Placed | Demand left over |
|---:|---:|---:|---:|
| 5 | 0 | 0 | 0 |
| 25 | 15 | 15 | 0 |
| 50 | 34 | 32 | 2 |
| 100 | 70 | 48 | 22 |
| 150 | 106 | 45 | 61 |
| 200 | 143 | 53 | 90 |
| 220 | 158 | 53 | 105 |

At 150 the generator delivered three fewer houses than at 100. Demand changes street length, which can change the winning axis, route and buildable frontage. The probe establishes the reversal. A per-lot rejection log would be needed to isolate the exact losses. All 53 houses at 200 already reach the maximum wealth field. Extending the slider alone would leave land supply and visual diversity unresolved. There is no resident census to compare against the target.

### Editing an earlier decision can invalidate the finish

Generate valley 42, run Auto-route, then change Setting to island without using the preset. The browser retained **15 pins and enabled Send to Race**. With the same controls, the generator probe sampled each old center against the higher of terrain and water. These variants have no tunnels. Each starts from the original valley, independently.

| Edit after routing | Centers at or below ground or water | Affected gate numbers |
|---|---:|---|
| None | 0 / 15 | — |
| Raise once, 30 m radius at the first gate | 2 / 15 | 1–2 |
| Seed 43 | 3 / 15 | 4–6 |
| Uplift 2 | 8 / 15 | 7–13, 15 |
| Island setting, seed 42 | 12 / 15 | 1–6, 10–15 |

This is a **center-point check**. It cannot certify ring clearance, a safe approach, roof clearance inside tunnels or a complete lap. Even on the baseline, the horizontal jump from gate 6 to 7 is about 453 m, between neighboring legs of 10 m and 46 m. Auto-route chooses interesting features but does not check the entire transition.

### Other observed surprises

| Experiment | Observation | Implication |
|---|---|---|
| Drag Uplift from 1 to 1.65 and hold 800 ms | Value changed, worker revision stayed at 1. Release advanced to 2. Reload returned to 1 for Uplift. | Distinguish instant input, delayed preview, commit and durable save. |
| Remove the four visible centers in succession | Pin count went 4 → 3 → 2 → 1 → 4. | Give automatic placement its own switch. |
| Reverse the same four explicit sites in JSON | 48 → 42 houses, 5 → 4 bridges, 4,039 → 4,061 trees. | Pin order acts like an undeclared development priority. |
| Put a 24 m no-build mask at (−28, 84) | The trunk still crosses the painted location. Mask all four explicit centers instead and roads and houses both drop to zero. | Separate building, infrastructure and conservation restrictions. |
| Growth 0 | Four sites, no roads or houses, 4,312 trees. | Growth affects clearing as well as buildings. |
| Forest 0 without masks | Zero trees, unchanged 48 houses and five bridges. | Canopy density is independent of the settlement budget. |
| Rain 0 | Zero river reaches and bridges, 53 houses. | Water affects access and available lots across the map. |
| Island 1 / continental 42 | Six houses and one tunnel / 13 houses and no tunnels, each with four sites. | A fixed site count says little about capacity. |
| Narrow viewport to 390 px | Open, Save recipe and Test Fly remained inside the horizontal bounds. The scene had 144 px left. | A compact layout needs to protect working space. The missing library is a separate problem. |

## Verification and limits

Tested the working tree based on `efffeb9`, including existing local changes and the installed WASM package. This is a snapshot, not an assertion that rebuilding another revision gives identical counts. The earlier [handoff](03-handoff.md) spans several versions. Its first-pass limits on tunnels, race and sculpt caching have since changed.

- **14 Rust world generation tests and 7 frontend v2 tests passed.** The Vite production build passed. Default Rust and packaged WASM agreed on the baseline counts.
- **Chromium 149, Metal, 1280 × 800.** The existing browser test passed against an isolated production build. It covered camera changes, assisted flight, gate edits, main handoff, paint history, town placement and locks, download and import, masks, sculpting, island generation, tunnel flight, race handoff and return to Classic. The two launches matched the editor's sampled geometry and collider fingerprints and gate centers. Valley Main had 4,863 colliders, island preset Race had 3,049. Both had 15 gates.
- **One run, not a benchmark.** Worker / total times were 118 / 287 ms on entry, 14 / 65 ms for add, 17 / 76 ms for move, 31 / 70 ms for sculpt and 76 / 100 ms for island. The saved edited example was 960 bytes. A separate browser pass checked dwell, reload, removal, retained gates and toolbar bounds.
- **Coverage gaps.** No timed lap completion, complete collider sweep, mobile touch session, second GPU, large-domain performance or storage durability claim. The proposed controls and project library have not been implemented. Counts at seven population settings are examples from one valley, not universal capacity limits.

### Reproduce

From the repository root with frontend dependencies, Rust, the web WASM package and Playwright Chromium installed, run the following. The standard browser script replaces its captures under `screens/`. For this audit the build and capture paths were redirected to a temporary directory to preserve the earlier record.

```sh
(cd rust && cargo test --offline --lib world_gen)
(cd frontend && node_modules/.bin/vitest run src/maps-editor/v2)
node docs/research/map-editor-v2/workflow-probe.mjs
(cd frontend && npm run build)
node tools/e2e/world-studio.mjs
```

The [probe](workflow-probe.mjs) reads the installed WASM directly and prints its checksum. It validates recipes, compares an explicit-site replay to the automatic baseline and prints the counterexamples. It bypasses the GUI and worker cache. To reproduce the extra browser cases, use the actions in the two experiment tables and watch the body element's `data-revision` attribute. For the deletion test wait for each generation to finish. For the island case use Setting, not Island tunnel preset.

Continue to the [proposed workflow and 100 implementation items](05-improvements.md).
