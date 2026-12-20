# Why these planets look wrong

These are the 7.2 baseline measurements. See [the changes and paired replay in 7.3](../revision-73/README.md) for the current model.

**Three problems show up at different scales.** The generator joins most of the thick crust into a single block. It deepens an already deep ocean floor. On glaciated mountains it can turn regional ice deposits into thousands of little hills. A single noise or sea-level control cannot address all three.

[Planet measurements](global.csv) · [Connectivity over time](bridges.csv) · [Origin controls](origin.csv) · [Terrain experiments](display.csv) · [Reproduction](REPRODUCE.md)

## Reading the panel

Open **Statistics** in the map toolbar after a full solve. Global measurements describe the final drainage mesh, even while the timeline is showing an earlier era. **Rankings → Set focus** changes the extract centre and opens Weather & rivers. Open Mesoscale or Local extract there, then reopen Statistics for the underlying height measurements. **Save JSON** includes the recipe, measurement values and current terrain domain when available.

The panel uses spherical adjacency and area weights. It counts above-sea-level land, including lake footprints. A connected mass covering at least 1% of the planet is a continent here. Smaller masses are islands, down to a single cell. The equivalent Earth has four connected masses at this threshold. This definition avoids guessing names or counting a political boundary as a coast.

A descending sweep joins peaks at saddles. A separate inverted sweep joins ocean lows at sills. Rankings require at least 100 m of prominence or rise to a sill. For an isolated mass or basin the reference is sea level. Tied heights use stable vertex IDs. A **trench candidate** is a qualifying low at or next to a slab marker of at least 1 km. Remnant slabs can qualify. Atlas has only three such candidates. The separate ocean ranking shows the deepest lows regardless of cause. The rankings stop at ten and never pad short lists. The global grid cannot locate every summit or narrow trench. Local refinement changes heights.

## Continental shape and ocean depth

The [same 32 seeds](../plates/seeds.txt) each ran to 1 Gyr with the current solver, including climate and drainage. Atlas is a separate 4.54 Gyr control. I sampled [GMT Earth Relief](https://www.generic-mapping-tools.org/remote-datasets/earth-relief.html) on the same 655,362-vertex sphere and used the same metrics. The input is filtered SRTM15+ relief on a 10 arc-minute grid. Nominal mesh spacing is about 28 km. Filtering, sub-grid islands, lakes, ice surface treatment and the age difference limit direct comparisons. The Earth column provides a reference for an Earth-like appearance. It does not prescribe a physically correct target for a young planet.

| Metric | Atlas | 32-world median | Earth grid |
| --- | ---: | ---: | ---: |
| Land / planet | 29.78% | 25.40% | 29.14% |
| Continents by area threshold | 1 | 2 | 4 |
| Islands | 12 | 35 | 207 |
| Largest mass / land | 99.57% | 88.75% | 53.60% |
| Land within about 200 km of a coast | 15.58% | 30.76% | 30.96% |
| Median land elevation | 964 m | 964 m | 423 m |
| Land under 500 m | 22.51% | 22.70% | 55.75% |
| Peaks with ≥100 m prominence | 680 | 352.5 | 2,238 |
| Coast with >1.5 km change across an edge | 12.30% | 20.98% | 1.69% |
| Sea area ≤200 m deep | 0.70% | 1.79% | 6.72% |
| Sea area ≥6 km deep | 67.57% | 48.80% | 0.76% |
| Mean depth | 5,983 m | 5,349 m | 3,699 m |

**Connectivity grows during motion.** On the coarser archived Plates grid (k=7, about 56 km), the median share of land in the largest mass progresses from 43.7% at 100 Myr to 62.0%, 79.4%, 89.5% and 88.5% at 300, 550, 800 and 1,000 Myr. The median continent count falls from five to two. At 1 Gyr, raising the cutoff to +200 m still leaves 77.4% of surviving land in the largest mass. Stripping two coastal rings leaves 77.2%, against 34.6% for Earth under the same test. A few fragile isthmuses explain some individual cases.

**Look below the waterline.** At k=8 the median largest connected block holds 97.8% of crust thicker than 19 km, including submerged crust. In 26 worlds it holds over 90%. The median largest plate holds only 25.1% of planet area. Plate count alone misses this problem. Seed `2afea22c18727221` has just 45.1% of land in its largest mass, yet 99.6% of thick crust is connected. Use `05f835d98a0fa572` as a counterexample with 28.7% and 63.0%.

[Initial fields](../../crates/solvers/src/global.rs) favour large patches through low-frequency noise and a shared continental bias for entire plates. [Transport](../../crates/solvers/src/global/transport.rs) exchanges excess roots above 29 km, then returns deep material preferentially to existing roots and arcs below 28 km. Those are hypotheses for why bridges survive. Track thick-crust connectivity immediately before and after each of remapping, extension and redistribution to distinguish them. Simply increasing the number of plate labels would leave all three mechanisms intact.

**The ocean multiplier has a measurable effect.** The unmodified thermal depth for an old column with 7 km crust approaches 2,500 + 350√70 + 850 ≈ 6,278 m. At unit gravity, before sea datum and other loads, a second empirical ×1.28 on negative relief takes this to about 8,036 m. The model also compresses positive heights separately. Mean simulated basin age, already capped at 200 Myr per column, has a median of 152 Myr. Compare future depth by age against an oceanic cooling model such as [Stein and Stein](https://www.nature.com/articles/359123a0). Keep active ridges, passive margins and trenches separate.

I replayed all 32 seeds with [only the negative multiplier set to 1](nostretch.patch). Every world got shallower, with fewer extreme coast jumps. The median deep fraction fell from **48.80% to 4.50%**, mean depth from 5,349 to 4,177 m, and abrupt coast from 20.98% to 16.60%. Shallow seas increased from 1.79% to 2.17%. The largest land share barely moved, from 88.75% to 88.06%. This measures the coupled effect. The initial water volume is recomputed from the same ocean fraction and the altered bathymetry. A constant-volume control should precede a permanent change.

**Shelf transitions remain abrupt.** In the coarser snapshots, a median 80% of coast edges with a height jump over 1.5 km also cross a crust thickness jump of at least 10 km. The actual support pass visits plate contacts and slabs. Crust thinning inside one plate can miss it. Compare margins inside plates to those at boundaries before changing flexural support.

**Lakes are another outlier.** In 26 of 32 worlds lakes cover over 10% of land. Median coverage is 15.75%. The median largest lake is 3.78 million km². Atlas has 26.0% coverage and a largest lake of 8.18 million km² at 51.70° N, 103.45° E. Grouping all adjacent flooded cells regardless of water level would have overstated that lake by about 541,000 km². The panel joins cells within 2 mm of stage per edge. Below-datum seas are a separate category.

[Drainage](../../crates/solvers/src/global.rs) fills open depressions to their spill levels. A simplified annual runoff and evaporation test limits closed ones. The [global inventory](../../crates/solvers/src/water.rs) accounts for ocean, snow and ice before these inland depths are calculated. Above-datum lake storage is absent from that ledger. The next test should debit lake volume, then measure how much stored water can actually reach the sea under the simulated climate. The volume discrepancy alone does not establish why so many basins form.

## Why Origin feels disconnected

**It influences later geography.** The ten Origin inputs are grouped under Minor parameters and now accessible via **Jump to → Origin**. [Formation](../../crates/core/src/lib.rs) derives core iron fraction, starting ocean fraction, obliquity, day length, mantle heat and plate count. Explicit pins override those derived values. [Accretion](../../crates/solvers/src/preplanet.rs) generates impacts, relief and weak zones. Mantle heat advances in steps up to 5 Myr with impact heat at the seeded events. Mobile plate transport starts after formation.

On seeds 1, 14 and 29 I individually suppressed inherited relief, weakness and impact heat, then suppressed all three together. With all three off, the fraction of the sphere switching between land and water was 0.23–0.45% at 100 Myr but 26.37–36.39% by 1 Gyr. These are diverging trajectories. They cannot assign a percentage of final topography to impacts. The initial ocean volume also varied slightly.

**The clock really is inconsistent for young planets.** Atlas at 0, 20 and 100 Myr reports 28 strikes, zero transport steps and 79.06 Myr of mean basin age in every case. The twelve cooling samples are normalized into whatever formation duration is available. The final relief array always seeds crust, and the initial plate age is independently sampled from 10–175 Myr. At default impact strength the strike count is one giant impact plus nine batches of `floor(3 × bombardment)`. Small slider changes can leave the entire bombardment schedule unchanged.

**Recommendation.** Keep formation as a physical stage. Give events physical dates on a 100 Myr schedule, replay only the elapsed prefix and track the age of solidified material. Expose which inputs are pinned and what formation passes to Plates. A star–orbit overview would work as an optional starting camera, using the existing stellar and orbital data. In one local Chromium run the controls appeared at 0.19 s and the first live globe at 0.58 s. That first streamed frame already represented age 100 Myr. A forced intro would hide useful feedback on fast runs. Prefer a cancellable zoom on slow starts or when entering Origin explicitly, and hand over as soon as the first surface arrives. No extra planets are simulated.

## Terrain

![Centre-line relief with and without regional glacial excavation and deposition](profile.svg)

The surface can be smooth at planetary scale and still acquire metre-scale bumps in later stages. The panel distinguishes the terrain solver's nominal spacing from the displayed sample spacing. It measures the steepest four-neighbour edge as percent grade and the absolute difference from the four-neighbour mean as a height residual. It also counts strict eight-neighbour highs. These are local maxima at the sampled scale, with no prominence requirement. Small changes in a flat patch can increase that count even as roughness falls.

The [small-window tests](rough.csv) use 192² samples at four Atlas sites and five process variants. At three dry sites, Local's 95th-percentile residual was only 1.1–4.2 mm. Mesoscale's was 4.1–10.4 cm and fell to 1.8–4.1 cm with fine noise off. Near the default river bank the local 95th-percentile grade was 94.7% and still 93.7% with fine noise off. The bank window was only 26% dry. The larger 1 km extract around the same point was 79% dry and had a 45.7% grade at that percentile. Always match footprint and sample spacing.

The [display-sized tests](display.csv) then used 10 km at 768² for Mesoscale and 1 km at 896² for Local. Reproduce the worst case by choosing **Atlas → Statistics → Rankings → Highest peaks → #1 → Set focus → Mesoscale**. The centre is 24.1301074° N, 44.9490556° E. Its 5,733 m global high point is a coarse locator. The refined centre transect rises above 6,100 m. Browser and native results agree at 2,570 strict highs, 44.1 per 10,000 dry samples, with 19.84% of samples steeper than 50% grade.

| Atlas #1, Mesoscale | 95th percentile grade | 95th percentile residual | Highs / 10k |
| --- | ---: | ---: | ---: |
| Normal | 65.96% | 1.342 m | 44.10 |
| Disable fine noise and spurs | 65.96% | 1.339 m | 45.24 |
| Skip Mesoscale solver pass | 69.32% | 1.368 m | 44.04 |
| Skip separate channel cuts | 66.18% | 1.334 m | 45.34 |
| Limit regional ice flux | 65.57% | 1.344 m | 43.33 |
| Skip regional glacial quarrying | 9.47% | 0.057 m | 4.24 |
| Skip regional solver pass | 9.37% | 0.055 m | 3.75 |

[Regional quarrying](../../crates/solvers/src/terrain.rs) can remove up to 0.38 × cell spacing per pass at default strength, about 29 m at the nominal 76.6 m scale. It routes sediment down the steepest of four cardinal directions for up to ten cells. Many paths can end at the same cell. A slope limiter redistributes fresh deposits over twelve passes, retaining a basal layer. These features can survive both finer solvers. At the summit, the Mesoscale sediment residual alone reaches 1.46 m at the 95th percentile, compared with 0.56 m for bedrock. Percentiles of components do not add.

**The main problem is where glacial sediment lands.** In a deliberately non-conserving control I retained excavation but discarded new till. The residual fell to 0.056 m. Spreading till uniformly within each tile gave 0.057 m. Spreading it along the existing flow paths gave 1.161 m and actually increased the number of local highs. These are diagnostic experiments. Dumping material out of the system, averaging it per tile or applying a cosmetic blur would introduce new problems.

The effect repeats in both hemispheres on Atlas. Removing regional quarrying at peaks #2, #5 and #10 cut Mesoscale residuals from 1.178, 1.566 and 1.328 m respectively to 0.056, 0.055 and 0.055 m. Limiting the ice flux at those same three peaks left all three residuals above 1.2 m. At #1 in **Local extract**, the 95th-percentile grade fell from 64.8% to 11.0% and the residual from 13.8 mm to 4.0 mm. This shows how the inherited terrain can stay steep even as individual samples look smooth. These four high locations are deliberately selected extremes on one world. The controls change which cells stay dry, especially around peak #2.

The [lighting shader](../../src/terrain.ts) adds the gradient over four samples on each side to the fine gradient with a gain between 1 and 9. It also perturbs exposed rock normals. **Terrain → Use unamplified slope lighting** removes these two effects so the same geometry can be inspected without the extra lighting contrast. It leaves the vertical relief setting, colours, simulation and exported heights alone.


## Changes to test next

1. **Regional ice deposits.** Carry till as mobile sediment with a transport capacity tied to flow and slope. Route through several downslope neighbours using the cube metric. Settle the excess where ice slows or retreats. Account for volume across tile boundaries and test invariance when the extract moves or rotates. Compare the same summit transects, the unglaciated sites and the river bank. Retain broad valleys and moraines.
2. **Ocean depth and shelf width.** Remove duplicate depth scaling in a versioned trial. Hold the starting water mass fixed in a second control. Look for an age-dependent ocean floor, gradual passive margins and locally sharp subduction contacts. Keep the 32 paired worlds and inspect the distribution of depths alongside exposed area.
3. **Continental breakup and storage.** Follow the thick-crust graph at every transport phase. Test whether stretching actually separates crust before new material is added. Close lake storage against the global budget and rerun the bridge tests. Avoid targeting a fixed count of continents.
4. **Origin clock.** Test zero, partial and complete formation with the same seed. No strike should precede its scheduled time and newly created floor should never be older than the planet. Keep mature-world replay deterministic.

The only display change to terrain is the optional lighting control. No experimental terrain, water or plate change is active in the generator.
