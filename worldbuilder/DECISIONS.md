# WorldBuilder 6.1 decisions

## Globe playback and map controls

- The formation solver supplies twelve cumulative impact fields and a scalar melt fraction. The surface shader uses relief and melt for an illustrative texture stable on reverse seek. The globe blends each interpolated impact height toward the first tectonic height as elapsed formation increases. Clouds, water and the surface palette fade in over the latter part of formation. This is a display transition. Intervening geologic ages, convection and a physical ocean condensation history are unsolved. Crust thickness and plate labels during Origin preview the initial tectonic state.
- Plate history keeps the large-scale relief and detail fields fixed in planet coordinates. Changing plate ownership, boundary stress, uplift, oceanic age, volcanic relief and sea level alter the landscape without transporting entire continents as rigid blocks. Compare the gold contour of zero datum-relative height from the first k=7 frame against current relief. The k=8 mesh interpolates the two parent heights and plate colors separately. The present-day drainage refinement can introduce local differences from k=7.
- The WASM observer records each plate’s instantaneous Euler pole in view coordinates. The white arrows sample every 397th coarse vertex and its plate in the upper bracketing keyframe. Length scales the local tangent vector by activity and 300 five-Myr steps for visibility. Arrows indicate direction and relative speed. They neither predict displacement nor trace trajectories. They appear on the intact Plates map after formation. The overlay and its reference shoreline leave the world descriptor, cache keys and exports unchanged.
- The Ice clock traverses the same twelve mass-balanced fields out and back with a fixed maximum at 21 ka. No periodic orbital solver or ice-sheet hysteresis is implied. The temperature map now scales the maximum cooling by the same intensity, tilt factor and eccentricity as the climate solve. Intermediate displayed temperatures interpolate the endpoint anomaly. Weather and drainage overlays still include present-day fields.
- A section uses three perpendicular planet-fixed planes. A ray through the open octant selects its first face. Drag projects onto the face normal in screen space, using vertical movement near an end-on view. Offsets are limited to ±0.48 radii so the apex stays inside the sphere. The faces sample the nearest historical crust and slab values at 193 rim points and exaggerate crust thickness for readability. Translucent walls expose the clipped Interior meshes and plume tubes. The colors and widths are illustrative.
- Map fields are mutually exclusive. Wind bands compose independently and persist across tab changes. Replay stores the band mask, reference coast, arrows, plane basis, offsets and opacity. Reports with a single wind layer still load.

## One development directory

The application lives in `worldbuilder/` on `codex/worldbuilder-v6.1`. Its parents preserve the V6B implementation and the complete 104-file WorldBuilder source snapshot of Model 5.6 (6105c91). The other V6A branch remains available for comparison. V6A supplied the WebGL timer approach, sky fill and warm bounce lighting, and the idea of coupling local crater density to the origins control. The V6B renderer and its antialiased strata, detailed drainage grid and 32-sample horizon remain in use.

Revision 6.1 keeps descriptor schema 3 and accepts 1 and 2. The cache key now starts from `worldbuilder-6.1` because both terrain and packed metadata changed. The title, header, package, report model and manifest identify this release independently of its path. Keep the existing `WorldBuilderV5/debug-1` report format identifier and local storage path so both servers understand captures. No report database, image store or browser cache is copied into the application. Ports 4527 and 4528 avoid conflicting with earlier builds.

## Restored inspection and replay

`src/review.ts` connects capture and comparison to workbook state and worker completion. A new report stores the full timeline cursor and formation state as well as the fraction used by the solver. For old reports the ice fraction is mapped onto the retreat segment because the prior format did not record direction. Replays use current physics. They show the original image, compare stage keys and allow a new image to be attached explicitly. Settings such as the auto-post preference are origin-local. An already open older workspace may need refreshing after a change on the new port because live updates are per server.

## Merged terrain and display trade-offs

The 5.6 receiver paths, bounded lake storage, shared regional routing, coastal fetch, sediment transport, fire and mixing operate in the planet-fixed V6 frame. Trunks reproject at each watershed level. Before Local, the two unused sunlight bytes hold a discrete half-float receiving level or terminal discharge. Discharge values above 65,504 saturate in this auxiliary channel. Groundwater has its own channel throughout. Only the local model writes actual sunlight. The 30-byte cache layout is unchanged. The production mouth fan now deposits a fraction of routed sediment, attenuated by waves and capped by depth. This supersedes the older seven-cell fan described below. The local model continues to transfer cut material into the active column budget during each epoch. Local bombardment uses the V6B parameter name `origins.bombardment`.

The interactive strip can bypass L12 and uses 128-cell tiles. Small channels and depth can therefore differ from a full bake. Use a bake or export for measurements. The default Atlas view and four linked example recipes follow a verified flowing channel in the new model. Historical investigation coordinates stay unchanged. Legacy recipe names describe the original observations and do not guarantee the same features in a newer landscape.

The WebGL extension measures elapsed GPU work around a renderer draw where available. Results are collected asynchronously and disjoint samples are discarded. The compositor trace measures presentation separately. Both measurements depend on device and system load. Earlier decisions and their limitations follow.

# WorldBuilder V6 decisions

## Phase 1 · Placement, memory and reproducibility

- V6-13 and V6-15. Only the 12 pentagons need a force correction. Apply 6/degree after collecting arc deposits. For a finished globe search 768 Fibonacci poles × 16 twists. A multi-source graph distance from land and discharge above 500 m³/s approximates angular clearance. Reject depths under 500 m when better candidates exist. The search maximizes the worst score on this finite grid. No orientation can guarantee eight deep corners for arbitrary land distributions. Dry worlds use identity. North, wind, export, progress and vector transforms share the same frame.
- At a three-face vertex use a bounded two-cell normal extrapolation from each edge before blending. Recompute the metric per cell above 0.43 absolute shear. Blend the two or three charts within two cells of the seam in face order, rounding only their seam coordinates to about one millionth of a cell. Salt depressions with exposed uphill spill paths terminate locally. Fuzz checks cover continuous samples and the actual global receiver graph. They cannot prove all local river beds descend after later erosion.
- V6-16. The solver uses a linked hash map with expected constant-time recency updates and eviction. Hash table order never determines a numerical reduction. Cap packed entries at 448 MiB and queue at most six disk writes. A 40-slot FIFO uses weak references between stripes, so old stripes cannot pin evicted buffers. The cold comparison counts distinct primary tile IDs per stripe, a lower bound on the prior lookup count. It measures window misses, not avoided terrain solves.
- V6-17 and V6-20. Each worker sends one static schema including the six rocks and five stacks. GLSL receives generated defines. Transfer independent buffers, copying borrowed WASM views before a transfer. ZIP stores by default and optionally deflates the three rasters at level 1, trading CPU time for size. Browser blobs and GPU resources are outside the linear heap.
- V6-19. Workbook state is shared by the UI and worker client. Event binding happens after initialization. The 50-entry input history excludes buffers, orbit and playback. The V5 notes below are historical.

## Phase 2 · Formation, climate and time

- V6-01. The stage −1 model uses Earth-normalized mass, spin and energy scalings. Impact momentum and a tidal multiplier stand in for angular momentum evolution. U/Th/K and aluminium-26 are heat multipliers. There is no orbit integration, satellite trajectory or isotope decay chain. Twelve cooling and cumulative bombardment samples feed a crust offset and annular weakness. A seed fixes impact sites. Direct values in overrides pin individual stage 0 inputs, including values equal to the old defaults.
- V6-02. Accumulate normal closure at continental contacts. At 300 Myr intervals update Euler poles and rebase donor trajectories, joining contacting labels on a longer cycle and rifting large insulated continents. Split labels can reuse extinct slots. Insulation uses time-integrated continental area and mantle activity. Subsidence uses capped crustal age and an area-weighted basin correction. These rules do not solve viscous mantle dynamics.
- V6-02 storage. An independent Deflate block begins every eight frames. Intermediate records encode bytewise XOR with the preceding frame. OPFS receives grouped writes and playback seeks to one group at a time. Blob snapshots provide fallback for unavailable or invalidated files. Keep the two newest frames and the first, plus nearby decoded groups. The 120 MB check concerns active history arrays. The full model also contains topology, solver fields, display buffers and the terrain cache. Browser blob residency and garbage collection are separate.
- V6-03. A linearized carbonate feedback compensates 79% of a radiative change with asymmetric saturation at −12/+24 °C. There is no carbon inventory or evolution of the stellar spectrum. Geological samples use five short upwind transports with altitude-dependent rainout and cold-surface albedo feedback. Glacial steps solve local accumulation against freezing and supply with a four-iteration ice feedback and redistribute basal mass using cell areas. The LGM solve bounds ice availability. Atmosphere endpoints supply the glacial model. Global budget arithmetic uses f64 liquid equivalents and the display stores ice rounded down to whole metres.
- V6-11. The k=8 surface and water shells use actual drainage vertices. Six k=7 data textures provide history and climate by paired subdivision-parent fetch. Fine present-day relief includes a bounded stress and fault offset. Clouds and interior sections stay coarse. Historical frames cannot reconstruct sub-grid fault histories. The live solver can show its k=7 mesh before the refined surface arrives.

## Phase 3 · Nested terrain

- V6-08. A direct 28 km to 4.9 km jump would exceed the 4.5 ratio. Start with an extra L1 watershed, then advance by up to two levels. Earth's visible stages use L4, L8, L10 and L14. L2 reuses watershed routing, L6 runs the glacial and regional pass, and L12 runs meso hydraulics and a second groundwater relaxation. Level numbers shift with radius. Resolution is nominal, with anisotropy in actual cell geometry. Interior detail uses correlated seeded relief and a resistant spur term. The preview has fewer cells and epochs. Strip previews use the meso parent directly because their finest possible density is already that of L12. Marine cubic interpolation stays in place well below lowstand.
- V6-04. Every 80 Myr a plume adds a vent to a 560 Myr chain. Advect vents under the local plate pole, attenuate by age and rasterize a finite envelope. Broader shields, arc cones with a central deficit, and stair-stepped flood units use this field and the overriding plate and fold fields. Three upwind transport iterations supply an ash term for fertility. This is a relative exposure model. No magma mass, plume buoyancy, lava rheology or particle trajectories are integrated.
- V6-05. A bounded sliding-bed term broadens troughs. Local concavity and near-freezing headwall relief drive plucking. Preserved divides can form arêtes. Unloading reduces net excavation. Move the resulting column to the lateral margin or up to ten cells along the ice surface. The alpine test accounts for excavation and deposition on equal-area columns, separately from regional tectonic uplift, sediment input and open fluvial export. There is no elastic plate solution or guarantee of a particular fjord or pyramidal summit.
- V6-06. Each tier projects hashed lattice centres onto the sphere. The compact profile includes an excavated bowl, crest, ejecta and a diameter-dependent peak. Pressure sets minimum diameter and survival. Ocean fraction reduces survival globally, suppressing fresh small impacts for wet Earth. Preserved local craters undergo subsequent terrain passes. The large primordial basins have a separate formation history. These terms do not integrate impact energy or predict an absolute crater count.
- V6-07. Erodibility squared and preferential weak-layer retreat act on folded 32 m beds. Carbonate depressions dissolve and divert runoff into unresolved conduits. Delta fans use a bounded discharge-based supply over seven cells and wave fetch raises a shallow shore bar. Saturated debris can impound water after slope failure. Cutbank and point-bar positions use a local bend estimate on the inherited network. Neck cutoff, lake persistence, fault offsets and individual landform classes are emergent or approximate. No solved cave network, marine sediment reservoir or long-term planform migration.
- V6-09. Run a coarse-to-fine hydraulic head relaxation with wet constraints, then initialize the local ecology iteration from depth. A precomputed channel footprint supplies time-distributed incision, adjusted for rock and roots each epoch. Transfer excavated columns to the bar before computing water, light, soil transport and growth. Include uplift and apron-crossing bar transfers in the active-core balance. Flood response uses smooth aeration with mortality. The channel footprint remains fixed during this short integration.
- V6-14. Shared parent discharge and soil replenish a tapered inflow in the outer meso apron. This preserves order independence but does not solve a simultaneous inter-tile flux system. Wet river samples share absolute face coordinates. Zhang-Suen thinning precedes undirected graph traversal with diagonal shortcut suppression. Use water-surface endpoints and discharge to orient chains. Lake outlines still merge row spans. River width is hydraulic. Flat reaches, cycles, shoreline classification and unresolved tributaries remain ambiguous. Sparse graph memory depends on wet area. A depth-first intersection test against the extract on the final stripe adds tiles missed by coarse pixel centres. This costs additional tile solves when output pixels are far apart.

## Phase 4 · Playback and presentation

- V6-12. Preserve one range control and give each process a segment. Within each segment normalized progress t is shown at −log₁₀(1 − 0.9t). Show elapsed accretion time over the first 0.1 Gyr or the planet age, whichever is shorter. Tectonics uses the configured history and sampled years. Replay the glacial sequence forward to 21 ka and backward to the present on a 100 kyr clock. This assumes symmetric response at a given forcing. Watershed and regional processes each have a 10 kyr display interval, meso events 1 kyr. These durations are illustrative because the passes are indexed iterations. The clocks overlap and do not form a single physical age axis. Ecology uses the configured elapsed years, followed by seasonal tint over the final tenth of the segment. Seasonal shading does not drive another soil solve.
- Store 128² or smaller terrain deltas in elevation, water, humus and biomass. Other channels and the site readout describe the final model. Watershed deltas include the actual pre-routing, post-routing and post-evaporation states plus five fractional channel cuts. The final state is computed from restored initial columns. The display is approximate between solves. The player pauses its clock through cold work and keeps the aligned canvas through camera handoff. A retained history avoids recomputation. A reopened area without deltas can require a replay of the requested tier even when the last frame is in OPFS. Deep ocean fast paths have no evolving terrain.
- V6-10. Use the displayed height texture in four directions at radii of two, eight and 32 samples for approximate horizon occlusion. Outcrop bedding uses folded depth with derivative filtering. Sediment thickness, slope and debris flags vary roughness. Water, cover and table depth drive the exposed bank transition. These are visual cues, with no change to physical heights, exported lithology or unexaggerated diagnostic slope. Habitat and fire patches can still reveal the underlying grid. Diagnostic colour scales receive only bounded illumination.
- V6-18. Chromium `Display::FrameDisplayed` timestamps measure compositor presentation cadence during each named operation. They do not measure shader execution time or the end-to-end delay for a specific pointer event. Timer quantization and display refresh can dominate the percentiles. The trace is headless on a Metal adapter. Physical Safari and touch hardware are separate unverified targets.

# WorldBuilder V5 · planet creation review

Baseline 217debd. The six tabs mix model inputs, time slices and progressively smaller map footprints. A user can jump into a valley without knowing what the star, plates or runoff contributed. The initial checklist is followed by the implemented changes and the reasons for each choice.

## Initial findings

- Origins. Put stellar and orbital conditions before geology. Show the incident energy range, year, temperature balance and lifetime estimate. Flag impossible or extrapolated combinations. Keep fantasy inputs available. Replace the uncalibrated “habitable” bar.
- Climate. Average irradiance over eccentric orbits. Treat complementary obliquities consistently. Make the annual latitude gradient sensitive to high tilt. Reconcile seasonal endpoints with advected temperature. Use the same gradient in the ice budget and globe preview.
- Geology. Connect planetary age to mantle activity. Prevent inactive boundaries from creating fresh crust. Distinguish spreading, transform motion and convergence. Review slope units, glacial transport and inherited relief.
- Life. Carry local elevation into temperature. Model growing season, available light, drought and inundation. Stop dry planets producing vegetation from baseline moisture. Separate sterile substrate from actual biomass. Make fire risk stable across time subdivisions.
- Scale. Expose the finer drainage network. Increase terrain display sampling with each map. Separate simulation cells, preview sampling and output pixels. Show the physical footprint and cost before export. Validate the same rounded grid as Rust.
- Exploration. Explain each transition, let users inspect the selected site and follow water, show only usable layers with interpretable keys, and make experiments reversible. Review stale results, keyboard operation and narrow screens.

## Alternatives set aside

- A seventh mandatory setup page would disrupt direct navigation, existing descriptors and muscle memory. Keep the six landmarks. Put initial conditions in the first one.
- Increasing the entire planet to metre spacing would require hundreds of trillions of cells. Preserve the tiled hierarchy and refine the selected footprint. Extra display samples alone cannot add physical detail.
- A full stellar evolution track, N-body integration, atmospheric escape and a species-level ecosystem need new state and calibration. Use bounded, documented proxies where they can inform a decision. Avoid declaring a planet habitable from temperature alone.
- Keep plate duration independent of planet age for controlled experiments and old recipes. Warn when the interval predates formation.

## 01 · Energy before terrain

1. Corrected annual flux by 1/√(1−e²) and derived both apsidal extremes from the same mean. An explicit flux override still wins. [Orbital forcing](https://iopscience.iop.org/article/10.3847/1538-3881/aaa301).
2. Separated radiative equilibrium from greenhouse warming and reported the approximate stellar fuel lifetime, 10 M/L Gyr. This assumes a coeval main-sequence star. [Stellar lifetimes](https://astro.unl.edu/newRTs/HabitableZones/back2.html).
3. Folded retrograde tilts to equivalent seasonal amplitudes. Replaced the linear gradient with a leading harmonic that changes sign near 54.7° in climate, ice and history rendering. [High obliquity](https://www.sciencedirect.com/science/article/pii/S0019103514004771).
4. Applied the atmospheric heat transport correction to both seasonal endpoints. Previously the annual temperature could lie outside its own range.
5. Planet age now modulates plume and plate activity through a bounded inverse square-root cooling proxy, normalized at 4.54 Gyr. This is a design choice for rocky worlds. It does not reconstruct mantle convection or date the start of plate tectonics.
6. Changed the terrain cache namespace to 5.2. Old inputs remain readable. Results may change. Workspace tests passed including new eccentric, retrograde, high-tilt and age checks.

## 02 · Moving rock and water

7. Inactive margins now have no boundary flag. Only divergent margins reset oceanic crust age. Transform margins retain shear relief without manufacturing ridges or trenches. Added stationary, oblique and convergent tests. [USGS plate boundaries](https://pubs.usgs.gov/gip/dynamic/understanding.html).
8. The last partial preview step now integrates only its remaining time. Previously an 8-tick stride could count several ticks twice.
9. Glacier melt follows the full ice transport pass to avoid a dependence on loop direction.
10. Removed the minimum river discharge used in regional incision. Mesoscale hydraulic input now follows rainfall, with explicit dry-cell division guards. Previously a dry planet could erode under invented rainfall before water was cleared at output.
11. Arid talus now responds to the angle control. Retained rock-specific offsets for wetter hills. All 24 solver tests passed. Retained the existing slope conversion in watershed rain because slope() returns horizontal differences in metres in its first two entries.

## 03 · From weather to living soil

12. Corrected temperature by the elevation difference between globe and refined terrain. This avoids applying the entire lapse rate twice. The site readout uses final elevation while growth uses the tile input surface.
13. Seasonal temperature samples now penalize heat and frost. Tilt, slope shading and incident flux regulate plant light. The four samples approximate a growing season.
14. Added plant establishment and flood tolerance controls. Moisture helps growth but standing water limits root aeration. Final channel cuts also remove drowned cover. [Waterlogging](https://www.soilquality.org.au/factsheets/waterlogging).
15. Zero establishment allows a mineral-only local run. Zero water now suppresses local growth during simulation, in addition to the pre-existing final dry mask. Upstream vegetation remains a climatic potential.
16. Converted fire probability to a 4,000-year reference interval, matching the prior default epoch. Subdivision preserves cumulative risk for a continuously eligible patch. Different time steps can still change individual fires.
17. Integrated litter input and first-order humus decay analytically within each epoch. Kept the three-metre storage cap. All 25 solver tests passed, including dry, sterile, submerged, frost, seasonality and fire checks.

## 04 · Mapping scales

18. Each tab now reports nominal full-solve spacing using radius and the actual lattice levels. Globe values use the square root of mean cell area. The second tab refers to drainage. Air transport still uses the first mesh.
19. Rivers now draws the 655,362-node receiver grid with discharge, standing water and evaporative sinks. Sending it only to step 2 avoids quadrupling every tectonic frame. The animated sea level changes the shore. Drainage describes present conditions.
20. Increased terrain display samples along the long axis from 512/512/512/768 to 512/640/768/896. The original model already refined the physical lattice from roughly 1.2 km to 1.2 m. Capped display sampling preserves interactivity and leaves export independent.
21. Reduced strip previews report the model spacing at their chosen quadtree level and tile size. Added actual pixel dimensions after rounding to the export frame, plus revision and biome order. Both WASM builds, TypeScript and the six-stage visual run passed. The atlas test reached step 6 with 658 MB of WASM memory.

## 05 · First decisions

22. Moved star, orbit, rotation and eccentricity to step 1 with shortcuts to orbit, planet and plates. Step 2 owns atmosphere, rain and ice. The reset scope follows the controls. The regression drag now scrolls to the mass control before using its screen coordinates.
23. Replaced the unlabeled color bar with an orbital ellipse, reference energy, extremes, equilibrium and mean temperature, lifetime and mantle activity. The sticky temperature readout remains available while adjusting inputs. Apsides reflect eccentricity. Body sizes are schematic.
24. Added explicit warnings for stellar intersection, stellar lifetime, excessive plate age, inverted latitude heating, dry worlds, temperature extrapolation and manual overrides.
25. Added a concise goal to each step, current-step semantics, status announcements and a display mesh tooltip.
26. Fixed adjacent latitude/longitude edits overwriting each other by reading the current selection on each edit.
27. Validate rounded output dimensions, per-side limits and spacing before changing the recipe. Show grid size and the 35-byte-per-pixel raster cost. Bake describes solver spacing separately from export resampling.
28. Kept the single and threaded code paths. The small native fixture matched Chromium, WebKit and Firefox with each engine in both modes. The production build and type check passed.

## 06 · Exploring a location

29. Focus readouts report present conditions on the nearest solver or display sample, with separate climate and drainage grids. The last step samples the displayed footprint centre. Labels distinguish these from transient timeline states.
30. Find river searches the current grid for a channel. It works from weather to mesoscale and never moves the selection without a click. A first walkthrough reached a coastal cell that resolved below sea level. The search now prefers inland channels. Repeating the test reached flowing water at 112 m. Refinement can shift a river, so repeat the search on each map as needed.
31. Added biomass, moisture, material erodibility and sediment maps. Only the local step offers layers requiring the ecology solver. Added persistent color keys. The terrain slope layer now removes display exaggeration.
32. Bare terrain no longer turns green from soil fertility alone. Preserved climatic potential on the coarser maps. Removed visited styling from the active step to keep its number visible.
33. Added npm run test:creation. It covers both adjacent coordinates, river search, display progression, material and biomass layers, and a rejected zero-pixel extract. It passed, as did the revision checks including 10 Gyr history and mobile header.

## 07 · Safe experimentation

34. Undo and redo retain up to 50 input snapshots, including focus positions for intermediate stages. Pointer gestures form a single edit. History is session-local and excludes output buffers. Keeping camera movement outside history makes it possible to orbit without losing a redo branch.
35. Added keyboard shortcuts while preserving native text undo and Space activation of buttons and checkboxes. Layer controls report expanded and selected states. Escape restores keyboard focus.
36. Marked the viewport busy during solves. Invalidated old site data on parameter edits. Cancel now exposes a recalculation action. Explicit jobs supersede pending slider timers to avoid interrupting an export. The creation test exercised undo and keyboard redo. The workbook test passed including imports, zoomed strip previews, baking, a six-file ZIP, native equality and mobile panel access.

## 08 · An evolving energy supply

37. Added early luminosity as a fraction of current power. The default 70% is a solar-inspired scenario. A linear ramp is easy to inspect and holds the present endpoint fixed. It is not a stellar evolution track. [NASA on the faint young Sun](https://science.nasa.gov/solar-system/starstruck-nasa-research-shows-how-suns-ancient-history-shaped-earth/).
38. The epoch temperature changes with the fourth root of flux while albedo and greenhouse warming stay fixed. Grounded ice and sea level now respond at every recorded geological age. The same forcing feeds the history shader and the timeline readout. Weather and local ecology use today's conditions.
39. Capped the extrapolation at formation. An explicit flux pins the entire history. A temperature override permits changing irradiance while temperature stays fixed. History reuse checks both early and modern conditions. A test verifies more ice, less ocean height and conserved water on identical topography. The browser test checks the default flux at the oldest and newest frames. All 37 Rust tests, clippy, production build and creation walkthrough passed.

## 09 · Recovery and smaller screens

40. Exposed the active step's nominal spacing in the mobile parameters panel. Verified the panel fits a 390 px viewport without horizontal scrolling.
41. Suppressed stale elevation ranges during transitions and handled jumping to the export panel before constants arrive. A failed worker is recreated lazily on the next action to avoid a retry loop. Added a cancellation and undo regression to the six-step creation test. The test, production frontend build and TypeScript check passed.

## 10 · Reproducible experiments

42. Added four openable recipes for a shared site and verified each with the native CLI. Each uses 4 m output spacing to keep comparative exports small. The reference and bare-site pair isolates plant establishment. The tilted case changes the entire upstream climate. The long history deliberately allows the site to become ocean. A collection of hand-picked scenic seeds would have obscured these dependencies.
43. Documented observed timings and memory separately from physical model limitations. A 30-million-pixel stress export passed. Retained the 32-million-pixel ceiling because a browser uses additional memory beyond the measured WASM heap. No change to the user's other worktrees or default simulator.


## Terrain 5.4 · 18 December 2026

Keep directed river geometry separate from the wet raster through refinement. Use shared, bounded spill calculations near Continental tile edges. Separate runoff pulses and ignition times from ecology iteration count. Share one continuous elevation reconstruction within Continental and spread contact loads before sea-level correction. The [decision and verification record](docs/terrain-5.4/README.md) captures the assumptions, limits, tests, changed atlas defaults and comparison to the [5.3 evidence](docs/terrain-5.3/README.md). Observatory remains the review authority.

## Terrain 5.5 · River crossings, open shores and recovery

The [second seed](http://127.0.0.1:4515/?issue=31) reproduced a tributary losing discharge at the visibility threshold while the larger trunk already contacted the sea. Use both as controls. Select one contributing window at a crossing and reconcile the directed graph before carving. Carry submerged endpoints through refinement, recompute drainage after coastal work and limit new mouth bars to available material. Use one standing level per closed depression and keep internal storage transfers out of river geometry. Integrate recharge, fertility and post-fire growth over elapsed time. The [verification record](docs/terrain-5.5/README.md) distinguishes local connectivity from whole-basin conservation and explains why channel history remains open. Fuho verifies the Observatory cases.

## Terrain 5.6 · Standing water, outlets and wave exposure

[Observatory #39](http://127.0.0.1:4515/?issue=39) linked two failures of inherited relief. A wet receiver chain could lose its bed clearance when finer terrain appeared. A discrete fetch test could carve a deep grid step that survived into Local. Reconstruct one receiving level at a time, reserve a fraction of inherited submerged depth through refinement and carry the receiving head upstream through the approach. Evaluate wave exposure with fractional blockage and distances in metres. Keep the receiver graph for drainage and constrain lateral channel adjustments by valley relief and basin membership. The [5.6 record](docs/terrain-5.6/README.md) documents the approximations, controls and open conservation questions.
