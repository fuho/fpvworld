# WorldBuilder V6 — Engineering Change Specification

**Revision:** `6.0` (draft specification)
**Baseline:** `codex/worldbuilder-v5` (`a94ca4f`, Revision `5.2`, ~14,711 lines across 7 Rust crates + TypeScript/Three.js workbook)
**Companion Architecture Study:** [worldbuilder-v5-study.html](worldbuilder-v5-study.html)

---

## 0. Baseline, Migration Policy & Non-Negotiable Invariants

### Workspace & Branch Policy
- Create a fresh `worldbuilder-v6` branch/worktree from `codex/worldbuilder-v5` (`a94ca4f`).
- **Do NOT modify** `~/.codex/worktrees/worldbuilder-v5/` directly; preserve it as the immutable Revision `5.2` reference baseline for visual, numerical, and performance comparisons.

### Schema & Cache Migration
- Bump descriptor schema to `schema_version: 3`.
- Bump BLAKE3 terrain/history cache namespace from `"worldbuilder-5.2"` to `"worldbuilder-6.0"`.
- Maintain backward-compatible parsing for `schema_version: 1` and `2` descriptors (normalizing missing V6 fields to defaults, including `examples/*.json`), with documented regeneration and updated output digests.

### Non-Negotiable V6 Invariants
Every phase and commit must preserve the following invariants:
1. **Cross-engine bit-exact parity:** Pure-Rust `libm` for all transcendentals (no OS `libm` or JS `Math` in solvers), pure-Rust `blake3` + SplitMix64 `mix()` RNG keyed deterministically by `(stage, TileId)`, `serde_json` `float_roundtrip`, and order-invariant disjoint chunk parallelism (`planet_core::rows()`). Single-threaded WASM, 6-threaded WASM atomics, and native `planet-cli` must match byte-for-byte with identical `manifest.json` BLAKE3 digests.
2. **Mass conservation:** Global liquid-equivalent water budget (`total_m3 = ocean_m3 + land_ice_m3 + snow_m3`) conserved to `< 1e-9` across geological epochs and glacial cycles; Stage 5 active-core `column_budget()` (bedrock + sediment + humus ± atmospheric exchange ± apron flux) conserved to `≤ 2e-7` relative error.
3. **Local invariance & vector independence:** Changing the extract's width, height, or heading must leave the terrain elevation/channels at a given planetary coordinate unchanged (`export::invariant`). `hydrology_vectors.geojson` is derived from canonical Stage 5 tiles and must remain identical regardless of output raster spacing (`vectors_are_independent_of_raster_spacing`).
4. **Memory & export ceilings:** Support up to `32,000,000` output pixels (`65,536` max per side, `2,000 km` max span, `0.25–5,000 m` spacing) while keeping WASM linear heap `< 1.2 GB` (baseline stress test `3 × 10 km @ 1 m` = `1.025 GB` WASM heap).
5. **Epistemic honesty:** Document every reduced proxy, approximation, unverified platform target, and benchmark measurement separately in `DECISIONS.md` and `VERIFICATION.md`. Never claim exact physics where a bounded proxy is used.

### Locked Design Decisions
- **IV.1 — Global Resolution Strategy: Option A.** Keep Stage 1 tectonic history keyframes at `k=7` (`163,842` cells, upsampled on GPU) rather than quadrupling tectonic RAM/compute to native `k=8`, while rendering the Stage 1/2 globe on a **`k=8` (`655,362`-cell, ~28 km) visual mesh** (or GPU cubed-sphere height/normal/coastline map driven by `k=8` drainage, fault scarps, and volcanic chains) to eliminate generic shader FBM mush (`detail * 480`).
- **V.1 — Topological Singularities (`12` pentagons & `8` cube corners):**
  - *Icosahedral pentagons (`crates/topology/src/ico.rs`):* Normalize `edge[i]` boundary force sums in `tectonics()` by `6 / degree` (`g.near(i).count()`). No icosahedron rotation needed.
  - *Cubed-sphere 3-valence corners (`crates/topology/src/lib.rs`):* After Stage 1 completes, deterministically compute a **planet-fixed SO(3) rotation matrix `R_cube`** (searching a fixed Fibonacci/icosahedral orientation grid) that places all **8 cube corners into deep ocean**, maximizing minimum distance to land/high-discharge rivers. Serialize `R_cube` in `manifest.json`. **Never** rotate `R_cube` per local extract pan/focus (doing so would break `export::invariant` and invalidate cached tiles). Retain an upgraded `missing_corners()` + per-cell metric fallback for 0% ocean / all-land worlds.

---

## 1. Pillar I — Pre-Planetary Formation & Deep-Time Tectonics

### V6-01 · Pre-Planetary Formation Stage (`Stage -1 / origins.accretion.v1`)
- **Motivation:** V5 treats `ocean_frac`, `core_iron_fraction`, `axial_tilt_deg`, `rotation_period_hr`, and `mantle_heat_mult` as disconnected sliders rather than emergent outcomes of planet formation.
- **Scope:** `crates/core/src/lib.rs`, `crates/solvers/src/preplanet.rs` (new), `src/origins.ts`.
- **Specification:**
  - Add Stage `-1` (`origins.accretion.v1`) parameterized by stellar metallicity, disk snow-line distance / volatile delivery, giant-impactor event (mass/angle/energy setting obliquity, rotation period, iron core fraction, optional moon/tidal factor), late bombardment flux, and radiogenic budget (`²⁶Al`, `U/Th/K`).
  - Derive default values for Stage 0 inputs (`core_iron_fraction`, `ocean_frac`, `axial_tilt_deg`, `rotation_period_hr`, `mantle_heat_mult`) from Stage `-1`; explicit Stage 0 user overrides (`override.*` or explicit values) continue to win.
  - Generate an animated Hadean magma-ocean cooling phase and primordial mega-impact basins that seed Stage 1 `tick=0` crustal thickness, starting relief, and lithospheric weakness zones.
- **Acceptance Criteria:**
  - 100% deterministic from `master_seed`.
  - Overriding any derived Stage 0 parameter cleanly decouples it from Stage `-1` without mutating other derived fields.
  - Emits cooling + bombardment keyframes feeding directly into Stage 1 `tick=0` and the unified timeline (`V6-12`).

### V6-02 · Dynamic Plate Kinematics & Longer History
- **Motivation:** In V5 (`crates/solvers/src/global.rs`), `drift` is precomputed once at `tick=0`, so plates slide along rigid streamlines and cannot split, suture, or jam over multi-Gyr runs. Keyframes are capped at `100` uncompressed `6 B/cell` frames (`98.3 MB` at `k=7`).
- **Scope:** `crates/solvers/src/global.rs`, `crates/solvers/src/water.rs`, `crates/wasm/src/progress.rs`, `src/main.ts` (or `src/timeline.ts`).
- **Specification:**
  - Replace frozen `tick=0` Euler drift with evolving plate kinematics: continental collision deceleration/stalling/suturing, supercontinent insulation + rifting/plate splitting, and seafloor-age-dependent ocean basin volume tracking for eustatic sea-level change.
  - Encode geological keyframes as delta-compressed frames and stream chunks to/from OPFS (`worldbuilder-v6/`) to support `250+` keyframes cleanly.
  - Keep `tectonics.age_myr` configurable up to the `1,000,000 Myr` safety guard (and warn when predating `planet.age_gyr`).
- **Acceptance Criteria:**
  - Unit test confirms plate Euler velocities/topology measurably evolve (stall or split) during multi-Gyr collision/supercontinent cycles.
  - Total water mass (`total_m3`) remains conserved to `< 1e-9` at every sampled keyframe.
  - A 250-frame history stays `< 120 MB` active JS/WASM heap via OPFS streaming.

### V6-03 · Coupled Deep-Time Climate & Intermediate Glacial States
- **Motivation:** V5 holds `greenhouse_warming_c` fixed across billions of years (causing rigid freeze-over under 70% faint-young-Sun forcing), runs `equilibrate()` using an analytical latitudinal curve rather than atmospheric transport, and linearly interpolates LGM ↔ Present rather than solving intermediate states.
- **Scope:** `crates/core/src/lib.rs`, `crates/solvers/src/global.rs`, `crates/solvers/src/water.rs`.
- **Specification:**
  - Add a bounded carbonate-silicate CO₂ weathering thermostat to `Physics::epoch()` (toggleable/overrideable so fixed-greenhouse controlled experiments remain possible).
  - Run a fast atmospheric moisture/albedo pass on sampled geological keyframes so ice sheets reflect continent geometry and rain shadows instead of pure latitude bands.
  - Replace linear LGM ↔ Present blending in `ice_cycle()` with solved intermediate glacial states across the 12+ phase steps.
- **Acceptance Criteria:**
  - Default 70% faint-young-Sun scenario maintains buffered liquid water feedback when the thermostat is enabled; disabling it / setting `override.mean_temp_c` reproduces V5.2 fixed-greenhouse behavior.
  - Water/ice mass invariant holds (`< 1e-9`) across all solved intermediate glacial states.

---

## 2. Pillar II — Missing Planetscape-Forming Forces

### V6-04 · Dynamic Volcanism
- **Motivation:** V5 only stamps static Gaussian hotspot blobs at `tick=0` and a single-cell arc bump behind trenches.
- **Scope:** `crates/solvers/src/global.rs`, `crates/solvers/src/terrain.rs`, `crates/solvers/src/tile.rs`.
- **Specification:**
  - Track mantle plumes relative to moving plates to build age-graded **hotspot island/seamount chains**.
  - Distinguish **shield volcanoes** (low-slope mafic basalt) vs. **stratovolcanoes + summit calderas** (steep arc cones).
  - Generate **flood-basalt stepped plateaus** on rift/plume bursts and deposit downwind **volcanic ash fertility blankets** feeding Stage 5 `soil_fertility`.
- **Acceptance Criteria:**
  - Moving-plate plume fixture produces an age-graded volcanic chain trailing downstream of plate motion.
  - Ash blanket measurably increases Stage 5 `soil_fertility` downwind of active vents compared to upwind baseline.

### V6-05 · True Glacial Geomorphology
- **Motivation:** V5 Stage 3 runs 4 passes of uniform `H⁵ S³` smoothing, missing iconic alpine and coastal glacial landforms.
- **Scope:** `crates/solvers/src/terrain.rs` (glacial/alpine tiers).
- **Specification:**
  - Model headwall freeze-thaw quarrying (**cirques, knife-edge arêtes, pyramidal horns**).
  - Add basal overdeepening (**U-shaped valleys, fjords, ribbon lakes**).
  - Deposit **terminal and lateral moraine ridges** at ice equilibrium lines (conserving excavated sediment).
  - Include simplified post-glacial isostatic rebound response.
- **Acceptance Criteria:**
  - Glaciated alpine fixture forms distinct U-troughs, concave cirque headwalls, and positive-relief terminal moraine ridges while conserving rock+sediment mass.

### V6-06 · Impact Cratering
- **Motivation:** Absent from V5; essential for the Hadean/pre-planetary phase and for thin-atmosphere, dry, or young worlds.
- **Scope:** `crates/solvers/src/craters.rs` (new), `crates/solvers/src/tile.rs`, `crates/solvers/src/terrain.rs`.
- **Specification:**
  - Multi-scale deterministic crater generator: multi-ring mega-basins in Stage `-1`/Stage 1, and simple/complex craters (raised rim, central peak, ejecta blanket) in tiled stages.
  - Scale crater flux and minimum surviving diameter by atmospheric pressure shielding (`atmo.surface_pressure_bar`).
  - Age-degrade craters naturally through subsequent fluvial, glacial, talus, and aeolian passes.
- **Acceptance Criteria:**
  - Thin-atmosphere / dry world fixture retains sharp rims, ejecta blankets, and central peaks.
  - Earth-like wet world retains only eroded ancient basins.

### V6-07 · Stratigraphic, Karst, Coastal & Mass-Wasting Landforms
- **Motivation:** V5 defines 6 rock types (`k = 0.24..1.30`) and 5 `STACKS` provinces, yet terrain erosion barely produces differential stratigraphic relief, and coasts only dump `log1p(q)*1.5`.
- **Scope:** `crates/solvers/src/terrain.rs`, `crates/solvers/src/global.rs`.
- **Specification:**
  - Couple vertical 3D `STACKS` lithology strongly into fluvial incision and slope retreat to form **mesas, cuestas, hogbacks, stepped canyon benches, and sharp fault scarps**.
  - Add **karst dissolution** on Rock ID `3` (limestone/carbonate: sinkholes, internal drainage, disappearing streams).
  - Replace Stage 3's single coastal dump with **prograding river deltas** and wave-sorted **barrier coasts**.
  - Add **valley-damming landslides** (creating ephemeral/impounded debris lakes) and **asymmetric meandering** (outer cutbank erosion vs. inner point-bar deposition, oxbow cutoff potential).
- **Acceptance Criteria:**
  - Alternating hard/soft strata fixture yields a measurably bimodal slope histogram (flat caprock benches + steep scarps).
  - High-sediment coastal river fixture builds a positive-relief prograding delta fan beyond the baseline shoreline.

---

## 3. Pillar III — Smooth ~4× Scale Ladder & Interleaved Processes

### V6-08 · Smooth Canonical Solver Spacing Ladder
- **Motivation:** V5 jumps `23×` (`28 km → 1.22 km`) and `16×` (`19 m → 1.2 m`), leaving mid-scale landforms (spurs, gorge walls, tributary fans, boulder fields) unmodeled and flattening final surfaces.
- **Scope:** `crates/core/src/lib.rs`, `crates/solvers/src/tile.rs`, `crates/solvers/src/terrain.rs`, `src/view.ts`.
- **Specification:**
  - Step internally by `~4×` (2 quadtree levels per solver pass) across planetary masses `0.11–5 M⊕`:
    - `~28 km` (`k=8` globe drainage)
    - `~4.9 km` (L2 **Macro-Basin**, new internal tier)
    - `~1.22 km` (L4 **Watershed**)
    - `~305 m` (L6 **Glacial / Valley**, new internal tier)
    - `~76 m` (L8 **Structural / Fluvial**, new internal tier)
    - `~19.1 m` (L10 **Mesoscale**)
    - `~4.8 m` (L12 **Micro-Landform**, new internal tier)
    - `~1.19 m` (L14 **Ecology / Local**)
  - Keep navigation approachable (6–7 main UI tabs; expose intermediate tiers cleanly as internal solver steps or optional zoom stops without clutter).
  - Re-calibrate per-tier relief injection amplitudes (replacing V5's overly damped `0.15 → 0.12 → 0.078 → 0.047` + overly tight `0.003` Stage 4 anchor pull) so real micro-relief isn't washed out.
- **Acceptance Criteria:**
  - Adjacent canonical solver tier ratios stay `≤ 4.5×` across planet masses `0.11–5 M⊕`.
  - Roughness metric remains controlled (no grid-scale ringing) while measured mid-to-fine relief variance increases cleanly over V5.2's bland baseline.

### V6-09 · Interleaved Multi-Process Evolution & Multigrid Groundwater
- **Motivation:** V5 runs `channels()` as a smooth parabolic gutter *after* Stage 5 `detail()` finishes and only then zeroes inundated `BIO`; 25 local 4-neighbor groundwater passes cannot propagate further than ~30 m from rivers.
- **Scope:** `crates/solvers/src/terrain.rs`, `crates/solvers/src/tile.rs`.
- **Specification:**
  - Interleave uplift, erosion, asymmetric channel incision (outer cutbank / inner point bar modulated by rock hardness), talus slumping, and ecology inside the Stage 5 epoch loop so riparian vegetation, root armor, litter, and channel banks co-evolve.
  - Initialize the Stage 5 groundwater table from a coarse Stage 4/L12 phreatic solve (multigrid initialization) before local refinement.
- **Acceptance Criteria:**
  - Riparian soil moisture and biomass transition organically across carved banks rather than snapping sharply at a post-hoc `flood_tolerance_m` cutoff.
  - Groundwater table reflects valley-to-ridge gradients across `> 100 m` hillslopes.
  - `column_budget()` mass conservation stays `≤ 2e-7`.

### V6-10 · High-Contrast Surface Shading (`src/terrain.ts`)
- **Motivation:** Single directional lighting, muted color ramps, and missing ambient occlusion make real topography in V5 look flatter than it is at `1×` vertical scale.
- **Scope:** `src/terrain.ts`.
- **Specification:**
  - Add horizon/screen-space ambient occlusion, sharper strata outcrop micro-normals, distinct talus/scree roughness & albedo contrast, and organic wetted-bank/channel-bed transitions.
  - Keep calibrated diagnostic layers (`Elevation`, `Flow`, `Fertility`, `Humus`, `Moisture`, `Biomass`, `Slope` un-exaggerated, `Hazards`, `Erodibility`) accurate and legible.
- **Acceptance Criteria:**
  - Visual comparison fixtures at `1×` vertical scale show crisp valley shadows, exposed cliff bedding, and differentiated banks/bars vs. V5.2.

---

## 4. Pillar IV — Global Visual Fidelity & Unified Continuous Animation

### V6-11 · Higher-Resolution Stages 1 & 2 Visuals (Option A)
- **Motivation:** Increasing Stage 1/2 visual sharpness without blowing up tectonic history RAM by 4× (`98.3 MB → 393 MB`).
- **Scope:** `src/globe.ts`, `crates/wasm/src/lib.rs`, `crates/wasm/src/progress.rs`.
- **Specification:**
  - Keep Stage 1 tectonic keyframes at `k=7` (`163,842` cells) and upsample cleanly on the GPU during timeline playback.
  - Render the Stage 1/2 globe using a **`k=8` (`655,362`-cell, ~28 km) visual mesh** (and/or a baked GPU cubed-sphere height/normal/coastline texture derived from `k=8` drainage, fault scarps, volcanic chains, and impact rims).
  - Replace generic procedural shader FBM elevation perturbation (`detail * 480`) with data-driven `k=8` coastlines, mountain ridges, and rivers.
- **Acceptance Criteria:**
  - Coastlines, mountain chains, hotspots, and rivers visibly sharpen to `~28 km` fidelity on Steps 1 & 2.
  - Maintains smooth interactive framerate (60 fps callback cadence target) with no 4× blowup in tectonic history RAM.

### V6-12 · Unified Persistent Continuous Timeline
- **Motivation:** Currently Stage 2 watershed has no animation track, and timelines break into disconnected per-tab scrubbers.
- **Scope:** `src/main.ts` (`src/timeline.ts`), `src/view.ts`, `crates/wasm/src/progress.rs`.
- **Specification:**
  - Maintain a **single persistent logarithmic timeline track** anchored at the bottom across every stage:
    - Pre-Planetary accretion & magma ocean (`Gyr`)
    - Plate tectonics & supercontinents (`Myr`)
    - Climate & glacial cycles (`100 kyr`)
    - Watershed & valley carving (`10 kyr`, **new delta track**)
    - Mesoscale floods, landslides & dunes (`1 kyr`)
    - Local ecology, wildfire, humus & seasonal playback (`yr`)
  - Show clear stage-boundary markers and handoff cues along the track. Pressing **Play** streams continuously through the entire formation of the planet, seamlessly transitioning camera/model views while keeping Pause, Scrub, and speed controls unified.
- **Acceptance Criteria:**
  - Single Play run advances seamlessly from Stage `-1` through Stage `5` local ecology with accurate age readout and reversible scrubbing at every stage, including Stage 2 watershed.

---

## 5. Pillar V — Solver Correctness, Seams & Vector Fidelity

### V6-13 · Pentagon Normalization & Ocean-Seeking Cubed-Sphere Rotation (`R_cube`)
- **Motivation:** Eliminate the minor degree-5 bias on the 12 icosahedral pentagons and keep the 8 cubed-sphere 3-valence corners (`±0.5` shear, `missing_corners()` scalar blend) out of continents and major rivers whenever oceans exist.
- **Scope:** `crates/topology/src/lib.rs`, `crates/solvers/src/global.rs`, `crates/export/src/lib.rs`.
- **Specification:**
  - In `tectonics()`, normalize `edge[i]` boundary force sums by `6.0 / g.near(i).count() as f64`.
  - Immediately after Stage 1 tectonics+drainage finishes, run a deterministic SO(3) orientation search over a fixed orientation grid to pick a single **planet-fixed** cubed-sphere rotation matrix `R_cube` maximizing the minimum spherical distance from the 8 cube corners to land (`z > 0`) and high-discharge rivers.
  - Apply `R_cube` transparently in `TileId` sphere↔cube conversion and serialize `R_cube` in `manifest.json` (`frame` metadata).
  - Never alter `R_cube` when the user moves/rotates the local extract box.
  - For 0% ocean / all-land worlds where corners must lie on land, retain an upgraded `missing_corners()` (gradient-preserving edge blend) and per-cell metric option.
- **Acceptance Criteria:**
  - On ocean worlds (including `atlas`), all 8 cube corners lie in deep ocean away from coastlines and rivers.
  - `export::invariant` and cross-engine BLAKE3 parity pass with `R_cube` active.

### V6-14 · Cross-Tile Coupling, Per-Cell Metrics & Graph-Based Vectors
- **Motivation:** Stages 3–5 reuse a single tile-center `Metric`, cross-apron sediment/water transport stops at the apron edge, and `vectors.rs` Y-scanline `Span` merging breaks horizontal east-west meanders into disconnected fragments.
- **Scope:** `crates/solvers/src/tile.rs`, `crates/export/src/vectors.rs`.
- **Specification:**
  - Evaluate per-cell `Metric` caching on tiles whose corner shear exceeds threshold.
  - Improve apron-margin boundary exchange for sediment/water flux where tiles interact with upstream neighbors.
  - Replace scanline `Span` merging in `vectors.rs` with **8-connected skeleton centerline tracing** (using `centerlines()` on wet masks, tracing degree-2 chains between degree-1 endpoints and degree-≥3 confluences, preserving upstream→downstream direction).
- **Acceptance Criteria:**
  - East-west meandering river fixture emits a single continuous GeoJSON `LineString` (not row stubs).
  - `vectors_are_independent_of_raster_spacing` continues to pass identically.

### V6-15 · Cross-Seam Automated Fuzz Testing
- **Motivation:** V5 only verifies cross-border continuity at one location (`21.62° N, −49.24° E`).
- **Scope:** `crates/export`, `crates/solvers` test suites.
- **Specification:**
  - Add deterministic fuzz/property tests sampling across **all 12 cube-face edges and 8 corners** (including both default `R_cube` and forced all-land cube corners) verifying elevation continuity (`≤ 1e-5` on continuous channels) and downhill river monotonicity.
- **Acceptance Criteria:**
  - Automated seam fuzz suite passes under `cargo test --workspace`.

---

## 6. Pillar VI — Performance, Memory & Export Pipeline

### V6-16 · Cache & Stripe Eviction Fixes
- **Motivation:** `export::window()` calls `tiles.clear()` abruptly when `tiles.len() > 40` (causing thrashing on wide rotated strips), and `Cache::insert()` does an `O(N)` `min_by_key` scan on eviction.
- **Scope:** `crates/export/src/lib.rs`, `crates/solvers/src/tile.rs`.
- **Specification:**
  - Replace `tiles.clear()` in `export::window()` with a 40-slot ring/LRU (`VecDeque<TileId>` + `BTreeMap`).
  - Replace `Cache::insert()`'s linear scan with an `O(1)` LRU structure.
- **Acceptance Criteria:**
  - Measurably fewer tile re-unpacking misses on wide rotated exports (`3 × 10 km @ 37.5°`), with identical binary output digests.

### V6-17 · Lower-Churn Worker Protocol & Optional Compressed Export
- **Motivation:** `studio.info()` re-serializes the full `PARAMS` schema on every worker handshake, avoidable copies occur at WASM ↔ Worker ↔ Three.js boundaries, and `ZipPassThrough` writes uncompressed `1.05 GB` archives.
- **Scope:** `crates/wasm/src/lib.rs`, `src/worker.ts`, `src/main.ts` (`src/worker-client.ts`).
- **Specification:**
  - Send static metadata (`PARAMS`, `IDS`, `ALTERNATES`, `STACKS`, `rock()` table) **once** at worker initialization; keep periodic `info` payloads lean (runtime constants, water budget, cache counters, stage key).
  - Minimize redundant typed-array copies across WASM ↔ Worker ↔ Three.js (`transfer` lists / direct views where safe under `SharedArrayBuffer`).
  - Add an optional streaming **Deflate / Zstd level-1** export toggle alongside uncompressed `ZipPassThrough`.
- **Acceptance Criteria:**
  - Compressed 30M-pixel export reduces ZIP file size materially while staying `< 1.2 GB` WASM heap and preserving exact BLAKE3 digests of the inner `.bin` files.

### V6-18 · Real GPU Frame-Time Telemetry
- **Motivation:** V5's `tests/playback.mjs` only counts `rAF` callbacks (~60/s), leaving the 16 ms water-toggle and 16–80 ms drag targets unconfirmed at actual GPU presentation.
- **Scope:** `tests/playback.mjs`, `VERIFICATION.md`.
- **Specification:**
  - Capture real WebGL timer queries and/or Chromium compositor trace frame presentation percentiles (p50/p95/p99) during water toggle, orbit drag, and timeline playback.
- **Acceptance Criteria:**
  - `VERIFICATION.md` reports real GPU presentation timings alongside callback cadence.

---

## 7. Pillar VII — Codebase Architecture & Maintainability

### V6-19 · Modularize `src/main.ts`
- **Motivation:** `src/main.ts` is a 1,776-line monolith combining state, undo stack, UI panels, timeline orchestration, OPFS parking, and worker messaging.
- **Scope:** `src/`.
- **Specification:**
  - Decompose into focused modules: `src/state/history.ts` (world descriptor + 50-step reversible undo/redo), `src/ui/panels.ts` (parameter sliders, layers, legends, site readouts), `src/timeline.ts` (unified continuous timeline coordinator), and `src/worker-client.ts` (coalescing, cancellation recovery, OPFS timeline parking).
- **Acceptance Criteria:**
  - Each extracted module stays `< 450` lines with clean TypeScript types; all existing Playwright suites (`creation`, `revision`, `browser`, `strip`, `playback`, `visual`) pass.

### V6-20 · Single Source of Truth for Lithology & Broader Verification Matrix
- **Motivation:** `STACKS[40]` and `rock()` erodibility constants are hand-duplicated verbatim between Rust (`global.rs`) and GLSL (`terrain.ts`), risking silent drift; real Safari/iPadOS and native Intel x86-64 remain untested.
- **Scope:** `crates/core`, `crates/wasm`, `src/terrain.ts`, `VERIFICATION.md`.
- **Specification:**
  - Export `STACKS` and `rock()` arrays from Rust at worker boot and inject them into `terrain.ts` via `THREE.ShaderMaterial.defines` (zero hand-copied magic arrays in GLSL).
  - Expand `VERIFICATION.md` tracking matrix to include native Intel x86-64 and real Safari / iPadOS testing status.
- **Acceptance Criteria:**
  - Zero duplicated lithology/erodibility literals in `src/terrain.ts`.

---

## 8. Phased Delivery Plan & Verification Gates

Every phase lands on its own verifiable checkpoint with `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, `npm run build`, and relevant Playwright suites passing:

1. **Phase 1 — Foundations & Cleanup (Baseline Parity):**
   `V6-16` (40-slot ring + `O(1)` LRU), `V6-17` (lean worker boot protocol + optional compressed ZIP), `V6-19` (split `main.ts`), `V6-20` (Rust→GLSL `STACKS` defines), `V6-13` (pentagon normalization + `R_cube`), `V6-15` (all-edge seam fuzz tests).
2. **Phase 2 — Pre-Planet, Dynamic Plates, Deep-Time Climate & Option A `k=8` Globe:**
   `V6-01` (Stage `-1` accretion & magma ocean), `V6-02` (dynamic plates + delta-compressed 250+ keyframes), `V6-03` (CO₂ thermostat + intermediate glacials), `V6-11` (`k=8` globe visual mesh / data-driven coastlines & ridges).
3. **Phase 3 — Smooth ~4× Ladder, Planetscape Forces & Interleaving:**
   `V6-08` (`~4×` L2/L4/L6/L8/L10/L12/L14 ladder), `V6-04` (volcanism & ash), `V6-05` (glacial cirques/fjords/moraines), `V6-06` (craters), `V6-07` (strata/karst/deltas/landslides/meanders), `V6-09` (interleaved Stage 5 + multigrid groundwater), `V6-14` (per-cell metrics + 8-connected river vector tracing).
4. **Phase 4 — Unified Continuous Timeline, Shading & Final Verification:**
   `V6-12` (persistent logarithmic timeline across all stages + Stage 2 delta track), `V6-10` (high-contrast `terrain.ts` AO/strata shading), `V6-18` (real GPU frame-time telemetry), plus full cross-engine (`Chromium`, `WebKit`, `Firefox` × `{single, auto}` vs `planet-cli`), controlled-experiment (`examples/*.json`), and 30M-pixel stress-export verification.
