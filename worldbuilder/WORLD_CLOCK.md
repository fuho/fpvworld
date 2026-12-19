# One planet, many time scales

Design proposal for review, written alongside 6.2.1. The live workbook still plays seven process windows. The [mantle experiment](crates/solvers/examples/mantle.rs) runs separately.

## The gap in Atlas

Take the defaults literally. Atlas is 4,540 Myr old. Origin describes ages 0–100 Myr. Its last sample would be 4,440 Myr before present. Plates starts 1,200 Myr before present. **3,240 Myr have no intervening simulation.** The current renderer blends two surfaces across that gap. The next four windows all end at the present. The last window starts counting up from zero again.

| Window | What 6.2.1 actually does | What a shared clock would show |
|---|---|---|
| Origin | 12 cooling samples, impacts, derived composition and spin. The cooled impact relief and weakness seed the first plate state. | An early interval on the planet clock. As melt decreases, exchange heat and material with a growing lithosphere. |
| Plates | Rotate columns, evaluate contacts and uplift, solve reservoirs at saved ages. | Continue evolving throughout the solid planet's history. Change the step to limit travel per step. |
| Ice | Run a prescribed advance and retreat through 12 reservoir states with a maximum at 21 ka. | Respond repeatedly to insolation, atmosphere, elevation and available moisture. Carry ice forward between steps. |
| Basins and Valleys | Two terrain refinement passes. The two 10 kyr labels are illustrative. | Two resolutions of drainage and sediment transport over the same dates. |
| Floods | A 1 kyr illustration of a set of runoff and slope events. | Resolve storms and landslides with short steps inside the basin history. |
| Life | A configurable integration duration, then seasonal display. | Vegetation, soil, water, fire and sediment evolve during the selected interval. Life here means local ecology, not the emergence of life. |

These processes can overlap whenever their prerequisites exist. A molten surface cannot host the same rivers and soil as a temperate continent. A global five-million-year update need not include a separate computation for every storm. The [National Academies overview](https://www.nationalacademies.org/read/25761/chapter/3) describes the range of interacting Earth-system scales. [A coupled landscape model](https://www.nature.com/articles/s41467-022-31903-2) illustrates the use of changing tectonics, rainfall and sea level to drive erosion, deposition and routing.

## What is binding and what can change

| Source | Decision | Recommendation |
|---|---|---|
| Explicit project invariants | Determinism across engines, conserved reservoirs and active-core budgets, the same answer at a coordinate across extracts, spacing-independent vectors, bounded memory and exports, disclosed approximations | Keep. Add a heat budget before feeding mantle results into production. |
| Locked V6 configuration | k=7 tectonic records, k=8 visual and drainage mesh, fixed planetary cube orientation, old descriptors readable | A lower-resolution interior can coexist with these choices. Version any change to generated geography. |
| [V6-12](../docs/worldbuilder-v6-spec.md) | Persistent logarithmic timeline, continuous playback, reversible seeking, process markers and handoffs | Keep the controls. Markers can focus on a process and change time magnification without resetting the date. |
| Implementation choices | Separate clocks, one ice excursion, fixed post-formation heat proxy, a fixed eruption interval, terrain passes that mostly communicate in one direction | Revisit. The 100 Myr and 1,200 Myr defaults and 21 ka maximum do not establish physical laws. |
| Implementation choices | The visible region determines where to spend extra computation | Keep for detail. Camera motion must never decide the planet's future. |

## Proposed integration sequence

1. **One date.** Store time since formation, with a second display for time before present. One versioned world state includes reservoir masses, mantle temperature, crust, surface elevation, ice, drainage and long-lived soil and vegetation fields. Preserve an explicit experimental mode for replaying a time span longer than the planet age. Label unsolved gaps.
2. **Different steps.** Advance the global shell and plates in bounded increments. Climate, ice, discharge, erosion and sediment exchange run on shorter steps or use integrated rates over the same interval. A collision, opening seaway or large ice change can split the next interval. Average short events into mass and energy transfers for the next slow update.
3. **First two-way experiment.** Return cold slab anomalies and lithospheric heat loss to the mantle. Use the resulting flow and temperature to change basal traction, thermal support, melt and rifting. Replace the overlapping slab-pull proxy to avoid counting the same force twice. Compare prescribed, one-way and two-way runs at identical seeds. Require bounded heat error, speed distributions, response lag and a resolution study before selecting a default.
4. **Zoom through history.** A detailed patch needs a series of boundary conditions, including temperature, precipitation, sediment and inflow from upstream catchments. Restore a dated checkpoint and replay into finer, planet-fixed tiles with shared edges and upstream support. A single modern heightmap cannot reconstruct buried channels or glacial erosion.
5. **Preserve local invariance.** Global feedback comes from a deterministic planet-wide calculation or a physically chosen refinement schedule shared by every run. Viewer-requested extra detail remains local. Where refinement does feed back, replace the parent flux by the area- and time-integrated child flux at synchronization points. Never add both. Test the same site visited in opposite orders, at different zooms, headings and output spacings.
6. **Keep the UI honest.** Seeking a date should show all available layers for that date. Keep the date fixed while changing layers or scale. Clearly label averaged forcing, interpolated fields, unsolved intervals and local calculations still in progress. Store sparse checkpoints and deterministic events rather than every intermediate state.

A useful acceptance case is a mountain range rising under a wet wind. At a single date, a new rain shadow should alter the glacier and river catchments. Eroded rock must appear in storage or leave the domain. The local valley should inherit that history regardless of whether the user visited it earlier.
