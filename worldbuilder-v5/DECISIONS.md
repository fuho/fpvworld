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
