# World Studio v2 · 100 improvements in delivery order

[Current workflow, evidence and test instructions](04-workflow.md) · [Valley 42 illustrated](valley-42.png)

**Recommendation.** Make the unit of work a named, recoverable world. Give each world a physical extent, a recipe, a generator version and optional courses. Keep the freedom to edit any stage. Show the consequences of changing an earlier decision before accepting it.

## Proposed authoring path

```mermaid
flowchart TD
  A["New · Recent · Pinned · Import"] --> B["World size, spacing and seed"]
  B --> C["Landform → water → suitability"]
  C --> D{"Develop this land?"}
  D -->|Yes| E["Sites + demand → routes → parcels → capacity"]
  E -->|Demand exceeds capacity| F["Expand, densify, relocate or accept shortfall"]
  F --> E
  D -->|Wilderness| G["Vegetation + surface detail"]
  E -->|Plan accepted| G
  G --> H["Check terrain, access, contacts and spawn"]
  H --> I["Test Fly → save world revision"]
  I --> J["Free flight"]
  I --> K["Optional course → clearance and lap checks"]
  K -->|Pass| L["Save course revision → race"]
  K -->|Fail| M["Locate conflicts → repair or revert"]
  M --> K
  I -.->|Branch a variant| B
```

Saving is available at every step. The save after Test Fly is a known-good checkpoint. A world with an unfinished course can still be saved and used for free flight if its spawn is valid.

**Priorities** are proposed. **P0** protects work, exposes misleading states and blocks invalid race launches. **P1** makes scale, capacity and editing predictable. **P2** adds realism after the underlying data is reliable. IDs stay stable across releases.

| Delivery slice | Implement together | Exit test |
|---|---|---|
| 1 · Keep a world | 01–10, 21–24, 30, 61, 91–92, 96 | Pin a variant, reload, restore it, undo a drag, remove every town and catch the island gate conflict. |
| 2 · Set physical scale | 11–20, 25–29, 31–32, 41, 98 | Generate square and rectangular worlds at two spacings. Compare maps, brush location, water contacts and launch in both runtimes. |
| 3 · Make settlement choices explainable | 51–54, 62–75, 81–85 | Explain every unfilled housing request. Reorder identical sites without changing the plan. |
| 4 · Connect natural and built systems | Remaining terrain, water, habitat, transport and building items | Trace rain through a valley to a crossing, a usable parcel and a reachable front door. Test both a town and a wilderness map. |
| 5 · Certify playable revisions | Remaining flight and regression items | Repair a stale course, complete a lap and reopen that exact world and course revision. |

## 01–10 · Projects, seeds and recovery

**Evidence.** Open accepts files. Save recipe downloads JSON. Reload lost the edited uplift. A simulator session copy is temporary. Start with a small storage adapter around the existing recipe validator.

| ID | Priority | Change | Acceptance check |
|---|---|---|---|
| 01 | P0 | Add a project hub with New, Recent, Pinned and Import plus a persistent project name in the toolbar. | A returning author can open a world from the first screen without a file picker. |
| 02 | P0 | Store named projects locally in IndexedDB with stable IDs, timestamps and recipe snapshots. Support create, read, rename, update, duplicate and delete. | Two projects with seed 42 survive restart. Updating or deleting one leaves the other intact. |
| 03 | P0 | Put a pin beside Shuffle. Capture the full recipe, generator revision and thumbnail, with the seed visible and copyable. | Pin a painted valley, shuffle three times and recover the painted valley in one selection. |
| 04 | P1 | Keep a bounded, browsable history of shuffled candidates, even when a new edit clears Redo. | Return to a skipped seed without undoing unrelated work. |
| 05 | P0 | Autosave committed edits as a separate draft, with Saving, Saved locally and Failed states. | Close mid-session and restore the latest completed edit without replacing a named checkpoint. |
| 06 | P0 | Guard dirty navigation, New, preset replacement and destructive imports. Offer save, branch or discard. | Cancel Island tunnel preset and retain every stroke, lock and gate. |
| 07 | P1 | Add revision history with thumbnail, changed fields and restore-as-copy. Provide recoverable deletion. | Restore yesterday's revision or a trashed world without losing today's variant. |
| 08 | P0 | Label file actions Import recipe and Export JSON. Validate in a staging area with schema and generator revisions, migrations and field-specific errors. | A legacy v2 file opens with defaults. A malformed gate identifies its index and leaves the active project untouched. |
| 09 | P0 | Handle quota, denied storage and interrupted writes transactionally. Keep the last complete record and offer export on failure. | Simulated quota exhaustion shows an unsaved draft and permits a valid download. |
| 10 | P1 | Detect concurrent editing with per-project revision numbers and cross-tab change notices. | A second tab cannot silently replace a newer revision. It can fork its edits. |

**Storage contract.** Keep project metadata and thumbnails separate from immutable recipe revisions. Store the last saved revision, draft pointer and optional course IDs on the project. Local storage here means browser-local persistence. IndexedDB suits many recipes and thumbnails. A small localStorage value can remember the last project ID. Retain portable files because clearing site data can remove both stores.

## 11–20 · Map size, resolution and performance

**Evidence.** The 1,024 m square has 256 cells and 257 samples per side. One cell spans 4 m. The 1,024-pixel paint atlas, 128 m forest batches and renderer detail distances are separate systems. Feature scale changes landform wavelength.

| ID | Priority | Change | Acceptance check |
|---|---|---|---|
| 11 | P1 | Put width and depth in metres in New World, with linked square dimensions and rectangular presets. | A 2,048 × 1,024 m world has twice the land area of the default, with a matching footer and bounds. |
| 12 | P1 | Expose terrain sample spacing independently, initially testing 2, 4 and 8 m. Show rows, columns and cell count. | A 1,024 m side at 2 m yields 513 samples. Changing spacing preserves extent. |
| 13 | P1 | Give rendering its own terrain chunk size and detail-distance settings with a visible seam overlay. | Changing chunk size leaves physics samples, river paths and recipe geometry unchanged. |
| 14 | P1 | Pass a shared grid specification through JS, WASM, grading, shaders, spawn, validation, serialization and cache keys. | A non-square fixture passes all four corner, row-order and triangle-interpolation checks. |
| 15 | P1 | Budget memory and work before allocating a grid. Include worker arrays, transferable buffers, undo and GPU resources. | Oversized combinations show the cost and a safe spacing alternative before generation. |
| 16 | P1 | Offer anchored crop, expand and resample with a preview of out-of-bounds pins, strokes and gates. | A north-anchored crop lists every displaced item and supports cancel or branch. |
| 17 | P1 | Convert cell-based rules to physical units, including rainfall per cell area, bridge searches, tree density and lot buffers. | Refinement keeps the same catchment input, span limits in metres and approximate trees per hectare. |
| 18 | P2 | Stream visible terrain chunks with shared border samples, stitched detail transitions and conservative distant bounds. | Rapid low flight across a chunk seam shows no crack or jump in support height. |
| 19 | P1 | Add a north arrow, distance ruler and selectable metre grid that agree with the reported field dimensions. | A measured 100 m line remains 100 m after changing spacing or camera. |
| 20 | P1 | Expose independent surface texture density and brush resolution, with tiled uploads for large maps. | A 2 m path stays equally wide and sharp when the world doubles in width. |

**Implementation order.** Generalize [Rust indexing](../../../rust/src/world_gen/mod.rs) and [grading](../../../rust/src/world_gen/planning.rs) together with [JS sampling](../../../frontend/src/maps-editor/v2/recipe.js). Audit fixed dimensions in views, scenery, course bounds, the water perimeter and terrain and understory shader coordinates. MapDoc and the physics terrain already carry rectangular dimensions. Start by reproducing the current default exactly. At 2 m spacing the square grows from 66,049 to 263,169 samples, roughly four times the raster work per pass. This does not predict total frame time.

## 21–30 · Editing feedback and reversibility

**Evidence.** After 800 ms of holding a drag, only the number changed. The worker already rejects stale replies and caches erosion. Use those capabilities.

| ID | Priority | Change | Acceptance check |
|---|---|---|---|
| 21 | P0 | Update the number immediately and request a provisional landscape after roughly 150 ms of stillness during a drag. Flush on release. | Holding Uplift at 1.65 shows a preview before release. Continuous movement coalesces requests. |
| 22 | P0 | Treat one gesture as one history transaction. Keep preview state out of durable saves. Escape restores its starting point. | Five dwell previews create one Undo entry on release and none on cancel. |
| 23 | P0 | Separate input, pending and displayed revision IDs. Cancel stale work and reuse a matching completed preview on release. | Rapid 1 → 2 → 1 changes never display the middle result last or duplicate the final bake. |
| 24 | P0 | Recover cleanly from worker errors. Clear busy state, preserve the last good world, show the failed setting and offer retry or revert. | Inject a worker failure and continue editing or flying the restored revision. |
| 25 | P1 | Pair ranges with numeric entry, keyboard increments, units, default marks and per-field reset. | Type a precise value, reset it and undo the reset without touching adjacent fields. |
| 26 | P1 | Show which layers will change beside the focused control, including which work is cached. | Raise predicts channel changes while Uplift predicts erosion and downstream replanning. |
| 27 | P1 | Preserve camera, selected object ID, open sections and scroll position across preview swaps. | Repeated growth edits keep the same town and framing even if indices change. |
| 28 | P1 | Add a before/after comparison at one camera pose with changed area, house count and clearance deltas. | Compare two seeds without moving the camera or overwriting either world. |
| 29 | P1 | Split the habitat, layout, appearance and GPU caches. Rebuild only consumers of changed inputs. | A brick-to-timber change preserves roads and skips hydrology and route search. |
| 30 | P0 | Make pending and unavailable actions explicit. Disable launch and edit gestures that require a finished bake, with a reason. | During erosion, clicking a visible action never appears to do nothing. |

**Suggested gesture test.** Begin at 1.0, pause at 1.3, move to 1.65 before the first result returns, pause again and release. Only 1.65 may become durable. Undo returns to 1.0. Treat 150 ms as a tuning hypothesis and measure time to first useful frame on slower hardware.

## 31–40 · Landform and sculpting

**Evidence.** The generator already has distinct basin, tilt, bend, relief, noise and rock-band terms. Expose meaningful shapes with previews before adding more independent noise sliders.

| ID | Priority | Change | Acceptance check |
|---|---|---|---|
| 31 | P1 | Organize Terrain into World, Relief, Geology and Local edits. Explain the stage and physical effect of each control. | Users can distinguish map width, feature wavelength and grid resolution without a manual. |
| 32 | P1 | Add relief targets in metres and a live elevation distribution showing low, median, high and submerged area. | A designer can tell whether a requested 80 m drop fits before building a course. |
| 33 | P1 | Give valley worlds independent floor width, wall steepness and longitudinal gradient. | Widening the floor increases flat land without stretching the entire map. |
| 34 | P2 | Offer editable valley axes and mountain spines using world-space curves with falloff. | Bend a ridge around a pass while distant pinned features remain stable. |
| 35 | P2 | Expose island aspect ratio, shoreline irregularity and offshore shelf width. | The same seed can produce a long island with a shallow shelf and a closed coastline. |
| 36 | P2 | Make basin depth, sill elevation and outlet position editable with a spill preview. | Lowering a sill changes the lake limit and shows the downstream receiver. |
| 37 | P2 | Let rock type, band thickness and dip control hardness, erosion and visible strata together. | A resistant band aligns with a persistent ledge in a cross-section. |
| 38 | P1 | Add brush strength, falloff and a signed height delta readout for Raise and Lower. | Two strokes with the same radius can make a shallow berm or a tall mound predictably. |
| 39 | P1 | Add flatten-to-sampled-height, smooth and grade-between-points brushes with volume estimates. | Form a launch pad and ramp without a discontinuity at the edge. |
| 40 | P1 | Add a section tool showing original terrain, sculpted bed, final grade, water and route profile. | A section through a bridge explains the deck height and the river beneath it. |

## 41–50 · Water, weathering and drainage

**Evidence.** Current rainfall is a relative input. The flood solve determines full spill levels. Changing the ground for roads does not rerun watershed routing.

| ID | Priority | Change | Acceptance check |
|---|---|---|---|
| 41 | P1 | Separate long-term erosion forcing from present-day streamflow and show each control's units or relative scale. | Preview a dry season without erasing the valley carved by previous rain. |
| 42 | P1 | Expose sea level and edge outlets as boundary conditions shared by drainage, ocean rendering and physics. | Raising sea level floods connected low land consistently in the editor and flight. |
| 43 | P2 | Generate spatial rainfall from prevailing direction, uplift and rain shadow with a paintable override. | In a controlled ridge fixture reversing wind swaps the wet and sheltered sides. |
| 44 | P2 | Model infiltration and runoff by substrate and cover. Account for retained water. | Equal rain produces less immediate runoff on permeable soil than on sealed ground. |
| 45 | P2 | Track lake storage, evaporation and overflow with a selectable steady-state or seasonal preview. | An isolated basin can stay partly full and spills only after reaching its sill. |
| 46 | P1 | Add a watershed inspector with flow arrows, upstream area, downstream tracing and named outlets. | Clicking a stream highlights its catchment and a terminating path without cycles. |
| 47 | P2 | Refine channel cross-sections below grid scale, with distinct banks, bed and floodplain tied to discharge. | Oblique views and support probes agree at both edges of a narrow diagonal creek. |
| 48 | P2 | Model outer-bank erosion and inner-bank deposition on bends within a bounded sediment budget. | A curved test reach develops an asymmetric section with accounted sediment transfer. |
| 49 | P1 | Derive a flood-risk layer from high-flow scenarios and feed it into site and road costs. | A dry low bench can receive a flood warning before the author places a house. |
| 50 | P1 | Recheck drainage after road grading and terracing. Resolve obstructed channels with an explicit culvert, span or reroute. | A new embankment cannot silently disconnect a traced outlet or strand a water mesh. |

## 51–60 · Ecology, land use and paint

**Evidence.** Habitat fields precede development. Placement uses exclusions later. Surface paint changes rendering, and no-build currently allows roads to pass.

| ID | Priority | Change | Acceptance check |
|---|---|---|---|
| 51 | P1 | Group paint by effect, with separate Surface, Sculpt, Ecology and Planning tools linked from their parent tabs. | A user starting in Flora can reach the forest brush and return to the same diagnostic layer. |
| 52 | P1 | Store editable stroke groups with visibility, reorder, isolation and per-mask erase or subtraction. | Remove an old moisture patch without undoing subsequent gates or erasing gravel. |
| 53 | P1 | Split no-build into no structures, no roads, preserve habitat and complete exclusion, with footprint checks. | Repeat the (−28, 84) test. A road exclusion reroutes or reports infeasibility. |
| 54 | P1 | Show a point inspector for slope, wetness, fertility, exposure, biome, cost and disqualifying rules. Give overlays numeric legends. | A zero-suitability pixel identifies all failing thresholds. |
| 55 | P1 | Offer explicit material semantics for decorative paint versus physical surface and vegetation clearing. | A gravel track affects the configured contact and cover layers only when requested. |
| 56 | P2 | Connect vegetation regions to temperature, elevation and water availability through editable biome profiles. | A cool highland and a warm coast select distinct plausible plant mixes. |
| 57 | P2 | Replace abrupt species thresholds with seeded transition bands and species competition. | A transect across the treeline shows gradual density change and reproducible mixed stands. |
| 58 | P2 | Model canopy age, disturbances and regrowth as a separate timeline from town growth. | Clear a stand, advance regeneration and see young trees before mature canopy. |
| 59 | P2 | Allocate farm parcels, pasture, orchards and woodland from soil quality, ownership boundaries and road access. | Field edges follow terrain or parcel boundaries and leave an access path. |
| 60 | P1 | Recheck final plant positions and crown envelopes after jitter, grading and lot changes. | Trunks stay out of wet cells, carriageways and doorways even at maximum density. |

## 61–70 · Population, capacity and growth

**Evidence.** A village's 5–220 target feeds a frontage budget. Four targets of 220 requested about 158 houses and produced 53. Increasing the target also increases computed wealth.

| ID | Priority | Change | Acceptance check |
|---|---|---|---|
| 61 | P0 | Make automatic, manual and wilderness placement explicit recipe modes. Preserve old v2 empty-list behavior on migration. | Deleting the last manual center leaves zero sites through save, reload and reshuffle. |
| 62 | P1 | Replace the linear population range with a logarithmic slider, exact integer entry and a separate zero state. | Low values are easy to tune and 1,000 or 10,000 can be entered without misleading the user about actual capacity. |
| 63 | P1 | Convert resident targets into households, dwellings and building types using configurable household size, vacancy and units per building. | A known fixture reconciles residents, occupied units, vacant units and structures. |
| 64 | P1 | Add per-site and map totals for target, housed, available capacity and unmet demand, with the binding constraint. | The baseline displays unmet frontage demand instead of implying all residents fit. |
| 65 | P1 | Estimate feasible capacity from usable land, street access, setbacks and permitted floors before committing a target. | A steep 30 m site shows a smaller estimate than a broad accessible bench. |
| 66 | P1 | Allow site-specific expansion, infill, vertical growth or an accepted shortfall when the target exceeds capacity. | A constrained town can meet more demand without moving its locked center. |
| 67 | P1 | Preserve viable buildings and streets across growth increments. Require an explicit redevelopment reason for removals. | Raising 100 to 150 at the same four sites retains occupied lots or explains each loss. |
| 68 | P1 | Give each center a stable ID, an optional name and separate location, plan and building locks. | Moving another center leaves a protected district unchanged or reports a precise conflict. |
| 69 | P1 | Let Suggest target a count or total population using area-aware spacing and ranked alternate sites. | Request six sites and receive six feasible candidates or a quantified shortfall. |
| 70 | P2 | Separate prosperity, building quality and local growth history from resident count. | A large working settlement and a wealthy hamlet can coexist without saturating the same wealth field. |

**Slider design.** For thumb fraction `t` from 0 to 1, use `round(min × (max / min)^t)`. An illustrative range from 1 to 10,000 places 1, 10, 100, 1,000 and 10,000 at equal thumb distances. This is a demand range, not a promise of 10,000 simulated people. Keep exact entry authoritative. Use a separate zero state for an inactive site. Update validation, migration, worker limits and display together. Never allocate one entity per requested resident merely to show a target.

**Worked example for the new model.** Assume 1,000 residents, 2.5 residents per occupied dwelling and a 5% vacancy target. That needs 400 occupied dwellings and 422 total units after rounding up. A plan with 80 detached units and 20 buildings of 12 units has 320 units. At the same vacancy rate it can house 760 residents. Show 240 unserved and offer 102 more units, a larger district or a smaller target. These are example design assumptions, not measurements of the existing valley.

## 71–80 · Routes, bridges and tunnels

**Evidence.** Reversing the same four pins changed the outputs. The generator connects each site to an earlier one, prices reuse and tests tunnel savings along selected trunk paths.

| ID | Priority | Change | Acceptance check |
|---|---|---|---|
| 71 | P1 | Replace list-order dependencies with a costed candidate network, stable tie breaks and explicit development priorities. | Reversing the JSON array preserves geometry when priorities are equal. |
| 72 | P1 | Show connected components, unreachable sites and reasons for rejected links. Offer ranked alternatives. | An isolated island reports which crossing constraints prevented a link. |
| 73 | P1 | Introduce a road hierarchy with trunks, collectors, local loops and service lanes driven by travel demand. | A growing district adds usable frontage beyond two opposing street ends. |
| 74 | P1 | Provide editable route anchors, preferred corridors, crossing points and protected segments. | Moving a via point rebuilds affected connections while honoring locked segments. |
| 75 | P1 | Show route cost by distance, slope, reuse, wet crossing, earthworks and habitat loss. | A designer can explain why a longer detour won and compare it with a bridge. |
| 76 | P1 | Constrain horizontal curvature, vertical transitions, grade and crossfall by road class. Validate center and both wheel paths. | A tight switchback with a feasible centerline but a steep inside edge is flagged. |
| 77 | P2 | Balance cut and fill, limit exposed wall height and insert retaining structures where justified. | A hillside road reports earth moved and avoids unsupported vertical faces. |
| 78 | P1 | Solve bridge approaches and deck elevations jointly with nearby junctions. Reject irreconcilable anchors. | Two adjacent spans join without a step or an unreported excessive grade. |
| 79 | P2 | Select bridge type, pier spacing and bank setbacks from span length, flood envelope and channel geometry. | A specified open channel remains free of conflicting piers and low deck beams. |
| 80 | P1 | Sweep a full tunnel clearance envelope along portals and bore, including cover, water and approach lanes. | A vehicle can traverse both directions while separate roof and interior support tests still pass. |

## 81–90 · Parcels, buildings and settlement identity

**Evidence.** The current frontage pass tries offset points near roads and adjusts nearby elevations. A village, harbor and yard need different reasons to occupy land.

| ID | Priority | Change | Acceptance check |
|---|---|---|---|
| 81 | P1 | Create parcel polygons from street frontage, block depth, waterways and reserve boundaries before fitting houses. | Every building has a non-overlapping parcel and a stable owner site ID. |
| 82 | P1 | Track candidate rejection reasons and visualize failed lots by slope, radius, access, collision or exclusion. | Requested, accepted and unmet housing reconcile per site. Rejected candidates are counted separately. |
| 83 | P1 | Test the rotated footprint, roof overhang, entrances and setbacks against neighbors and protected land. | A center outside a mask cannot place a building wing inside it. |
| 84 | P1 | Connect every entrance to a reachable street or footpath using grade-aware access paths. | No door opens into a wall, stream or inaccessible drop. |
| 85 | P1 | Fit stepped foundations, split levels and retaining walls to slope with a maximum exposed plinth. | A steep lot receives a plausible treatment or a rejection, never an unexplained tower base. |
| 86 | P2 | Give archetypes functional prerequisites and assets. Harbors need usable water access, yards need loading space and outposts need an approach. | An inland harbor returns a relocation suggestion instead of generic housing. |
| 87 | P2 | Assign jobs, services and civic buildings by population and network travel distance. | A service catchment follows a bridge crossing instead of passing straight through water. |
| 88 | P2 | Derive a historic center, later extensions and denser infill from access and growth history. | Pausing growth at successive dates reveals a coherent settlement sequence. |
| 89 | P2 | Assemble regional building families from climate, local materials, roof pitch and parcel proportions with limited variation. | Adjacent houses share a construction tradition without identical silhouettes. |
| 90 | P2 | Generate sidewalks, crossings, drainage ditches, fences, lamps and yard entrances from frontage usage. | A driveway interrupts the curb and fence and has a clear sightline to the road. |

## 91–100 · Flight validation, handoff and regression tests

**Evidence.** Matching editor and simulator fingerprints prove that both loaded the same sampled content. They do not prove that the loaded course is flyable.

| ID | Priority | Change | Acceptance check |
|---|---|---|---|
| 91 | P0 | Track course dependencies by world revision. Revalidate after terrain, water, object, route or gate changes. | Switching valley 42 to island flags all 12 buried centers before the race action can run. |
| 92 | P0 | Check gate opening, ring thickness and approach against water, terrain and colliders using height-aware tunnel queries. | A bridge gate with a clear center but a clipped rim fails. An interior tunnel gate under intact rock passes when clear. |
| 93 | P1 | Give gates explicit anchors to absolute altitude, terrain clearance, water, bridge bay or bore axis. Preview reattachment or mark the anchor lost. | Sculpting shifts a relative gate while an absolute gate holds position and can be flagged. |
| 94 | P1 | Optimize scenic gate order and add transitions using travel distance, heading change, climb and vehicle envelope. | The baseline 453 m transfer is justified, rerouted or broken into verified segments. |
| 95 | P1 | Add insert, reorder, reverse and selective regeneration, with locked gates and a route direction overlay. | Repair the bridge section without deleting the manually aligned finish. |
| 96 | P0 | Add a preflight report with click-to-focus, fix previews and separate eligibility for editing, free flight and racing. | Invalid gates block race only. A bad spawn blocks the affected launch and identifies a safe alternative. |
| 97 | P1 | Let authors set and test launch poses, including orientation, craft clearance and the first-gate approach. Share the chosen pose across modes. | Test Fly and Main start at the saved pad with the same heading and adequate clearance. |
| 98 | P1 | Extend parity tests to sample heights, water, paint, critical collision shapes and spawn after save and reconstruction. | A deliberately flipped row or missing material stroke fails even when object counts match. |
| 99 | P1 | Bind saved courses to immutable world revisions with canonical content hashes and a portable bundle. Resolve missing or blocked session transfers in the UI. | Reopen a named race after a browser restart and recover the same world without relying on the original tab. |
| 100 | P1 | Maintain a fixed seed and edit corpus with deterministic replay, automated lap attempts and time and memory measurements across devices. | CI reports the failing seed, sequence, first conflict and resource change. Human playtests still assess fun and legibility. |

## Acceptance journeys spanning several changes

1. **Explore without loss.** Create a world, pin it, paint a meadow, add a locked harbor, save, shuffle, close the browser, reopen the draft, compare with the pin, duplicate and delete the duplicate. Confirm the original and exported file still replay.
2. **Change scale without moving the world.** Begin at 1,024 m and 4 m. Place landmarks and a painted path. Refine to 2 m and expand east. Check distances, masks, actual waterline, contacts and spawn. Crop through a gate and require an explicit resolution.
3. **Grow a town without hiding failure.** Start empty, request the four baseline villages, increase target through 100, 150 and 220, then try 1,000. Protect a floodplain and move one road. Account for each retained or displaced household and verify access.
4. **Change the landscape after finishing a race.** Generate the baseline course, switch to island, inspect the conflicts, repair or revert, run Test Fly, then complete a timed lap in Main. Reopen its saved revision after editing the parent world.
5. **Recover from interruption.** Drag during a slow bake, cancel, exhaust storage, retry, open the same project in another tab and simulate a worker failure. The last confirmed revision must remain recoverable throughout.
