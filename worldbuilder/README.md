# WorldBuilder V6

This directory contains a standalone Rust workspace and a Three.js workbook. It can run independently of the simulator at the repository root. Start all commands here.

## Run locally

Install Node.js 22 or newer, npm, Rust with rustup, and Bash. Prepare the Rust tools once.

```sh
rustup target add wasm32-unknown-unknown
rustup component add rust-src
cargo install wasm-bindgen-cli --version 0.2.122 --locked
npm ci
npm run dev
```

Open [WorldBuilder V6](http://127.0.0.1:4525/). Vite binds to loopback and fails if 4525 is busy. Use a WebGL 2 browser with hardware acceleration. No external API or account is required.

- The first launch builds missing WASM. Run `npm run wasm` after Rust edits and reload the page. A cached matching wasm-bindgen from wasm-pack also works.
- `npm run build` generates both WASM variants, type-checks the workbook and writes the production site to `dist/`. The threaded build uses Rust's experimental atomics and build-std with RUSTC_BOOTSTRAP scoped to the build script.
- Serve the production files at the origin root over HTTPS or loopback. Vite sets Cross-Origin-Opener-Policy to same-origin and Cross-Origin-Embedder-Policy to require-corp. The worker uses up to six threads under cross-origin isolation. If unavailable, it loads the single-threaded module. Use [the single-threaded URL](http://127.0.0.1:4525/?single) to force that path.

## Try a controlled experiment

Use **Open** to load one of the files below. Each one uses the atlas seed and the same 1 km square. They export a 250 × 250 grid at 4 m spacing. **Undo** and **Redo** keep the last 50 input edits in this tab, including imported recipes and focus positions. Use Ctrl or ⌘ Z, with Shift to redo. Keep JSON files for later sessions.

| Recipe | What to inspect |
| --- | --- |
| [River](examples/river.json) | Go to Local extract. Open Layers and compare soil moisture with biomass. A wet channel can support less terrestrial cover than its banks. |
| [Bare river](examples/bare-river.json) | Same starting conditions with plant establishment at zero. Compare humus, sediment and the cutaway after the same 100,000 years. |
| [High tilt](examples/tilted-river.json) | A 75° tilt reverses the annual temperature gradient. In Weather, select Temperature and move the seasonal slider. Then inspect the same coordinates locally. |
| [Long history](examples/long-history.json) | Scrub back 4,540 Myr. Compare frozen water and the shoreline with early luminosity at 70% and 100%. The elapsed plate history also changes where the continents end up. |

The [review and decision log](DECISIONS.md) explains the model choices, sources and alternatives. Revision 6.0 reads schema 1 and 2, including these original examples, and saves schema 3. Regenerate outputs and hashes. The BLAKE3 namespace is `worldbuilder-6.0` and the browser uses a separate `worldbuilder-v6/` directory. The examples describe hypothetical worlds and simplified processes.

## Seed, duration and water

Enter a **World seed** and press **Enter** or **Apply** to rebuild with the current parameters. **Random** generates and applies a seed. Applying a different master seed clears any stage seeds from imported JSON. Save a descriptor before changing seeds if you want to keep those overrides.

**Early luminosity** controls a linear change from the star's assumed initial output to its present output. The cursor readout in step 1 shows the annual mean irradiance and reference temperature at a past age. Time earlier than formation holds the initial value. Set 100% to hold luminosity constant. A flux override fixes every era. The temperature override bypasses radiative warming. Equilibrium assumes a uniform albedo. The CO₂ weathering control offsets some of the radiative change. Set it to zero to hold the greenhouse contribution fixed. The stellar lifetime estimate assumes a coeval main-sequence star.

**Planet age** accepts 0–30 billion years. It controls core cooling, mantle activity and the luminosity ramp. **Plate history** sets the independent tectonic simulation span. The slider covers 0–20,000 Myr. For a longer run, type a value in the number field. The input guard is 1,000,000 Myr. A full history takes one step per 5 Myr and retains up to 256 geological keyframes (100 at the 1,200 Myr default). Long durations increase calculation time and reduce the temporal resolution of playback. These are exploratory simulations, especially for ages beyond those of real planets.

Under **Minor parameters** in Planet, adjust disk composition, impact, tides, bombardment and radiogenic heat. These derive initial ocean coverage, mantle heat, rotation, tilt and core iron. Editing one of the five pins it even at its nominal value. Double-click its slider to return to the derived value.

**Initial ocean coverage** sets the starting supply before freezing. Basin shape, surface temperature and elevation determine how much liquid remains. Hover over the ocean, sea level and frozen readouts to inspect volumes. Scrub step 1 for geological change and step 2 for glacial retreat. The UI shows sea level relative to the present. The manifest includes the present water budget and 12 glacial states with level_m measured from the initial ice-free datum.

The solver integrates over the spherical mesh. It uses liquid water at 1,000 kg/m³, glacier ice at 917 kg/m³ and settled snow at 300 kg/m³. Volumes in the budget are liquid equivalents. Grounded ice and snow draw from a fixed inventory and melting returns the same mass. Floating ice is treated as displaced water. The calculation estimates equilibrium at the sampled ages. Atmospheric moisture, groundwater, lakes and rivers are modeled separately from this global inventory.

## Explore a world

The default seed `atlas` opens at the original 1 km V5 comparison square near 21.990° N, 49.139° W. The changed drainage can move the river outside this square. For an active V6 reach, set latitude 21.7630689 and longitude −49.3134942. Jump straight to **Local extract** or use the numbered tabs to work down from planetary scale.

1. **Planet & tectonics** lets you set the star, orbit, rotation and rocky planet properties, orbit the globe and inspect the interior or cutaway. Play or scrub the timeline. **Lock era as present** sets the elapsed tectonic age and regenerates downstream results. This keeps the configured present stellar output and planet age, so the regenerated climate can differ from the historical frame.
2. **Weather & rivers** shows climate and glaciation. Click the globe or move the focus box to choose a continent. **Rivers** shows the refined drainage mesh. Amber marks evaporative basins. The river network represents present conditions.
3. **Continental** shows watershed evolution from the initial relief through runoff routing, evaporation and incision. Place the next focus on the terrain.
4. **Regional** shows the evolution of valleys, ice and coasts. Choose a smaller region for the next stage.
5. **Mesoscale** shows channel carving and erosion. Position the extract and rotate it with the handle or enter a heading.
6. **Local extract** shows soil, water and biomass. Edit the dimensions and spacing in metres. Large areas start with a reduced preview. Zoom into a small area and pause to solve it at local detail. **Full strip** returns to the complete footprint. **Bake full model** computes the detailed terrain. **Export bundle** always uses the entire requested extent and output spacing, including while zoomed in.

The timeline stays at the bottom of every tab. **Play** from the opening view starts with the magma ocean. From a later map it starts with that map or resumes the current cursor. Use Space to pause, select a speed or drag across the markers. Each segment uses a logarithmic scale with more space near its end. Click a marker to jump. The camera follows your focus and holds while missing data loads. A complete run ends with ecology and a seasonal colour cycle. The stage clocks describe different processes with overlapping time spans. Their durations cannot be added to compute planet age.

**Find river** in steps 2–5 searches the current map and moves the next focus to a wet inland reach when available. Run it again at each scale. A channel can shift as finer relief changes its course. Site readings sample the present selection or the final local map centre. Playback leaves these reference readings in place.

Desktop tabs show nominal model spacing. For atlas, the plate and atmospheric mesh averages about 56 km per cell. Drainage refines to 28 km. Terrain tabs then target about 1.2 km, 76 m, 19 m and 1.2 m. The solver also computes intermediate tiles at 9.8 km, 4.9 km, 305 m and 4.8 m. Actual tile spacing varies with planet radius and location. The map uses a bounded display mesh. Large strip previews can use a coarser model and fewer epochs. Bake runs the full local solver. Export samples that solver at the requested spacing. Finer output pixels interpolate between solver cells.

Local **Plant establishment** controls terrestrial growth, **Flood tolerance** sets the depth over which root aeration fades to zero and **Wildfire** sets risk per 4,000 years of dry, eligible conditions. Biomass is a relative index. Root protection affects erosion and litter feeds humus. Earlier maps use climate-based vegetation potential. Water, nutrients and vegetation are simplified. The model omits species, aquatic ecosystems and atmospheric evolution.

Drag to orbit, scroll to zoom, and right-drag to pan local terrain. **Space** plays or pauses the timeline. **W** toggles water without changing the model. **Layers** exposes diagnostic views. In a block cutaway, drag the section handle or move the section slider. Globe sliders retain the detailed mesh while you drag. Derived values and an approximate ocean shoreline preview update immediately. The full model refreshes after release. Terrain sliders can request a reduced preview. The default vertical scale is 1×. Use **Layers** to increase it without changing exports. Camera transitions follow the selected focus and respect the system’s reduced motion preference. Hover over a control for help. Double-click a parameter slider to restore its default.

**Save** downloads a world descriptor, including the seed, overrides and extract. **Open** validates and regenerates a saved world. Camera and playback positions are transient. The browser may cache terrain tiles and park tectonic history in origin-private storage. Clearing that storage discards caches. Keep saved JSON for worlds you want to revisit.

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
