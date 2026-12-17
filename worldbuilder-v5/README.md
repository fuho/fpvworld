# WorldBuilder V5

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

Open [WorldBuilder V5](http://127.0.0.1:4515/). Vite binds to loopback and fails if 4515 is busy. Use a WebGL 2 browser with hardware acceleration. No external API or account is required.

- The first launch builds missing WASM. Run `npm run wasm` after Rust edits and reload the page. A cached matching wasm-bindgen from wasm-pack also works.
- `npm run build` generates both WASM variants, type-checks the workbook and writes the production site to `dist/`. The threaded build uses Rust's experimental atomics and build-std with RUSTC_BOOTSTRAP scoped to the build script.
- Serve the production files at the origin root over HTTPS or loopback. Vite sets Cross-Origin-Opener-Policy to same-origin and Cross-Origin-Embedder-Policy to require-corp. The worker uses up to six threads under cross-origin isolation. If unavailable, it loads the single-threaded module. Use [the single-threaded URL](http://127.0.0.1:4515/?single) to force that path.

## Seed, duration and water

Enter a **World seed** and press **Enter** or **Apply** to rebuild with the current parameters. **Random** generates and applies a seed. Applying a different master seed clears any stage seeds from imported JSON. Save a descriptor before changing seeds if you want to keep those overrides.

**Planet age** controls the thermal model and accepts 0–30 billion years. **Plate history** sets the independent tectonic simulation span. The slider covers 0–20,000 Myr. For a longer run, type a value in the number field. The input guard is 1,000,000 Myr. A full history takes one step per 5 Myr and retains up to 100 keyframes. Long durations increase calculation time and reduce the temporal resolution of playback. These are exploratory simulations, especially for ages beyond those of real planets.

**Initial ocean coverage** sets the starting supply before freezing. Basin shape, surface temperature and elevation determine how much liquid remains. Hover over the ocean, sea level and frozen readouts to inspect volumes. Scrub step 1 for geological change and step 2 for glacial retreat. The UI shows sea level relative to the present. The manifest includes the present water budget and 12 glacial states with level_m measured from the initial ice-free datum.

The solver integrates over the spherical mesh. It uses liquid water at 1,000 kg/m³, glacier ice at 917 kg/m³ and settled snow at 300 kg/m³. Volumes in the budget are liquid equivalents. Grounded ice and snow draw from a fixed inventory and melting returns the same mass. Floating ice is treated as displaced water. The calculation estimates equilibrium at the sampled ages. Atmospheric moisture, groundwater, lakes and rivers are modeled separately from this global inventory.

## Explore a world

The default seed `atlas` opens with a 1 km square over a simulated river near 21.990° N, 49.139° W. Jump straight to **Local extract** to see it, or use the numbered tabs to work down from planetary scale.

1. **Planet & tectonics** lets you change planetary properties, orbit the globe and inspect the interior or cutaway. Play or scrub the timeline. **Lock era as present** sets the elapsed tectonic age and regenerates downstream results. Save a copy first to keep both histories.
2. **Weather & rivers** shows climate and glaciation. Click the globe or move the focus box to choose a continent.
3. **Continental** shows the watershed. This is the static step. Place the next focus on the terrain.
4. **Regional** shows the evolution of valleys, ice and coasts. Choose a smaller region for the next stage.
5. **Mesoscale** shows channel carving and erosion. Position the extract and rotate it with the handle or enter a heading.
6. **Local extract** shows soil, water and biomass. Edit the dimensions and spacing in metres. Large areas start with a reduced preview. Zoom into a small area and pause to solve it at local detail. **Full strip** returns to the complete footprint. **Bake full resolution** computes the detailed terrain. **Export bundle** always uses the entire requested extent and output spacing, including while zoomed in.

Drag to orbit, scroll to zoom, and right-drag to pan local terrain. **Space** plays or pauses a timeline. **W** toggles water without changing the model. **Layers** exposes diagnostic views. In a block cutaway, drag the section handle or move the section slider. Globe sliders retain the detailed mesh while you drag. Derived values and an approximate ocean shoreline preview update immediately. The full model refreshes after release. Terrain sliders can request a reduced preview. The default vertical scale is 1×. Use **Layers** to increase it without changing exports. Camera transitions follow the selected focus and respect the system’s reduced motion preference. Hover over a control for help. Double-click a parameter slider to restore its default.

**Save** downloads a world descriptor, including the seed, overrides and extract. **Open** validates and regenerates a saved world. Camera and playback positions are transient. The browser may cache terrain tiles and park tectonic history in origin-private storage. Clearing that storage discards caches. Keep saved JSON for worlds you want to revisit.

## Export and consume

The native CLI accepts the same descriptor as the workbook. Use a new output directory for each run.

```sh
cargo run --release -p planet-cli -- examples/check.json map-out
```

The browser produces a ZIP. The CLI writes the six files directly. The default fixture is a small 64 × 64 rotated extract. The current input limits are 32 million output pixels, 65,536 per side, 2,000 km per side and spacing from 0.25 to 5,000 m. Allow disk and browser memory for at least 35 bytes per pixel plus vector data and working buffers.

| File | How to read it |
| --- | --- |
| manifest.json | World, derived constants, grid frame, per-channel filename, byte offset, type, stride and BLAKE3 hashes for binary files |
| elevation.bin | Two f32 planes for total height and bedrock |
| soil_hydro.bin | Four f16 depth planes, f32 discharge and four u16 planes for moisture, fertility, insolation and biomass |
| masks.bin | Rock ID, slope in degrees, four interleaved biome weights and hazard flags |
| hydrology_vectors.geojson | River lines, lake rings and spring heads with longitude/latitude coordinates and local metres in properties.uv_m |
| sparse_3d_volumes.json | Reserved version 1 extension with an empty volumes array |

Use little-endian reads at `offset + (row * grid_w + column) * stride`. Local U points right and V points up in the rotated extract. The origin is at the center. For planetary positions, apply the manifest's tangent vectors at pixel centers and normalize the resulting vector. North vectors follow the corners clockwise from the top left. The canonical terrain cell size is derived from planet radius and quadtree level. Output spacing controls resampling. The display mesh samples a bounded number of points even after baking.

## Source and verification

- `crates/math`, `crates/topology` and `crates/core` define coordinate transforms, meshes, world parameters, physics and solver identifiers.
- `crates/solvers` implements global and tiled stages. `crates/export` materializes the canonical terrain and projects output rasters and vectors.
- `crates/cli` and `crates/wasm` expose the engine. `src/worker.ts` runs the browser simulation and streams history and exports.
- `src/main.ts` manages the workbook. The Three.js views live in `src/view.ts`, `src/globe.ts` and `src/terrain.ts`.

See [verification results and limitations](VERIFICATION.md) for reproduction commands and the scope of the measurements.
