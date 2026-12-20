# Land bridges, rivers and climate in WorldBuilder

[Open the paired atlas](../../artifacts/planet-revision/index.html) · [Final measurements](revision.csv) · [Dated measurements](revision-history.csv) · [Land bridges](bridges.csv) · [Original survey](README.md)

**The model was spreading continental material too readily into thin margins.** That explains part of the near-total connectivity on two young worlds. The older worlds give a mixed result. At the workbook default of 4.54 billion years, the largest landmass now holds a median **85%** of land, up from **70%**. Two older worlds depend heavily on narrow connections. Another has an extensive, genuinely broad interior.

## How to inspect a bridge

Choose **Land bridges** in the atlas. Orange marks four rings of vertices from the sea, roughly 110 km inland at this resolution. Teal marks the largest remaining interior. Blue-grey marks the others. Open the Earth comparison under the maps. Try the same seed at 1 and 4.54 billion years. Each age uses its own cooling and forcing history.

The test removes all four rings synchronously, one at a time, on the sphere. It never changes generated geography. Lake beds above the sea datum count as land. The separate dry-land check excludes them. The percentages below use area weights.

| World | Largest mass, before → after | Interior split away, before → after |
| --- | ---: | ---: |
| 1 Gyr · atlas | 99.3% → 58.3% | 38.2% → 3.3% |
| 1 Gyr · 2afea22c18727221 | 98.7% → 47.8% | 35.7% → 8.0% |
| 4.54 Gyr · 12480b49c841d18d | 57.8% → 63.6% | 1.6% → 62.4% |
| 4.54 Gyr · 05f835d98a0fa572 | 82.5% → 85.3% | 46.9% → 47.8% |
| 4.54 Gyr · 2afea22c18727221 | 67.2% → 89.5% | 5.4% → 0.03% |
| Earth relief, same mesh | 53.6% | 38.9% |

**Interior split away** tracks the largest original landmass alone. After excluding its coast, what fraction of its surviving area is outside its biggest remaining piece? The Earth result shows how much a real isthmus can matter. **Narrow terrain** measures something different. Grow all surviving interiors back four rings within the original land. Small islands, thin strips and tips can remain missing. This remaining gap covers 5.30% of Earth's land and a median 1.61% → 2.25% on the young worlds. A handful of links can connect nearly everything even when the total area in narrow features is low. These measures depend on mesh spacing and the chosen width.

### Testing the fluidity hypothesis

Plate motion uses spherical rotations. Mapping moving columns back to fixed vertices mixes their edges and stacks overlaps. The [transport solver](../../crates/solvers/src/global/transport.rs) then moves excess lower crust between neighbors and returns detached material from a shared deep reservoir. A receiving column with zero root previously retained a 40% mobility floor before the age factor. Even small remnants and volcanic arcs could attract substantial recycled material. Water level then determines which joins emerge. On the original young Atlas, excluding all lakes still left 99.1% of dry land connected.

[Five-seed controls](experiments.csv) at 1 Gyr show medians. Thick crust means a column over 19 km thick. Its connected share uses all thick crust as the denominator, including submerged crust.

| Trial | Largest thick region | Largest landmass | Lakes / land |
| --- | ---: | ---: | ---: |
| Original | 97.0% | 50.6% | 11.0% |
| Only reduce the exchange rate tenfold | 68.9% | 50.8% | 10.5% |
| Only change receiving mobility and deep return | 53.1% | 48.3% | 13.2% |
| Add first atmospheric corrections to that trial | 53.1% | 48.3% | 8.6% |
| All revisions | 53.1% | 47.8% | 8.0% |

I retained the exchange rate and made acceptance depend quadratically on receiving root thickness up to 12 km. Recycled material favors established roots, with a weaker contribution from arcs. The two changes were tested together. Their individual contributions and the separate effect of interpolation remain uncertain. The atmospheric trial combined the surface, moisture, convergence and rain-cap corrections before the final fallout formula. These are historical trial measurements.

On the coarser geological grid, the median largest landmass changed from 24.5%, 33.0%, 58.1%, 47.8%, 50.6% to 25.0%, 60.2%, 50.9%, 38.0%, 48.0% at 100, 300, 550, 800 and 1,000 Myr. The early increase at 300 Myr is real. An endpoint alone misses it.

## Four changes and their limits

Five seeds were replayed with identical inputs per pair. The five recipes cover 1 Gyr, 4.54 Gyr, lower volatiles (0.8), stronger greenhouse warming (43 °C) and a stricter atmospheric solve. The last three use 1 Gyr. These are 25 paired comparisons with five geological snapshots each. Medians use five seeds per column. Earth values use the [filtered GMT relief grid](../diagnostics/REPRODUCE.md) sampled on the same 655,362 vertices. Earth provides one reference for calibration.

| Measurement | 1 Gyr before → after | 4.54 Gyr before → after | Earth relief |
| --- | ---: | ---: | ---: |
| Planet covered by land | 27.9% → 27.4% | 26.3% → 28.2% | 29.1% |
| Median land elevation | 974 → 497 m | 1,031 → 753 m | 423 m |
| Land below 500 m | 19.7% → 50.3% | 22.6% → 39.4% | 55.7% |
| Sea within 200 m of surface | 2.1% → 4.5% | 2.8% → 3.3% | 6.7% |
| Islands below 1% of planet area | 13 → 48 | 35 → 25 | 207 |
| Peaks of ≥100 m prominence | 260 → 830 | 453 → 1,475 | 2,238 |
| Lakes / land | 11.0% → 8.0% | 13.5% → 11.2% | — |
| Largest lake, million km² | 2.23 → 0.87 | 3.15 → 1.18 | — |
| Longest nearly straight channel | 580 → 391 km | 515 → 362 km | — |
| Straight continuation on flowing edges | 62.4% → 48.6% | 59.0% → 47.9% | — |
| Slope-only starts lasting ≥300 km within ±60° | 2.73% → 0.12% | 1.63% → 0.07% | 0.52% |
| Mean annual precipitation on land | 964 → 738 mm | 936 → 608 mm | — |

### 1. Terrain refinement and drainage geometry

[Refinement](../../crates/solvers/src/global.rs) adds a seeded band of relief to inherited and inserted vertices. The amplitude varies with elevation and stress. It protects isolated water bodies and preserves at least one downhill exit on freely draining slopes where the correction applies. The coarse surface is saved before perturbation so a climate edit can replay it.

The [five rerenders](revised-reaches.png) still show exceptionally straight rivers. The mesh gives water five or six possible neighbors and routing chooses a single receiver. The [same slope-only test](README.md#separate-terrain-from-routing) now gives fewer long starts than Earth, suggesting some slopes may already be too rough. More noise would be a poor next experiment. Compare flow angles on triangular faces with the existing routing while holding elevations fixed. [Tarboton’s flow-direction study](https://hydrology.usu.edu/dtarb/96wr03137.pdf) explains directional bias on a different grid.

The rerenders exposed a second issue. A [tile infiltration rule](../../crates/solvers/src/terrain.rs) could erase an inherited river over soluble rock. It now applies loss to the local catchment before preserving upstream flow. On the first two new reaches, wet samples rose from 89.4% and 91.5% to 100%. All five have at least 10 cm of water at all 1,001 equally spaced samples per path. The [pixels](revised-reaches.csv) span 0.85–1.32 km, so this cannot establish realistic meanders or channel widths.

### 2. Lakes, runoff and sediment

[Drainage](../../crates/solvers/src/water/drainage.rs) previously applied a 45% runoff factor to rain falling directly on lakes. It now credits the remaining 55% on inundated area once, including net water gain in wet climates. This change by itself can increase lake levels. The atmospheric trial shows how strongly the moisture supply affected lakes. [Incision and deposition](../../crates/solvers/src/water/incision.rs) now reroute between two steps of at most 5 Myr each. The total fine-grid interval remains capped at 10 Myr. This updates sediment accommodation and spill elevations as channels cut through sills.

Real lake budgets include groundwater exchanges, direct precipitation, stream inflow, evaporation and outlet flow. Real runoff varies with soil, vegetation and weather. Our fixed runoff fraction, temperature-based evaporation and simplified sediment traps omit much of that variation. See the [USGS lake budget](https://www.usgs.gov/publications/hydrological-processes-and-water-budget-lakes), [USGS runoff overview](https://www.usgs.gov/water-science-school/science/surface-runoff-and-water-cycle) and [Landlab SPACE sediment model](https://landlab.csdms.io/tutorials/landscape_evolution/space/SPACE_user_guide_and_examples.html).

The [HydroLAKES study](https://www.nature.com/articles/ncomms13603) estimates natural lakes of at least 0.1 km² cover 1.8% of terrestrial area. The large gap to 8–11% warrants investigation even allowing for incompatible masks, lake definitions and resolutions. Compare resolved lake outlines, residence times and catchment sediment yields before adjusting runoff.

### 3. Crust, lowlands, islands and shelves

[Plate motion on Earth](https://pubs.usgs.gov/gip/dynamic/understanding.html) includes spreading, subduction and deformation across boundaries of varying width. [Lower-crustal flow](https://agupubs.onlinelibrary.wiley.com/doi/full/10.1029/2002TC001394) depends on temperature, composition and fluids. Our thickness and age factors approximate where flow is possible. They do not solve viscosity or yield strength. The shared reservoir also bypasses the geographic journey of recycled material. The next geological control should measure spreading of an isolated rotating continent with no physical exchange, then restore exchange and recycling separately.

The old denudation formula started at a fixed rock elevation of zero. The actual 1 Gyr sea stood about 0.8–1.25 km below that reference on the original geological grids. This left a broad elevation interval untouched by the correction. The new [margin profile](../../crates/solvers/src/water.rs) uses a provisional ice-free water level at each geological sample. Its response grows over an 80 Myr timescale, fades for high mountains and deep oceans, and bounds total shelf addition by removed volume. The liquid and ice budgets are then solved again.

This is an empirical shape correction. It neither tracks the destination of all removed material nor ties each shelf to a specific river. [Shelf experiments](https://pmc.ncbi.nlm.nih.gov/articles/PMC6983424/) and [research on sediment resuspension](https://agupubs.onlinelibrary.wiley.com/doi/full/10.1029/2000JC000634) describe effects of transport, salinity and waves that the profile omits. Mature islands remain scarce. Under the lower-volatiles recipe, median land coverage changed from 45.7% to 31.9% and median land elevation reached 3,282 m. This sensitivity needs separate calibration.

### 4. Climate convergence and rainfall

The [atmosphere](../../crates/solvers/src/global.rs) previously lifted air over changes in ocean depth and supplied extra vapor from every potential depression before knowing if it contained water. It now uses the sea surface for ocean slopes and removes that assumed source. A bounded fallout fraction carries leftover cloud downwind. Annual rain can exceed the old 9,000 mm ceiling. The highest revised value is 20,955 mm/yr on the low-volatiles 05f835d98a0fa572 world. Inspect its rain maximum in the atlas. This is a model outlier.

The earlier 26 versus 40 sweeps changed mean land rain by 41–66 mm/yr. With the new stopping rule the tighter solve changes it by **0.15–0.29 mm/yr** across five pairs. All 50 revised present and glacial solves met their thresholds. The ordinary 1 Gyr present-day runs needed 104–116 sweeps, increasing compute cost. Every four sweeps from step 16 the solver averages absolute changes in rain plus 10,300 times the sum of absolute changes in vapor and cloud across vertices. The ordinary and strict thresholds are 0.1 and 0.005 rain-equivalent mm/yr, bounded at 132 and 208 sweeps. Preview uses a cheaper separate limit.

This tests numerical stability. Atmospheric water is still supplied and recycled empirically, winds follow prescribed bands, and actual lake evaporation is missing from the atmospheric feedback. The drop in mean precipitation could indicate a dry bias. [Smith and Barstad](https://journals.ametsoc.org/doi/full/10.1175/1520-0469%282004%29061%3C1377%3AALTOOP%3E2.0.CO%3B2) describe terrain-driven lifting, transport, condensation, fallout and evaporation. A useful next test would force the climate model with Earth relief and compare windward and leeward rain against observations.

## Checks and reproduction

All 25 revised runs passed receiver ordering, downstream water-surface tolerance (2 mm) and the original wet-midpoint regression check (1 mm). Three exposed channel edges still have exactly equal bed elevations, down from 1,063 across the paired cases, including repeated climate controls. Maximum relative errors were below 2 × 10⁻¹⁶ for the water ledger, 2 × 10⁻¹³ for continental volume and 2.2 × 10⁻⁷ for independently integrated ocean volume against total inventory. These checks do not establish conservation of sediment in the margin profile or moisture in the atmosphere.

Existing recipes generate new geography. The cache key changed. The previous Atlas river coordinate became dry. The [river locator](../../crates/export/examples/locate_river.rs) selected 2.31527428° S, 26.51270002° W for the workbook and bundled examples. The Local crossing passed at two spacings.

From the WorldBuilder directory, keep the original survey in `artifacts/planet-audit` and the [reference grid](../diagnostics/REPRODUCE.md) in `artifacts/science/earth.raw`. Use Python 3.10+, NumPy and Pillow with WebP. The first two commands regenerate the revised native worlds and five river renders. The third rebuilds the paired evidence from saved fields.

```sh
python3 -B docs/planet-audit/run.py --out artifacts/planet-revision base mature dry warm long_atmosphere
python3 -B docs/planet-audit/rivers.py --out artifacts/planet-revision
python3 -B docs/planet-audit/revision.py
```

The previous solver's raw fields and maps are local, ignored artifacts. Preserve them before running the full historical rebuild script, which uses the current solver. The paired CSVs and [river sheet](revised-reaches.png) remain readable without those artifacts. The five selected seeds provide reproducible examples. They cannot establish how common a failure is across all planets.
