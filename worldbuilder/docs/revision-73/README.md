# WorldBuilder 7.3 verification

**Continental separation improved, and the most severe glacial spikes are gone at the four tested summits.** The revised worlds still have too few islands and lowlands for an Earth-like appearance. Some have exceptionally large lakes. The two data sets below help distinguish the global shape problem from local roughness.

[Paired worlds](paired.csv) · [Time series and coast tests](bridges.csv) · [Constant-water experiment](fixed-water.csv) · [Glacier experiment](glacier.csv) · [Baseline and reference data](../diagnostics/README.md)

## Planet scale

The same [32 seeds](../plates/seeds.txt) ran through drainage to 1 Gyr. Each column gives the median over those worlds. The 4.54 Gyr Atlas control is separate. All measurements here use the final 655,362 vertices. Earth is a present-day reference at comparable spacing, sampled from [GMT Earth Relief](https://www.generic-mapping-tools.org/remote-datasets/earth-relief.html) as described in the [original experiment](../diagnostics/REPRODUCE.md). Age, filtering, ice and grid scale limit comparisons.

| Measurement | 7.2 | 7.3 | Earth grid | Atlas 7.3 |
| --- | ---: | ---: | ---: | ---: |
| Land / planet | 25.40% | 27.83% | 29.14% | 24.88% |
| Connected land masses ≥1% of planet | 2 | 3 | 4 | 3 |
| Smaller islands | 35 | 14.5 | 207 | 71 |
| Largest mass / land | 88.75% | 47.34% | 53.60% | 69.95% |
| Largest connected block / crust thicker than 19 km | 97.78% | 57.43% | — | 99.61% |
| Median elevation of land | 964 m | 1,109 m | 423 m | 729 m |
| Land under 500 m | 22.70% | 18.30% | 55.75% | 35.49% |
| Peaks with ≥100 m prominence | 352.5 | 261 | 2,238 | 485 |
| Lake area / land | 15.75% | 11.06% | — | 13.30% |
| Largest lake | 3.78 M km² | 2.21 M km² | — | 1.99 M km² |
| Mean ocean depth | 5,349 m | 3,655 m | 3,699 m | 3,787 m |
| Sea within 200 m of surface | 1.79% | 2.55% | 6.72% | 3.47% |
| Sea ≥6 km deep | 48.80% | 0.002% | 0.76% | 0.034% |
| Coast with >1.5 km change in one edge | 20.98% | 0.019% | 1.69% | 0.008% |

**The shape improvement is uneven.** In 26 seeds the largest landmass shrank as a share of land. Three worlds still put over 90% of land in one mass, down from 15. The share of thick crust in one block fell in 31 seeds. Only two worlds exceed 90% on that measure, down from 26. Inspect `2afea22c18727221`, which still joins 98.66% of land, and `c70c5b1604a56c1c`, where 38.53% of land but 98.92% of thick crust is connected. Atlas has similar submerged connections. The statistics flags include submerged crust, scarce lowlands and narrow shelves.

**How the land moves.** Initial crust varies more within plates. Rifts can cross larger rafts, and opposing buoyant contacts exert a separate torque against closure. Opening thins roots according to displacement normal to the boundary. The adjacent shoulders receive the corresponding volume with spherical area weights. Fresh basalt accepts less lower-crust flow. No rule enforces a particular continent count. These are empirical laws with a discrete contact width. The median number of active plates rose from 11 to 34. The plate count alone gives little information about how much crust stays connected.

**The change survives a coastline test.** On the earlier Plates grid, each dated map has 163,842 vertices and integer metre heights. These figures precede refined drainage. At 1 Gyr, raising the cutoff to +200 m leaves the median largest share at 42.69% (previously 77.39%). Removing two coastal rings at the ordinary cutoff leaves 38.04% (previously 77.15%). Both divide by surviving land. Earth's two-ring result is 34.60%.

| Age in Myr | 100 | 300 | 550 | 800 | 1,000 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 7.2 largest share | 43.67% | 62.02% | 79.40% | 89.49% | 88.47% |
| 7.3 largest share | 27.50% | 49.72% | 51.23% | 42.67% | 47.32% |

Some of the difference already exists at 100 Myr. The combined replay cannot attribute the whole improvement to later rifting. In the 160 dated samples, the maximum fractional change in tracked continental inventory was below 5 × 10⁻¹⁴. Conservation alone cannot verify the distribution of material.

## Oceans and lakes

The negative elevation multiplier duplicated depth already supplied by thermal cooling. Young ocean floor retains the square-root law, then approaches a finite thermal thickness through a slope-matched transition at 70 Myr. The unloaded reference depth approaches 5,972 m. Flexural exchange also spans crustal steps within a single plate. Thermal subsidence now fades gradually as continental roots thicken.

**Holding water fixed matters.** Rerunning the full model with the same initial ocean fraction changes the resulting water inventory. On seeds 1, 2, 3, 14 and 29 I restored only the negative ×1.28 multiplier on the 7.3 model and supplied each seed's exact 7.3 liquid-equivalent volume. Mean ocean depth increased in all five by 62–208 m. Median exposed land went from 27.23% to 30.37%. The much larger difference across versions includes changes to basin shape, initial inventory and the subsequent trajectories.

**Water storage closes at the resolved shoreline.** A bounded implicit erosion pass grades channels in the refined bed. Flow can incise an overflowing lake's outlet. Sediment settles in lake accommodation and submerged delta fans. Erosion is limited by the receiving space. I discarded a trial on the geological grid because it concentrated deposits and increased lake coverage. After refinement, the solver iterates the sea datum and lake stages. The budget adds ocean (including enclosed seas), above-datum lakes, grounded ice and snow in liquid-equivalent cubic metres. The largest discrepancy between integrated ocean depths and the ocean budget across the 32 worlds was below 0.000007% of total water. The CSV's `lake_pct` is area relative to land. `lake_water_pct` is volume relative to all water.

All twelve glacial samples use the same lake reserve, capped by the least available liquid. Earlier geological snapshots have no refined lake stages. Annual runoff, evaporation and a bounded 10 Myr channel response approximate storage and erosion. Twenty worlds still have lakes on over 10% of land. Neither water accounting nor a single outlet incision step simulates the full history of lake sedimentation.

**Remaining morphology issues.** The final mesh has fewer islands and peaks, narrower shelves and higher land than the reference. The deep tail and steep coastal transitions are now too rare. Interpolation matters. On the coarser Plates grid the median proportion of coast edges changing by over 1.5 km is still 23.57%, down from 33.75%. The coarse comparison counts edges equally and spans roughly twice the horizontal distance. Inspect passive margins and active arcs separately before adjusting the mean depth again.

### Follow-up on the Atlas basin (Observatory #14)

The measurements above predate this drainage change. To reproduce the case, use seed `atlas` with defaults and a north-up Continental window of 625 km × 625 km centered at 17.7235178° S, 116.7140481° E. Sample at 512 × 512. The original solver raised much of the bed to 71.946 m. It then shifted the sea reference at newly inserted edge midpoints while leaving the original vertices fixed. Within the marked region, 211 midpoints acquired the same artificial depth of 3.278 m.

Interior edges now inherit the enclosed basin's local reference even on dry banks. For potential sediment supply L and available storage S, a finite erosion step moves L × S / (L + S) when both are positive. As the lake fills, deposition slows and the untransported material stays upstream. This approximation preserves relief and can leave more of a basin underwater.

On the full Continental window, the share of samples with at least 0.1 m of water rose from 54.0% to 79.2%. The 211 midpoints now span depths of 0.08–31.42 m. This checks the mesh artifact on one seed. The resulting lake extent has no independent geographic reference.

The lake solver visits submerged cells before continuing along an equal-height rim. Exposed flats drain toward lower outlets, favoring routes away from high banks and into existing channels. After evaporation the solver checks for newly exposed flats within each closed pool and recomputes discharge when paths change. The routing rule estimates paths where the bed gives no gradient. It does not resolve channel-scale relief. Run `cargo test --release -p planet-solvers water::` for the synthetic controls.

## Mesoscale and Local extract

![West to east profiles at a fixed Atlas summit](profile.svg)

The regional ice solver carries mobile till along several downslope paths, with sliding, slope and ice thickness limiting transport. It settles the excess while conserving volume between cells of unequal area. A slope limiter moves unstable fresh deposits. This preserves existing relief and avoids stacking material at shared path endpoints.

Holding the old Atlas world fixed isolates the regional solver. These are dry-sample 95th percentiles. The residual is the absolute difference from the four-neighbour mean. Grade is the steepest four-neighbour edge as rise over run.

| Original site | Spacing | Residual before → after | Grade before → after |
| --- | ---: | ---: | ---: |
| Peak 1 | 13.02 m | 1.342 → 0.054 m | 66.0 → 8.1% |
| Peak 2 | 13.02 m | 1.178 → 0.055 m | 60.5 → 5.5% |
| Peak 5 | 13.02 m | 1.566 → 0.054 m | 66.0 → 5.7% |
| Peak 10 | 13.02 m | 1.328 → 0.053 m | 64.3 → 6.7% |
| Peak 1 | 1.116 m | 13.8 → 7.3 mm | 64.8 → 9.8% |

In the last row the number of strict local highs increased from 1.16 to 2.43 per 10,000 dry samples. A small bump still qualifies, and changing terrain can change the dry mask. The ice tests also check deposition, troughs and moraines. The four summits are selected extremes.

**Current Atlas** has its highest ranked peak at 78.317502° N, 78.128281° W. In Chromium, Mesoscale's 10 km view had a 5.35% grade and 0.076 m residual at the 95th percentile. Local's 1 km view had an 11.40% grade and 0.047 m residual. Neither view had dry samples steeper than 50%. Local still had 145.5 small highs per 10,000 dry samples. The default terrain lighting now blends the one-sample and four-sample slopes and limits contrast gain to 2. Previously these estimates were added, allowing an incline to contribute up to ten times. This shading change leaves raw heights alone. The browser's interactive Local mesh and a full native bake can have different sampling histories. Use **Statistics → Terrain** and the unamplified lighting toggle to distinguish actual elevation from shaded detail.

## Origin and presets

Atlas at birth, 20 Myr and 100 Myr now has 0, 2 and 28 impacts and mean initial floor ages of 0, 0.83 and 53.67 Myr. All three have zero plate transport steps. The fixed schedule preserves physical event dates. Impacts, mantle heating, crustal relief and weakness feed the later model. Plate motion starts after formation. Short scenarios still use twelve cooling samples for interpolation.

**View star & orbit** uses the configured system's eccentricity, orbital distance, period, stellar properties and planet radius. The period is displayed in days. An illustrative revolution takes 24 seconds. The animation uses Kepler's equation independently of geological playback. Only the star and the configured planet are shown. On slow starts the first live globe replaces this view automatically. Users can skip it, and reduced motion disables automatic playback and zoom.

The bundled default focus moved to 15.8801631° S, 86.3459161° E on Atlas. The flowing channel crossed three sides of the 256 m test square at 4 m and 1 m sample spacing. The dry #38 case retained three inlets and 49 submerged links but no visible spill. Survey world 1 exercised 863 inlets, 464 spills and 20,415 submerged links.

[Reproduce these runs](REPRODUCE.md)
