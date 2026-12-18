# WorldBuilder V6 verification

Commands and baseline observations follow the V6 results. Timing varies with machine load. The old measurements are historical unless labelled rerun.

| Platform | Coverage |
| --- | --- |
| Native Apple Silicon | Rust workspace and release CLI |
| Native Intel x86-64 | No Intel machine verified. Historical Rosetta results below |
| Safari.app on macOS | Unverified |
| Safari on iPadOS | Unverified |
| Playwright Chromium, WebKit and Firefox | Compare single and six-thread builds with native using `tests/engines.mjs` |

## Phase 1 gate

38 Rust tests, formatting, Clippy with warnings denied, both WASM builds, TypeScript, Vite, creation, revision, browser, engines, strip, playback, visual and production stress passed. The first revision run caught a missing Deflate tooltip. The rerun passed. Chromium 149, WebKit 26.5 and Firefox 151 each matched the native CLI for all six unzipped files, both single and six-threaded. The automatic path uses Deflate in this check. On the 37.5° stress fixture the stored ZIP took 88.95 s and 1,050,128,608 bytes. With `DEFLATE=1 npm run test:stress` it took 97.46 s and 423,513,932 bytes. Both used 946,995,200 bytes of WASM memory, passed ZIP integrity checks and produced identical binary hashes. Window loads were 133 vs at least 666 cold. Some other tests ran concurrently.

## Phase 2 gate

All 42 Rust tests, formatting, strict Clippy, both WASM builds, TypeScript, Vite and all eight browser suites passed including native equivalence in the six browser modes. Concurrent runs measured 15.35 s for ten-billion, 256 frames, 846,359,742 km³ total, 55,832,613 archived bytes, 2,949,156 decoded geological bytes at the endpoint. This measures the history payload, not total browser or WASM memory. The strip took 1.009 s, local edit 0.973 s. The rotated 30M export took 94.68 s, 1,050,513,196 ZIP bytes, 959,774,720 WASM bytes and 133 window loads vs 666 cold.

# WorldBuilder V5 verification

Measured on one Apple Silicon Mac using the atlas seed. The timings are examples from local runs and depend on processor load, GPU acceleration and cache state.

## Reproduce

From this directory, install the tools in the [README](README.md) and run the following.

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
npm test
npm run build
npx playwright install chromium firefox webkit
npm run dev
```

With the development server running on 4525, run these separately from a second terminal. The stress check opens its own temporary production preview on 4526 and needs space for a 1.05 GB download.

```sh
npm run test:creation
npm run test:revision
npm run test:browser
npm run test:engines
npm run test:strip
npm run test:playback
npm run test:visual
npm run test:stress
```

Screenshots and native test exports go under the ignored `artifacts/` directory. The Playwright download is temporary. For a permanent archive, use Export bundle in the workbook. The production build reports warnings about experimental WASM atomics and a roughly 600 kB minified main chunk.

## Revision 5.2 checks

- Rust formatting, clippy with warnings denied, all 37 workspace tests, TypeScript, single and threaded WASM, and the Vite production build passed. Known build warnings concern experimental atomics and the 629 kB minified main chunk.
- The creation walkthrough checks cancellation recovery, ancient and present flux, decreasing nominal spacing, successive coordinate edits, undo and keyboard redo, inland river search, increasing display grids, layer availability and invalid grid recovery. The workbook suite verifies strip zoom and return, baking, import, native equality of the six-file fixture, and mobile access.
- Chromium 149, WebKit 26.5 and Firefox 151 each matched the native CLI for all three binary files on the 64 × 64 rotated fixture. Each engine passed in single-thread and automatic six-thread modes. The playback probe recorded approximately 60 animation callbacks per second on this machine through the local step and back to the globe.
- The 10 Gyr history took 10.86 s in one run. Its 100 geological frames retained 851,054,435 km³ of liquid equivalent at both endpoints. With early luminosity at 70%, ocean storage was about 807 million km³ at the oldest frame and 843 million km³ today. The independent glacial maximum held about 801 million km³ in the ocean.
- The 10 × 1 km strip took 1.01 s after its parent solve. A local fertility edit took 0.98 s and reused the upstream tiles. The production 3 × 10 km stress test generated a 1,050,065,087-byte ZIP in 85.2 s. The worker reported 1,025,245,184 bytes of WASM memory. Browser and GPU allocations are additional.
- All four [experiment descriptors](examples/) ran through the native CLI. The reference river had a mean biomass index of 0.0696 and mean humus depth of 0.0242 m over 62,500 pixels. The bare river had exactly zero in both fields. The 75° tilt case yielded 0.1983 and 0.1108 m at these coordinates. High tilt changes the hydrology as well as local temperature. These deterministic examples demonstrate model sensitivity. They do not establish accuracy against observed ecosystems.

## Earlier 5.1 checks

- The workspace passed 33 tests, including finite values at expanded parameter limits, conservation during freezing and thawing, bounded interpolation across a cliff, wet pre-existing troughs parameter endpoints, avoiding a false diagonal at river bends and thinning wide flows into one centerline.
- Chromium completed a 10,000 Myr run with seed `ten-billion` in 9.3 s in one run and kept 100 frames. The test read 851,005,406 km³ of liquid equivalent at both geological endpoints and at the glacial maximum. Ocean storage fell from about 843 million km³ today to 801 million km³ at the glacial maximum.
- The browser checks exercise the world seed, saving, hover hints, repeated slider movement, orientation toward a distant focus and all six views. Screenshots include intermediate alignment, the mobile header and the globe during drag.
- `cargo run --release -p planet-cli --example inspect -- --fixed` compares the four terrain scales at the original test site. It samples 512 × 512 elevations and divides the absolute difference from the four-neighbor mean by sample spacing. Lower values indicate less cell-scale roughness. Median values at the original site are shown below. The revised drainage moved the river, so the two runs also differ in landforms. Omit `--fixed` to follow an active river through successive scales.

| Terrain | Original median | Revised median |
| --- | ---: | ---: |
| Continental | 0.00243 | 0.00086 |
| Regional | 0.00437 | 0.00075 |
| Mesoscale | 0.00648 | 0.00051 |
| Local | 0.00725 | 0.00044 |

The terrain and water changes invalidate old terrain caches. Existing descriptors still load, but terrain and export digests can change. The camera defaults to true vertical proportions. The angle of illumination and broad hill shading help distinguish subtle relief on level ground.

A 10 × 1 km preview took 0.79 s after its parent solve. On the revised water model, a production 3 × 10 km export finished in 90.3 s using 1.035 GB of WASM memory while other tests were running. The large export and three-engine parity tests preceded the final river centerline change. The small Chromium versus native export check also ran after that change.

## Earlier V5 baseline

The following data records the original V5 benchmark before the water and terrain revisions.

| Check | Result |
| --- | --- |
| Rust workspace | 26 tests passed, including topology, parameter serialization, solver contracts, climate, drainage, ecology and export. Formatting and strict Clippy passed. |
| Earth inputs | 6,389 km radius, 0.994 g, 14.43 °C mean temperature and three wind cells |
| Tectonic history | 100 frames × 163,842 cells × 6 bytes = 98,305,200 bytes of packed cell data, excluding rendering buffers |
| Release CLI | Three-layer climate took 85 ms and drainage took 70 ms in the ARM64 fixture run. The warm-parent deep-ocean tile check measured 1.21 ms in a separate run. |
| Full-resolution terrain | Identical center sample after clearing tile cache and changing a 1 km square to a 3 × 10 km strip at 37.5°. Reversing a 9 × 9 m sample across a tile border agreed within 0.00001 on continuous channels. |
| Browser workflow | All six steps, moving the focus, locking 600 Myr, saving and opening JSON, terrain slice, water toggle, local zoom and return, full bake, ZIP and mobile panel passed in Chromium. |
| Interactive 10 × 1 km strip | 0.82–0.90 s after the upstream solve. 60 tiles × 160² including default aprons = 1,536,000 cells. Eight epochs, ten timeline samples, multiple live updates. Editing fertility added zero upstream tile misses. The cold parent computation alone took about 6.4–6.7 s. |
| Playback | About 60 animation callbacks per second in steps 1, 2, 4, 5 and 6 at 1280 × 840 in Chromium with Metal. Returned to 100 frames after revisiting step 1. |
| Production 3 × 10 km strip | At 37.5° and 1 m spacing, six threads, 0.82 s preview with upstream terrain available, 80.63 s export, 1,050,077,160-byte ZIP. WASM linear memory reached 1,033,633,792 bytes. This excludes browser heap, GPU memory, disk caches and the download. |

For `examples/check.json`, the ARM64 and Rosetta x86-64 native output directories compared byte for byte. Playwright Chromium 149, WebKit 26.5 and Firefox 151 each matched the native binary files and BLAKE3 hashes in both single-threaded and six-threaded WASM. The Chromium workbook check also compared all three JSON files by value. These tests cover a 64 × 64 rotated land fixture. WebKit was tested through Playwright, and x86-64 through translation on this Mac. Real Intel hardware and the Safari application remain untested.

The large export check validates the manifest dimensions, heading, archive size and WASM allocation. The three binary digests in that manifest matched the earlier run before weather parallelization. Cross-engine comparisons use the small fixture.

## Remaining limits against the specification

- The water toggle changes render state without regenerating the world. The handler measured under 0.2 ms, but the next animation callback took up to 17.75 ms. A displayed change within 16 ms is unconfirmed. Animation callback counts do not measure actual GPU presentation. The 16–80 ms drag target and continuous two updates per second during every cold stage are also unverified.
- Terrain and climate are reduced numerical models. The climate timeline derives intermediate states from the glacial and present solutions. Tectonic ribbons and the cutaway reconstruct shapes from sampled crust and stress. These approximations do not provide an independent physical solve of every displayed intermediate state.
- Hydraulic transport, coastal change, subsurface flow and hazards use local approximations. The tests cover selected channels, rainfall, soil and mass budgets, and repeatability across one border. They do not prove that every independently generated edge agrees to 0.00001 or that every river is wet and downhill across all tile and cube-face boundaries. Vector extraction groups wet cells into reaches and can split complex networks.
- Stages execute in dependency order. Independent cells and rows use parallel work where enabled. Graph traversal and ordered reductions remain serial. Some staging buffers are copied between WASM, the worker and Three.js. Origin-private disk caching is opportunistic and depends on storage availability.
- Full output uses canonical tiles. The strip preview uses coarser cells and fewer epochs. The viewer samples the terrain for display, so the ZIP is the source for pixel-level comparisons. The 2-million-cell estimate applies to the tested default apron and strip configuration.
