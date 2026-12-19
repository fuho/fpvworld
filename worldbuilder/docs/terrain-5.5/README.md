# Terrain 5.5 verification

Local build on codex/worldbuilder-v5, based on a94ca4f with working edits. The first 12 hex digits of the SHA-256 digest of [SHA256SUMS](SHA256SUMS) identify this build in Observatory. The list includes both generated WASM modules, sources and geographic fixtures. A clean rebuild may change binary fingerprints with the toolchain. The descriptor schema is unchanged. The cache namespace, debug reports and export manifest now identify model 5.5.

## Reproduce

From worldbuilder-v5, run these checks with the normal Rust and npm dependencies installed. The ignored tests include full-resolution solves and take several minutes. Only the replay commands need the original Observatory database and dev server on port 4515.

```sh
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
cargo test --release -p planet-export --test terrain -- --ignored --nocapture
cargo test --release -p planet-export --test continuity -- --ignored --nocapture
npm run build
npm run test:browser
npm run test:strip
npm run test:engines
npm run issues -- check 27
npm run issues -- check 28
npm run issues -- check 29
npm run issues -- check 30
```

[Observations](observations.json) contains the captured domains in each world's extract and the geographic pen strokes used for numerical tests. The selected Local rectangle can differ from the actual Continental camera. All cases below use seed e69d383fbcbdf151 except #31, which uses 3366d851d8d295f0. Compare with the [5.4 controls](../terrain-5.4/README.md). Expect changed stage keys.

## [Tributaries and crossings](http://127.0.0.1:4515/?issue=27)

A moving average of two accumulated discharges can decline downstream even when both inputs grow. Continental and Regional now select one spill solution for each crossing. The solver assembles the receiver graph in dependency order, admits upstream contributions and apportions bounded crossing capacity among incoming branches. Inherited trunk samples do not donate the same catchment again. The Continental channel threshold remains 55 m³/s.

| Case | 5.4 | 5.5 |
| --- | --- | --- |
| #17, face 2, (7719,4315) to (7718,4316) | 55.611 to 52.948 m³/s, then 24 dry cells | 122.79 at both, 20 consecutive wet channel samples checked |
| #31, face 0, (2147,4643) to (2146,4642) | 56.46 to 53.33 m³/s | 150.59 at both, same 20-sample check |
| #18, face 2, Regional row 34303 | Opposite owners disagreed about the stream | Both peak at column 60413, 20.719793 and 20.718988 m³/s |

Reversing the #18 requests in fresh caches repeated each owner's values. Residual differences across the two solutions are below 0.001 m³/s and 0.00002 m in depth. The older #13 crossing remains identical under both request orders and the tested apron changes. The bounded solve can truncate long catchments and terminates receiver cycles at the lowest bed in the cycle. Planet-wide area conservation, closure across all cube corners and identical apron histories remain open tests. The new magnitudes are model outputs without independent hydrometric calibration.

## [River mouths](http://127.0.0.1:4515/?issue=28)

Refinement keeps directed geometry, subcell positions and submerged endpoints independently of rendered width. An intermediate tile uses the otherwise unused water-table slot for submerged guide discharge. The public sampled field is cleared before Local, where the normal groundwater meaning applies. The tide transition uses the channel section and receiving level. Separate datum water from excess water before interpolation. Route again after coastal work. Limit shoals to part of the material actually removed by present-phase incision and exclude the active mouth. The plume is an approximation with offshore export.

The connectivity check starts in the lowest submerged cell of each frame and follows eight neighbours deeper than 0.10 m. It counts wet samples inside the original mark and separately requires substantial flow. This measures a connected wet path. It cannot certify hydraulic head or flux conservation. Smaller features than the display spacing can be missed.

| Report | Previous separation | Connected wet samples in 5.5 |
| --- | --- | --- |
| #15, also the #14 and #16 footprint | about 13.5 m | 90,264 of 90,264 baked. Zero above-datum samples with depth over 0.055 m inside #16 |
| #19 | about 1.86 km | 280 of 280 Regional |
| #23 | about 240 m | 11,154 of 11,154 preview and 11,221 of 11,221 baked |
| #24 | about 2.85 km | 26,327 of 26,327 preview and 26,365 of 26,365 baked |

[Second seed #31](http://127.0.0.1:4515/?replay=31) already had a connected main stem in the Continental raster. In 5.5 all 5,630 wet samples in the stroke are connected. The nested test follows this mouth through 80, 16 and 4 km frames. Of wet samples carrying over 8,000 m³/s, all 397 Regional, 5,349 Mesoscale, 21,282 Local preview and 21,280 Local baked samples connect. The longest high-flow line in the baked GeoJSON has 1,600 vertices. Some interpolated bank samples carry high flow accumulation at depths of 0.10 m or less, including 18 Mesoscale samples and one baked sample. These do not count as wet. Check the banks at 4.80407° N, 21.44143° W and the changed shoreline in #24.

## [Globe and standing water](http://127.0.0.1:4515/?issue=29)

Evaporation consumes part of inflow before spill. A closed depression fills in bed-height order to a common stage. Its internal accounting links stay out of river geometry. The globe and finer solves require majority wet support for lake transfer. The globe interpolates supported level and the finer solve takes the dominant contributor. Check the newest frames on #20–22. The first intermediate replay overextended lakes over triangles with a single wet vertex.

From vertex 46586 the first three old surfaces rose from 379.63 to 381.25 m. All 19 tested links now share a level near 375.143 m. Exposed bends use relief, slope, bend cost and basin membership. The coarse mesh still constrains junctions. Dynamic cutoff channels, abandoned arms and evolving delta distributaries need a sediment and bank history model. Review the lake separately from those open geometry questions.

## [Ecology](http://127.0.0.1:4515/?issue=30)

Integrate recharge, drainage and fertility over elapsed time. Substep lateral exchange by spacing and recover biomass between dated ignitions and through the end of the epoch. Compare the same 429 × 896 footprint at 8 preview and 25 baked epochs, with the original 16.7° rotation.

| Mark | Samples | Biomass mean absolute difference, 5.4 to 5.5 | Moisture mean absolute difference, 5.5 |
| --- | --- | --- | --- |
| #25 | 30,244 | 0.10471 to 0.00955 | 0.00080 |
| #26 | 10,362 | 0.06583 to 0.00858 | 0.00156 |

The older #11 fire test now pairs dry samples below 0.2 biomass with their no-fire controls. An end-of-epoch near-zero requirement assumed no recovery after the last ignition. All 6,252 depleted samples exceeded 0.2 and gained over 0.1 with fire disabled. The new checks also exercise recovery under time subdivision. The broad rock-dependent contrast persists. Small scars can change outline or cross a threshold between resolutions. Inspect biomass and moisture separately before calibrating patch frequency. Observatory remains the place for visual verification.
