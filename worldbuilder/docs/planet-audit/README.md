# Planet audit

**Historical survey.** The findings below describe the previous solver. See the [revised results and Earth science review](REVISION.md) and [paired atlas](../../artifacts/planet-revision/index.html). Preserve the historical outputs before using the full rebuild command below. It runs the current solver and overwrites the original comparison data.

**The first thing to investigate is how much valley detail survives between the geological surface and the drainage mesh.** Every baseline contains a channel that stays nearly straight for over 560 km on sloping terrain. The plotted water follows that path. The earlier exposed-flat bug does not explain these five examples.

[Open the local comparison atlas](../../artifacts/planet-audit/index.html) · [Site coordinates](sites.csv) · [Parameter effects](effects.csv) · [Rebuild the survey](#reproduction)

## What the rivers look like

![Five Continental water rasters showing the longest nearly straight run per baseline](reaches.png)

The white rings mark the ends of the fitted paths. The cyan pixels come directly from the water field. Atlas shows an almost ruler-straight diagonal. Several neighboring channels on the second planet run nearly parallel. The fourth crosses most of the window with only a shallow bend. These are deliberately selected extremes.

**Selection.** On the final sphere, follow receiver edges between two exposed, above-datum vertices carrying at least 250 m³/s at the source. Stop when the angle between successive 3D chord directions reaches 5°. Select the longest chain by accumulated edge length. This permits small successive turns. Independently trace each chain through the fitted arcs and measure length divided by endpoint distance in the local tangent-plane projection. A ratio near one tests whether the whole path remains straight.

**Replay.** The five runs span 18–24 edges, each dropping at least 6 m, with total falls of 908–2,056 m. Fitted path/chord ratios are 1.0011–1.0107. At 1,001 equally spaced positions per path, 99.7–100% of sampled Continental pixels contain at least 10 cm of water. The 512² pixels are 1.33–1.76 km wide. This confirms the geometry visible at this scale. It cannot resolve individual meanders or establish bank width. See [measurements](reaches.csv).

### Separate terrain from routing

Use the same steepest-downhill neighbor rule on all positive elevations, ignoring lakes, runoff and spill routing. Count eligible downhill edges with both endpoints on land. The numerator for a straight continuation requires a second eligible edge and a turn below 5°. For the long-run check, count starting edges within 60° of the equator that begin at least 300 km of uninterrupted straight travel. These are overlapping starts, not independent rivers. The latitude limit is a follow-up check prompted by the longest Earth route starting at 82°S.

| Surface | Coarse continuation | Linear midpoints | Actual fine surface | Starts with ≥300 km, fine, within ±60° |
| --- | ---: | ---: | ---: | ---: |
| 1 Gyr median | 48.3% | 69.3% | 66.3% | 2.73% |
| 4.54 Gyr median | 42.1% | 63.4% | 61.7% | 1.63% |
| Earth relief | 38.2% | 58.0% | 46.1% | 0.52% |

[Controls](controls.csv) use the same final surface three ways. Keep just the original vertices and reconnect their coarse edges, subdivide with exact endpoint averages, then use the real fine elevations. A smaller cell changes the physical distance corresponding to one turn. Compare the **two fine columns** to isolate what the midpoint heights contribute. Replacing linear heights with actual fine heights cuts continuation by about 3 percentage points on these young planets and 12 on the Earth grid. The discrepancy also persists at a fixed 300 km distance. Maximum length alone is misleading. Earth's longest downhill chain in this control is 1,450 km.

The [drainage refinement](../../crates/solvers/src/global.rs#L1294) starts with midpoint averages and adds terms for scarps, stress and geology. The [path fit](../../crates/solvers/src/global.rs#L1420) then searches transversely around that graph and penalizes bending. The controls implicate both smooth coarse slopes and the lack of independent fine relief. They do not determine the contribution of every term. The next controlled experiment should hold the coarse bed, water inventory and climate fixed, change the midpoint terrain, reroute, then repeat the reach and conservation checks. Compare with changing only the curve fit.

## What changes a planet

Five deliberately contrasting seeds, including Atlas and entries 1, 3, 20 and 27 of the [existing survey](../plates/seeds.txt). Each seed has a 1 Gyr baseline, 11 single-setting changes at that age and a separate 4.54 Gyr run. The same seed is the control for each experiment. These medians summarize the five within-seed differences. Percentage changes in shares are percentage points (pp). [All differences](effects.csv) include the minimum, maximum and sign counts for each nonconstant metric.

| Setting | Median effect | Interpretation |
| --- | --- | --- |
| Volatiles 0.8 / 1.2 | Land +18.46 / −4.68 pp | The initial ocean coverage shifts by ±13.62 pp. Water volume depends on the basin shape, giving a very asymmetric response. |
| Tectonic vigor 0.5 / 1.5 | Wet/dry status changes on 33.54 / 35.48% of the planet | At 1.5 the total land share moves only −1.47 pp. A global total hides relocation. |
| Mantle heat 0.65 / 1.35 | Largest landmass share −21.41 / +15.34 pp | Geographic rearrangement is large. Both settings change wet/dry status on about a third of the globe. |
| Greenhouse 23 / 43 °C, default 33 | Mean land rain −318 / +473 mm/yr | All five respond in the same direction. At 43 °C the lake fraction also increases in every pair. |
| Zero axial tilt | Global mean −0.55 °C, mean absolute local change 3.97 °C | Temperature changes of opposite sign cancel in the global mean. |
| Orbital ice response 0 | Maximum-glaciation ice coverage −9.50 pp, mean absolute bed change 10.1 m | Ice coverage responds more than the global mean temperature (−0.013 °C). |
| Longer atmosphere integration | Mean land rain +52 mm/yr, range +41 to +66 | All 25 dated height fields match their controls to the stored metre. Check rainfall convergence before tuning precipitation. |

### How the geography develops

These are medians over the five **geological** baselines. Concentration of land varies non-monotonically. Atlas goes from 25% in one landmass to 90%, back to 68%, then 99%. The seed beginning 12480 stays below 32% through 800 Myr. For both vigor interventions the first stored height grids are identical to the controls on all seeds. Every pair differs by 300 Myr.

| Age (Myr) | 100 | 300 | 550 | 800 | 1,000 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Land / planet | 32.2% | 26.8% | 27.5% | 27.5% | 27.9% |
| Largest mass / land | 24.5% | 33.0% | 58.1% | 47.8% | 50.6% |
| Smaller islands | 66 | 15 | 33 | 19 | 13 |

[History](history.csv) records five out of 100 observations per run on 163,842 vertices. The mature run samples 100, 1,090, 2,300, 3,555 and 4,540 Myr. Treat it as a different trajectory. At each dated sample after the first, the map marks the largest absolute elevation change since the preceding sample at a fixed coordinate. That can include plate motion, sea level and erosion. The chronology cannot supply earlier refined lake and channel states.

[Final worlds](planets.csv) use 655,362 vertices after climate and drainage. Land means bed above the sea datum, including lake beds. Smaller islands are connected land masses under 1% of the planet. All ten default runs at the two ages have fewer islands (9–71), less lowland (11.6–35.5% of land below 500 m) and narrower shelf coverage (1.7–3.6% of sea within 200 m) than the repo's [GMT Earth relief comparison](../diagnostics/REPRODUCE.md) at the same mesh resolution (207 islands, 55.7%, 6.7%). The five mature runs still have a median land elevation of 1,031 m versus Earth's 423 m. Earth is one filtered reference with its own age and ice cover. Similarity to Earth is a calibration objective only for Earth-like recipes.

## Cases to inspect first

| Recipe and location | Observation | Check next |
| --- | --- | --- |
| dry · atlas · 35.713°N 2.152°W | The largest closed lake occupies 20.78 million km² and reaches 1,194 m depth. All lakes together cover 23.2% of land. The same spot lies below sea level in the control. | Inspect when the basin separates and how evaporation, sill height and sediment limit its water level. |
| dry · 12480b49c841d18d · 9.544°S 72.699°E | 668 channel links have identical endpoint heights at 7.976 m. Peak flow on them reaches 37,770 m³/s. Dry Atlas also has 395 equal-height links at 87.588 m. | Trace the exposed basin floor before and after the datum change. A level bed alone does not establish a routing error. |
| hot_mantle · 12480b49c841d18d · 22.176°N 122.789°W | The survey's longest qualifying graph run starts here and extends 901 km. | Repeat the fitted-path replay here. Only the five baseline winners were rerendered. |
| dry · 12480b49c841d18d · 63.205°S 58.777°E | A 3,849 m bed change spans a single shoreline edge. | Inspect the local profile and the isolated sea datum. This is a grid-scale step. |
| warm · 2afea22c18727221 | 1.95% of land reaches the hard 9,000 mm/yr cap. Every run hits it somewhere. | Log rainfall before [clamping](../../crates/solvers/src/global.rs#L1198). A tied maximum cannot rank the wettest storms. |

[587 site records](sites.csv) include an exposed summit, a rain maximum, greatest exposed nonterminal flow, thickest glacial ice over land, deepest lake, ocean bottom, longest straight run, deepest point of the largest lake and greatest coastal step on each planet. Two runs add the strongest exact-flat flow. Ties use the first mesh index. Positions describe the selected experiment. Both rings in the atlas use that coordinate.

**Checks.** All 65 runs pass the downhill head test (2 mm tolerance), decreasing receiver rank, and the issue #14 test for a wet inserted vertex between dry, level parents at the same head (1 mm tolerance). Of 550,669 exposed high-flow source links, 1,063 have exact equal heights at two dry endpoints. The 1 mm screen also includes five near ties. The largest relative continental inventory drift over the recorded histories was below 8 × 10⁻¹⁴. Water ledger residuals were below 2 × 10⁻¹⁶ of inventory. Independently integrating ocean depths gave a larger worst discrepancy of 3.97 × 10⁻⁶ in the zero-tilt c70c5 run, worth isolating by epoch. The refined lake volumes matched the ledger.

**Ice semantics.** The exported ice field and `icy_pct` describe glacial maximum. The warm-ice screen finds some glacial ice over currently warm ground. Checking the separate present-day field gave zero land area with over 1 m of ice above 10 °C on all five baseline climate meshes.

## Following a channel down to Local

Each baseline supplies one warm inland river vertex. Choose the largest outgoing discharge where elevation is 80–1,400 m, temperature exceeds 8 °C, glacial ice is below 1 m and all neighbors are exposed. Limit both tile coordinates to 18–82% at all four levels to keep the solve tractable. This sample favors large rivers and does not cover tile seams.

**Location matters.** Hold the original global coordinate fixed and all five 153 m Local windows have zero pixels with ≥10 cm water. In a separate pass at each stage, find the closest wet pixel to the center with at least 75% of peak wet-pixel flow and center the next window there. All five Local windows are now completely wet and carry peak flows of 7,809–20,991 m³/s. Following high flow can switch branches. A coordinate taken from a coarse vertex is insufficient evidence of downstream channel loss.

[Fixed locations](terrain.csv) contain 60 windows. [Channel-following locations](follow.csv) add 40, using the same baseline center for each intervention at that stage. Each samples a 128² grid at native spacing. Medians below describe the mean absolute change across all pixels compared to the same window with defaults. The `changed_pct` field includes any bit-level numerical difference in the 16 output values and can be large even for trivial height changes.

| Stage and width | Single change | Observed sensitivity |
| --- | --- | --- |
| Continental · 156.8 km | Set watershed refinement to zero | Height changes 47.62 m, water depth 1.88 m and rock class on 60.8% of pixels. |
| Continental | Switch to D8 | Height changes 7 mm and water depth 1.2 mm. |
| Continental | Zero fold amplitude on the existing globe | Height changes 2.87 m and rock class on 29.0% of pixels. This isolates the direct tile effect with global routing held fixed. |
| Regional · 9.8 km | Set erosion coefficient to zero | Height changes 4.4 cm at fixed coordinates and 14.1 cm following flow. The largest channel-centered mean is 1.64 m. |
| Meso · 2.45 km | Longer shallow-water integration | In channel-centered windows height changes 5.9 mm and water depth 10.8 mm. |
| Meso | Disable hydraulics | Height changes 1.6 mm following flow versus 0.019 mm at fixed coordinates. |
| Local · 153 m | Daily sun | Median absolute biomass field change is 0.000091 at fixed coordinates and zero underwater. |
| Local | Set colonization to zero | Height changes 2.2 cm and biomass 0.058 at fixed coordinates. All five fully wet views are unchanged. |

## Reproduction

Run from `worldbuilder` with the locked Rust dependencies available offline, Python 3.10+, NumPy and Pillow with WebP support. Use the existing north-first `artifacts/science/earth.raw` or prepare it using the [reference grid instructions](../diagnostics/REPRODUCE.md). Budget about 2 GB for the native outputs in addition to the build. The rebuild replaces the audit outputs and CSVs.

```sh
sh docs/planet-audit/rebuild.sh
```

[Run definitions](run.py) generate the recipes. [Globe probe](../../crates/export/examples/planet_audit.rs) records history, final fields and checks. [Terrain probe](../../crates/export/examples/audit_detail.rs) renders windows and traces arcs. The scripts use the native release engine with preview disabled. No solver changes are required.

For faster analysis of existing runs, execute `python3 -B docs/planet-audit/measure.py`, followed by `controls.py`, `atlas.py` and `verify.py` in that directory using the same interpreter and working directory. The generated atlas lives under `artifacts/planet-audit/index.html` with relative map paths. Each case/seed directory contains the input recipe, raw fields and statistics. The numerical summaries, river sheet and generators are kept here so the large ignored binary files can be regenerated.

This is a screening experiment across formation, tectonics, geology, climate, drainage and terrain stages. It does not isolate every internal formula, parameter interaction, stochastic seed, biome or editor/export behavior. The five selected seeds support paired comparisons and reproducible failure cases. They cannot establish frequencies across random planets.
