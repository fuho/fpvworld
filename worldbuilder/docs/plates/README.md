# Plates investigation

[7.2 results and limitations](#72-replay) · [Reproduction commands](#reproduce)

## Reproducing the baseline

At d408ab0, run the full k=7 tectonic solver at schema 3 with only `planet.age_gyr = 1` overridden. [Seed order](seeds.txt) fixes the 32 random master seeds. The clock gives 100 Myr of formation and 900 Myr of motion. The instrumented replays matched the five saved map checkpoints and original histories byte for byte. [Per-world results](baseline.csv) use the solver's spherical mesh areas. All percentages below are medians across the sample unless stated otherwise. The original unwrapped images and instrumented runners live in the local, ignored `artifacts/plates-1gyr-32/` directory.

## Observations and tests to keep

1. **Loss of continental area.** From 100 to 300 to 1,000 Myr, exposed area fell from 32.3% to 16.2% to 13.2%. Median land elevation rose from 1,026 to 2,115 to 3,673 m. At the endpoint 71.6% of land exceeded 3 km. The most loaded 1% of planetary area held 34.1% of buoyant root volume. Root mass was conserved but some equivalent thicknesses exceeded planetary radius. Displayed support saturates, hiding that buildup. Five times as many spreading sweeps reduced concentration on eight controls but further reduced lowlands. Track both the inventory and the distribution.
2. **Disconnected plates.** At 300 Myr seeds 01, 14 and 29 had 335, 375 and 401 connected regions for 19 plate IDs. Detached area outside each ID's largest piece totaled 7.1%, 10.8% and 15.5% of each planet. One Myr steps at the same spreading passes per Myr gave 24, 35 and 37 regions. The rigid rotation is followed by fixed-grid deposits and label reassignment. Measure sensitivity to distance per step, cleanup and elapsed time independently.
3. **Ocean seams.** Gaps correctly start with new floor. A divergent edge also reset an entire existing column to age zero. A second age field skipping only the latter resets, with identical motion and sea datum, lowered shallow thin crust in seed 01's southern ridge by 4,055 m on average at age 980 Myr. The eastern ridge lost only 250 m. The former mask covers 60° W–47° E and 70–35° S, the latter 80–143° E and 12° S–28° N. Both use crust under 12 km and elevation at least −1 km.
4. **Circular volcanic trails.** All 22 sources emitted equal radial kernels every 80 Myr starting together. On seed 01 disabling hotspots removed the repeated dots but left the large seams. Preserve moving, decaying volcanic trails while varying source histories.
5. **Collision accounting.** The contact loop combined all neighbors' load with the last neighbor visited. In 91 of 176 mergers another neighbor contributed more. In 42 cases the chosen partner supplied under 10% of load. Eligibility must use the particular pair. Check traversal order and stale IDs.
6. **Clock artifacts.** All 176 mergers occurred at 700 Myr. Every seed split at exactly 1 Gyr. A median 11.5% of planetary area changed labels at that last instant with no subsequent motion. Only one plate could split per check, along a perturbed plane. Vegetation appeared on every seed at the first saved frame past 300 Myr. Distinguish an event from its visible consequences.
7. **Two coastlines.** Of the k=7 land at the 642 shared k=3 points, the coarse history classified 37% as water at 100 Myr and 12.5% at 1 Gyr. Its 469 m mean absolute erosion/deposition adjustment at 1 Gyr remained on a fixed grid. Compare coincident masks and transfer relief with the material. The adjustment is not an elevation error estimate.
8. **Separate seas.** All submerged cells shared a sea level. At 1 Gyr, 1% of wet area was outside the largest connected ocean, reaching 24.8% on seed 19. Check retained storage, spill, evaporation and mass balance under drying, reconnection and freezing.
9. **Other assumptions to examine.** Continental roots accumulated without recycling. Slabs disappeared immediately when contact changed. Fine columns shared nearest-cell thermal anomalies. The initial score percentile and initial coverage gave nearly identical continent and ocean fractions. Preserve explicit recipe controls and distinguish shared Earth-like inputs from intended seed variation.

The three-step probes and individual geographic examples above are diagnostic cases, not estimates of prevalence across arbitrary worlds. No Earth calibration follows from these numbers.

## Research and design choices

The goal is a repeatable procedural experiment on the existing spherical grid. The following references guide mechanisms. The numerical constants and reduced models are engineering choices, not calibrated predictions.

- [Procedural Tectonic Planets](https://onlinelibrary.wiley.com/doi/10.1111/cgf.13614) motivates separating rigid motion from evolving contacts. [Islet](https://gmd.copernicus.org/articles/15/6285/2022/) discusses tracer mass, consistency and remapping. Here a moving front has finite support. Resolve it on shorter increments, track connected regions on the sphere and keep a conservative material ledger. Substepping alone still leaves the concentration problem.
- [Parsons and Sclater](https://topex.ucsd.edu/geodynamics/parsons_sclater77.pdf) support a cooling curve proportional to the square root of age for young seafloor. Keep the existing curve and mix in new basalt by missing coverage at opening boundaries. Reset only an empty deposit. Track actual geometric area separately from buoyancy weights.
- [Rift initiation and evolution](https://www.nature.com/articles/s43017-023-00391-3) emphasizes inherited weakness and localization. Score plate-specific extension and route a connected divide through weaker material. Evaluate persistent collision loads per pair. Permit independent events and avoid using mesh iteration order as a tie breaker.
- [Lower lithosphere removal](https://academic.oup.com/gji/article/210/2/671/3813427) and [slab remnants](https://agupubs.onlinelibrary.wiley.com/doi/full/10.1002/jgrb.50102) motivate a finite-lived deep reservoir and cooling memory. Account for material leaving the shallow root, spread excess laterally and test conservation including the reservoir. Do not equate every kilometre of buried material with buoyant support.
- [USGS on Hawaiian volcanism](https://www.usgs.gov/publications/geology-hawaiian-islands) describes irregular magma production with plate drift. Use independent deterministic sources, changing footprints, and transported, fading edifices.
- [Coupled tectonics, climate and surface processes](https://www.nature.com/articles/s41467-022-31903-2) motivates exchanging topography and surface changes. Use sampled plate heights and the same water reference at synchronized dates. Carry erosion and deposition with the material. Distinguish biological establishment from the planetary clock.
- [Barnes, Callaghan and Wickert](https://esurf.copernicus.org/articles/9/105/2021/index.html) describe storage, spills and merging in depression hierarchies. Use connected basins, a spill limit and explicit inventory transfers. Test disconnected, drained and reconnected states. Keep geological storage separate from the much finer river and lake reconstruction.

Keep seeded calculations independent of thread count, observer presence and camera. Validate the integrated model with the same seed list plus tests at reduced resolution, native and browser builds. Preserve user overrides and migrate old solver identifiers. Existing maps, hashes and coordinate-specific fixtures can change when the solver changes.

## 7.2 replay

All 32 worlds used the original master seeds at full resolution. The interval ends at 1 Gyr. The table reports medians of area-weighted measurements within each world. The revisions use different starting conditions and can follow different paths. The comparison measures the combined revision. Only the earlier controlled experiments isolate specific mechanisms.

| Measure at 1 Gyr | 7.1 | 7.2 |
|---|---:|---:|
| Land as a share of the planet | 13.18% | 25.53% |
| Crust thicker than 19 km as a share of the planet | 14.05% | 33.41% |
| Median elevation on land | 3,673 m | 971 m |
| Land below 500 m | 4.17% | 21.89% |
| Land above 3 km | 71.57% | 2.70% |
| Shallow thin crust as a share of the planet | 1.89% | 0.18% |
| Thin crust under 5 Myr old | 3.54% | 1.25% |
| Mesh edges between plate IDs | 11,524.5 | 6,057 |
| Active plate IDs | 12 | 11 |

![Original and revised heights at 1 Gyr for seeds 01, 14 and 29](comparison.jpg)

The same elevation scale applies to both columns. The long ridges are still visible. The test for shallow thin crust uses the archived height of at least −1,000 m and a thickness byte below 12 km. This proxy includes real shoals and volcanoes. It measures the prevalence of shallow floor, without classifying every ridge as an error.

[Original measurements](original.csv) · [Revised measurements](revised.csv) · [Boundary and shallow-floor measurements](seams.csv)

### What changed

- **Transport.** The 5 Myr outer step remains. The fastest active rotation determines the remap count, targeting at most 1.55 mean mesh spacings with a ceiling of 12 remaps per full step or eight per preview step. The median full run used 613 remaps over 180 outer steps. The largest connected region keeps its pole. A flood from neighboring plates reassigns satellite regions while leaving the underlying material in place. All 160 sampled states had one component per active ID. At age 300 Myr the three diagnostic worlds had 19, 22 and 21 components.
- **Ridges and volcanic trails.** Only missing area at an opening adds young floor. A fully empty destination starts at zero age. Plumes have independent cycles, with the first interval between 5 and 90 Myr and later intervals between 35 and 130 Myr. A continuous envelope changes width and strength. Each source sweeps the path travelled in the current step. The resulting field moves with the crust and decays over 310 Myr. The globe uses the same cycle histories. Fine relief now follows co-rotating axes, with a weaker inherited signal. A short relaxation after ownership changes reduces abrupt texture changes. This second change addressed streaks still visible in the first revised maps.
- **Crust and mantle.** Lateral exchange above 29 km of excess root depends on elapsed time and grid spacing. Dense material starts detaching above 43 km of excess. Excess beyond 65 km enters the deep reservoir immediately. Return to thinner crust and arcs has a 45 Myr timescale. The median share at depth at 1 Gyr was 4.54%. A separate 45 Myr decay retains the cooling effect of detached slabs. Thermal anomalies interpolate along the mesh hierarchy.
- **Events.** Sustained pair-specific collision loads govern mergers. A first trial merged nearly all plates, so minimum persistence, required load and cooldown were increased. Extension, heat and continental area drive rifts. Two connected searches divide a plate using inherited weakness, temperature and stress. Multiple independent events can occur before a motion step. At 1 Gyr the worlds had 4–20 active IDs, 4–19 splits and 7–18 mergers. Plate IDs can also disappear during transport and cleanup.
- **Formation.** Seeded retention varies by ±6% around the previous supply calculation, and the default count varies from 14 to 24 plates. Initial shelves vary too. Explicit overrides still take precedence. Pole directions use uniform sampling in the sine of latitude. Recipes that named either earlier tectonic solver load under the new version. Existing hashes and geography change.
- **Surface.** At the scheduled archive dates, coarse terrain uses signed heights from the same 642 coincident fine vertices. Interpolation supplies intermediate times. Soil is a transported tracer. The coarse net sediment transfer is interpolated with area correction and affects the next interval. A global correction removes mean signed relief drift from overlapping deposits. Vegetation establishes gradually on suitable land and can retreat rapidly. At 300 Myr the median land cover fraction was 0.167.
- **Water.** A flood from the largest connected sea finds spill elevations. Disconnected depressions retain water from overlapping cells, exchange effective runoff and evaporation, and spill or reconnect. Enclosed volume counts toward liquid water once. Recent glacier advances draw on the connected sea. At 1 Gyr the median isolated volume was 0.29% of liquid water. Seed 16 reached 30.36%.

### Limits and next diagnostic

Every seed still lost land between 100 and 300 Myr. Median land area went from 32.23% to 19.67%, then recovered to 25.53% by 1 Gyr. Thirty worlds recovered at least some area. Some coasts still have long, smooth necks. The next controlled comparison should hold formation, velocity and remap count fixed while varying root return time and upper-crust spreading. The 65 km excess limit was active in 22 final worlds. Its repeated appearance reflects a numerical guard. It is not independent confirmation of a preferred crustal thickness.

Other approximations matter. The deep reservoir mixes globally. Connectivity cleanup can annex a genuine microplate. Coarse erosion uses an explicit interval lag, and the median cumulative absolute correction for remapping was 90.43 m at 1 Gyr. Water storage uses one stage per connected depression with a common sill and estimates retention from overlap in geographic space. The displayed dry banks blend back to the main datum at the divide. Local channels and lakes remain a separate refinement. These models cannot establish absolute elevations around closed seas or reconstruct the history of every lake. Very hot or small worlds can reach the substep cap.

### Reproduce

From the WorldBuilder directory, with Rust, Python, NumPy and Pillow available, run the following in a fresh output directory.

```sh
mkdir -p artifacts/plates-replay
cargo build --release -p planet-solvers --example survey
target/release/examples/survey artifacts/plates-replay --projection
target/release/examples/survey artifacts/plates-replay > artifacts/plates-replay/revised.csv
python3 docs/plates/render.py artifacts/plates-replay
```

Open `artifacts/plates-replay/index.html`. The current local run is in `artifacts/plates-revised/`. If the original `artifacts/plates-1gyr-32/` is present beside it, the viewer enables side-by-side comparison. Generated files stay local. The five layers are surface, elevation, plate membership with velocity arrows and slabs, supported crust thickness and seafloor age. These equirectangular diagnostics use sampled solver fields with neutral illumination. Endpoint maps measure 2,048 × 1,024 pixels. The four earlier dates use 1,024 × 512 pixels.

For a short run use `SEEDS=1,14,29` on the survey command and pass the corresponding hexadecimal seeds after the directory to the renderer. The atlas needs all 32. The raw archive contains signed 16-bit metres and four bytes for thickness, ID, boundary or slab and age in 5 Myr units. The accompanying files store climate samples and instantaneous pole and temperature data.

The runner checks the shallow plus deep inventory and total water ledger at each of the 100 archive dates per world. It independently integrates liquid depths at those same dates and checks connected IDs at the five saved dates. A separate seed 01 replay reproduced the full-precision CSV and the 15 raw map, climate and pole files byte for byte. Across the 160 rows in the revised CSV the highest relative errors were below 5 × 10⁻¹⁴ for root volume, 3 × 10⁻¹⁶ for the water ledger and 4 × 10⁻⁸ for liquid volume from the single-precision depth field. The original and revised measurement tables and seam metrics are rounded to eight significant figures.
