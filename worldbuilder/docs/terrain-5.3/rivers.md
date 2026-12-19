# Where river geometry and water state diverge

[Case index and priorities](README.md) · [Observed numeric output](observed.txt) · [Upstream paths](flow-paths.csv) · [Guide coordinates](guide-cells.csv)

## #13 separates coarse routing from refinement artifacts

![Regional guide dots and Mesoscale guide dots over the final Local water mask](figures/stairs.jpg)

The full-detail solver reproduced the marked right angles. At display sample (495,646) it gives 814.4 m bed elevation, 1.967 m water and 94.33 m³/s. #13 was unbaked but the 1,287 × 1,266 m area is below the 2,000,000 m² strip threshold in [worker.ts](../../src/worker.ts). #11 and #12 were baked at the same dimensions. All three had 25 epochs and a final display of 896 × 881. Both annotated reports match all seven saved elevations to 0.1 m.

Follow the channel from the coarsest affected grid. Coordinates below are face-wide cell indices on cube face 3. Increasing y points along the face's north axis. The path is listed upstream.

1. **Continental, solver stage 2.** Cells (2548,4070) and (2549,4071) are diagonal neighbours. Each has zero inherited global guide. Their discharge is 94.3357 and 94.3215 m³/s. Both began below a spill surface of 821.119 m by 9.005 and 9.866 m respectively. The solver fills these differences with sediment and cuts a channel. An outlet across this flat constrains connectivity but gives little information about the path within a cell.
2. **Regional, stage 3, before erosion.** The nonzero guide in a 4 × 5 window is a one-cell staircase. From (20388,32566) the offsets are N, E, N, E, N, E, N. The run has six successive direction changes, with steps of about 146 m north and 153 m east. Discharge changes by just 0.008 m³/s across the eight cells. The dots come from the solver observer at step zero.
3. **Mesoscale, stage 4, before transport.** The input guide already follows those rectangular legs. The right panel shows how the later Local water mask follows it. The rendering and subsequent erosion cannot be the origin of the original staircase.
4. **Local, stage 5.** At these settings the empirical width is about 49 m. The threshold for preserving a resolved Mesoscale section is about 132 m³/s, from (3 × 19.1413 / 5)². Both #13 and #11 are below it. They undergo another reconstruction. The much larger #7 follows the other branch.

### Why the transfer loses direction

In [tile.rs](../../crates/solvers/src/tile.rs), `Cache::solve` samples a warped distance to a parent network. The next stage receives a raster of discharge. `centerlines` thins that mask. `channel_at` connects adjacent surviving cells and skips a diagonal when either axis-aligned intermediate cell is occupied. This protects a genuine elbow from a shortcut. A digitized diagonal can produce the same local pattern. An alternating single-cell path survives thinning because its two orthogonal neighbours form separate runs around its centre. The recovered segments now explicitly encode the steps. This explains why the defect changes scale and why deleting the diagonal guard would risk the existing `no_shortcut_across_channel_bend` test.

**Proposed change.** Preserve the upstream and downstream reach IDs, junctions, lake outlets, world-space geometry, water levels and discharge. Separate the connectivity graph from its rasterized width. Route in a bounded valley corridor using local topography, spill constraints and stable boundary intersections. Subdivide a directed segment at the finer resolution with shared endpoints and tangents. Rasterize the bed and wet cross-section after that step. In a synthetic uniform diagonal, require that axis-aligned runs do not grow to a parent-cell length on refinement. Test a genuine elbow, parallel streams, a tributary and a lake outlet in the same suite.

## #11 is a useful sloping comparison

![Guide samples on the second river, showing a smoother descent with residual elbows](figures/steep.jpg)

The seven saved picks in #11 are all dry. The measured slope comes from the full solve. At columns 100 through 860 in steps of 40, select samples with depth >0.1 m and discharge >20 m³/s. Connect the median selected rows using the physical pixel spacing. Compare the median bed-plus-depth at the first and last columns. The water surface falls from 293.809 to 283.570 m over approximately 1,269.41 m, or **0.807%**. This is an estimate along the sampled path. Local rises and channel orientation make it unsuitable as a precise energy slope.

The dominant Continental donor path has no inherited global trunk. Tracing upstream from (2638,3339) yields 129 cells before the Q ≤4 m³/s routing regime. Maximum fill to spill is 46.637 m. Maximum final water depth there is 2.150 m, consistent with channel depth. No deep standing lake was found on this traced branch. The trace does not cover every tributary, earlier era or finer pool. Its present descent and Q around 100 m³/s make it a useful comparison against #13 at similar width. #12 is an unobscured reference.

### Trace method

[flow-paths.csv](flow-paths.csv) uses the pre-routing height snapshot, the exact eight-neighbour ordering and edge or sea outlets from [terrain.rs](../../crates/solvers/src/terrain.rs) and [flood.rs](../../crates/solvers/src/flood.rs). Recompute `priority`, then follow the highest final-Q direct donor until no donor remains, flow falls to 4 m³/s or less, or an inherited guide is encountered. Compare pre-incision spill deficit with final depth. The path only describes that tile's solve. Rows in the apron are overlap estimates. They are particularly unreliable as a continuation across the #13 seam.

[guide-cells.csv](guide-cells.csv) records positive guides sampled at step zero for Regional and Mesoscale near each extract centre, in a ±650 by ±640 m window. The temporary collector retained cells where max(flow, guide) ≥1 m³/s. For the diagrams, project physical points onto the extract's east/north tangent frame and mark the Local mask where depth >0.1 m and flow >20 m³/s. The green line is the unwarped chord between the two Continental cells. It is a reference for direction, not a prescription for the final centreline.

## A separate upstream seam near #13

The test is about 14 km from the Local view. The mismatch is real, but it has not been established as the cause of the marked turns. The same point (2560,4068) lies in tile (4,7)'s apron and tile (5,7)'s interior, level 4, face 3. Both use 512 cells per side. Q values are m³/s.

| Apron | Left estimate | Right owner | Left / right water depth in m |
|---|---:|---:|---:|
| 32, default | 91.1725 | 52.7547 | 2.082 / 0 |
| 32, reverse request order | 91.1725 | 52.7547 | 2.082 / 0 |
| 64, explicit | 92.4616 | 87.3593 | 2.092 / 2.051 |
| 112, explicit | 92.4616 | 92.4591 | 2.092 / 2.092 |

Across the two owned neighbours, (2559,4069) has Q 91.4932 with depth 2.084 m and (2560,4068) has Q 52.7547 with depth zero. The disagreement straddles the 55 m³/s Continental incision and Regional inheritance cutoff. The diagnostic uses fresh caches. An absent apron override gives stage-specific widths in `Cache::solve`, even though the parameter definition lists 64. Explicit 64 therefore changes this experiment.

**Likely mechanism.** Each tile treats its own outer border as an outlet. Tributary catchments and the spill order can extend beyond the overlap. Sorting parent requests cannot transfer missing water. Enlarging the apron reduces this example's error and supplies no general bound on drainage extent.

**Proposed change.** Build the shared spill and catchment graph before tile-local incision. Solve cross-border inflows, storage and evaporation once per connected basin with deterministic tie breaks and a single owner for each crossing. Pass those conditions to both tiles. Test overlap equality, outlet reachability, summed inflow versus outflow plus losses, and a crossing that lies just below the incision threshold. Account for lateral inputs once per reach. Never sum one reach's Q across wetted samples.

## #4 and #7 share a larger river system

![Global drainage connections over Continental terrain with the Local site marked](figures/routing.jpg)

On atlas, receiver nodes 104186 to 103026 span 226.3 km in eight edges with maximum perpendicular offset 2.23 km from their chord. Nodes 411252 to 26144 span 143.4 km with maximum offset 0.25 km. Measurements use the #4 tangent plane. The southern path crosses a filled surface around 344.81 m. The western path descends without stored lake water. Both show persistent headings.

[global.rs](../../crates/solvers/src/global.rs) refines heights by averaging edge endpoints. The priority flood records one receiver per node and uses a FIFO queue through depressions. Major edges at ≥250 m³/s get six Hermite segments. Collinear nodes stay collinear. `trunk_flow` in tile.rs samples those edges onto the Continental lattice. #11 and #13 instead acquire the measured reach from Continental routing. Both pathways later depend on the same raster transfer.

At 415948 and 416098, lake depths are 7.48 and 18.17 m. Both drain to 26144. Continental initialization drops the first 125 m of lake depth and then reroutes locally. Investigate where a lake should remain standing water before drawing a river through the basin. Evaluate an outlet-aware flat gradient, for example [Barnes, Lehman and Mulla](https://arxiv.org/abs/1511.04433), separately from depression storage.

![Same geographic junction sampled at three stages](figures/river.jpg)

The #7 site is about 4 km from global node 26144. The comparison recentres Regional, Mesoscale and Local on #7 instead of following the original camera path. Incoming global values are 4,413.62 and 1,624.29 m³/s. The east-side Local sample reads 3,069.90 m³/s. Interpolated raster values cannot establish a source or sink. Check flux balance on the graph.

`channels` in terrain.rs selects the largest overlapping radial incision. A symmetric cross-section and the final cut after Mesoscale transport can preserve square junctions. After routing is reliable, test lateral migration driven by curvature, bank resistance and sediment availability. Couple outer-bank erosion to inner-bank deposition and downstream sediment transport. Resolve junction scour separately. [USGS describes the bend processes](https://www.usgs.gov/educational-resources/find-feature-meander). Preserve straight reaches in constrained valleys.

## #7 hydraulic stability

![Depth divergence on the same junction](figures/depth.jpg)

Inside the #7 polygon, depth >0.1 m gives 99.57% intersection over union between strip and full masks. Over full-wet samples the median absolute depth difference is 0.28 m and the maximum is 10.59 m. The most discrepant sample is (282,235) on the 671 × 896 grid, near 14.693739° N, 59.026939° W.

| Cells per tile | Epochs | Bed m | Depth m |
|---:|---:|---:|---:|
| 128 | 8 | 308.698 | 8.266 |
| 128 | 25 | 308.698 | 8.141 |
| 512 | 8 | 308.759 | 8.129 |
| 512 | 25 | 308.760 | 18.852 |

The nearest full solver cell began at 8.084 m depth, fell to 5.296 at epoch 8 and reached 18.953 at epoch 25. Its four neighbours then ranged from 4.873 to 11.167 m before final restoration. This isolates an in-solver excursion. The 8-epoch run in the table covers the entire history and differs from epoch 8 of a 25-epoch run.

In `detail`, multiple donors may select the same lowest neighbour. The transfer fraction depends on head and inverse spacing, with a per-donor cap. The ecology clock changes the number of transfers. Restoration in tile.rs raises depth to at least the inherited level minus bed but keeps higher spikes. The spike precedes restoration. The net volume added during restoration still needs measurement. Audit the local conversion of moved depth × cell area to discharge for its time basis.

**Proposed change.** Use shared conservative face fluxes, limit against receiving head and donor volume, and substep hydraulics independently of ecology. Treat inherited stage as an explicit accounted boundary condition. Audit storage change against rain, spring exchange, boundary inflow and outflow, and any imposed restoration. First validate a lake at rest over uneven bed, a closed basin, a sloping reach and a confluence. Then compare gradients and depth quantiles as spacing and timestep shrink. Track peak errors as well as typical values.
