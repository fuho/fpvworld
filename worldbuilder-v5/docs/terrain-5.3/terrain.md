# Terrain continuity and wildfire controls

[Case index and priorities](README.md) · [Geographic strokes and model inputs](cases.json)

## #1 and #3 — steep plate contacts preserve the mesh

![Interpolated global sea contours on two Continental solves](figures/coasts.jpg)

The two circles surround different crust pairings. Close each geographic stroke. On the level-7 triangular mesh before drainage subdivision, select edges with opposite elevation signs. Interpolate the zero crossing along each edge and test inclusion in the polygon. Count each edge once. The crossing counts are local observations, not a global distribution.

| Site | Crossings at contacts / all | Median absolute elevation step at contacts | Other evidence |
|---|---:|---:|---|
| #1 | 20 / 22 | 3,566 m | Both plates 11 and 13 are oceanic. Edge 88670–88669 goes from +447 to −3,773 m as slab goes from 0 to 664 km. |
| #3 | 15 / 30 | 4,068 m | Continental 15 meets oceanic 16 and 12. Same-plate crossings have a median step of 258 m. |

To check inheritance, generate 625 km, north-up Continental squares centred at (−0.7, −136.0) and (33.9, −65.3). Use 512² samples. Interpolate global height onto that same grid before adding local relief. Among sign-changing horizontal and vertical grid edges starting inside each trace, **608/620 and 498/778** respectively had a final crossing within one grid interval (1.22 km) of the original edge midpoint. These measure persistence in the model, independent of the globe shader. The shallow neck in #3 partly separates into islands. The [globe shader](../../src/globe.ts) independently perturbs elevation before checking sea level, so a rendered coastline can also depart from the physical one.

## #10 — inland bends in the elevation gradient

![Original height field against a relief-off experiment with the global triangles marked](figures/mountains.jpg)

Use the 625 km Continental domain in #10. Plates 7 and 15 are both oceanic in the model. All 36 original vertices inside the stroke have zero current slab. All 21 crossing edges with midpoints inside have negative relative normal motion in the model convention. They are separating or dominated by shear. This belt rules out a current slab step or a crust-type switch as a necessary condition. Why this oceanic-type contact reaches several kilometres above sea level is a separate question.

The following measurement excludes all edges between different plate IDs. Project the original edges into the 512² Continental frame. Select edges with midpoint inside the closed stroke. Sample at 40%, 50% and 60% of each edge using bilinear reads of the raster. Along the unit normal compute **|z(−h) − 2z(0) + z(+h)|**. Repeat with the centre shifted ±10 grid intervals along the normal. Keep the centre and extreme endpoints inside the stroke. Average the two controls and compare like spacings. This measures a change of slope over a finite distance, in metres, without dividing by h².

| h in grid intervals | Profiles | Default edge / shifted mean | Ridge relief zero, edge / shifted mean |
|---:|---:|---:|---:|
| 3 | 221 | 48.20 / 37.98 m | 32.19 / 0.01 m |
| 6 | 210 | 104.41 / 82.77 m | 70.88 / 0.02 m |
| 8 | 208 | 138.72 / 101.46 m | 96.87 / 0.08 m |

Only `watershed.refinement` was set to zero. This leaves routing and incision active. The control exposes the imprint more clearly. Nearby profiles are spatially correlated. These measurements establish a local edge effect, not statistical independence or the origin of every ridge.

### Mechanism and test order

1. [global.rs](../../crates/solvers/src/global.rs) assigns discrete plate donors and applies contact forces over unlike neighbours. Uplift diffuses. Slab acts directly on elevation. Crust class and crust age also affect height. Log these contributions before datum correction and hold plate history fixed when testing each term.
2. Drainage adds edge midpoints at average height. [tile.rs](../../crates/solvers/src/tile.rs) interpolates with triangle weights. Heights join, but adjacent triangle planes can have different gradients. This explains the persistence of angular changes inside a plate. At a steep shore even sizeable added relief causes little horizontal movement.
3. First compare a bounded, gradient-continuous spherical reconstruction with identical vertex heights. Share derivative estimates across edges. Check for new extrema, lost saddles, displaced outlets and shifted shorelines. Preserve physically justified sharp features explicitly.
4. Separately test contact integration by physical boundary length and control area, with convergence, shear and separation acting over physical distances. Keep discrete plate IDs. Recompute [water equilibrium](../../crates/solvers/src/water.rs), drainage and downstream terrain. Check same-plate and cross-contact profiles independently. Compare the physical coast and shader coast at the same era.

## #5, #6, #11 and #12 — wildfire block size changes with spacing

![Same east bank with default fire, disabled fire and a full solve](figures/fire.jpg)

In #5 the strip solver uses level 14 with 128 cells per tile, eight epochs over 100,000 years and 671 × 896 display samples. All 55,490 sample centres in the closed polygon were dry. At default fire probability 0.04, **5,395** had biomass ≤0.01. With only `detail.wildfire_freq` changed to zero, **none** did. At (526,560) and (534,714) biomass went from zero to about 0.257. The default full run still had 1,373 near-bare samples in the polygon. The full comparison changes both spacing and epoch count.

For #11, compare the entire baked 896 × 881 grid with the same fire-off intervention. Among samples with depth <0.01 m in both runs, **21,466** had default biomass ≤0.01. All 21,466 exceeded 0.20 after disabling fire. This reproduces the effect on another seed at full resolution. The two counts use different masks. #6 and #12 give clean context for their respective sites.

[terrain.rs](../../crates/solvers/src/terrain.rs) shares a draw across 12 × 12 solver cells. The index uses apron-relative x and y and row stride. The seed includes tile and epoch. Eligible growth >0.24 at moisture <0.55 can reset to zero and contribute ash. Cover influences soil and erosion. Near #5 a block is roughly 56 × 50 m in strip mode and 14 × 13 m in full detail. The per-epoch probability for continuously eligible cells is 1 − (1 − 0.04)^(years / 4000), about 12% for the strip and 4% for the full solve. Matching integrated risk does not preserve event timing or regrowth.

**Proposed change.** Generate stable ignition IDs, locations and times in geographic coordinates and physical time. Resolve spread using fuel, moisture, terrain and wind. Exchange events across seams and aggregate the same burned fraction and recovery history into previews. Compare fixed event calendars at different solver spacings and epoch subdivisions on a fixed substrate first. Then restore ecology feedback. Validate zero-fire, submerged and sterile controls, event footprints, burned area, biomass and humus. Align overlapping and rotated extracts in geographic coordinates before comparing.
