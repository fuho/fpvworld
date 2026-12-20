# WorldBuilder V7.3.1

Continue development in `~/Repos/oc_html_fpv_sim/worldbuilder` in the main checkout. The app version appears in the browser header and the tab title. Development uses port 4527 and `npm run preview` uses 4528.

This directory contains a standalone Rust workspace and a Three.js workbook. It can run independently of the simulator at the repository root. Start all commands here.

V7.3 updates formation timing, continental breakup, ocean cooling, inland storage and glacial sediment transport. Existing seeds generate new geography. See the [paired 32-world measurements, fixed-water controls and summit profiles](docs/revision-73/README.md).

V7.3.1 updates crustal transport, shorelines, climate and drainage. The [planet audit and Earth comparison](docs/planet-audit/REVISION.md) document the results and the new example river location. Old recipes regenerate with different terrain. Open the [paired atlas](artifacts/planet-revision/index.html) locally and choose **Land bridges** to inspect connectivity.

Select **View star & orbit** below the planetary measurements in step 1. The skippable view also appears during a slow first solve and zooms to the first streamed frame. Body sizes are illustrative. Select **Jump to → Origin** for the inputs and **Accretion · initial conditions** for their outputs and any pins.

V7.2 revised **Plates**. It follows connected plates, times collisions and rifts independently, recycles deep roots and moves volcanic trails and surface changes with the crust. Inland seas can retain their own water. Existing seeds can produce different continents. See the [32-world comparison, research and limitations](docs/plates/README.md) and [verification record](VERIFICATION.md).

Open **Statistics** in the map toolbar after a full solve for planetary measurements, ranked locations and a JSON snapshot. Mesoscale and Local extract also report terrain sharpness. See the [Earth comparison, controlled experiments and Origin investigation](docs/diagnostics/README.md).

## Run locally

Install Node.js with built-in node:sqlite enabled (tested on Node.js 26), npm, Rust with rustup, and Bash. Prepare the Rust tools once.

```sh
rustup target add wasm32-unknown-unknown
rustup component add rust-src
cargo install wasm-bindgen-cli --version 0.2.122 --locked
npm ci
npm run dev
```

Open [WorldBuilder V7.3.1](http://127.0.0.1:4527/). Vite binds to loopback and fails if 4527 is busy. Use a WebGL 2 browser with hardware acceleration. No external API or account is required.

- The first launch builds missing WASM. Run `npm run wasm` after Rust edits and reload the page. A cached matching wasm-bindgen from wasm-pack also works.
- `npm run build` generates both WASM variants, type-checks the workbook and writes the production site to `dist/`. The threaded build uses Rust's experimental atomics and build-std with RUSTC_BOOTSTRAP scoped to the build script.
- Serve the production files at the origin root over HTTPS or loopback. Vite sets Cross-Origin-Opener-Policy to same-origin and Cross-Origin-Embedder-Policy to require-corp. The worker uses up to six threads under cross-origin isolation. If unavailable, it loads the single-threaded module. Use [the single-threaded URL](http://127.0.0.1:4527/?single) to force that path.

## Observatory and older reports

Use **Observatory** in the header to search or group reports, open investigations and compare a saved view. **Debug** captures a new report. The first stroke freezes the map, date and settings. The solver can continue while you draw. Select **Redraw** to capture a newer frame. A live geological capture records its planetary date even when the history is still loading. Partial terrain captures compare against the completed terrain. The local service reuses the existing SQLite database and images. A different browser origin has separate preferences and caches. Static hosting lacks the local API.

**Replay & compare** shows the evolving globe during reconstruction. Local reports start with the planet centered on the selected area and switch to the saved terrain camera as tiles arrive. The preview targets up to four updates per second. It holds the last map while the solver computes dependencies or has no new visible data. The comparison opens when the final map and saved date are available.

Replay uses the current model with the saved descriptor, camera and layer. Old reports can have a different stage key and landscape. The original image stays available for comparison. To test the original geography independently run `npm run test:reference` with the snapshot commit available locally. This builds the preserved 5.6 source in a temporary directory under target and runs all 14 original geographic controls. Run `cargo test --release -p planet-export --test current` to check the V7 Atlas channel and receiving lake geometry on the #38 seed and survey world 1. Run `bash tests/banks.sh` for the V7.1 bank regression against the 7.0 tectonic state. The script needs the original Git commit and creates its own temporary source tree under `target/`. See [the geographic regression results](VERIFICATION.md#geographic-regressions) for the controls that fail with the new model.

## Inspect the original 5.6 locations

The replay links here and in the 5.5 section require the historical local Observatory workspace. On a fresh workspace use the examples and current tests instead.

Compare the [two types of shoreline](http://127.0.0.1:4527/?replay=32), [oblique coast](http://127.0.0.1:4527/?replay=36) and [lake outlet chain](http://127.0.0.1:4527/?replay=38). From Weather & rivers, zoom and rotate, visit Continental, then use Previous to return to the saved globe view. The [5.6 verification record](docs/terrain-5.6/README.md) includes native cross sections, browser determinism checks and remaining limits.

## Inspect the original 5.5 locations

Open the [second-seed estuary](http://127.0.0.1:4527/?replay=31), [Regional crossing](http://127.0.0.1:4527/?replay=18), [Local outlet](http://127.0.0.1:4527/?replay=24) or [lake basin](http://127.0.0.1:4527/?replay=20) with the local Observatory running. The [5.5 verification record](docs/terrain-5.5/README.md) includes the offline checks, sample counts, changed fire control and remaining limitations.

### Earlier controls

Open the [diagonal river](http://127.0.0.1:4527/?example=diagonal), [sloping bend](http://127.0.0.1:4527/?example=bend) or [atlas junction](http://127.0.0.1:4527/?example=junction) for a full Local calculation. The [verification notes](docs/terrain-5.4/README.md) explain how to compare these with the original Observatory cameras.

## Try a controlled experiment

Use **Open** to load one of the files below. The four linked presets share a location at 2.31527428° S, 26.51270002° W. River and Bare river center on a channel here. Changing tilt or age can move it. Each one uses the atlas seed and the same 1 km square. They export a 250 × 250 grid at 4 m spacing. **Undo** and **Redo** keep the last 50 input edits in this tab, including imported recipes and focus positions. Use Ctrl or ⌘ Z, with Shift to redo. Keep JSON files for later sessions.

| Recipe | What to inspect |
| --- | --- |
| [River](examples/river.json) | Go to Local extract. Open Layers and compare soil moisture with biomass. A wet channel can support less terrestrial cover than its banks. |
| [Bare river](examples/bare-river.json) | Same starting conditions with plant establishment at zero. Compare humus, sediment and the cutaway after the same 100,000 years. |
| [High tilt](examples/tilted-river.json) | A 75° tilt reverses the annual temperature gradient. In Weather, select Temperature and move the seasonal slider. Then inspect the same coordinates locally. |
| [Long history](examples/long-history.json) | Scrub back 10,000 Myr. Compare frozen water and the shoreline with early luminosity at 70% and 100%. The elapsed plate history also changes where the continents end up. |

The [review and decision log](DECISIONS.md) explains the model choices, sources and alternatives. Revision 7.3 reads schema 1 and 2, including the older recipe schemas, and saves schema 3. Regenerate outputs and hashes. The BLAKE3 namespace is `worldbuilder-7.3.1` and the browser uses a separate `worldbuilder-v7/` directory. The examples describe hypothetical worlds and simplified processes.

## Seed, duration and water

Enter a **World seed** and press **Enter** or **Apply** to rebuild with the current parameters. **Random** generates and applies a seed. Applying a different master seed clears any stage seeds from imported JSON. Save a descriptor before changing seeds if you want to keep those overrides.

**Early luminosity** controls a linear change from the star's assumed initial output to its present output. The cursor readout in step 1 shows the annual mean irradiance and reference temperature at a past age. Time earlier than formation holds the initial value. Set 100% to hold luminosity constant. A flux override fixes every era. The temperature override bypasses radiative warming. Equilibrium assumes a uniform albedo. The CO₂ weathering control offsets some of the radiative change. Set it to zero to hold the greenhouse contribution fixed. The stellar lifetime estimate assumes a coeval main-sequence star.

**Planet age** sets the shared clock, normally 4.54 billion years. Cooling and impacts follow a 100 Myr schedule. Younger worlds replay only events through their selected age. The mantle evolves through formation and the following 4,440 Myr of plate motion. Older recipes with an explicit plate duration use that solid interval plus formation time. Edit planet age to clear the old duration. The control accepts 0–30 billion years. At full resolution the solver takes plate steps of at most 5 Myr and retains up to 256 geological keyframes (100 on Atlas). Very young and very old planets are extrapolations.

Under **Minor parameters** in Planet, adjust disk composition, impact, tides, bombardment and radiogenic heat. These derive initial ocean coverage, mantle heat, rotation, tilt and core iron. The seed also affects retention and the starting plate count. Editing a derived value pins it even at its nominal value. Double-click its slider to return to the derived value.

**Initial ocean coverage** sets the starting supply before freezing. Basin shape, surface temperature and elevation determine how much liquid remains. Hover over the ocean, sea level and frozen readouts to inspect volumes. Scrub step 1 for geological change and step 2 for ice advances and retreats. The UI shows sea level relative to the present. The manifest includes the present water budget and the recent climate trajectory and 12 glacial response states with `level_m` measured from the model’s fixed rock reference. Raster elevations use signed clearance from the present water surface. Isolated seas can have a different local datum. The budget reports their volume as a subset of liquid water.

The solver integrates over the spherical mesh. It uses liquid water at 1,000 kg/m³, glacier ice at 917 kg/m³ and settled snow at 300 kg/m³. Volumes in the budget are liquid equivalents. Grounded ice and snow draw from a fixed inventory and melting returns the same mass. Floating ice is treated as displaced water. The calculation estimates equilibrium at the sampled ages. After drainage, the present and twelve glacial budgets also reserve above-datum lake storage. Enclosed seas count toward ocean volume. Earlier geological snapshots precede detailed drainage. Atmospheric moisture, groundwater and flowing channels have no separate debit.

Change the seed to change impact times and locations. Use **Late bombardment** to set the number of smaller events and the giant impact controls to change the largest event. Impacts heat the same mantle that subsequently drives plate motion. In **Interior** and **Cutaway**, look for blue and gold anomalies around the dark mantle. Slab cooling changes mantle flow, and flow changes plate rotation. The bright plume pulses follow the simulated source cycles.

See [One planetary clock](WORLD_CLOCK.md) for the schedule, what each scale resolves and how to reproduce the coupling checks.

## Follow moving crust

Plate colors identify the moving plates. One plate can contain ocean floor and continental crust. Every full 5 Myr step carries columns of rock, inherited impact relief and uplift over a spherical mesh. New basalt fills spreading gaps. Cooling deepens ocean basins, and buoyant crust thickens where continents converge. The solver balances the same total water over this changing terrain at every saved age. A coastline can move even while a nearby plate is still.

For a controlled 1 billion year comparison run both commands from this directory. The first turns off plate motion. Both print plate speeds, changes in wet cells, the fraction of planetary area that crossed 19 km of supported crust, and volume errors. The last two arguments set activity and history in Myr.

```sh
cargo run --release -p planet-solvers --example drift -- atlas 0 1000
cargo run --release -p planet-solvers --example drift -- atlas 1 1000
```

## Explore a world

The default seed `atlas` opens with a 1 km square over a simulated river near 2.315° S, 26.513° W. Jump straight to **Local extract** to see it, or use the numbered tabs to work down from planetary scale.

1. **Planet & tectonics** lets you set the star, orbit, rotation and rocky planet properties, orbit the globe and inspect the interior or cutaway. Play or scrub the timeline. **Lock era as present** changes the planet age and recomputes from formation. It keeps the configured present stellar output, so the regenerated climate can differ from the historical frame.
2. **Weather & rivers** shows climate and glaciation. Click the globe or move the focus box to choose a continent. **Layers → Drainage & salt basins** shows the refined drainage mesh. Amber marks evaporative basins. The river network represents present conditions.
3. **Continental** shows watershed evolution from the initial relief through runoff routing, evaporation and incision. Place the next focus on the terrain.
4. **Regional** shows the evolution of valleys, ice and coasts. Choose a smaller region for the next stage.
5. **Mesoscale** shows channel carving and erosion. Drag the square corners to resize the local extract. Drag the round handle to rotate it, or enter a heading. The map and export use the same footprint.
6. **Local extract** shows soil, water and biomass. Edit the dimensions and spacing in metres. Large areas start with a reduced preview. Zoom into a small area and pause to solve it at local detail. **Full strip** returns to the complete footprint. **Bake full model** computes the detailed terrain. **Export bundle** always uses the entire requested extent and output spacing, including while zoomed in.

The timeline stays at the bottom of every tab. **Play** starts from formation on the opening view. Use Space to pause, select a speed or drag across markers. The time scale varies smoothly. Hover over the date to see years elapsed and years remaining. With **Auto zoom** enabled, the camera follows the selection to finer scales, holding while missing data loads. Turn it off to remain at the current resolution for available dates. A tab change preserves the date when possible. A finer view with a shorter record starts at its oldest available date.

- **Origin** runs into **Plates** at the same date and with the same mantle. The solid surface blends into the first plate reconstruction. Crust and plate maps during formation preview the initial labels.
- Select **Layers → Plates & subduction** to see motion arrows and the sampled mean speed. On **Seafloor age**, look for orange ridges, turquoise flanks and older blue basins. Gray marks thick crust, including submerged shelves. Scrub the same interval on **Crust thickness** to see buoyant material accumulate at collisions. **Tectonic activity** scales motion and boundary forces.
- **Ice** magnifies the final million years. The blue trace shows grounded ice above today's baseline. Tilt, eccentricity, orbital year, temperature and moisture influence the history. Change **Orbital ice response** to adjust the cooling anomaly. Deep time uses averaged orbital forcing.
- **Basins**, **Valleys**, **Floods** and **Life** magnify recent history. These processes overlap. Camera-driven refinement uses dated climate and the present drainage network. Individual frames can be interpolated or reconstructed. Site readings and exports use the final solve.

Use **Previous** and **Next** beneath the selection to switch steps. The 625, 80 and 10 km windows have fixed dimensions. The local footprint can be resized in Mesoscale or edited numerically in Local extract. **Jump to** opens and scrolls to a parameter section. Select its chevron to fold it. Reset arrows light up when a value changes. A physics override resets to automatic calculation.

The globe draws present-day rivers carrying at least 1,100 m³/s with symbolic line weights. Continental samples the same paths down to 250 m³/s and routes smaller tributaries on its own elevation grid. The estimated wetted width in metres is `5 × √Q` for discharge Q in m³/s. A parabolic cross-section uses estimated mean speed and gravity to derive depth. This is a hydraulic approximation. Channels smaller than one model cell retain a wet centre sample. Where the banks are resolved, discharge describes the whole reach and should never be summed across its width.

**Find river** in steps 2–5 searches the current map and moves the next focus to a wet inland reach when available. Run it again at each scale. A channel can shift as finer relief changes its course. Site readings sample the present selection or the final local map centre. Playback leaves these reference readings in place.

Desktop tabs show nominal model spacing. For atlas, the plate and atmospheric mesh averages about 56 km per cell. Drainage refines to 28 km. Terrain tabs then target about 1.2 km, 76 m, 19 m and 1.2 m. The solver also computes intermediate tiles at 9.8 km, 4.9 km, 305 m and 4.8 m. Actual tile spacing varies with planet radius and location. The map uses a bounded display mesh. Large strip previews can use a coarser model and fewer epochs. Bake runs the full local solver. Export samples that solver at the requested spacing. Finer output pixels interpolate between solver cells.

Local **Plant establishment** controls terrestrial growth, **Flood tolerance** sets the depth over which root aeration fades to zero and **Wildfire** sets risk per 4,000 years of dry, eligible conditions. Biomass is a relative index. Root protection affects erosion and litter feeds humus. Earlier maps use climate-based vegetation potential. Water, nutrients and vegetation are simplified. The model omits species, aquatic ecosystems and atmospheric evolution.

Drag to orbit, scroll to zoom, and right-drag to pan local terrain. **Space** plays or pauses the timeline. **W** toggles water without changing the model. **Layers** lets you select one map and combine independent overlays. In Weather, use the three colored wind checkboxes separately or the heading to toggle all bands. **Surface → Cutaway** opens a three-plane section of the globe. Drag any face outward to open all three walls together. Drag inward to close them. The cut passes through a hemisphere and leaves a small triangular wedge at maximum opening. Use **Narrow** or **Widen** for keyboard control. **Follow planet** keeps the opening attached to the globe when orbiting. Uncheck it to keep the opening centered on screen. **Reset to this view** restores the centered octant. Lower section opacity to see slabs and plumes behind the faces. Drag outside the opening to orbit. **Interior** adjusts transparency across whole shells. In a block cutaway, drag the section handle or move the section slider. Globe sliders retain the detailed mesh while you drag. Derived values and an approximate ocean shoreline preview update immediately. The full model refreshes after release. Terrain sliders can request a reduced preview. The default vertical scale is 1×. Use **Layers** to increase it without changing exports. Camera transitions follow the selected focus and respect the system’s reduced motion preference. Hover over a control for help. Double-click a parameter slider to restore its default.

**Save** downloads a world descriptor, including the seed, overrides and extract. **Open** validates and regenerates a saved world. Camera and playback positions are transient. The browser may cache terrain tiles and park tectonic history in origin-private storage. Clearing that storage discards caches. Keep saved JSON for worlds you want to revisit.

## Observatory

**Observatory** opens the local inbox. Use **Debug** to draw around a problem. Each completed stroke creates a new case by default. Clear **Automatically post to Observatory** for clipboard-only capture, or choose **Post report** to file one manually. **Post note** adds a message to the case. Use **Open issue** to reply, edit the title, add comma-separated topics and change status. The first note supplies a title for an untitled capture. **Copy** and **Save** still work without the backend.

### Investigate a pattern

1. Search for a topic, phrase, case number or seed. Check one or more reports and choose **Group reports**. Name the investigation or choose one already open. A case can belong to several investigations.
2. In **Collecting**, record a hypothesis and nominate a counterexample. **Collect more** sets the wand destination for this tab. Switch it back to **Inbox · Ungrouped** when finished. Try changing only one input at a time, then compare across seeds or stages. The case cards summarize changed parameters and shared settings. Check suggested matches against the underlying evidence.
3. Switch to **Analyzing** once there is enough evidence. Discuss the likely cause on the investigation and keep case-specific details in each report. Link the fix revision to all open cases with the CLI review command.
4. **Replay & compare** opens another tab using the current build. Inspect the original, current frame, split view or absolute pixel difference. Drag the divider on the image or use the slider. **Attach current** saves the new frame in the discussion. **Explore** returns to interactive mode with the captured world and camera.
5. Mark each case resolved individually or reopen it. An investigation can close only after all its reports are resolved. Marking a closed case as a regression reopens the investigation.

Reports include both the annotated and clean JPEGs, camera, timeline, settings, worker and browser metadata, model inputs, revision and a few nearby samples when the map is ready. Sample locations come from screen picks. Drainage and local readouts describe the present or final solve. Replays use the saved camera aspect ratio and pause at the saved time. An in-progress capture replays the completed model. A matching stage key identifies matching model inputs. Hardware, rendering changes and JPEG compression can affect pixel comparisons. A difference is a prompt for review. Legacy captures lack a clean original and a cloud animation timestamp.

### Local API and CLI

Run the CLI from this directory with the Vite server running. The IDs below are examples.

```sh
npm run issues -- list
npm run issues -- list "Terrain continuity"
npm run issues -- show 1
npm run issues -- download 1 report.json
npm run issues -- import report.json
npm run issues -- reply 1 "Reproduced on the current build."
npm run issues -- group "Coastal geometry" 1,3
npm run issues -- update 4 '{"topics":["Terrain continuity"],"status":"Analyzing","addMembers":[5]}'
npm run issues -- check 4
npm run issues -- check 4 --attach
npm run issues -- review 4 REVISION "Rebuilt the transition. Check the three coastlines."
```

The check command uses Playwright to replay one case or each member of an investigation. The attach flag adds frames to the discussion. Review sets open members to Verify and records the fix summary and revision. The CLI writes as Codex by default. Labels distinguish local contributors and do not authenticate them. No background agent runs automatically.

GET /api/observatory/ lists case summaries. POST accepts a report object under the report key or a title and members array for a new investigation. GET and POST /api/observatory/ID read and update an item. Append /report for the original JSON. The /events stream signals live updates. Browser deep links use ?issue=ID and ?replay=ID.

The service runs on loopback under both npm run dev and npm run preview. SQLite and content-addressed files live in ~/.local/share/worldbuilder-v5 outside the Git checkout. Back up that whole directory with the service stopped. Set WB_OBSERVATORY_DIR to change storage and WB_URL to override the CLI server URL. Treat this as a trusted local workspace. Static hosting alone provides only file and clipboard capture. Run `npm run test:observatory` for an isolated browser and persistence test. After `npm run build`, run `npm run test:preview` with port 4528 free to check production startup and the responsive header.

## Export and consume

The native CLI accepts the same descriptor as the workbook. Use a new output directory for each run.

```sh
cargo run --release -p planet-cli -- examples/check.json map-out
```

The browser produces a ZIP. Select **Compress ZIP with Deflate** on Local extract to use streaming level 1 compression. The hashes cover the uncompressed binary data. The CLI writes the six files directly. The default fixture is a small 64 × 64 rotated extract. The current input limits are 32 million output pixels, 65,536 per side, 2,000 km per side and spacing from 0.25 to 5,000 m. Allow disk and browser memory for at least 35 bytes per pixel plus vector data and working buffers.

| File | How to read it |
| --- | --- |
| manifest.json | World, derived constants, grid frame, per-channel filename, byte offset, type, stride and BLAKE3 hashes for binary files |
| elevation.bin | Two f32 planes for total height and bedrock |
| soil_hydro.bin | Four f16 depth planes, f32 discharge and four u16 planes for moisture, fertility, insolation and biomass |
| masks.bin | Rock ID, slope in degrees, four interleaved biome weights and hazard flags |
| hydrology_vectors.geojson | Downstream river centre lines from the thinned wet graph, lake rings and spring heads with longitude/latitude coordinates and local metres in properties.uv_m |
| sparse_3d_volumes.json | Reserved version 1 extension with an empty volumes array |

The frame includes `R_cube`, a row-major rotation from unit cube directions to planet coordinates, fixed for the completed globe. The tangent vectors already use planet coordinates. The frame includes actual pixel_width_m and pixel_height_m after rounding. The four biome weights are dry, warm, cool and wetland affinity. The values express habitat conditions and can remain nonzero where biomass is zero. Hazard bits 1, 2, 4 and 8 mark flood exposure, springs, steep terrain and unstable debris respectively.

Use little-endian reads at `offset + (row * grid_w + column) * stride`. Local U points right and V points up in the rotated extract. The origin is at the center. For planetary positions, apply the manifest's tangent vectors at pixel centers and normalize the resulting vector. North vectors follow the corners clockwise from the top left. The canonical terrain cell size is derived from planet radius and quadtree level. Output spacing controls resampling. The display mesh samples a bounded number of points even after baking.

## Source and verification

- `crates/math`, `crates/topology` and `crates/core` define coordinate transforms, meshes, world parameters, physics and solver identifiers.
- `crates/solvers` implements global and tiled stages. `crates/export` materializes the canonical terrain and projects output rasters and vectors.
- `crates/cli` and `crates/wasm` expose the engine. `src/worker.ts` runs the browser simulation and streams history and exports.
- `src/main.ts` manages the workbook. The Three.js views live in `src/view.ts`, `src/globe.ts` and `src/terrain.ts`.

See [verification results and limitations](VERIFICATION.md) for reproduction commands and the scope of the measurements.
