# WorldBuilder 7.2 verification

## Plates replay and application checks

The [32-seed replay](docs/plates/README.md) includes five dates per world and five unwrapped layers per date. All 160 sampled states passed the connected-label check. The survey also checks rock and water budgets at all 100 archive dates per world.

The workspace library tests passed, including surface and water controls. The three release tests in `planet-export --test current` passed. At the revised Atlas site the connected channel reached three edges at both spacings, covering 2,889 of 2,889 wet flowing samples at 64² and 46,225 of 46,226 at 256². The receiving lake test counted 4,016 inlets and 873 spills.

The production build, clock, viewport and preview checks passed. Chromium gave identical exported files with one and six WebAssembly threads and the native Atlas check-land export. This comparison used the engine test with Chromium on a separate local port. Firefox and WebKit were outside this run. The atlas viewer was checked in Chromium with both revisions, all five layers, age and seed controls and a narrow viewport. Earlier geographic controls below refer to their respective revisions.

## Geometry and capture checks

The [design record](DECISIONS.md#observations-113-and-the-71-changes) explains the five fixes and remaining approximations. Case numbers in this section are from the December 19 V7 workspace. All older results below the V7.0 heading refer to other builds.

### Lake walls and the coarse depression (#1–4)

A controlled native run held the 7.0 tectonics, river network and cube rotation at `238bc51`. It compared the original lake and terrain routines, the new lake routine alone, then the new lake and terrain routines together. The diagnostic used a separate build, an empty terrain cache per variant and `Engine::stripe` on the same geographic windows. The production 7.1 planet has different tectonics. These controls isolate local changes that a fresh seed replay would obscure.

The descriptor had seed `f1931832459cc147`, mass 1.5 Earths, age 10.36 Gyr, folding 2.09 and vigor 1.9. The north-up windows used the bounds of the annotations for #1, #2 and #4. #3 used an 80 km square at 2.2620693° S, 136.6287479° W. Steps are maximum absolute differences between horizontally adjacent heights. Wet area counts samples with depth above 0.1 m.

| Report and sample grid | Quantity | Original | Lake only | Lake and terrain |
|---|---|---:|---:|---:|
| #1 Local 240 × 240 | Largest step | 32.80 m | 0.74 m | 1.03 m |
| #2 Local 240 × 240 | Wet area | 56.57% | 100% | 100% |
| #2 Local | Maximum water depth | 18.0 m | 18.0 m | 5.7 m |
| #3 Regional 640 × 640 | Largest step | 225.01 m | 42.42 m | 39.75 m |
| #3 Regional | Steps above 100 m | 253 | 0 | 0 |
| #4 Regional 300 × 300 | Wet area | 16.74% | 16.74% | 1.90% |
| #4 Regional | Maximum water depth | 51.8 m | 51.8 m | 15.6 m |

![Fixed-geography lake and terrain comparison](docs/observatory-7.1.png)

The table and image isolate bank and relief changes before redistribution of glacial debris. `bash tests/banks.sh baseline` checks the original artifacts. `bash tests/banks.sh banks` tests the lake rule with the original parent transfer. `bash tests/banks.sh relief` adds radial interpolation and rotated noise. `bash tests/banks.sh all` also adds the final debris changes. The script extracts the pinned source under `target/` and checks the #1 and #3 steps without touching a live workspace.

The #3 channel remains elongated. The measured improvement concerns the bank discontinuity. The #2 crop becomes entirely submerged, and #4 loses much of its pool inside the annotation. The latter is evidence that changing parent relief changes local basin placement. The measurement alone cannot establish the true shoreline. `crates/solvers/src/lakes.rs::no_wall_at_storage_boundary` tests the taper and `tile.rs::coarse_basin_is_radial_and_bounded` tests direction and bounds.

### Glacial deposit control

The new Atlas default exposed piles of till in the initial 7.1 build. The first implementation of downslope transport also spread thin lateral moraines too far and failed `glacial_trough_and_moraine`. Keeping the basal layer fixed restored that check. `converging_glaciers_do_not_stack_a_spire` starts with a 900 m deposit on a cell with 15% extra area. The remaining centre deposit is below 160 m and the relative error in stored volume is below 2 × 10⁻⁷.

`cargo run --release -p planet-cli --example inspect -- --river` measured the absolute height deviation from the mean of four neighbours divided by sample spacing on nested 512 × 512 grids. In both runs the same reach selection led to identical sampling centres at Regional, Mesoscale and Local. The Local centre is about 60 m from the final workbook focus. Only the debris changes differ in the terrain calculation.

| Stage | Median before → after | 95th percentile before → after | Maximum before → after |
|---|---:|---:|---:|
| Regional, 80 km | 0.284 → 0.081 | 1.444 → 0.244 | 23.647 → 0.623 |
| Mesoscale, 10 km | 0.148 → 0.046 | 0.805 → 0.165 | 10.296 → 0.532 |
| Local, 1 km | 0.040 → 0.027 | 0.181 → 0.078 | 1.537 → 0.423 |

Local height variance fell from 19,356 to 353 m². This large reduction comes from a site with converging ice. It does not establish a general relief target. The test addresses numerical spikes and leaves several separate ponds visible. After correcting the deposit the previous sample centre lay on dry ground, so the final local river check was recentered about 14 m away on the same reach. The original checks on connected fraction and edge crossings are unchanged.

### Rivers (#5)

`cargo test --release -p planet-export --test current -- --nocapture` passed. On seed `55153f910514e59c` with ocean fraction 0.4, `river_geometry_respects_receiving_lakes` checked 893 inlets, 847 spills and 16,643 submerged transfers. Across 308 exposed sharp turns (raw angle above 50°, discharge at least 1,100 m³/s) the mean angle fell from 59.66° on the raw 7.1 receiver graph to 31.15° on the fitted 7.1 control path. This is a within-model comparison across that planet. The original annotation refers to an older planet.

`connected_local_river_at_two_spacings` checked the new Atlas focus on a 256 m square. The main connected component included 1,357 of 1,357 flowing samples at 4 m and 21,704 of 21,705 at 1 m. Both touched the left, right and bottom edges. This check covers a particular reach. It cannot certify continuity everywhere.

### Straight ocean ridges (#6–12)

In the original investigation, the longest mesh-aligned portion of the marked pair in each case comprised 74/74, 98/108, 77/82, 77/96, 42/52, 55/98 and 104/151 crossings respectively. In #6 the 74 crossings remained fixed through 90 consecutive 5 Myr steps. The ridge extended about 2,349 km with 4.2 km RMS departure from a great circle. This was visible with water hidden. Disabling splitting and disabling the per-step majority filter separately still left 40.8% and 33.4% of Atlas crossings in long runs.

`cargo run --release -p planet-cli --example contacts` counts crossings where adjacent vertices have different labels. It follows triangle pairs as long as the shared endpoint alternates, stopping at turns and junctions. The share counts each crossing once if included in a run of at least 20. Measurements use the final tectonic state.

| Seed | Crossings 7.0 → 7.1 | Longest 7.0 → 7.1 | Share 7.0 → 7.1 | 7.1 splits / joins |
|---|---:|---:|---:|---:|
| atlas | 18,938 → 7,288 | 142 → 54 | 33.1% → 10.73% | 11 / 20 |
| 7845a46961f63d53 (#12) | 20,011 → 3,857 | 112 → 65 | 30.4% → 16.18% | 10 / 22 |

The total boundary count also drops substantially. Mergers and the changed rifting criterion affect the result. Long straight segments still exist. The synthetic test `global/front.rs::repeated_subcell_drift_moves_the_contact` isolates transport by imposing 30 identical small rotations and checking the final sides against a rigid rotation.

### Capture while calculating (#13)

`npm run test:observatory` used an isolated workspace. A stroke started at 135 Myr of the 4,440 Myr solid interval. The test let the solver advance and submitted a different seed before pointer-up. The saved frame retained Atlas, its matching stage key, the incomplete flag, the picked location and a lookback of 4,305,000,000 years. The two full replay checks produced 100 globe frames each at 3.16 and 2.84 updates/s, with 15 further terrain previews on the second. Both matched stage keys and showed 0.00% of pixels changing by more than 24/255 in any channel at the reported precision. Existing workspace reports were left intact. The inconsistent metadata and missing note in the original #13 prevent a reliable reconstruction of the intended feature.

### Regression checks and cost

These are individual measurements on an Apple M5 Max with multiple validation jobs sharing the host. Timing differences from previous versions mix changes in terrain, cache state and machine load. The old and new river sites have different wet areas.

- `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D warnings` and `cargo test --workspace` passed. The 82 active tests include `invariant`, `vectors_are_independent_of_raster_spacing`, `total_budget_across_apron`, the spherical water and ice tests and the mantle feedback checks. The 14 optional tests tied to 5.6 geography remain outside the regular run. Their prior failures and coverage gaps are described below. This run makes no claim that they now pass.
- `npm run build` passed both WASM builds, TypeScript and Vite. The final capture guard was followed by another TypeScript check and Vite production build. The atomics and large JS chunk warnings remain.
- `tests/viewport.mjs` measured 152,418 plate ID changes and 57,570 land/water changes on 163,842 sites during the first billion years of solid history. The sampled formation handoff had zero mean RGB difference and the last million years had 15 ice peaks. `tests/navigation.mjs` found zero projected corner drift in either motion setting.
- The initial 30M-pixel export timed out waiting for a download. An instrumented retry on that development build reached 1,436,286,976 bytes during raster generation and trapped with `RuntimeError: unreachable` after verification began. This proves an excessive heap size. The trap alone does not identify a particular failed allocation. After the glacial, cache and vector changes, `DEFLATE=1 npm run test:stress` passed at the final focus, about 14 m from that initial centre. `vectors::blocked_thinning_matches_scalar_at_seams` checks the new storage against the previous scalar thinning rule including block boundaries, face transitions and cube corners.
- The compressed 3 × 10 km, 1 m, 37.5° stress run used six threads. Preview took 2.832 s. Export took 259.562 s and produced a 559,991,566-byte ZIP. The reported linear heap was 1,110,966,272 bytes, with 140 loads against 778 cold. The test read the manifest, checked dimensions and heading, ran `unzip -tq` and enforced the size and heap limits. The heap figure excludes JS allocations, browser buffers and GPU memory. Cross-engine byte comparisons use the small rotated fixture.
- `npm run test:playback` passed forward playback through the seven bookmarks, pause and reverse seeks. Chromium’s displayed frame traces gave 56.86 fps for tectonics (95th percentile interval 50.0 ms), 60.19 for water, 60.05 for orbit and 60.18 for ecology. The WebGL timer extension on Metal reported 95th percentile draws of 8.87, 10.61, 15.24, 18.21, 27.34 and 14.12 ms on the six stages. These exclude waiting for new calculations and measure different work from compositor presentation.
- `npm run test:strip` passed on the 10 × 1 km preview at 1 m requested spacing with six threads. The cold parent took 46.347 s. The first local pass took 1.510 s and the fertility edit took 1.517 s. Both produced ten frames. WASM memory was 813,957,120 bytes and parent miss counts remained unchanged.
- The clock, viewport, interaction, Observatory, navigation, visual, browser, creation, shore, revision, production preview, playback, strip and compressed stress suites passed. Preview checked 17 widths from 320 to 1,440 px. The 10 Gyr revision run took 43.960 s for 256 frames, with 141,313,985 bytes archived and 2,949,156 decoded geological bytes resident. The displayed total of 2,053,899,035 km³ was identical in the four sampled states. The Rust tests check conservation at higher precision.
- The four bank variants passed. An early baseline invocation reused the previous solver because Git archive restores older file timestamps. The script now refreshes the three solver timestamps inside its temporary tree. The baseline and lake-only cases were rerun separately and the final debris variant matched the relief-only column to the reported precision.
- On the final build, `npm run test:engines` verified native CLI parity in Firefox 151.0, Chromium 149.0.7827.55 and WebKit 26.5. Each exported `examples/check-land.json` with both one thread and six threads. The test asserted the exact thread counts, deep equality of manifest data and BLAKE3 digests, and byte equality of the manifest, three binary payloads, hydrology GeoJSON and sparse volume JSON. It covers the 64 × 64 rotated land sample.

## V7.0 historical measurements

## Progressive Observatory replay

**Replay & compare** streams computed geological states before the requested map is ready. The browser uploads the latest frame on a 250 ms cadence and archives every epoch. Regional and local reports use a separate globe camera aimed at the footprint. The saved terrain camera remains available when the first tile arrives. Observations from intermediate parent levels can update the preview but cannot overwrite finer samples or supply playback deltas. Only the completed result enters image comparison.

- `npm run test:observatory` checks changes in sampled framebuffer pixels, decreasing time before present, the upper limit on update rate, terrain previews, saved cutaway settings, the final comparison and older report compatibility. The isolated suite passed. Its two new measurements ran concurrently with CPU-intensive tests and observed 2.70 and 1.71 updates/s, both with 100 globe frames. The second replay added 16 terrain previews.
- Separate local Chromium measurements saw 3.90 updates/s for a 4.54 Gyr globe and 3.86 for a 10.36 Gyr weather report. On a 10.36 Gyr regional replay with parent previews enabled, there were 255 distinct globe samples at 3.04/s and 98 terrain previews over about 98 s before the full-resolution map. All three comparisons reported 0.00% of pixels with any channel changing by more than 24/255 at the display precision. This is a thresholded image check.
- The limit is a maximum rate for new data. No images are invented between observations. Climate, routing, solving dependencies outside the viewport, and assembling the final geometry can leave the map unchanged. The replay still performs a full calculation. These tests do not establish a guaranteed frame rate or speedup.
- `crates/export/tests/current.rs::parent_previews_preserve_terrain` compares a cold preview render with and without intermediate observations. The resulting 32 × 32 arrays match exactly. The reference workspaces used for the live tests were read only. The automated test creates its own temporary database.
- A 3,543 × 6,653 m baked Local replay took about 272 s under concurrent load. It showed 256 distinct globe frames (2.15/s) and received 359 terrain previews before the final 477 × 896 display (2.43 terrain updates/s including the final render). The stage key matched and 0.00% of pixels exceeded the same threshold. An earlier attempt during a development rebuild hit the 320 s test timeout. No saved reports were changed.
- Rust formatting, strict workspace Clippy and all 77 regular Rust tests passed. The 14 optional historical site checks remain separate as described below.

## One clock and feedback

These are individual local runs with other builds and tests sharing the machine. Times depend on the seed, site, cache state and concurrent work. The earlier section on the standalone model is preserved below for historical context. See [the clock](WORLD_CLOCK.md) and [model limits](DECISIONS.md#volumetric-mantle).

- On Atlas, the native CLI for `examples/check-land.json` spent 14.801 s on plates, the mantle and the coupled coarse surface. The next stages took 3.2 ms for geology, 126.8 ms for climate and 162.7 ms for drainage. The 64 × 64 sample spans elevations 308.58–320.51 m.
- Its manifest records 4,540 Myr, 929 mantle advances, 18,757 surface updates and 1,001 dated recent samples. The endpoint mantle RMS speed was 4.475 mm/yr. Dimensionless heat went from 13.41790 to 8.96914. Core, impacts and internal production contributed 2.33816, 0.07129 and 1.27731. Surface and slabs removed 3.52600 and 4.60951. The maximum relative heat ledger error was 9.69 × 10⁻¹⁴ **after correction**. The cumulative absolute interpolation correction was 7.14136, about 53% of the starting integral across all steps. Local errors and convergence remain unverified.
- Coarse erosion and deposition each totaled 2.62473 × 10¹⁸ m³. Maximum normalized ocean plus grounded ice accounting residual was 6.34 × 10⁻¹⁷. The finer spherical water and active-core tile budget checks remain separate. The coarse residual measures inventory bookkeeping, without a groundwater or atmospheric reservoir.
- `cargo test --release -p planet-solvers shared_clock_feedback -- --nocapture` reran the same 4,540 Myr seed at k=5 with two separate controls. Disabling cold return changed 9,356 of 10,242 final plate IDs. Disabling mantle drag changed 9,376. Reassignment and splitting affect IDs. This measures sensitivity, not physical distance or agreement with Earth. `mantle::descending_slab_changes_flow_and_closes_heat_ledger` checks the flow response directly.
- `tests/viewport.mjs` measured 155,367 changed plate IDs and 61,104 switches between wet and dry across 163,842 k=7 sites in the first billion years of solid history. The first seeded strike displaced its center by −1,268 m. The formation handoff image difference was zero at the sampled boundary. The last Myr had 15 resolved ice peaks with these settings. The count varies with forcing, lookup threshold and world.
- `tests/clock.mjs` checks monotonicity and inversion over eight ages, and both one-sided rates across the internal marks for solid worlds. The browser playback test traversed all seven bookmarks, paused and sought backward. Chromium compositor traces measured 56.46 fps for plates (95th percentile interval 50.0 ms), 60.21 for water, 60.05 for orbit and 60.12 for ecology. These are displayed intervals. Loading pauses at changes in scale are outside those samples.

## Browser runs and export costs

| Run | Measurement |
|---|---|
| 10 Gyr, revision test | 48.476 s and 58.809 s, 256 frames, 151,546,538 bytes archived and 2,949,156 bytes of decoded geological data resident |
| 10 × 1 km strip preview at 1 m requested spacing | 62.295 s cold parent, 1.423 s first local pass, 1.359 s fertility edit, 10 local frames each, 817,823,744 bytes WASM |
| 3 × 10 km river site, 1 m, 37.5°, DEFLATE | 148.861 s, 419,947,231 bytes ZIP, 1,048,772,608 bytes WASM, 116 window loads against 638 cold |
| Same river site, stored ZIP | 116.499 s, 1,050,403,221 bytes ZIP, 1,063,452,672 bytes WASM, 116 window loads against 638 cold |
| Original offshore stress site, earlier V7 run | 34.158 s, 122,397,266 bytes ZIP, 936,706,048 bytes WASM |

Both river archives passed ZIP integrity checks and matched on all three raster BLAKE3 hashes. The strip uses the reduced preview. The stress run exports all 30 million pixels. The river test is centered on 30.037566° N, 84.4046197° W. `WB_OFFSHORE=1` selects the old test site for stress and engine checks. The offshore stress run predates the final regional rainfall adjustment. WASM readings are linear memory at completion. They exclude JS, browser and GPU allocations. The decoded history count excludes other caches. These do not establish a whole-app memory limit.

For scale, the historical V5.2 record below lists 10.86 s for the 100-frame 10 Gyr history, 1.01 s for the strip after its parent, 0.98 s for the edit, and 85.2 s, 1,050,065,087 bytes and 1,025,245,184 WASM bytes for the stored ZIP. The V6.2.1 256-frame history took 47.146 s. These workloads differ in geographic conditions, computation and machine load.

## Terrain measurements

The original 512² `cargo run --release -p planet-cli --example inspect -- --fixed` site is entirely wet at all four scales on Atlas V7. All measurements use the absolute height deviation from the four-neighbour mean divided by pixel spacing. The [historical table](#terrain-comparison) has the original controls.

| Span | Median | p95 | p99 | Maximum | Elevation variance m² |
|---|---:|---:|---:|---:|---:|
| 625 km | 0.002974 | 0.008376 | 0.010888 | 0.020221 | 141134.61 |
| 80 km | 0.004831 | 0.013631 | 0.017694 | 0.032531 | 46654.75 |
| 10 km | 0.000775 | 0.002300 | 0.003125 | 0.007600 | 5162.21 |
| 1 km | 0.000250 | 0.000500 | 0.000750 | 0.002250 | 146.33 |

The V7 river example at **4 m**, 250², has median 0.001766, p95 0.042938, p99 0.094139, maximum 0.273100 and variance 485.41 m². Its upper tail is much steeper than the offshore site. A low maximum offshore cannot validate terrain calibration on land.

## Controlled native exports

I ran the four example JSON files with `target/release/planet-cli`. Each mean includes all 62,500 pixels of the same V7 footprint. Biomass is the unsigned channel divided by 65,535. Peaks are local maxima above 0.35 in the normalized recent ice record. The final column gives the dimensionless shell integral.

| Example | Biomass | Humus m | Elevation m | Sediment m | Peaks | Heat |
|---|---:|---:|---:|---:|---:|---:|
| river | 0.007034 | 0.003262 | 348.713048 | 0.131127 | 15 | 8.96914 |
| bare-river | 0 | 0 | 348.709795 | 0.130474 | 15 | 8.96914 |
| tilted-river | 0.037553 | 0.020220 | 349.297257 | 133.399123 | 20 | 8.96914 |
| long-history | 0.007023 | 0.006032 | 3097.490420 | 176.824533 | 14 | 6.51831 |

Setting colonization to zero removed local humus and biomass. Changing the tilt to 75° changed the recent ice record while keeping the shell integral unchanged. **The very large sediment depths in the high-tilt and 10 Gyr runs need calibration.** At 75° the median is 117.5 m, so a handful of pixels cannot explain the mean. The 10 Gyr world has different geography at the same coordinates. These tests establish numerical responses only.

## Regression status


- `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D warnings`, and `cargo test --workspace` passed. 76 regular tests include `invariant`, `vectors_are_independent_of_raster_spacing`, `total_budget_across_apron`, the ice and spherical water tests, the mantle tests, clock migration, current river continuity at two spacings and receiving lake geometry.
- I ran all 14 opt-in geographic tests separately at their preserved 5.6 coordinates with `cargo test --release -p planet-export --test shore --test terrain --test continuity --no-fail-fast -- --ignored --nocapture --test-threads=2`. **2 passed and 12 failed.** `ridge` passed (263 same-plate profiles, 4.684 m mean) and `junction` passed. All six continuity and three shore tests failed along with `burn_control`, `diagonal` and `shared_spill`. The old wave point is 1,253.76 m above sea level and the former shared spill lies at −2,057.65 m. Changed geography prevents direct comparisons there. These failures leave gaps in coverage for V7 coastlines, channels and ecological responses. No equivalence to the original sites is established.
- `npm run build` passed both WASM builds, TypeScript and production bundling. Warnings cover experimental Rust atomics and a 722 kB minified main chunk. `npm run test:preview` checked 17 widths. The browser, creation, revision, viewport, visual, interaction, navigation, Observatory, shore, playback, strip and compressed stress suites passed during development. Navigation measured zero pixel drift in both motion settings. Observatory used a temporary workspace. The shore check compared independent one- and six-thread workers. The timing runs used overlapping tests and should be repeated in isolation for performance comparisons.
- Both the offshore and land fixtures matched native byte for byte with Firefox 151, Chromium 149 and WebKit 26.5 in `tests/engines.mjs`. On land the one/six-thread times were 719/515 s, 64/50 s and 54/43 s respectively. The two workers ran concurrently per browser. The Firefox watchdog is 1,800 s and is a correctness timeout. For each browser the test checks both the single and six-thread build, all six files, the complete manifest and raster BLAKE3 hashes. Separate workers use fresh engines. The final cache invalidation patch adds year length and thermal gradient comparisons when editing an existing world. Fresh-engine parity runs began before this patch and do not test edit invalidation.

# WorldBuilder 6.2.1 verification

## Standalone mantle experiment

Run `cargo run --release -p planet-solvers --example mantle -- 4 12 6 240`. The inputs select the icosphere level k, radial intervals, highest harmonic degree L and number of 5 Myr steps. Each row is a single native, single-thread run with other tests sharing the machine. Elapsed time includes initialization and diagnostics and excludes compilation, rendering and the rest of WorldBuilder.

| k | Intervals | L | Steps | Temperature nodes | Flow coefficients | Field bytes | Stokes s | Heat s | Elapsed s | Final RMS mm/yr |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 3 | 12 | 4 | 240 | 8,346 | 96 | 826,896 | 0.069 | 0.144 | 0.215 | 4.100 |
| 4 | 12 | 6 | 240 | 33,306 | 192 | 5,267,472 | 0.572 | 0.784 | 1.366 | 3.656 |
| 4 | 12 | 10 | 240 | 33,306 | 480 | 11,170,320 | 1.478 | 0.874 | 2.366 | 3.448 |
| 5 | 24 | 10 | 240 | 256,050 | 480 | 49,571,280 | 12.385 | 9.485 | 21.963 | 2.499 |
| 4 | 12 | 6 | 2,000 | 33,306 | 192 | 5,267,472 | 5.260 | 7.968 | 13.323 | 3.581 |

Field bytes count two temperature arrays and velocity (40 bytes per node) plus the harmonic values and gradients (32 bytes per harmonic per horizontal node). Mesh, factorization, scratch arrays and allocator overhead are extra. There is no browser performance measurement for this experiment. At fixed L=10, refining the grid changed the final speed from 3.448 to 2.499 mm/yr. Convergence, energy conservation, Earth calibration and coupling to plates remain open. See [the assumptions](DECISIONS.md#standalone-convection-experiment).

All four checks in `cargo test --release -p planet-solvers --example mantle -- --nocapture` passed. They cover stationary radial conduction, positive buoyancy work and impermeable boundaries, divergence of the velocity basis, and a manufactured strong-form forcing. For the latter the relative radial L2 errors at degrees 2, 4 and 6 were 0.017845, 0.009923 and 0.005913 with 128 radial intervals. The timing runs used coarser grids.

## Live workbook

- `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` and `npm run build` passed. There were 69 regular Rust tests. The 14 opt-in historical location checks were excluded by default. Their 6.2 result below (13 failures) remains unresolved and was not rerun here. Production compiled both WASM variants and TypeScript with the existing atomics and chunk-size warnings.
- `tests/viewport.mjs` checked seeded impact replay in both directions. The first of 28 Atlas impacts occurred at fraction 0.12940751 of Origin, about 12.94 Myr, with a −1,268 m change at its center. Mean absolute RGB differences in the sampled region were 1.393 for the graticule toggle, 96.707 for the plate layer and 0 at the sampled Origin handoff. A matching image at that instant does not fill the missing physical history. The first billion years of Plates reproduced the 6.2 counts below.
- The same suite exercised all three wall drags, 15° and 165° limits, both sides of 90° and 90° itself, centering, orbit with Follow on and off, removal of individual angles, and reversible interior motion. `tests/observatory.mjs` used an isolated database and reopened a widened cut with Follow off and saved wall transparency. Both capture comparisons matched the stage key and reported 0.00% of pixels with any channel changing by more than 24/255. `tests/preview.mjs` passed 17 widths from 320 to 1,440 px.
- `tests/revision.mjs` completed the 10 Gyr workbook history in 47.146 s with 256 frames, 155,228,657 bytes in OPFS and 2,949,156 resident geological bytes. `tests/playback.mjs` passed continuous playback, transitions, pause and reverse seeks. On Apple M5 Max via Metal, callback rates were 58.26 and 60.01 fps in the first two stages. The compositor trace for tectonics measured 56.79 fps with p50/p95/p99 intervals of 16.667/16.698/66.666 ms. WebGL draw p50/p95 in ms for steps 1–6 were 3.576/7.011, 10.104/13.477, 10.102/13.874, 10.866/12.575, 11.203/14.274 and 11.229/13.797.
- `tests/engines.mjs` matched all six files to native with one and six threads in Firefox 151, Chromium 149 and WebKit 26.5. The parity run began before the UI package version bump. The native output directory also matched the prior 6.2 run byte for byte. `DEFLATE=1 npm run test:stress` passed archive integrity at 3 × 10 km and 1 m spacing in 120.714 s for export, 531,808,470 bytes and 1,062,797,312 reported WASM heap bytes. All three raster hashes matched the prior 6.2 stress run. The heap figure excludes JS and GPU memory. These are individual runs under concurrent load. Creation, general browser, strip and visual suites retain their earlier results below.

# WorldBuilder 6.2 verification

## Motion and water

The baseline below is the 6.1 Atlas measurement retained in the next section. Reproduce the new run with `npm run test:viewport` on a development server. Sample 163,842 k=7 vertices at the start of Plates and 1,000 Myr into the default 1,200 Myr history. Use the nearest saved plate label and the interpolated elevation relative to that epoch's sea surface.

| Endpoint comparison | 6.1 | 6.2 |
|---|---:|---:|
| Different plate ID | 5,114 (3.12%) | 149,188 (91.06%) |
| Different side of sea level | 7,083 (4.32%) | 61,683 (37.65%) |

These are separate vertex counts. A plate can split or merge, a label can be reused and a shore can cross the same cell repeatedly. These values are neither distance traveled nor Earth calibration targets. The geological solver changes rock even with no renderer attached.

- `crates/solvers/src/global/transport.rs` tests a rigid half turn over 24 steps. The marker reaches the antipode, with inherited base, root and weakness, and leaves its former site. The area integral of excess thickness stays within 1e-12 relative error at every step. A separate pair of counterrotating plates creates new ocean on one side and thickens root on the other.
- `cargo run --release -p planet-solvers --example drift -- atlas 1 1200` checked 100 observed frames. The peak relative drift in the 5.22 billion km³ buoyant excess was 5.84e−14. Liquid ocean plus land ice and snow matched the initial liquid-equivalent inventory to the precision of the f64 ledger. This checks accounting, not an independent reintegration of the rounded display mesh. Mean instantaneous k=7 vertex speed went from 28.7 to 11.2 mm/year. Plate count fell from 19 to 9, with one recorded split and eight sutures. Water coverage went from 0.68 to 0.77.
- Repeat with `atlas 0 1000` and `atlas 1 1000` to end the solve exactly at 1 Gyr. With zero activity no labels changed and 0.00% of area changed sides of 19 km supported thickness. With activity 1, 41.76% of area crossed that threshold and the final mean speed was 13.7 mm/year. Supported thickness includes local uplift. These runs differ from scrubbing a longer playback because their last frame is integrated at the target age and the stellar clock is anchored to the end of each run.
- `water_changes_shorelines_without_moving_rock` varies the water input between 0.25 and 0.68 at the same seed. The two coarse histories have different sea coverage, identical plate IDs and supported thickness, and rock elevation within 3 mm after restoring their sea datums. One run records history, one does not. `changing_basins_freeze_and_thaw` also exercises intermediate glacier budgets.

## Geography and compatibility

- The linked presets now use 22.5595334° N, 48.4234342° W. `cargo test --release -p planet-export --test current -- --nocapture` found 2,196/2,196 connected wet cells at 4 m spacing and 35,168/35,168 at 1 m. Both channels reached three edges of the 256 m square, with about 1,654 m³/s at the center. The #38 seed test verified 1,047 lake inlets, 876 spills and 25,363 submerged links.
- The opt-in historical command in [Geographic regressions](#geographic-regressions) ran separately. **Only 1/14 passed at the original 5.6 locations** (`ridge`, 281 profiles, 8.804 m mean). All six continuity and all three shore fixtures failed. The original wave site is now at 8,439.5 m, the shared spill at −6,259.0 m and the burn comparison has no dry samples. The diagonal has zero measured slope and the junction stroke misses the river. Keep all original assertions. These checks do not establish equivalent behavior on the new geography. Continuity across all zoom levels, the effect of fire, junction accuracy, wave erosion and the old lake cases remain unverified there.
- The browser drag in `tests/browser.mjs` left zero Mesoscale history frames on its first run. Deep ocean skips land erosion. The test still checks the drag and now returns to the fixed `examples/check.json` location for the full terrain history assertions. The native parity recipe and the performance benchmark coordinates are unchanged.

## Workbook and export

- Rust formatting, strict Clippy and 68 regular workspace tests passed. The 14 optional tests are reported above. The release build produced single and threaded WASM, passed TypeScript and bundled with Vite. Rust warned about experimental atomics and Vite about a chunk over 500 kB.
- `tests/viewport.mjs` measured mean absolute RGB changes of 1.358 for the Origin grid, 102.392 when changing to the plate field, and 0.000010 across the Origin handoff on Surface in a fixed-clock central patch. This last number is a display continuity check. It cannot validate the geological time gap. The suite also checks the seafloor layer, arrow toggle, drag gestures on all three cut faces, center and rim constraints after unequal rotations, the shared interior solids, wind bands, cooling and phone layout.
- `tests/preview.mjs` exposed 2 px of header overflow at 681 px wide. After adjusting the seed input the header and toolbar passed at all 17 widths from 320 to 1,440 px. `tests/observatory.mjs` verified angle persistence and compared the globe and Continental views in disposable storage. Both reported 0.00% of pixels over the 24/255 difference threshold. `tests/navigation.mjs` measured 0 px drift with either reduced or normal motion. Creation, revision, browser, interaction, visual and single/threaded shore tests passed.
- Timing samples were taken with other checks running. Terrain and machine load differ, so these runs cannot isolate the cost of the new solver. The strip benchmark starts after its 26.556 s parent solve. The 256-frame 10 Gyr history occupied 155,228,657 bytes in OPFS and reported 2,949,156 resident geological bytes at the sample. This excludes the rest of JavaScript, WASM and GPU memory. Compression of more rapidly changing fields costs disk space.

| Workload | 5.2 historical | 6.1 historical | 6.2 |
|---|---:|---:|---:|
| 10 Gyr history | 10.86 s, 100 frames | 12.920–13.355 s, 256 frames | 41.958 s, 256 frames |
| 10 × 1 km strip | 1.01 s | 1.211 s | 1.236 s |
| Stage 5 fertility edit | 0.98 s | 1.178 s | 1.213 s |
| 30M DEFLATE | — | 112.453 s, 564,895,488 B | 120.740 s, 531,808,470 B |
| 30M stored ZIP | 85.2 s, 1,050,065,087 B | 96.439 s, 1,050,006,709 B | 107.068 s, 1,050,552,527 B |
| WASM linear bytes at completion | 1,025,245,184 | 1,034,747,904 | 1,062,666,240 |

Both 3 × 10 km runs at 1 m and 37.5° passed ZIP integrity, agreed on all three raster hashes, loaded 117 windows against 707 cold, and reported the same WASM heap. This tests that footprint only. JS, graphics and process memory are additional. A second 10 Gyr native audit with `drift atlas 1 10000` kept peak relative error in the excess crust volume to 4.53e−14 and reported zero discrepancy in the reservoir ledger. It ended with three active plate labels and 17.8 mm/yr mean speed. This illustrates how plate attrition can dominate a long run despite ongoing splitting. The 21 splits and 33 joins count explicit events only. Small plates can also disappear during remapping.

`tests/playback.mjs` passed forward, reverse and pause checks on Chromium via ANGLE Metal on an Apple M5 Max. The initial steps 1 and 2 sampled 56.94 and 60.01 animation callbacks/s. WebGL timer query p50/p95 draw times in ms for steps 1–6 were 2.932/6.622, 6.294/10.949, 10.026/13.831, 10.587/13.860, 11.134/14.531 and 11.706/13.890. CDP measured 57.24 fps on returning to tectonics, with p50/p95/p99 intervals of 16.667/16.668/50 ms. This includes occasional long frames and is not an input latency measurement.


## Native and WASM export checks for 6.2

`tests/engines.mjs` ran on the final solver binaries. Each browser matched native `planet-cli` byte for byte on `examples/check.json`, including all three rasters, the manifest with BLAKE3 hashes, the sparse volumes and hydrology vectors. The test asserts one or six worker threads. End-to-end times include worker startup, export and comparison. These times are for a 64 × 64 export, separate from the large Chromium benchmark above. An earlier run was stopped when the solver changed and excluded from this table.

| Browser | One thread | Six threads |
|---|---:|---:|
| Firefox 151.0 | 415.898 s | 244.041 s |
| Chromium 149.0.7827.55 | 31.529 s | 20.552 s |
| WebKit 26.5 | 29.572 s | 19.225 s |

# WorldBuilder 6.1 verification

## Globe playback and map controls

Use `npm run test:viewport` on a running Vite development server. Set `WB_URL` to select an isolated instance. The test samples WebGL pixels with the animation clock held fixed. The following Chromium measurements use the default `atlas` world at 1366 × 850.

- Comparing the 320 × 320 central patch, enabling the graticule during Origin changed the sampled RGB channels by a mean absolute 1.383 on the 0–255 scale. Switching to Plates & subduction changed them by 97.81. Crossing from cursor 0.99999 to 1.0 on Surface changed them by 0.000049. This measures the local visual seam. The two clocks still cover separate time spans.
- Comparing the first plate frame with the cursor 1,000 Myr into a 1,200 Myr history, 5,114 of 163,842 k=7 samples (3.12%) had different plate identifiers in the nearest saved frame. At 7,083 samples (4.32%) the interpolated elevation switched sides of sea level. These are endpoint cell counts without area weighting. Relabeling can include mergers or splits. Neither count measures the distance a continent moved.
- The viewport test also checked the motion and starting shoreline overlays, both directions of pointer drag on each plane, visible plume and slab geometry, wind combinations retained across map changes, ice advance and retreat, zero additional cooling at zero Ice maximum and phone bounds. `tests/preview.mjs` checked production toolbar bounds at 17 widths from 320 to 1440 px with the elevation map selected.
- `tests/interaction.mjs` caught a stale dropdown lookup when capturing reports. After switching to the checked map label, capture passed. `tests/observatory.mjs` saved and replayed Crust thickness, first plane +0.12 and section opacity 0.61. It reported 0.00% of pixels changing more than 24/255 in any channel. It also checked a legacy record without the new fields. These tests used separate storage.
- The Rust formatting and strict Clippy checks, 64 regular workspace tests, both WASM builds, TypeScript and the production build passed. The 14 opt-in geographic fixtures remained excluded by the default Cargo command. The revision, creation, browser, navigation and visual suites passed during this change. The browser check includes the native export comparison. The full cross-engine, strip and 30M-pixel benchmarks below are historical measurements and were not repeated for this viewport update.
- With Chromium on the Apple M5 Max via ANGLE Metal, `tests/playback.mjs` measured 58.63 fps in the first tectonics window and 59.98 fps in Weather. GPU timer query p50/p95 draw times in milliseconds for steps 1–6 were 2.948/7.123, 10.133/12.176, 9.126/13.740, 8.329/13.032, 9.502/13.502 and 10.891/13.850. During the return to tectonics, CDP yielded 137 compositor intervals with p50/p95/p99 of 16.667/16.667/33.334 ms. The fps values count animation callbacks. The compositor measurements are a separate signal. This run does not benchmark cutaway dragging. Continuous playback through all seven eras, pause and reverse seeks passed.

## Consolidation and replay

The 5.6 snapshot at 6105c91 contains 104 source, documentation and fixture files. All 71 paths added or changed since a94ca4f have counterparts under `worldbuilder/`. This is a file inventory. The model changes below preclude a claim of behavioral equivalence. Prior 6.0 and 5.x records below have their own inputs, ports and cache versions.

- `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace` and `npm run build` passed. 64 regular tests passed. The 14 full geography tests were also run separately on both revisions. The builds still warn about experimental WASM atomics and a large Vite chunk.
- `tests/observatory.mjs` ran against temporary SQLite and image storage. The group, collection, notes, status, reopening, attachment, comparison and persistence checks passed. Globe and Continental had matching keys and 0.00% of pixels over the 24/255 threshold. A synthetic schema 2 report with model 5.6 and no 6.1 timeline fields replayed with a changed key and preserved the stored descriptor and clean original. The first run was interrupted by Vite discovering an extracted archive. Dev watching now excludes artifacts and target. The test did not inspect any private reports.
- `tests/navigation.mjs` measured zero maximum corner displacement on return to Weather with both motion preferences. `tests/interaction.mjs`, `tests/creation.mjs`, `tests/revision.mjs`, `tests/browser.mjs`, `tests/shore.mjs` and `tests/visual.mjs` passed, including independent one- and six-thread lake and Continental arrays. The checks were run across integration builds. The final mobile version badge has a separate revision assertion.
- `tests/preview.mjs` opens the production build on 4528 with isolated storage. The first manual check caught a clipped header at 1,051 px. After correcting the breakpoints, all 17 widths from 320 to 1,440 px fit with the version and Observatory button visible. The test also opens the empty inbox.
- `tests/playback.mjs` passed all seven handoffs, reverse seeks and pause. On Chromium using ANGLE Metal on an Apple M5 Max, WebGL draw time p50/p95 in ms from steps 1 to 6 was 3.691/6.598, 6.058/11.348, 8.176/14.310, 8.428/13.868, 8.245/14.269 and 9.318/13.352. Compositor water, orbit, ecology and tectonics rates were 60.08, 60.04, 60.42 and 59.93 fps. These are separate from physical input latency.

## Native and WASM parity

`npm run test:engines` passed on `examples/check.json`. All six files, including the compact manifest, were byte-identical to the release CLI in each browser and mode. The automatic path asserted exactly six threads and used Deflate. The BLAKE3 of manifest.json was `78b0c98cf1e1466ae928c71779797098ec5729ef6030a85ff9f1cca066d7550a` across four native outputs. The parity fixture has empty hydrology geometry. Vector spacing is separately exercised by `vectors_are_independent_of_raster_spacing`.

| Playwright engine | Single-thread export | Six-thread export |
|---|---:|---:|
| Chromium 149 | 27.507 s | 19.169 s |
| WebKit 26.5 | 25.208 s | 17.118 s |
| Firefox 151 | 312.089 s | 201.997 s |

Two Firefox runs timed out at the original 240 s watchdog. Increasing only the Firefox watchdog to 600 s allowed the complete byte and thread checks to finish. A separate six-thread Firefox run matched in 203.631 s. These times include cold worker startup, solve, download and comparison. Firefox performance remains a limitation.

## Geographic regressions

The unmodified 5.6 `continuity`, `shore` and `terrain` suites passed 6/6, 3/3 and 5/5 on the snapshot. `npm run test:reference` reproduces this using Git objects. On 6.1 use the following command to see all failures, including the original assertions.

```sh
cargo test --release -p planet-export --test shore --test terrain --test continuity --no-fail-fast -- --ignored --nocapture --test-threads=2
```

**Only 2/14 passed at the old locations on 6.1** (`lake` and `ridge`). Changing the global fields and rotating the local grid invalidate assumptions about coast, river and tile locations. That does not explain away all measured differences.

- `beach`, `mouths_and_ecology` and `nested_inlet` lacked their original receiving ocean. `tributaries` found no wet samples in the first marked region. `regional_crossing` did not visit the two old tile IDs. `shared_spill` found a dry cell. `diagonal` found a dry first column.
- `lake_outlet` missed the fixed 4.643 m level at cell 108935. `wave_scarp` found a bed 148.613 m above sea level. `valley_turns` found 11 controls instead of 10 and one refined turn of 67.99°.
- `junction` found full wet overlap but up to 12.320 m of depth disagreement between the strip and bake. `burn_control` restored 7,689 of 420,424 depleted dry pixels when fire was disabled. The original thresholds remain in place. These two discrepancies need further investigation before using quick previews to measure depth or attributing bare ground to fire.

`crates/export/tests/current.rs` tests a new 256 m square at 22.1972973° N, 48.6612097° W. All 1,911 qualifying wet cells at 4 m and 30,593 at 1 m were connected to the centre, reached three sides and carried over 100 m³/s. This is one channel. Using the full 655,362-cell grid for the #38 seed and ocean control, the second test checked all constructed river arcs. It verified 1,718 inlets against receiving levels, 1,101 spill starts and 45,816 internal lake links without exposed river starts. This tests global geometry independently of the original camera location. Independent unit checks cover lake inlets, shore, sediment, tributary geometry, groundwater packing, water, active columns, local invariance and vector spacing.

## Measurements

Individual local observations, with some workloads running concurrently. Historical 5.2 numbers are from the records below.

| Workload | 5.2 | 6.1 |
|---|---:|---:|
| 10 Gyr history | 10.86 s, 100 frames | 12.920 s and 13.355 s, 256 frames |
| 10 × 1 km strip after parent | 1.01 s | 1.211 s |
| Stage 5 fertility edit | 0.98 s | 1.178 s |
| 30M stored ZIP | 85.2 s, 1,050,065,087 B | 96.439 s, 1,050,006,709 B |
| WASM linear bytes at completion | 1,025,245,184 | 1,034,747,904 |

The strip parent took 24.748 s. The first 10 Gyr run recorded 55,826,142 archive bytes and 2,949,156 resident geological bytes. This is not a whole-app 120 MB result. `tests/stress.mjs` used 21.9977109° N, 49.1371855° W, 3 × 10 km at 1 m, 37.5°. This was the initial 6.1 default and is pinned in the test after re-centering the UI. Deflate took 112.453 s for 564,895,488 B. Both ZIPs passed integrity checks and matched on the three raster hashes. Both reported 102 window loads against 597 cold and the same linear memory. This excludes JS, GPU and browser storage. Peak process memory and other 32M shapes are unverified.

`target/release/examples/inspect --fixed` at 21.6919004° N, 49.2137032° W, 512² pixels, using the roughness definition below.

| Stage | Median | p95 | p99 | Maximum | Variance m² |
|---|---:|---:|---:|---:|---:|
| 2 | 0.0012065 | 0.00535165 | 0.0110018 | 0.069264 | 73014.444208 |
| 3 | 0.00179375 | 0.0063933595 | 0.008779688 | 0.02131875 | 8939.615334 |
| 4 | 0.000971875 | 0.002834375 | 0.003778125 | 0.007496875 | 500.051667 |
| 5 | 0.0013125 | 0.00428125 | 0.0059375 | 0.04084375 | 3.403809 |

The separate moving-channel run had local median 0.0024375, maximum 0.420625 and variance 14.274710 m². Its outlier remains large. `python3 tests/experiments.py` completed all eight recipes. The river family moved together to follow the new channel. Comparing it with older recipe locations cannot isolate model changes.

| Recipe | Pixels | Mean biomass | Mean humus m | Mean height m |
|---|---:|---:|---:|---:|
| bare-river | 62500 | 0.000000 | 0.000000 | 677.569321 |
| bend | 1629342 | 0.219564 | 0.088318 | 469.724018 |
| check | 4096 | 0.647425 | 0.418281 | 897.642959 |
| diagonal | 1629342 | 0.000424 | 0.000216 | 919.356156 |
| junction | 2890000 | 0.000000 | 0.000000 | 278.819873 |
| long-history | 62500 | 0.000000 | 0.000000 | -2025.274656 |
| river | 62500 | 0.583320 | 0.344030 | 677.913341 |
| tilted-river | 62500 | 0.091607 | 0.068345 | 678.754424 |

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

## Imported historical verification from the 5.6 working tree

## Terrain 5.4

The [5.4 verification record](docs/terrain-5.4/README.md) includes the measured changes, direct test links, solver limitations, saved frames and SHA-256 fingerprints. Run `cargo test --release -p planet-export --test terrain -- --ignored --nocapture` for the five full-resolution controls. All five passed alongside 45 regular Rust tests, Clippy, the browser build, workbook and strip checks. The three-engine parity run preceded the final cube-edge rotation and junction mixing changes. Chromium export parity passed again on the final build.

## Terrain regression baseline

The [5.3 investigation record](docs/terrain-5.3/README.md) links ten Observatory reports to solver measurements, diagnostic figures and the proposed repair order. The [reproduction guide](docs/terrain-5.3/reproduce.md) includes an independent native check of river geometry, tile overlap, water depth and wildfire. These measurements capture known defects for comparison with future revisions.
