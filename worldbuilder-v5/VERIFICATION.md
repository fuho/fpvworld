# WorldBuilder V6 verification

Commands and baseline observations follow the V6 results. Timing varies with machine load. The old measurements are historical unless labelled rerun.

| Platform | Coverage |
| --- | --- |
| Native Apple Silicon | Rust workspace and release CLI |
| Native Intel x86-64 | No Intel machine verified. Historical Rosetta results below |
| Safari.app on macOS | Unverified |
| Safari on iPadOS | Unverified |
| Playwright Chromium, WebKit and Firefox | Compare single and six-thread builds with native using `tests/engines.mjs` |

## Phase 4 gates and comparison

Formatting, Clippy with warnings denied, all 50 Rust tests, single and threaded WASM, TypeScript and the production build passed. Creation, revision, browser, engines, strip, playback, visual and production stress passed including the retries described below. The threaded build emits the experimental atomics warning. Vite flags the main chunk size.

For `examples/check.json`, Chromium 149, WebKit 26.5 and Firefox 151 each matched the native CLI byte for byte for all six files in both single-thread and six-thread mode. The automatic path also exercises Deflate. The BLAKE3 of the actual compact `manifest.json` file was `b6d4f584099345c8b4010b4ca7346e7bb2647a5e685b449b4a7a90d6cec9141c`. This equivalence is checked on the parity fixture. The large stress run compares two browser encodings, without a 30M native comparison.

All times are individual observations on the local Apple Silicon machine. Some tests ran concurrently. V5.2 performance comes from the earlier measurements below. Terrain, visual and recipe comparisons used the original source at a94ca4f in the assigned worktree. No separate checkout was accessed. The unchanged native recipe digests and terrain measurements in Phase 3 were rechecked after the presentation changes.

| Workload | V5.2 | V6.0 |
|---|---:|---:|
| ten-billion, 10 Gyr history | 10.86 s, 100 frames | 14.875 s, 256 frames |
| Total water at both endpoints | 851,054,435 km³ | 847,004,513 km³ |
| 10 × 1 km strip after parent | 1.01 s | 0.914 s |
| Stage 5 fertility edit | 0.98 s | 0.884 s |
| Rotated 3 × 10 km, 1 m stored export | 85.2 s | 94.84 s |
| Stored ZIP | 1,050,065,087 B | 1,050,022,240 B |
| Reported WASM memory | 1,025,245,184 B | 1,022,164,992 B |

The level 1 Deflate rerun took 98.71 s for 656,335,343 B, 37.5% smaller, with the same linear memory. An initial preview launch overlapped teardown of the stored run on port 4526. The retry started after shutdown. The three stored and compressed payload hashes matched each other and Phase 3.

```text
elevation.bin  5724961603f9f02896cd0cb89800b3051d5f81575cea901d530c8fdf2b3b3cd3
masks.bin  0cc85954a8d3554200b6c1134e6db012135423291a7b8d9e18a2915fc158b96a
soil_hydro.bin  0ebea2cd726804632c6e57d6813ba46dbb4cdda66b75e84188a1369cf331f4db
```

The new parent solve took 12.715 s. Strip edit misses stayed unchanged through Stage 4. The stored export made 104 window loads against at least 596 cold loads across stripes. Memory is the worker's linear buffer length at completion, excluding JS, browser blobs and GPU resources. The 30M check does not extrapolate to all 32M shapes. The descriptor accepts up to 65,536 per side, 2,000 km spans and 0.25–5,000 m spacing within the 32M total. Widely spaced samples over enormous areas can demand many additional full-resolution tiles for vectors. Memory and runtime on those extremes are unverified.

A cold Play run through all stages including the return seeks and pause check took 35.90 s at 8× after the globe loaded. The independent 256-frame run used 55,914,434 OPFS bytes. A separate Chromium probe sought frame 3 of every eight-frame group forward and backward, waiting for the decoded position. Peak sampled live decoded data was 26,542,404 bytes, versus 2,949,156 at the endpoint. CDP reported a peak sampled 9,870,808 bytes of renderer JS heap used and 288,116,507 bytes of backing storage. The worker retained a 945,618,944-byte linear buffer after visiting local terrain. These categories overlap or refer to different processes. The measured history payload fits 120 MB. **A 120 MB whole-application JS/WASM cap is not met.** No instantaneous peak allocation or browser-wide resident-set bound was measured.

An extra native vector control used the original atlas recipe at latitude 21.7630689, longitude −49.3134942, 256 × 256 m and heading 37.5°. At 0.25, 4 and 128 m the CLI emitted identical 17,963-byte GeoJSON, 30 LineStrings and up to 33 vertices per line. A separate synthetic east-west bend verifies that a simple meander remains one line.

### Compositor telemetry

Run `npm run test:playback` with the dev server on port 4525. The test collects Chromium CDP trace events named `Display::FrameDisplayed`, sorts timestamps and reports nearest-rank percentiles of successive intervals. The adapter reported ANGLE Metal on Apple M5 Max. The table uses actual display events. Callback cadence is measured independently alongside the trace.

| Interaction | Intervals | Callbacks/s | p50 ms | p95 ms | p99 ms |
|---|---:|---:|---:|---:|---:|
| 120 water toggles | 118 | 60.12 | 16.667 | 16.667 | 16.668 |
| Orbit drag | 242 | 60.05 | 16.667 | 16.667 | 16.668 |
| Ecology playback | 148 | 60.39 | 16.667 | 16.667 | 16.668 |
| Tectonic playback | 135 | 59.72 | 16.667 | 16.668 | 33.333 |

The six individual stage callback rates outside the compositor traces were 58.25, 60.02, 59.58, 60.01, 60.02 and 60.00/s. Tectonics dropped a refresh at p99. The 16 ms toggle target was not demonstrated. Neither displayed intervals nor handler durations identify the latency for an individual action, including the 16–80 ms drag target.

### Visual and time controls

The visual suite fixes the terrain relief control at 1× and captures the active reach with water both enabled and disabled. At the old comparison site V6 shows higher shadow contrast and a changed drainage pattern. The wet control shows dark banks and a visible bed when water is disabled. Rectangular vegetation patches and abrupt channels remain visible in places. Visual inspection is qualitative. It does not certify every outcrop, landform, flow direction or world. Replay checks cover all seven eras, nine watershed frames, pause, reverse scrubbing and the 600 Myr lock. The initial revision test sent more decimals than the range input could accept. Its retry uses the control's seven-decimal precision and retains the original seek tolerance.

## Requirement map

All paths are relative to this directory. Rust tests are named by their final path component. The checks indicate exercise of each change. They do not establish quantitative geological accuracy. See [model limits](DECISIONS.md) and the results below for the extent of verification.

| Requirement | Implementation | Checks |
|---|---|---|
| V6-01 · Derive formation inputs and animate cooling | [`crates/core/src/lib.rs`](crates/core/src/lib.rs)<br>[`crates/solvers/src/preplanet.rs`](crates/solvers/src/preplanet.rs)<br>[`src/origins.ts`](src/origins.ts)<br>[`src/globe.ts`](src/globe.ts) | `formation_pins_and_weathering`, `cooling_and_bombardment`, [`creation.mjs`](tests/creation.mjs), [`visual.mjs`](tests/visual.mjs) |
| V6-02 · Change plate velocities and topology, archive long histories | [`crates/solvers/src/global.rs`](crates/solvers/src/global.rs)<br>[`src/worker.ts`](src/worker.ts)<br>[`src/archive.ts`](src/archive.ts)<br>[`src/worker-client.ts`](src/worker-client.ts) | `evolving_continents`, [`revision.mjs`](tests/revision.mjs) |
| V6-03 · Buffer early climate and solve glacial phases | [`crates/core/src/lib.rs`](crates/core/src/lib.rs)<br>[`crates/solvers/src/water.rs`](crates/solvers/src/water.rs)<br>[`crates/wasm/src/lib.rs`](crates/wasm/src/lib.rs) | `formation_pins_and_weathering`, `changing_basins_freeze_and_thaw`, `intermediate_sheets_are_solved`, [`revision.mjs`](tests/revision.mjs) |
| V6-04 · Advect plume tracks, shape edifices and transport ash | [`crates/solvers/src/global.rs`](crates/solvers/src/global.rs)<br>[`crates/solvers/src/tile.rs`](crates/solvers/src/tile.rs)<br>[`crates/solvers/src/terrain.rs`](crates/solvers/src/terrain.rs) | `moving_plume`, `ash_follows_wind`, `phreatic_gradient_and_ash` |
| V6-05 · Quarry headwalls and troughs, transfer moraine sediment | [`crates/solvers/src/terrain.rs`](crates/solvers/src/terrain.rs) | `glacial_trough_and_moraine` |
| V6-06 · Add shielded simple and complex impacts | [`crates/solvers/src/craters.rs`](crates/solvers/src/craters.rs)<br>[`crates/solvers/src/preplanet.rs`](crates/solvers/src/preplanet.rs)<br>[`crates/solvers/src/tile.rs`](crates/solvers/src/tile.rs) | `shielding_and_rims`, `cooling_and_bombardment` |
| V6-07 · Couple rock strength, carbonate sinks, delta fans, wave bars and debris | [`crates/solvers/src/terrain.rs`](crates/solvers/src/terrain.rs)<br>[`crates/solvers/src/global.rs`](crates/solvers/src/global.rs) | `delta_and_benches`, `continuous_folds`, `coast`, `channel` |
| V6-08 · Step down the radius-scaled terrain ladder | [`crates/core/src/lib.rs`](crates/core/src/lib.rs)<br>[`crates/solvers/src/tile.rs`](crates/solvers/src/tile.rs)<br>[`crates/cli/examples/inspect.rs`](crates/cli/examples/inspect.rs) | `canonical_ladder`, `cascade`, [`strip.mjs`](tests/strip.mjs) |
| V6-09 · Couple channels, roots, talus, uplift and hydraulic head | [`crates/solvers/src/terrain.rs`](crates/solvers/src/terrain.rs)<br>[`crates/solvers/src/tile.rs`](crates/solvers/src/tile.rs) | `phreatic_gradient_and_ash`, `floodplains`, `pure_ecology`, `total_budget_across_apron`, `soil_flux` |
| V6-10 · Add terrain occlusion, bedding, scree and wet banks | [`src/terrain.ts`](src/terrain.ts) | [`visual.mjs`](tests/visual.mjs), [`creation.mjs`](tests/creation.mjs) |
| V6-11 · Interpolate k=7 data on the k=8 surface | [`src/globe.ts`](src/globe.ts)<br>[`src/refined.ts`](src/refined.ts)<br>[`crates/wasm/src/lib.rs`](crates/wasm/src/lib.rs)<br>[`crates/solvers/src/global.rs`](crates/solvers/src/global.rs) | [`creation.mjs`](tests/creation.mjs), [`revision.mjs`](tests/revision.mjs), [`playback.mjs`](tests/playback.mjs) |
| V6-12 · Connect seven eras and replay watershed deltas | [`src/timeline.ts`](src/timeline.ts)<br>[`src/main.ts`](src/main.ts)<br>[`src/view.ts`](src/view.ts)<br>[`src/worker-client.ts`](src/worker-client.ts)<br>[`src/worker.ts`](src/worker.ts)<br>[`crates/wasm/src/progress.rs`](crates/wasm/src/progress.rs)<br>[`crates/solvers/src/terrain.rs`](crates/solvers/src/terrain.rs)<br>[`index.html`](index.html)<br>[`src/style.css`](src/style.css) | [`playback.mjs`](tests/playback.mjs), [`browser.mjs`](tests/browser.mjs), [`revision.mjs`](tests/revision.mjs), [`visual.mjs`](tests/visual.mjs) |
| V6-13 · Normalize pentagons and serialize one ocean-seeking rotation | [`crates/topology/src/lib.rs`](crates/topology/src/lib.rs)<br>[`crates/solvers/src/global.rs`](crates/solvers/src/global.rs)<br>[`crates/export/src/lib.rs`](crates/export/src/lib.rs) | `fuzz_cube_edges_and_corners`, `invariant`, [`engines.mjs`](tests/engines.mjs) |
| V6-14 · Resolve high shear, apron inputs and river graph edges | [`crates/solvers/src/tile.rs`](crates/solvers/src/tile.rs)<br>[`crates/solvers/src/terrain.rs`](crates/solvers/src/terrain.rs)<br>[`crates/export/src/vectors.rs`](crates/export/src/vectors.rs) | `east_west_meander`, `vectors_are_independent_of_raster_spacing`, `border_is_independent_of_materialization_order` |
| V6-15 · Fuzz wet and dry cube boundaries | [`crates/export/src/lib.rs`](crates/export/src/lib.rs)<br>[`crates/topology/src/lib.rs`](crates/topology/src/lib.rs) | `fuzz_cube_edges_and_corners`, `seams`, `three_face_aprons` |
| V6-16 · Bound eviction and stripe reuse | [`crates/solvers/src/tile.rs`](crates/solvers/src/tile.rs)<br>[`crates/export/src/lib.rs`](crates/export/src/lib.rs) | [`stress.mjs`](tests/stress.mjs), `export_layout_and_stripes`, [`strip.mjs`](tests/strip.mjs) |
| V6-17 · Send static metadata once and stream optional Deflate | [`crates/wasm/src/lib.rs`](crates/wasm/src/lib.rs)<br>[`src/worker.ts`](src/worker.ts)<br>[`src/worker-client.ts`](src/worker-client.ts)<br>[`index.html`](index.html) | [`stress.mjs`](tests/stress.mjs), [`engines.mjs`](tests/engines.mjs) |
| V6-18 · Trace actual compositor presentation intervals | [`tests/playback.mjs`](tests/playback.mjs) | [`playback.mjs`](tests/playback.mjs) |
| V6-19 · Decompose workbook, undo and worker lifecycle | [`src/main.ts`](src/main.ts)<br>[`src/state/history.ts`](src/state/history.ts)<br>[`src/state/workbook.ts`](src/state/workbook.ts)<br>[`src/ui/common.ts`](src/ui/common.ts)<br>[`src/ui/panels.ts`](src/ui/panels.ts)<br>[`src/ui/layers.ts`](src/ui/layers.ts)<br>[`src/ui/workbook.ts`](src/ui/workbook.ts)<br>[`src/timeline.ts`](src/timeline.ts)<br>[`src/worker-client.ts`](src/worker-client.ts) | [`creation.mjs`](tests/creation.mjs), [`browser.mjs`](tests/browser.mjs), [`revision.mjs`](tests/revision.mjs) |
| V6-20 · Supply GLSL stacks and coefficients from Rust | [`crates/solvers/src/global.rs`](crates/solvers/src/global.rs)<br>[`crates/wasm/src/lib.rs`](crates/wasm/src/lib.rs)<br>[`src/terrain.ts`](src/terrain.ts) | [`visual.mjs`](tests/visual.mjs), [`creation.mjs`](tests/creation.mjs), [`engines.mjs`](tests/engines.mjs) |

## Phase 1 gate

38 Rust tests, formatting, Clippy with warnings denied, both WASM builds, TypeScript, Vite, creation, revision, browser, engines, strip, playback, visual and production stress passed. The first revision run caught a missing Deflate tooltip. The rerun passed. Chromium 149, WebKit 26.5 and Firefox 151 each matched the native CLI for all six unzipped files, both single and six-threaded. The automatic path uses Deflate in this check. On the 37.5° stress fixture the stored ZIP took 88.95 s and 1,050,128,608 bytes. With `DEFLATE=1 npm run test:stress` it took 97.46 s and 423,513,932 bytes. Both used 946,995,200 bytes of WASM memory, passed ZIP integrity checks and produced identical binary hashes. Window loads were 133 vs at least 666 cold. Some other tests ran concurrently.

## Phase 2 gate

All 42 Rust tests, formatting, strict Clippy, both WASM builds, TypeScript, Vite and all eight browser suites passed including native equivalence in the six browser modes. Concurrent runs measured 15.35 s for ten-billion, 256 frames, 846,359,742 km³ total, 55,832,613 archived bytes, 2,949,156 decoded geological bytes at the endpoint. This measures the history payload, not total browser or WASM memory. The strip took 1.009 s, local edit 0.973 s. The rotated 30M export took 94.68 s, 1,050,513,196 ZIP bytes, 959,774,720 WASM bytes and 133 window loads vs 666 cold.

## Phase 3 diagnostics

The repeated 10 Gyr run took 16.407 s with 256 frames, 55,914,434 OPFS bytes and 2,949,156 decoded bytes at the endpoint. The 10 × 1 km preview and edit took 0.854 s and 0.835 s after the 11.55 s parent run. The 30M stored ZIP used 1,050,022,240 bytes and 92.94 s. Level 1 Deflate used 656,335,343 bytes and 96.60 s. The three payload hashes matched. Both reported 1,022,164,992 WASM bytes and 104 loads vs at least 596 cold. Several tests ran concurrently.

The first gate ran while an archived V5 build was being prepared under the ignored artifacts directory. A Vite reload interrupted playback and the history assertion returned 100 frames. Both passed on rerun. After adding exact extract coverage for vector collection, the complete gate was run again. All 50 Rust tests, formatting, strict Clippy, both WASM builds, TypeScript, Vite and all eight browser suites passed. All six browser configurations matched the native CLI byte for byte.

Full-resolution native checks of `atlas` using `examples/check.json` and varying mass gave the following corner depths and maximum relative error over 12 glacial states. The native probe evaluated `mesh.locate` at each rotated corner and used barycentric interpolation of `z`. Discharge at all incident vertices was zero. The automated seam checks use preview resolution.

| Earth masses | Shallowest depth m | Deepest m | Glacial error |
| ---: | ---: | ---: | ---: |
| 0.11 | 1194.19 | 7280.73 | 1.11e−16 |
| 1 | 744.89 | 4408.35 | 1.11e−16 |
| 5 | 500.004 | 3030.05 | 2.22e−16 |

### Terrain comparison

`cargo run --release -p planet-cli --example inspect -- --fixed` samples 512² pixels at 21.6919004° N, 49.2137032° W, heading zero. Roughness is absolute deviation from the four-neighbour mean divided by output spacing. Variance is the population variance of total height in m². V5.2 was rerun before solver changes. The same coordinates can represent different landforms across revisions. This compares the whole cascade, without isolating the effect of any one coefficient.

| Solver · span | Version | Median | p95 | p99 | Maximum | Variance |
|---|---|---:|---:|---:|---:|---:|
| 2 · 625 km | 5.2 | 0.00085225 | 0.0034618 | 0.00560355 | 0.02511785 | 34372.697700 |
| 2 · 625 km | 6.0 | 0.00201235 | 0.0080711 | 0.0145289 | 0.0524457 | 186865.256713 |
| 3 · 80 km | 5.2 | 0.00074921874 | 0.0026847657 | 0.004605469 | 0.042562306 | 6977.308488 |
| 3 · 80 km | 6.0 | 0.002896875 | 0.010114453 | 0.0150875 | 0.06720391 | 23351.320980 |
| 4 · 10 km | 5.2 | 0.0005125 | 0.0014625 | 0.00193125 | 0.007053125 | 747.242446 |
| 4 · 10 km | 6.0 | 0.001609375 | 0.00471875 | 0.00628125 | 0.053665627 | 843.835925 |
| 5 · 1 km | 5.2 | 0.0004375 | 0.00121875 | 0.0015625 | 0.00271875 | 11.639354 |
| 5 · 1 km | 6.0 | 0.002875 | 0.0165625 | 0.03159375 | 0.0729375 | 20.745954 |

All four variances rose. Roughness also increased, particularly at the upper end of the local distribution. An independent moving-window run following a wet reach had a local median of 0.00216 and a maximum of 0.701. Steep banks and isolated outliers merit inspection. No exhaustive absence-of-ringing claim follows from these statistics.

### Native controls

`cargo build --release -p planet-cli` and `python3 tests/experiments.py` run all original JSON inputs. V5.2 native results were regenerated from git object a94ca4f in this worktree. Means use decoded exported samples. The named river has shifted. The two versions measure the same geographic site. The long-history site is submerged in both.

| Recipe | Pixels | Biomass 5.2 → 6.0 | Humus m 5.2 → 6.0 | Height m 5.2 → 6.0 |
|---|---:|---:|---:|---:|
| bare-river | 62500 | 0.000000 → 0.000000 | 0.000000 → 0.000000 | 510.652547 → 760.260165 |
| check | 4096 | 0.020379 → 0.567351 | 0.006642 → 0.355815 | 689.296472 → 972.475366 |
| long-history | 62500 | 0.000000 → 0.000000 | 0.000000 → 0.000000 | -1669.092420 → -1699.346490 |
| river | 62500 | 0.069607 → 0.668248 | 0.024238 → 0.444631 | 510.676848 → 760.704796 |
| tilted-river | 62500 | 0.198321 → 0.147235 | 0.110799 → 0.111902 | 484.301741 → 701.738753 |

V6.0 native payload BLAKE3 digests

```text
bare-river
  elevation.bin  f14c89da95878d1edc67ac1b44caf27683cc1b4f4094476b31864bdfce88a66b
  masks.bin  a472f44940fc3aa1c427e80060fc2b376f4a5ea0eb989609dfb944a552766ac4
  soil_hydro.bin  c9944fceff934dc32bf8524b53e26504f324aff5a0c353c546d8324a37c979da
check
  elevation.bin  e282e39c3786d4ef0c3dcd75bebbc2bb291960861e966c06a96bb0f88b0f2412
  masks.bin  b8b12a45ae1381d0c7c42482ad7fc8175a2ba5342572cdd9b002b4ff077629c7
  soil_hydro.bin  35760e5219e0c12457cd98a90dcbc16d70551ecd542a636e0f4b9efb62c15cf8
long-history
  elevation.bin  0f7ba0f35e26956da275474d7b22c6b7f0ceaa1313e87c37c1d643cafe2b30ab
  masks.bin  3bf2e5ff12a5848fe4f824dff271fccdbd05497da138a8103363714780f946d3
  soil_hydro.bin  d95ce17aa899b711c3e84829b59f61332476a85c03587ae0308e82bb9dfcc44d
river
  elevation.bin  433adee85df0e200a50171bd259c4d8f83dfb491b209dc15e6e5c2eec0e1d0fd
  masks.bin  d6bc046c3ddb5c4fd572dcdf8e66bac6369d1c9267ddd6dc4336404f27b23216
  soil_hydro.bin  353a5d48e477b463d91407efc1fcb39fa5c84c0d43955e13a1e33a34d91c23f4
tilted-river
  elevation.bin  dfa4207ca44f9c483162f2f52c1d9705ec9b8966093f3c700bbddd1cddbc6fd3
  masks.bin  fd63fcfb63b325e0d263f178e4be72bb3b971452d7e1e5dd20613d7994c42d0a
  soil_hydro.bin  f33191bd3d21ab6c4bd20c35c1f769eaf7b701a716745c8a2fcf6c07e37058b5
```

# WorldBuilder V5 verification

Measured on one Apple Silicon Mac using the atlas seed. The timings are examples from local runs and depend on processor load, GPU acceleration and cache state.

## Reproduce

From this directory, install the tools in the [README](README.md) and run the following.

```sh
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
npm run build
cargo build --release -p planet-cli
python3 tests/experiments.py
cargo run --release -p planet-cli --example inspect -- --fixed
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
DEFLATE=1 npm run test:stress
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
