# WorldBuilder 5.6 verification

The SHA-256 of [the input and WASM manifest](SHA256SUMS) starts with `f78e44ef66cb`. This identifies the tested worktree, including the two local WASM builds. A rebuild with another compiler may change those hashes. Run commands from worldbuilder-v5. The geographic fixtures use seed `55153f910514e59c` with `planet.ocean_frac = 0.4`.

## Measurements

- [#32](http://127.0.0.1:4515/?replay=32) compares different water regimes. The northwest depression reaches 487.9 m below sea datum. The southeast lake has a 421.2 m stage and just 20 wet drainage vertices in the survey. A coarse binary mask gave it straight sides. Surface and Rivers now share indexed triangles sampled against the seeded Continental substrate before incision. Check the banks at 29.20° N, 38.23° W across all three views. The marine shader still has independent relief.
- [#33](http://127.0.0.1:4515/?replay=33) has a depression at control 108935 with bed 229.610 m and water depth 4.643 m. A single wet neighbour gives weak evidence for the extent. Retain the depression and test its persistence under finer drainage sampling.
- [#34](http://127.0.0.1:4515/?replay=34) has ten exposed controls above the discharge threshold in the test window. The two largest receiver turns measure 59.30° and 59.81°. Refined endpoint chords turn 21.24° and 38.14°. This compares the graph with its reconstructed geometry in the same solve. Some straight reaches gain curvature. Confluences and lake controls stay fixed. Plate and climate alignment remain open.
- [#36](http://127.0.0.1:4515/?replay=36) shows Regional abrasion inherited by Local. In the 5.5 transect about 300 m offshore, disabling fluvial erosion left the bed near −24.6 m. Disabling waves gave about −5.2 m at the corresponding shore-relative distance. The new wind sector samples fractional land blockage, uses a 2.4 km fetch limit and bounds cutting by depth, runup and substrate. At fixed column 406, row 205 on the 600 × 540 Regional grid, the bed is −5.697 m with waves and −5.045 m without. The old shore-relative samples and new fixed pixel are different measurement conventions.
- [#38](http://127.0.0.1:4515/?replay=38) had separate wet components despite a connected drainage graph. After the first repair, inlet 453474 was still at 289.34 m approaching a 303.65 m lake. Carrying receiving head through incision and resampling gave 303.75 m. Finer relief then buried control 453511 again. Applying the bed ceiling at each refinement restored the shallow link. All 24 controls now connect in the 625 km Continental view at 512². Three 80 km Regional windows at 640² each pass a local three-control check. The test uses eight-neighbour connectivity above 0.10 m depth within 22 km of the controls, requires discharge above 10,000 m³/s at river anchors and tolerates 0.2 m of inlet head error below the receiving level.
- [#37](http://127.0.0.1:4515/?issue=37) needs an interactive round trip. Maximum projected corner shift was below 0.001 px in both tested navigation paths with animated and reduced motion. Starting directly in Continental has no previous Weather pose to restore.

## Repeat

```sh
shasum -a 256 -c docs/terrain-5.6/SHA256SUMS
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
cargo test --release -p planet-export --test shore --test terrain --test continuity -- --ignored --nocapture
npm run build
# With the local Vite development server running on port 4515
node tests/shore.mjs
npm run test:navigation
npm run test:creation
npm run test:browser
```

All 14 full geographic tests passed. Chromium gave identical SHA-256 values in isolated single-thread and six-thread workers for lake vertices, triangle indices and Continental vertices. The tests compare model data independently of display differences. The replay comparisons in Observatory use saved views and are for visual review.

## Remaining work in priority order

1. Test the entire hydraulic profile, volume and flux across spill chains, atlas edges and nested basins. The current bounded support chooses one dominant lake level per sample. The bed ceiling reserves half the interpolated depth along same-level wet edges and relaxes toward land. This is a geometric constraint. It cannot certify volume conservation or a monotone profile everywhere. Keep #20 as a closed basin control and #31 as an open estuary.
2. Measure orientation bias separately in drainage, geology and climate, including the independent marine relief. Compare identical cameras with water hidden, then inspect elevations and flow on both sides of any surviving straight edge. Quantify lake extent sensitivity to global mesh resolution before assigning confidence to tiny depressions.
3. Add sediment budgets and time-dependent bank migration before modelling cutoffs, distributaries and delta growth. Present path relaxation cannot establish channel history.
