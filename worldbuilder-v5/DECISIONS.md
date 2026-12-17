# WorldBuilder V5 · planet creation review

Baseline 217debd. The six tabs mix model inputs, time slices and progressively smaller map footprints. A user can jump into a valley without knowing what the star, plates or runoff contributed. The following is the working checklist. Each implementation commit records its scope below.

## Findings and plan

- Origins. Put stellar and orbital conditions before geology. Show the incident energy range, year, temperature balance and lifetime estimate. Flag impossible or extrapolated combinations. Keep fantasy inputs available. Replace the uncalibrated “habitable” bar.
- Climate. Average irradiance over eccentric orbits. Treat complementary obliquities consistently. Make the annual latitude gradient sensitive to high tilt. Reconcile seasonal endpoints with advected temperature. Use the same gradient in the ice budget and globe preview.
- Geology. Connect planetary age to mantle activity. Prevent inactive boundaries from creating fresh crust. Distinguish spreading, transform motion and convergence. Review slope units, glacial transport and inherited relief.
- Life. Carry local elevation into temperature. Model growing season, available light, drought and inundation. Stop dry planets producing vegetation from baseline moisture. Separate sterile substrate from actual biomass. Make fire risk stable across time subdivisions.
- Scale. Expose the finer drainage network. Increase terrain display sampling with each map. Separate simulation cells, preview sampling and output pixels. Show the physical footprint and cost before export. Validate the same rounded grid as Rust.
- Exploration. Explain each transition, let users inspect the selected site and follow water, show only usable layers with interpretable keys, and make experiments reversible. Review stale results, keyboard operation and narrow screens.

## Alternatives set aside

- A seventh mandatory setup page would disrupt direct navigation, existing descriptors and muscle memory. Keep the six landmarks. Put initial conditions in the first one.
- Increasing the entire planet to metre spacing would require hundreds of trillions of cells. Preserve the tiled hierarchy and refine the selected footprint. Extra display samples alone cannot add physical detail.
- A full stellar evolution track, N-body integration, atmospheric escape and a species-level ecosystem need new state and calibration. Use bounded, documented proxies where they can inform a decision. Avoid declaring a planet habitable from temperature alone.
- Keep plate duration independent of planet age for controlled experiments and old recipes. Warn when the interval predates formation.
