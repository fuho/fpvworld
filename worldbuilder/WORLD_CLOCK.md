# One planetary clock in V7

The default Atlas history spans **4,540 million years**. The first 100 million years include cooling, seeded impacts and mantle flow. The resulting shell and crust seed the following 4,440 million years without a skipped interval. The globe, regional views and terrain all use years before the same present.

## Reading the timeline

The markers change time magnification and suggest which scale to inspect. Here are the defaults.

| Bookmark | Planet age | Time left to present | What to inspect |
|---|---:|---:|---|
| Origin | 0 | 4.54 Gyr | Melt, impacts, mantle heat |
| Plates | 100 Myr | 4.44 Gyr | Continental drift, subduction, thermal anomalies |
| Ice | 4,539 Myr | 1 Myr | Repeated ice advances, ocean drawdown and melt |
| Basins | 4,539.9 Myr | 100 kyr | Catchments and inherited river paths |
| Valleys | 4,539.99 Myr | 10 kyr | Glacial erosion and coasts |
| Floods | 4,539.999 Myr | 1 kyr | Runoff events and sediment transport |
| Life | 4,539.9999 Myr | 100 yr | Recent local ecology and seasonal response |

**Life** is a magnified view of recent change. Vegetation has already been evolving for much of the simulated history. The fine ecological integration normally covers 100,000 years. To watch it from the start, open **Local extract**, reset to the present and press Play. Uncheck **Auto zoom** to scrub without moving to finer scales. The blue profile plots grounded ice above the present baseline. Hover over the date to see both ways of measuring time.

## How data travel between scales

1. Use the same age for the stellar ramp and the cooling planet. Split early thermal steps around impacts. Keep crater relief, weaknesses and the resulting heat field at the start of plate transport.
2. Advect rock, calculate convergence and subduction, apply cold return, solve for mantle flow and transport heat. Average basal shear over each plate to change its rotation. Subdivide transport according to plate speed. A fast edge can have several remaps per 5 Myr step. Evaluate persistent collisions and rifts before the next motion increment.
3. At synchronized dates sample signed heights at the 642 shared sites. Evolve moisture, ice, runoff, soil, vegetation, erosion and deposits between samples. Transfer changes back to the moving crust for the next interval. The same [exchange schedule](docs/plates/README.md) runs with and without a viewer. Use mean rates for short events in deep time. Resolve the last million years more finely. Save climate and surface history independently of camera position.
4. Calculate dated boundary forcing for finer planet-fixed tiles. Refine the present catchment and channel network at higher resolution. Distribute local rainfall, ice and ecological changes over the relevant window. Use shared parent terrain, receiver conditions and deterministic replay when changing extracts.

The global solution covers the full duration. Detail is bounded in time and space. Local views use approximations to historical conditions and cannot recover every old valley, flood or upstream boundary. See [model decisions](DECISIONS.md) and [measured checks](VERIFICATION.md).

## Tenets

- Keep reproducible seeds, cross-engine parity, material and water budgets, coordinate invariance, spacing-independent vector output and bounded memory. Track heat exchanges and numerical remapping separately.
- Retain the k=7 tectonic mesh, k=8 visual and drainage mesh and fixed planetary cube orientation. Use a smaller 3D shell and surface grid for long histories.
- Discovering a place must never alter the planet's future. Additional viewer-driven refinement stays local. A future globally scheduled refinement could return area- and time-integrated fluxes by replacing the corresponding coarse flux at synchronization points.
- Marker names and count, numerical timestep limits, orbital bands, cooling law and rheology remain revisable. The end of formation is currently a prescribed model boundary. The population of glacial peaks is an outcome of the recent model.

## Reproducible checks

Run `npm run test:clock` for date inversion and continuous rates. Run `cargo test --release -p planet-solvers shared_clock_feedback -- --nocapture` to compare the same world with cold return or basal drag disabled. In **Interior** or **Cutaway**, blue and gold identify different thermal anomalies at the same depth. Reverse seek to check that they follow the physical date.

The original references on [interacting Earth-system scales](https://www.nationalacademies.org/read/25761/chapter/3) and [coupled landscape evolution](https://www.nature.com/articles/s41467-022-31903-2) motivated the design. This implementation uses reduced physics.
