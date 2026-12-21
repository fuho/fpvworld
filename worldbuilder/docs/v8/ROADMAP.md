# WorldBuilder V8 — Research, Diagnosis & Roadmap

This document preserves the V7.3.1 forensic diagnosis, astrophysical formation model, and complete V8 milestone plan in Git so they stay grounded across sessions and context compactions.

---

## 1. V7.3.1 Forensic Diagnosis ("Fluid Taffy" Crust & Realism Gaps)

Analysis of V7.3.1 renders and solver code (`global.rs`, `global/transport.rs`, `global/front.rs`, `global/events.rs`, `global/connect.rs`, `mantle.rs`, `preplanet.rs`, `history.rs`, `water.rs`, `water/drainage.rs`, `water/incision.rs`) identified the core causes behind planets looking overly fluid, smeared, or artificial:

1. **Eulerian scatter-remap diffusion (`global/transport.rs`):**
   - Continental crust undergoes ~613 barycentric scatter-remaps per Gyr (~2,500–3,000 over 4.54 Gyr) on the `k = 7` icosahedral mesh.
   - Repeated interpolation acts as strong numerical viscosity, rounding sharp faulted coastlines, rifts, and sutures into smooth "taffy" blobs.
2. **Single scalar `root` instead of rheological layers (`global.rs`):**
   - The crust is represented by a single scalar thickness without separate brittle upper crust, ductile lower crust, felsic/mafic composition, or cold depleted Archean craton keels.
   - As a result, continents deform uniformly instead of locking rigid craton interiors while localizing strain along weak orogenic belts and rifts.
3. **Global volume teleportation (`self.deep` in `global.rs` / `front.rs`):**
   - Crustal area/volume balancing uses a global reservoir (`self.deep`) that inflates aging passive margins and continental bridges non-locally rather than conserving mass strictly along local convergence, arc, and rift boundaries.
4. **Missing iconic planetary tectonic fabrics:**
   - No localized island-arc magmatism above subducting slabs.
   - No terrane accretion along active margins.
   - No stepped rifting with microcontinent calving (East African / North Atlantic style).
   - No oceanic ridge-transform fracture zone offsets (sawtooth mid-ocean ridges).
5. **Universal coastal flattening (`grade_margins`):**
   - Post-processing flattens coastal relief globally, erasing steep active-margin mountain fronts, fjords, and trench-arc contrasts.
6. **Hydrological artifacts (`water/incision.rs` & drainage):**
   - Fluvial incision caps out after ~10 Myr, leaving ~11% interior "cyan lake pox" instead of progressively breaching sills into integrated alluvial basins.
   - Hex-edge flow routing biases continental rivers toward straight segments rather than natural meandering D∞ triangular-face flow paths.
7. **Artificial `100 Myr` wall (`preplanet.rs` vs `global.rs`):**
   - Early accretion, magma ocean, core segregation, and steam rainout live behind a hard `100 Myr` cutover before plate tectonics begins, rather than running as one continuous physical evolution from nebula to present day.

---

## 2. One Continuous Astrophysical Formation Model

V8 replaces the disjoint "magic planet" startup with a single continuous, seeded, deterministic process:

1. **Collapsing Protostellar Nebula (`-100 → -74 Myr`):**
   - Frame 0 begins as a 3D swirling gas/dust cloud around a young protostar with **zero pre-formed planets**.
   - Angular momentum conservation flattens vertical cloud thickness into an equatorial protoplanetary disk; radial pressure bumps sharpen into ALMA-style concentric dust rings.
2. **Rubble-Pile Nucleation & Pebble Accretion (`-74 → -45 Myr`):**
   - Irregular rubble-pile planetesimal seeds nucleate inside the rings (rock/iron inside the snow line, water-ice rich outside).
   - Sticky icy pebbles outside the snow line grow outer cores fast enough to capture H/He envelopes before gas disperses, forming **circumplanetary dust planes** that cool into **icy ring systems**.
3. **Chaotic Giant Impacts, Magma Oceans & Relaxation (`-45 → -4 Myr`):**
   - As nebula gas thins, eccentricity damping falls and orbits cross.
   - Embryos collide violently, throwing ballistic glowing ejecta plumes and rare incandescent **silicate debris disks**.
   - Self-gravity and impact heating hydrostatically relax lumpy protoplanets toward spheroids while iron sinks toward the core and volatiles remain in the interior/envelope.
4. **Cleared Young System & Live Orbit (`t = 0 → +∞`):**
   - Minor scraps are demoted back into the planetesimal swarm; surviving worlds orbit continuously past `0` at `1.0 yr/min`.
   - The user inspects the star and every surviving planet (including giants and ringed worlds), then **explicitly picks a rocky planet and clicks Simulate** before advancing into planetary geology.
5. **Continuous Planetary Evolution (`0 → 4.54 Gyr`, Milestones 2–4):**
   - Adaptive stepping carries the chosen planet smoothly through decaying bombardment, core differentiation, magma ocean solidification, steam→liquid rainout, emergent stagnant/plume-lid → mobile-lid tectonics, Archean craton nucleation, brittle-over-ductile crustal transport, and coupled fluvial/isostatic landscape evolution.

---

## 3. Determinism & Engineering Invariants

- **Cross-platform determinism:** Every Rust solver uses `libm` and `planet_math` exclusively, with **zero `HashMap` iteration** or platform-dependent RNG, guaranteeing bit-for-bit parity across native, single-threaded WASM, and 6-threaded WASM.
- **Seed & parameter driven:** Every star, disk, planet, impact, continent, and river emerges deterministically from `master_seed` and `PARAMS`.
- **Single-branch safety:** Work lives on branch `worldbuilder-v8` (branched from `5aea7d8`). Pre-existing uncommitted `master` changes (e.g. `frontend/`, `rust/`, `worldbuilder/crates/living/`, `worldbuilder/src/living/`, `crates/solvers/examples/origin_probe.rs`) are never reverted or modified.
- **Cache namespacing:** World BLAKE3 key prefix bumped to `b"worldbuilder-8.0.0"`, OPFS dir `"worldbuilder-v8"`, manifest `"model_revision": "8.0.0"`.

---

## 4. Complete Milestone Blueprint

### Milestone 1 — Protoplanetary Disk Engine & System Picker (Done)
- `worldbuilder/crates/core/src/lib.rs`: added `origins.disk_mass` (`1.0`, `0.2..=4.0`) and `origins.planet_index` (`-1.0`, `-1.0..=15.0`); bumped cache key to `worldbuilder-8.0.0`.
- `worldbuilder/crates/solvers/src/disk.rs`: deterministic 2.5D symplectic N-body + 1D radial gas/dust disk solver with `planet_math::{seed, mix}` cache key and packed binary animation frames.
- `worldbuilder/crates/export/src/lib.rs` & `worldbuilder/crates/wasm/src/lib.rs`: `effective_world`, lazy-cached `disk`, `active_planet`, `Studio::disk_summary()`, `Studio::disk_frames()`.
- `worldbuilder/src/system.ts`, `system.css`, `worker.ts`, `worker-client.ts`, `origins.ts`, `ui/panels.ts`, `main.ts`: live solar-centric WebGL2 view, dedicated single-thread `diskWorker`, `resetWorker()` on planet commit, `wb:new-seed` integration.

### Milestone 1.5 — Realism, Early-History Pacing, RESPA Orbits & Stage Gating (Done)
- **Visual realism:** muted ALMA-style dust/gas disk, zero square particles (parameterized circular airy-disk/grain shaders), molten basaltic-slag cooling shader, tilted multi-band rings with planet-cast geometric shadows, fading `selectRing` on close-up.
- **Early-history timeline (`-100 → 0 Myr`):** collapsing 3D protostellar nebula with **zero embryos at Frame 0**, ring sharpening by `-74 Myr`, staggered rubble-pile nucleation (`-76 → -58 Myr`), sustained gas phase for giant-core & circumplanetary-disk formation, chaotic impacts `-45 → -5 Myr`, gradual clearing `-18 → -4 Myr`, rare fast-settling silicate debris disks (`mass_ratio >= 0.16`, `tau = 12 Myr`).
- **Outer planet orbital speed:** RESPA multi-timestep symplectic integrator (`ORB_GM_SCALE = 64.0`, `sim_dt = 0.90 * dt_myr`, 4 outer mutual steps × 12 inner central-star micro-steps) + `settled_kepler` (64 symmetric Velocity Verlet steps) so outermost planets complete multiple full orbits during formation with exact `C⁰`/`C¹` continuity across the N-body→Kepler handoff (`joinMyr ≈ -2.30 Myr`) and `t = 0`.
- **UX, true-scale toggle & stage gating:** Star (`-1`) selected by default; clean Host Star Inspector card (no redundant "Overview camera" or "Inspect Planet" buttons); animated `Not to scale ↔ True 1:1` toggle with dynamic near-plane scaling; unified `C²`-smooth log-rate speed curve (`Myr/s → kyr/s → yr/s → 1.0 yr/min`); planetary geology solver gated until the user selects a rocky planet and clicks Simulate (or Skip).
- **Verification:** `cargo fmt`, `clippy`, `disk::` release tests, `build-wasm.sh`, `tsc`, `vite build`, `tests/system.mjs`, `tests/clock.mjs`, `tests/preview.mjs`, and visual screenshot review all passed.

### Milestone 2 — Unified Continuous Planetary Timeline (`0 → 4.54 Gyr`) (Done)
- **Goal:** Eliminated V7's hard `100 Myr` cutover between `preplanet.rs` and `global.rs` so planetary evolution runs as one continuous physical clock (`0 → planet.age_gyr`, 100 full-resolution frames `< 100 MB` archive) seeded directly by the chosen `DiskPlanet`.
- **Key files:** `crates/solvers/src/preplanet.rs`, `crates/solvers/src/mantle.rs`, `crates/solvers/src/water.rs`, `crates/solvers/src/history.rs`, `crates/solvers/src/global/transport.rs`, `crates/solvers/src/global.rs`, `crates/wasm/src/progress.rs`, `crates/export/src/statistics.rs`, `src/clock.ts`, `src/timeline.ts`, `src/globe.ts`, `src/view.ts`, `src/review.ts`, `src/origins.ts`, `src/style.css`, `tests/timeline.mjs`.
- **Implemented physics:**
  - **Continuous decaying bombardment (`preplanet.rs`):** early accretion sweep (`τ₁ = 35 Myr`) + residual clearing tail (`τ₂ = 220 Myr`) + modest resonant LHB wave (`~380–620 Myr`) across `0 → 1400 Myr` with exact prefix invariance for young worlds, `water_share` late-veneer volatile delivery, and magma-damped live cratering via `apply_impact()` (`14` late strikes after `100 Myr` on default `"atlas"`).
  - **Progressive core segregation & unified mantle ledger (`mantle.rs`):** `MantleForcing`, `core_progress` (`0.35 → 1.000`), `inner_core_frac`, gravitational `differentiation` heating, `tidal` heating, two-component `Al-26` + `U/Th/K` radiogenic heating, and lid-regime surface heat flux (`0.62×` stagnant, `1.0×` mobile, `2.8×` magma ocean). Closed energy ledger: `max_relative_error = 1.56e-13`.
  - **Conserved steam ↔ liquid water inventory (`water.rs` & `history.rs`):** `Budget.steam_m3` tracked in `Budget::accounted_m3()`, physical volatile endowment via `target_volume_m3()`, `equilibrate_with_steam()`, pressure-dependent condensation curve `T_cond`, and `temp_offset_c` in `Surface::advance` (`water_residual = 0.0` across habitable and runaway-steam worlds).
  - **Emergent lid regime & Archean cratons (`global.rs` & `transport.rs`):** convective vs hydrated/damaged lithospheric yield-stress criterion (`tau_yield = 1.18`, `tau_buoyancy = 95 Myr`) with `craton` keel maturation and transport. Default `"atlas"` produces `magma_solid = 94 Myr`, `ocean_rainout = 94 Myr`, `tectonic_onset = 216.7 Myr`, `regime = 3 (MobileLid)`, `craton_area_frac = 0.332`, `cov = 0.711`, `13` glacial peaks; dry (`ocean_frac = 0`) and Mars-sized (`0.11 M⊕`) worlds remain in emergent `PlumeLid` (`onset = None, mobility = 0.000`); `0.45 AU` runaway steam world conserves 100% water as steam (`cov = 0.000, water_res = 0.0`).
  - **Continuous UI & visual polish:** single continuous playback over `frames[]` (zero `genesis` split mode), growing `outerCore` in cutaway, steam cloud boost, continuous late-impact shockwaves, photorealistic basaltic-slag magma ocean shader, non-overlapping `#impactStatus` / `#pastEnergy` badges, and `#lock` enabled at any age.
- **Verification:** `cargo fmt`, `clippy -D warnings` (0 warnings), `planet-core` (8/8), `planet-export` (13/13 + `current.rs` 3/3), `planet-solvers` (95/95), `planet-topology` (3/3), `build-wasm.sh`, `tsc --noEmit`, `vite build`, `tests/clock.mjs`, `tests/timeline.mjs` (`99 → 101 Myr` continuity `dMelt = 0.0087`, `dMobility = 9.9e-7`, `meanRgbDelta = 5.14`), and 4 epoch screenshots inspected (`v8-m2-magma-5myr.png`, `v8-m2-rainout-95myr.png`, `v8-m2-plume-260myr.png`, `v8-m2-present-4540myr.png`).

### Milestone 3 — Brittle-over-Ductile Crust & Non-Diffusive Lagrangian Transport (Done)
- **Goal:** Eliminated the V7 "fluid taffy" smear look and produced crisp, geologically authentic continents, arcs, rifts, sutures, and seafloor fabric.
- **Key files:** `crates/topology/src/ico.rs`, `crates/solvers/src/global/transport.rs`, `crates/solvers/src/global/events.rs`, `crates/solvers/src/global.rs`, `crates/solvers/src/history.rs`, `crates/export/src/statistics.rs`.
- **Implemented physics & optimizations:**
  - **Non-diffusive Lagrangian parcel (PIC/FLIP) transport (`transport.rs`):** rigid-body parcel rotation on the icosphere with exact adjoint `sync_grid_deltas` conserving `upper_km`, `lower_km`, `upper_km * craton`, and `upper_km * felsic` to machine precision; reusable zero-allocation scratch buffers, O(hot) `relax_nappes`, clean-substep sync skipping, and exact 4-ary `Globe::locate_hint` (`ico.rs`) cutting full `planet-solvers` runtime from `155.2s → 103.5s`.
  - **Brittle-over-ductile layered crust:** split scalar `root` into `upper_km`, `lower_km`, `felsic`, `strain`, `fracture`, and depleted Archean `craton` keels; upper-crustal mass-weighted (`u_mass`) projection and conservative `craton`/`felsic` advection in `stretch` and `relax_nappes` (`> 46 km` fold-and-thrust escape); strictly local non-cratonic `lower_km`-only eclogite delamination (`> 58/64 km`).
  - **Local tectonics & seafloor fabric:** removed global `self.deep` volume teleporter (`deep_crust_km3 = 0`); added local island-arc / continental-arc magmatism above subducting slabs (conserving `upper_km * craton`), buoyant terrane accretion, craton-avoiding stepped rifting with 30% microcontinent calving (`events.rs`), earlier continental suturing (`threshold = 45..100, load > 28`), stronger continental collision braking (`1.35`), and Euler small-circle oceanic ridge-transform fracture zones.
- **Verified metrics (`"atlas"`):**
  - `k = 5` preview solver (`planet-solvers`): `deep = 0`, `arc = 1.466e9 km³`, `craton_growth = 5.511e9 km³`, `sunk = 8.542e7 km³`, `budget_err = 4.31e-14`, `craton_area_frac = 0.362`, `cont_frac = 0.311`, `max_root = 61.9 km`, `cov = 0.691`, `fz_frac = 0.223`, `p95_edge_km = 29.27 km`, `regime = 3`, `mob = 0.653`, `water_res = 0.0`, `mantle_err = 1.55e-13`.
  - `k = 7` full-res WASM (`4.54 Gyr`): `deep = 0`, `arc = 3.294e8 km³`, `craton_area_frac = 0.204`, `fz_frac = 0.255`, `max_root = 69.74 km`, `regime = 3`, `mob = 0.754`, `water_res = 0.0`.
- **Verification:** `cargo fmt`, `clippy -D warnings` (0 warnings across 5 crates), `planet-core` (8/8), `planet-topology` (4/4), `planet-solvers` (97/97 in `103.49s`), `planet-export` (13/13 + `current.rs` 3/3), `build-wasm.sh`, `tsc --noEmit`, `vite build`, `tests/clock.mjs`, `tests/timeline.mjs` (`99→101 Myr` `dMelt = 0.0087`, `dMobility = 1.68e-4`, `meanRgbDelta = 5.19`), `tests/system.mjs`, `tests/preview.mjs` (all 17 widths), and visual audit of `v8-m3-present-4540myr.png`, `v8-m3-thickness.png`, and `v8-m3-seafloor-age.png`.

### Milestone 4 — Hydro-Isostasy, Elastic Flexure, Alluvial Basins & D∞ Rivers (Done)
- **Goal:** Fix coastal flattening, interior "cyan lake pox", and straight hex-edge rivers; validate across a 32-world Earth audit and full-res `k=7→8` audit.
- **Key files:** `crates/solvers/src/global/flexure.rs`, `crates/solvers/src/water.rs`, `crates/solvers/src/water/drainage.rs`, `crates/solvers/src/water/incision.rs`, `crates/solvers/src/global.rs`, `crates/solvers/src/flood.rs`, `crates/solvers/examples/v8_audit.rs`, `crates/export/tests/current.rs`, `docs/v8/EARTH_AUDIT.md`.
- **Implemented physics:**
  - **Hydro-isostasy & age-dependent elastic lithosphere flexure (`global/flexure.rs`):** separated localized loads (volcanic edifices, orogenic thrust belts, grounded ice — conservative two-stage filter generating moats + peripheral forebulges) from broad ocean water loading (`forebulge = false` monotonic hydro-isostatic downwarping, preventing coastal rim bathtubs).
  - **McKenzie passive-margin apron & river-fed prograding shelves (`global.rs`, `water.rs`):** sub-grid rifted passive-margin basement apron (300 km geodesic decay, zero effect on active trenches or crustal budget) plus geodesic-distance prograding clinoform passive-margin shelves, nearshore-restricted longshore spreading, 350 m alluvial depression trapping, and distal submarine-canyon turbidite overflow.
  - **Resolution-independent climate, craton calming & pit-free refinement (`global.rs`):** scaled convective moisture depletion/precipitation by `(223 / spacing_km)^0.38` so `k=7` land rainfall matches `k=5`; attenuated high-frequency noise on mature cratons; snapshotted `original` elevations before midpoint scarp/arc/shield bumps during `k=7→8` refinement.
  - **D∞ routing, trunk-to-sea sill breaching & monotone salt-basin grading (`water/drainage.rs`, `water/incision.rs`):** deterministic cycle-free Tarboton (1997) D∞ steepest-descent routing feeding river centrelines and Hermite tangents; 5-ring / 96-cell delta fan BFS + volume-conserving deep-ocean turbidite overflow; trunk-to-sea `is_sill` propagation (`~1,800 km`, `sill_boost = 18.0`) with exposed headward knickpoint migration through shallow (`< 120 m`) humid lake rims over `168 Myr`; monotone rim-donor playa/pediment grading (`<= 220 m`, strictly never mining below `spill`, with `snap_spill` rounding).
- **Verified Earth audit metrics ([EARTH_AUDIT.md](EARTH_AUDIT.md)):**
  - **32-world preview (`k=5→6`):** `land_pct = 23.83%`, `median_land_m = 357.3 m`, `low_500m_pct = 66.81%`, `shelf_200m_pct = 10.82%`, `lakes_pct = 1.51%` (max `3.98%`; `humid = 0.78%`, `salt = 0.73%`), `craton_pct = 40.17%`, `uphill = 0`, `bad_rank = 0`, `mobile_lid = 32/32`, `max_budget_err = 5.66e-14`, `max_water_res = 2.08e-16`, `max_mantle_err = 2.60e-13`.
  - **3-world full-res (`k=7→8`: `12480b49c841d18d`, `atlas`, `c70c5b1604a56c1c`):** `land_pct = 17.72%`, `median_land_m = 594.0 m` (down from `1,433.4 m`), `low_500m_pct = 39.96%` (up from `14.16%`), `shelf_200m_pct = 7.21%` (up from `2.01%`), `lakes_pct = 1.97%` (down from `10.16%`; `humid = 1.28%`, `salt = 0.69%`), `craton_pct = 20.38%`, `uphill = 0`, `bad_rank = 0`, `mobile_lid = 3/3`, `max_budget_err = 9.01e-12`, `max_water_res = 1.95e-16`, `max_mantle_err = 2.11e-13`.
- **Verification:** `cargo fmt --all`, `clippy -D warnings` (0 warnings across 5 crates), `planet-core` (8/8), `planet-topology` (4/4), `planet-solvers` (103/103), `planet-export` (13/13 + `current.rs` 3/3), `build-wasm.sh`, `tsc --noEmit`, `vite build` (`874 ms`), `tests/clock.mjs`, `tests/timeline.mjs` (`99→101 Myr` `dMelt = 0.0087`, `dMobility = 1.68e-4`, `meanRgbDelta = 4.96`), `tests/system.mjs`, `tests/preview.mjs` (all 17 widths), and visual audit of `v8-m4-present-4540myr.png`, `v8-m4-elevation.png`, and `v8-m4-weather-rivers.png`.
