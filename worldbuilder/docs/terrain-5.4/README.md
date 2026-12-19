# Terrain 5.4 · Verification record

18 December 2026 · [5.3 measurements and original captures](../terrain-5.3/README.md) · [Full-resolution tests](../../crates/export/tests/terrain.rs) · [Native results](observed.txt) · [File fingerprints](SHA256SUMS)

The run used the codex/worldbuilder-v5 worktree at a94ca4f91f89e17016fff2184682d352eec9b4bd with local edits. The model revision, cache namespace, export manifest and wand metadata now identify 5.4. A world descriptor still loads, but the same seed can produce new drainage and terrain. The file hashes identify the tested sources and binaries. Keep the local changes or commit them to preserve this exact build. The original report data and [5.3 manifest](../terrain-5.3/cases.json) remain unchanged.

## What to test

Open a link in a fresh tab or reload an existing workbook to get the new worker. Each named example starts a full Local bake. The replay URLs restore the original cameras. Choose **Explore** to leave the comparison. Fuho decides which reports to resolve.

| Place | Original | Focus for review |
|---|---|---|
| [Diagonal](http://127.0.0.1:4515/?example=diagonal) · [frame](diagonal.jpg) | [#13](http://127.0.0.1:4515/?replay=13) | The old window is dry. The same seed has a channel 1.05 km southeast at −0.2659316, −106.9924814. Follow the channel across the view and look for alternating right angles or gaps. |
| [Sloping bend](http://127.0.0.1:4515/?example=bend) · [frame](bend.jpg) | [#11](http://127.0.0.1:4515/?replay=11), [#12](http://127.0.0.1:4515/?replay=12) | Same frame. Check the bend, then use the biomass layer and compare Wildfire at its default and zero. Look for repeated straight borders or a square lattice. |
| [Junction](http://127.0.0.1:4515/?example=junction) · [frame](junction.jpg) | [#5](http://127.0.0.1:4515/?replay=5), [#6](http://127.0.0.1:4515/?replay=6), [#7](http://127.0.0.1:4515/?replay=7) | Recentered to 14.6877, −59.0161 and narrowed to 1.7 km for inspection. The side branch still joins at a steep angle. Check widening, bank corners, depth in cutaway and dry-bank burn patches. |
| [Continental river](http://127.0.0.1:4515/?replay=4) | #4 | Inspect the two previously ruler-straight runs, the interior basin and the coastal outlet. |
| [Inland ridge](http://127.0.0.1:4515/?replay=10) | #10 | Look across the crest for straight facets and polygonal peaks. Reduce watershed refinement to zero as an additional control. |
| [Equatorial coast](http://127.0.0.1:4515/?replay=1) and [narrow coast](http://127.0.0.1:4515/?replay=3) | #1 and #3 | Check plate steps, island connectivity and agreement with Continental. The older #1 image includes ink. |

The default atlas example had moved off its river. The opening position and the four matching atlas recipes moved about 870 m to 21.9977109, −49.1371855. No test coordinates are used in the solvers.

## Measurements and mechanisms

### [#8 · River paths, water and banks](http://127.0.0.1:4515/?issue=8)

* **Depth.** [Local runoff](../../crates/solvers/src/terrain.rs) now exchanges water across four faces with a second buffer. Each face can debit at most 20% of donor depth or the positive head difference, whichever is smaller. Gravity-wave speed and cell size set mobility. The history selects the number of representative one-second pulses, one per 4,000 years rounded up, capped at 64. Ecological epochs schedule those pulses. Rain, springs, relaxation and restored river stage remain open exchanges. The level-lake and four-inlet tests check the isolated transport operator. They do not establish a closed budget for the whole ecology model.
* **#7 comparison.** Project the 93 geographic stroke points onto the original 671 × 896 frame. Compare all samples deeper than 0.1 m in the full 25-epoch reference. There were 14,159. The old maximum discrepancy at pixel (282,235) is now on dry land. The full versus preview median and maximum changed from 0.28 and 10.59 m to 0.034 and 0.213 m across the wet population. The wet mask intersection over union was 99.605%. The maximum full 8 versus 25 epoch difference was 0.034 m. Do not interpret the dry old pixel alone as evidence.
* **#13 seam.** Continental uses the parent flow for trunk inflow and overlapping spill solves centered on edges and corners with a quarter-tile support radius and one slope guard cell. Both tiles use the same crossing solve and transition to the interior away from the edge. At face 3, level 4, cell (2560,4068), both owners now give Q 109.07342 m³/s and depth 2.21674 m. Previously Q was 91.17 versus 52.75, straddling the 55 threshold. Eight reads agreed across reversed orders, cold caches and default, 64 and 112 apron settings. This bounded method can still truncate catchments larger than its support. Direction and offset round trips across all cube edges have a unit test. Basin-wide balance and exact three-face wet continuity remain open checks.
* **Geometry.** [Tile transfer](../../crates/solvers/src/tile.rs) carries receiver direction or a projected point at 1/128-cell precision through the four auxiliary bytes before Local writes habitat weights. The 30-byte stride stays fixed. Refinement follows segments and rotates their metadata at face transitions. Resolved banks no longer supply additional centrelines. Synthetic tests distinguish a staircase from an elbow and two independent streams. All 896 columns in the recentered #13 frame had water. The change in mean wet row divided by 80 columns ranged from 0.481 to 1.163 in magnitude with consistent direction.
* **Valleys and junctions.** [Global drainage](../../crates/solvers/src/global.rs) searches across intermediate reaches for lower procedural relief while retaining the spill graph, protecting confluences and limiting displacement on steep slopes. Both globe and Continental use the resulting path. Mesoscale transfers available loose sediment from cut bank to point bar at bends. A separate three-arm test estimates mixing from angular separation and relative discharge. The empirical maximum width increase is 28% and profile depth increase is 12%. Axial velocity decreases to maintain section discharge. This is an approximation. Lake outlet routing, repeated bank migration and a full sediment budget at junctions need further validation.

### [#2 · Mountains and coasts](http://127.0.0.1:4515/?issue=2)

Contact loads exchange equal area-weighted volume before sea-level correction. Two passes use a 38 km coupling scale. Continental reconstructs the sampled heights from compact weighted tangent planes fitted to the refined global mesh. Slopes are limited at extrema. The [#10 measurement protocol](../terrain-5.3/terrain.md) excludes plate boundaries. At three grid intervals, mean absolute second difference over 221 profiles fell from 32.19 m to 1.288 m with additional relief disabled. In an intermediate normal-relief run it fell from 48.20 to 32.77 m. The matched shifted controls were 37.98 and 37.21 m. A smaller edge signal does not prove that every landform or plate height is realistic.

Inside the original #1 stroke, the median contact jump fell from 3,566 to about 1,632 m across 17 current contact crossings. The #3 stroke now has four global zero crossings, all away from a contact. Its original contact statistic has no direct counterpart. In particular, verify the changed shoreline shape and islands visually. The globe still has its own display detail.

### [#9 · Fire and biomass](http://127.0.0.1:4515/?issue=9)

Wildfire now samples wind-shaped ignition footprints and a continuous fuel field in planet-fixed metres. Up to three overlapping sources have independent deterministic clocks in 4,000-year intervals. Growth and moisture determine susceptibility. Fire kills a fraction of biomass and returns ash. Subdividing time preserves the sampled candidate events. Recovery and fuel availability can still vary with time step. At #11, all 4,789 dry samples with biomass at most 0.01 in the fire-on run exceeded 0.2 with fire disabled. Compare both seeds visually to check patch geometry. Event extent, frequency and strength are model choices awaiting calibration.

## Repeat after a change

Run from worldbuilder-v5. The five geography tests are opt-in because they bake full worlds. Use a fresh server or reload the active server after rebuilding. The tests verify geographic probes separately from changes in camera pixels.

```sh
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
cargo test --release -p planet-export --test terrain -- --ignored --nocapture
npm run build
npm run dev
```

In a second terminal run the following checks.

```sh
npm run test:browser
npm run test:strip
npm run test:engines
npm run issues -- check 2
npm run issues -- check 8
npm run issues -- check 9
shasum -a 256 -c docs/terrain-5.4/SHA256SUMS
```

Record future measurements alongside this revision. If the river moves, retain the original-camera results and add a geographically matched control. Report the wet sample count, spacing, seed and epoch count. Revisit the physical controls before accepting a changed reference.
