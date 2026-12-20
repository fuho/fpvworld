# Living World — Decisions & Reasoning Ledger

Every significant architectural, mathematical, and scoping decision for the WorldBuilder Living World program is recorded here in ADR (Architecture Decision Record) format so future contributors never have to guess *why* a choice was made, what alternatives were rejected, or when to revisit it.

Confidence ratings use the [`C0`–`C5` rubric](README.md#3-confidence-scale-c0c5).

---

## Summary Index

| ID | Date | Decision | Status | Confidence | Reversibility |
|---|---|---|---|---|---|
| [`LW-001`](#lw-001--four-point-pipeline-coupling-hooks-ad) | 2026-12-19 | Four-point pipeline coupling (`Hooks A–D`) instead of a single post-Stage-5 stage | Accepted | `C3` | Low |
| [`LW-002`](#lw-002--preserve-the-30-byte-sample-struct-use-side-channels--sparse-layers) | 2026-12-19 | Preserve the 30-byte `Sample` struct; store resources & civilization in side-channels and sparse graphs *(User-Confirmed)* | Accepted | `C3` | Medium |
| [`LW-003`](#lw-003--planet-fixed-canonical-civilization-solve-on-r_cube-gridstiles) | 2026-12-19 | Planet-fixed canonical civilization solve on `R_cube` grids/tiles *(User-Confirmed for JSON seed sharing)* | Accepted | `C4` | Low |
| [`LW-004`](#lw-004--spatial-material-price-tensor-p_mx-t-as-unifying-bridge) | 2026-12-19 | Spatial Material Price Tensor `P_m(x, t)` as the unifying bridge between resources, transport, and architecture *(User-Confirmed)* | Accepted | `C3` | Medium |
| [`LW-005`](#lw-005--treat-energy-sources-as-first-class-simulation-drivers) | 2026-12-19 | Treat unified energy (incl. metabolic carbohydrates/calories) & resources as first-class drivers *(User-Confirmed)* | Accepted | `C2` | High |
| [`LW-006`](#lw-006--hybrid-25d-heightfield--explicit-terrain-cutout--vector-collider-contract) | 2026-12-19 | Hybrid 2.5D heightfield + explicit `8 KiB` terrain cutout bitmask / vector-collider contract | Accepted | `C3` | Medium |
| [`LW-007`](#lw-007--kick-off-r1-and-r4-in-parallel-as-phase-0-tracks) | 2026-12-19 | Kick off `R1` and `R4` in parallel as Phase 0 research tracks, followed by `R2` | Accepted | `C3` | High |
| [`LW-008`](#lw-008--fixed-point-u64-cost-quantization-for-bit-exact-routing) | 2026-12-19 | Fixed-point `u64` cost quantization (`COST_SCALE = 10_000`) + total-order priority queue for deterministic routing | Accepted | `C3` | Medium |
| [`LW-009`](#lw-009--mandatory-soft-reserve-depletion-guard-in-p_mx-t) | 2026-12-19 | Mandatory soft reserve-depletion multiplier in `C_extract(s, t)` inside `P_m(x, t)` | Accepted | `C3` | High |
| [`LW-010`](#lw-010--compact-10-byte-resourcetilecell-with-lazy-lru-eviction) | 2026-12-19 | Compact `10 B/cell` packed `ResourceTileCell` side-channel with lazy LRU eviction | Accepted | `C3` | Medium |
| [`LW-011`](#lw-011--compact-8-byte-biospheretilecell-and-shared-5-pft-transfer-function) | 2026-12-19 | Compact `8 B/cell` packed `BiosphereTileCell` + shared 5-PFT transfer function (`Q-R2-01`) | Accepted | `C3` | Medium |
| [`LW-012`](#lw-012--equilibrium-graded-profile-delta-cap-for-coarse-k8-river-reaches) | 2026-12-19 | Equilibrium graded-profile delta `D50` cap on coarse `k=8` land→ocean chord drops (`Q-R1-02`) | Accepted | `C3` | High |
| [`LW-013`](#lw-013--contour-detour-first-rail-routing-with-tunnel-crossover-rule) | 2026-12-19 | Contour-detour-first rail routing + explicit `C_tunnel / C_surface >= ΔL_detour / L_tunnel` crossover (`Q-R5-03`) | Proposed | `C3` | High |
| [`LW-014`](#lw-014--evolution-first-priority--narrow-worldbuilder-v7-adapter-contract) | 2026-12-19 | Evolution-first priority (interactive millennia experiments; FPV nav as payoff) & narrow V7+ read-only adapter *(User-Confirmed)* | Accepted | `C3` | Medium |
| [`LW-015`](#lw-015--generalized-physical-capability-space-replacing-baked-earth-eras) | 2026-12-19 | Generalized continuous physical capability space replacing baked Earth tech eras *(User-Confirmed)* | Accepted | `C3` | Medium |
| [`LW-016`](#lw-016--strictly-top-down-multi-center-detail-abstraction) | 2026-12-19 | Planetary macro abstraction feeding unlimited strictly top-down read-only centers of detail *(User-Confirmed)* | Accepted | `C3` | Low |
| [`LW-017`](#lw-017--human-baseline-biology-with-spatially-evolving-cultural-traits) | 2026-12-19 | Human-baseline biology + tunable initial sliders that regions evolve locally over millennia *(User-Confirmed)* | Accepted | `C3` | High |
| [`LW-018`](#lw-018--compact-16-bnode-macrokeyframecell-and-25-yr-fixed-step-r3-solver) | 2026-12-19 | Compact `16 B/node` `MacroKeyframeCell` + `Δt = 25 yr` fixed-step `R3` millennia solver | Accepted | `C3` | Medium |
| [`LW-019`](#lw-019--compact-20-byte-buildinggrammarir-and-physical-7-system-selector) | 2026-12-19 | Compact `20 B/building` `BuildingGrammarIR` + physical 7-system selector inheriting `rock(0..5)` PBR tokens | Accepted | `C3` | Medium |
| [`LW-020`](#lw-020--canonical-city-core-frame--24-byte-parcelrecord-for-seam-free-cities) | 2026-12-19 | Canonical City-Core Frame + `24 B` `ParcelRecord` clipped to tiles (`Q-R6-01`, zero cross-tile seams) | Accepted | `C3` | Medium |
| [`LW-021`](#lw-021--anthromassledger-conservation--reserved-16-b-r5b-extension-hooks) | 2026-12-19 | `AnthroMassLedger` exact mass conservation (`< 1e-9`) + reserved `16 B` `R5b` hooks (`Q-R5-02`) | Accepted | `C3` | Medium |
| [`LW-022`](#lw-022--wblw_v1-additive-export-bundle-mapdoc-v2-adapter--evolution-diff-overlay) | 2026-12-19 | `WBLW_V1\0` additive export bundle + `MapDoc` v2 adapter + `8 KiB` cutout + Evolution diff overlay | Accepted | `C3` | Medium |

---

## LW-001 · Four-Point Pipeline Coupling (`Hooks A–D`)

- **Date:** `2026-12-19`
- **Status:** Accepted
- **Confidence:** `C3` (architectural fit verified against WorldBuilder V6.1 codebase & spec; downstream simulation not yet implemented)
- **Reversibility:** Low (shapes crate boundaries, cache invalidation keys, and timeline design)

### Context
WorldBuilder currently stops at Stage 5 (`detail.coupled_ecology.v1`), producing abiotic terrain, hydrology, rock stratigraphy, and scalar `BIO`. The team asked at which step to introduce millennia of living infrastructure, settlements, and resource extraction.

### Decision
Introduce living systems via **four coupled hooks** across WorldBuilder's existing `~4×` scale ladder rather than a single terminal stage after Stage 5:
- **Hook A (Stages 1–2):** Geochemistry, metallogeny, fossil/evaporite basins, rock quarryability, fluvial sorting, hydropower, springs, and continental biogeography.
- **Hook B (Stage 5B):** Upgrade scalar `BIO` into Plant Functional Types (PFTs), standing wood volume, arability, and fisheries.
- **Hook C (Stage 6.1–6.3):** Millennia simulation (demography/eras/trade on `k=8` → `L4`, engineering/dams/roads on `L4` → `L8`, settlement morphology on `L10` → `L12`).
- **Hook D (Stage 7):** Terrain stamping (cut/fill, wear, quarries), structural grammars, ruins, and export for walk/drive/fly.

### Reasoning
1. **Material genesis precedes civilization:** Ores, coal, limestone, sharp sand, clay, volcanic pozzolana, and timber are outcomes of tectonics, stratigraphy, fluvial sorting, and climate. Generating them late forces fake decoupling from geology.
2. **Macro geography drives micro infrastructure:** A `1 km × 1 km` extract cannot infer whether it sits on a continental trade corridor or inside a dam's reservoir backwater.
3. **Civilization modifies terrain and hydrology:** Dams impound reservoirs and trap sediment; roads cut and fill slopes; deforestation accelerates erosion; footpaths erode `BIO`. Feedback must land before final micro-detail rendering and collider export.

### Alternatives Considered & Why Rejected
- **Single post-Stage-5 "Civilization Pass" on the local extract:** Rejected. Violates `export::invariant` (extract box changes would rearrange towns and roads), breaks geological coherence of mines/quarries/bridges, and cannot model continental trade or reservoirs.
- **Full coupled human-geology simulation inside Stages 1–4:** Rejected. Human timescales (`10 kyr`) are negligible for plate tectonics (`Myr`), and coupling early would waste compute and break cache stability across Stage 1–4 parameters.

### Impact on WorldBuilder Invariants
- Preserves existing Stage `-1..4` determinism and cache boundaries when Hook A is stored as an additive derived layer.
- Extends `V6-12` unified logarithmic timeline seamlessly (`10 kyr → 1 kyr → yr`).
- Allows abiotic-only runs (`living_world = off`) to reproduce WorldBuilder V6.1 outputs verbatim.

### Revisit Trigger
Revisit only if WorldBuilder replaces its `~4×` canonical quadtree ladder (`V6-08`) or decouples its Stage 1–5 cache namespace (`"worldbuilder-6.0"`).

---

## LW-002 · Preserve the 30-Byte `Sample` Struct; Use Side-Channels & Sparse Layers

- **Date:** `2026-12-19`
- **Status:** Accepted
- **Confidence:** `C3` (verified directly against `crates/solvers/src/tile.rs` packing code)
- **Reversibility:** Medium

### Context
WorldBuilder's `Sample` struct (`worldbuilder/crates/solvers/src/tile.rs`) is tightly packed at exactly **30 bytes** (`v[0..10]` = `B`, `S`, `H`, `WATER`, `FLOW`, `TABLE`, `M`, `F`, `SUN`, `BIO`; `weights: [u8; 4]`; `rock: u8`; `flags: u8`). The WASM linear heap ceiling is `< 1.2 GB` (stress test baseline already reaches `1.025 GB` on `3 × 10 km @ 1 m`).

### Decision *(User-Confirmed `2026-12-19`: WASM `< 1.2 GB` kept as sharing target)*
Do **not** expand `Sample` with material, resource, or civilization fields. Instead:
- Store dense material properties in a separate, lazily computed `ResourceTile` side-channel (compact `u8`/`f16`, computed only for active tiles/tiers).
- Store discrete mineral deposits, settlements, polities, trade graphs, roads, dams, quarries, and building grammars in sparse vector/graph structures (`BTreeMap`-indexed registries and OPFS-streamed history deltas).

### Reasoning
1. Expanding `Sample` by even 8–16 bytes bloats every cached tile across all `L2`–`L14` levels by 27–53%, immediately threatening the `< 1.2 GB` WASM heap ceiling.
2. Most civilization data (roads, mines, cities, dams) is **spatially sparse** at planetary scale; rasterizing it everywhere wastes memory and loses vector precision needed for splines, colliders, and spacing-independent GeoJSON export.
3. Keeping `Sample` immutable prevents breaking existing `.bin` formats and ABI assumptions across `worldbuilder/crates/export`.

### Alternatives Considered & Why Rejected
- **Add extra float channels directly to `Sample`:** Rejected due to guaranteed WASM heap blowup and broken 30-byte cache layout.
- **Recompute all resource/civilization signals on the fly with zero side-channel caching:** Rejected for dense fields like fluvial $D_{50}$ and PFT wood volume because repeated recomputation during timeline scrubbing and pathfinding stalls interactivity.

### Impact on WorldBuilder Invariants
- Protects the `< 1.2 GB` WASM heap ceiling and existing `elevation.bin` / `soil_hydro.bin` / `masks.bin` layouts.
- Keeps vector exports independent of raster spacing (`vectors_are_independent_of_raster_spacing`).

### Revisit Trigger
Revisit if profiling during `R1` or `R8` shows that a second tile cache table creates unacceptable memory fragmentation or lookup overhead compared to a split SoA (Structure-of-Arrays) tile layout.

---

## LW-003 · Planet-Fixed Canonical Civilization Solve on `R_cube` Grids/Tiles

- **Date:** `2026-12-19`
- **Status:** Accepted
- **Confidence:** `C4` (directly inherited from verified WorldBuilder V6 non-negotiable invariants)
- **Reversibility:** Low

### Context
WorldBuilder enforces `export::invariant` (extract rectangle width, height, and heading cannot alter world state at a planetary coordinate) and cross-engine bit-exact parity (single-threaded WASM, 6-threaded WASM atomics, and native `planet-cli` must produce identical BLAKE3 digests).

### Decision *(User-Confirmed `2026-12-19`: essential so users share small JSON seeds, not gigabytes)*
All Living World simulation passes (`R1`–`R7`) must solve on **planet-fixed canonical grids/tiles in the serialized `R_cube` frame**, using:
- Pure-Rust `libm` for all transcendentals (no OS `libm`, no JS `Math`).
- Pure-Rust `blake3` + `SplitMix64` RNG keyed deterministically by `(stage, TileId)` (or `(stage, TileId, entity_key)`).
- `BTreeMap` / sorted `Vec` (never `HashMap` or unordered iteration).
- Canonical tie-breaking keys (e.g., `(cost_bits, TileId, cell_idx)`) in every shortest-path, priority-flood, and parcel-splitting algorithm.

### Reasoning
Without planet-fixed canonical solves, panning or rotating the export box would shift towns, move roads, or change bridge sites—making reproducible debugging, collaborative sharing of world seeds, and Observatory regression replays impossible. Without canonical tie-breaking in Dijkstra/Fast Marching (`R4`), equal-cost paths on flat plains could diverge between engines or threads.

### Alternatives Considered & Why Rejected
- **Compute civilization lazily only inside the user's extract box:** Rejected. Breaks `export::invariant`, destroys seamless panning across a city or road network, and disconnects settlements from continental trade.
- **Accept minor floating-point drift in Stage 6+:** Rejected. Violates WorldBuilder's core bit-exact parity invariant and prevents hash-verified OPFS caching and multi-engine testing.

### Impact on WorldBuilder Invariants
- Fully preserves Invariant #1 (bit-exact parity) and Invariant #3 (`export::invariant`, vector independence).

### Revisit Trigger
None planned; relaxing this would require an explicit WorldBuilder-wide architectural ADR overriding V6 Non-Negotiable Invariants #1 and #3.

---

## LW-004 · Spatial Material Price Tensor `P_m(x, t)` as Unifying Bridge

- **Date:** `2026-12-19`
- **Status:** Accepted (promoted from `Proposed` after Phase 0 `Gate R4-D`)
- **Confidence:** `C3` (validated in [`prototypes/phase0/src/r4_transport.rs`](prototypes/phase0/src/r4_transport.rs); see [`reports/phase0-r1-r4-validation.md`](reports/phase0-r1-r4-validation.md))
- **Reversibility:** Medium

### Context
Connecting geology (`R1`), timber (`R2`), trade routes (`R4`), and architecture (`R7`) with ad-hoc biome lookup tables ("if forest then wood house; if mountain then stone house") produces repetitive, historically implausible worlds that ignore transport corridors, quarries, rivers, and technological eras.

### Decision
Define a unified **Spatial Material Price Tensor** for every material class $m$, location $x$, and historical era $t$:

$$P_m(x, t) = \min_{s \in \text{Sources}(m)} \left[ C_{\text{extract}}(s, t) + \alpha_m(\mu, t)\, d_{\text{LCP}}(s, x, t) \right]$$

where `C_extract` captures extraction difficulty (overburden, rock hardness, ore grade, fuel availability), `d_LCP` is the anisotropic least-cost distance over the evolving multi-modal transport graph (`R4`), and `α_m` is the era- and mode-dependent transport elasticity (bulk stone/clay vs. high-value metals).

### Reasoning
1. **One equation yields rich emergent geography:** Timber-rich valleys build log/frame homes; alluvial floodplains build brick; karst limestone belts build drystone/mortared cottages; volcanic-ash + limestone coasts unlock Roman hydraulic concrete early; rail/shipping hubs import steel and glass across continents.
2. **Temporal coherence:** As road/rail/canal tiers upgrade over millennia (`R4`), `d_LCP` shrinks smoothly, naturally producing historic urban cores of local stone ringed by brick industrial districts and modern concrete/steel towers.
3. **Debuggable and inspectable:** WorldBuilder can render `P_m(x, t)` directly as diagnostic layers (matching its existing `Elevation`, `Fertility`, `Humus`, `Moisture` diagnostic ethic).

### Alternatives Considered & Why Rejected
- **Biome-to-building-style lookup table:** Rejected. Cannot explain river-borne trade, quarry placement, Roman concrete near ash+limestone, or industrial steel convergence.
- **Full agent-based market equilibrium (supply/demand clearing per town):** Rejected for initial design as excessively expensive and parameter-sensitive; can be layered on top of `P_m` later if `C3` testing reveals unrealistic infinite-source artifacts.

### Impact on WorldBuilder Invariants
- Cleanly separable per material `m` on L2–L6 grids with deterministic multi-source Dijkstra.
- Proxy caveat (no finite-stock scarcity feedback in base formula; handled optionally via depletion multiplier in `C_extract(s, t)`).

### Revisit Trigger
Revisit after `R4` toy prototype (`C3`) if infinite-supply sourcing causes unrealistic single-mine continental monopolies or if multi-source LCP cost exceeds the WASM compute budget (mitigation: approximate via landmark/hub routing).

---

## LW-005 · Treat Energy Sources as First-Class Simulation Drivers

- **Date:** `2026-12-19`
- **Status:** Accepted
- **Confidence:** `C2` (physical bindings written in `R1`; industrial siting rules deferred to `R3`/`R4`/`R5`)
- **Reversibility:** High

### Context
WorldBuilder discussions initially focused on physical construction materials (stone, gravel, sand, ore, wood, limestone, clay). However, historically, civilization cannot calcine limestone, fire bricks, smelt iron, or power mills without **energy**.

### Decision *(User-Confirmed `2026-12-19`: unified energy including metabolic carbohydrates/calories + resources)*
Model energy feedstocks and power fields (alongside caloric food/carbohydrates from `R2`) as first-class outputs of `R1` and `R2`:
- **Timber / charcoal** (`R2` standing wood stock + deforestation halos around smelters/kilns).
- **Hydraulic head** (`ρ g Q H` along `reaches` / `V6-14` centerlines → watermills, trip-hammers, hydro dams).
- **Wind power** (`½ ρ_air v³` from `Climate.wind` → windmills, sailing cabotage).
- **Peat** (wetland `H` deposits).
- **Coal, oil/gas, and bitumen/asphalt** (`province 2` sedimentary basins + `fold` anticline traps + `Rock 4` impermeable caprock; bitumen also unlocks waterproofing & paved roads).
- **Geothermal** (`arc`, `shield`, `uthk` heat proxy).

### Reasoning
Industrialization, mill towns, dam siting, early deforestation around ironworks, and lime/brick kiln economics all depend on **co-located energy + raw material** (e.g., iron + charcoal → early bloomeries; iron + coal + limestone → industrial steel belts; steep high-`Q` gorges → hydro dams). Omitting energy produces arbitrarily placed factories and dams.

### Alternatives Considered & Why Rejected
- **Assume unlimited local energy per era:** Rejected. Removes the physical reason why rivers host mills, why ancient forests vanish near metal districts, and why industrial cities cluster on coalfields.

### Impact on WorldBuilder Invariants
- Zero impact on `Sample`; reuses existing `FLOW`, `Climate.wind`, `H`, `fold`, `province`, `arc`, `uthk`.

### Revisit Trigger
Revisit energy granularity if `R3` finds that tracking more than 4–5 energy classes adds unnecessary parameter complexity with negligible visual/spatial differentiation.

---

## LW-006 · Hybrid 2.5D Heightfield + Explicit Terrain Cutout / Vector-Collider Contract

- **Date:** `2026-12-19`
- **Status:** Accepted (promoted from `Proposed` after `Gate R8-C`)
- **Confidence:** `C3` (`8,192 B` `CutoutChunkMask` verified in [`prototypes/phase0/src/r8_realization.rs`](prototypes/phase0/src/r8_realization.rs); live shader/physics vertical slice remains for `C4`/`C5`)
- **Reversibility:** Medium

### Context
WorldBuilder's terrain export (`elevation.bin`) is a 2.5D heightfield. However, drivable/flyable infrastructure includes **inherently 3D structures that break 2.5D**: tunnels, highway overpasses, multi-level interchanges, bridges with flyable under-clearance, and dam spillways.

### Decision
Adopt a **hybrid representation** for Hook D (`R5` + `R8`):
1. Keep the canonical terrain raster (`elevation.bin`) as a 2.5D heightfield for earthworks, cut-and-fill roadbeds, open-pit quarries, and agricultural terraces.
2. Add an explicit **terrain cutout mask** (hole flags / portal polygons) where tunnels and underpasses pierce terrain.
3. Export 3D spanning structures (bridges, tunnel liners, dams, overpasses, buildings) as **typed vector/grammar primitives** generating separate visual meshes and exact collision geometry for `oc_html_fpv_sim`.

### Reasoning
Pure heightfields cannot produce flyable gaps under bridges or drivable tunnels (critical for an FPV simulator!). Conversely, converting the entire planet to a 3D voxel/SDF representation would destroy WorldBuilder's `32M`-pixel export budget, memory ceiling, and existing erosion/hydrology solvers.

### Alternatives Considered & Why Rejected
- **Full volumetric voxel / SDF terrain rewrite:** Rejected. Catastrophic cost to WorldBuilder V6 solvers, memory, and parity.
- **No tunnels or under-bridge clearance (bridge fills terrain underneath):** Rejected. Destroys FPV flying, road interchanges, and valley-spanning bridge aesthetics.

### Impact on WorldBuilder Invariants
- Keeps `elevation.bin` intact and backwards-compatible; cutout mask and structure primitives travel as additive files alongside `manifest.json`.
- Requires careful coupling with `WATER` / `FLOW` checks so tunnels do not accidentally intersect submerged reservoir/river beds without explicit watertight/submerged flags.

### Revisit Trigger
Revisit during `R5`/`R8` prototyping if Three.js terrain chunk shaders or `oc_html_fpv_sim`'s Rust physics broadphase require a specific hole-mask encoding or convex-decomposition format.

---

## LW-007 · Kick Off `R1` and `R4` in Parallel as Phase 0 Tracks

- **Date:** `2026-12-19`
- **Status:** Accepted
- **Confidence:** `C2`
- **Reversibility:** High

### Context
The full Living World program spans 8 research tracks across 3 dependency layers. Starting all 8 simultaneously invites inconsistent interfaces and wasted rework before the mathematical core is locked.

### Decision
Launch **R1 (Geochemistry, Metallogeny & Aggregate Sorting)** and **R4 (Anisotropic Transport & Material Price Tensor)** in parallel as the two Phase 0 active tracks, keeping `R2` next in queue (with a lightweight biome-impedance stub allowing `R4` to prototype immediately).

### Reasoning
- `R1` grounds the entire **supply side** (what materials and energy exist where, directly bound to WorldBuilder V6.1's real `Planet`, `Climate`, `STACKS`, and `rock(0..5)` signals).
- `R4` grounds the entire **spatial-economics & network core** (least-cost paths, trade reinforcement, road tiers, bridge demand, and `P_m(x, t)`).
- Together they unlock `R2` (supply of timber/food), `R3` (demography on the transport graph), `R5` (roads/dams requiring engineering), and `R7` (architecture consuming `P_m`).

### Alternatives Considered & Why Rejected
- **Start with `R7` (Architecture Grammars) or `R8` (Visuals):** Rejected. Without `R1` and `R4`, building grammars would depend on arbitrary fake palettes rather than real geology and transport economics.
- **Run all 8 tracks concurrently immediately:** Rejected. Too many moving data contracts before the Layer 1/Layer 2 math stabilizes.

### Impact on WorldBuilder Invariants
- Zero risk to WorldBuilder V6.1 production code while Phase 0 tracks remain in `docs/research/living-world/`.

### Revisit Trigger
Promote `R2` (and evaluate `R3`/`R5`) to active status as soon as `R1` and `R4` pass their `C2 → C3` standalone prototype gates. *(Update `2026-12-19`: `R1` and `R4` passed all 10 Phase 0 gates; `R2` promoted to Active `C2` in [`tracks/R2-living-biosphere.md`](tracks/R2-living-biosphere.md).)*

---

## LW-008 · Fixed-Point `u64` Cost Quantization for Bit-Exact Routing

- **Date:** `2026-12-19`
- **Status:** Accepted
- **Confidence:** `C3` (verified by `Gate R4-E` BLAKE3 digest `52eb41a87f6abc6ff1a1b62bf0f68b78df8ae8dc7aa7b3fce99f202ab68f0ae7`)
- **Reversibility:** Medium

### Context
Dijkstra / Fast Marching shortest paths over floating-point edge weights can flip ties across compilers, optimization levels, or thread counts, violating WorldBuilder's bit-exact parity (`LW-003`).

### Decision
Quantize all directional edge traversal costs to fixed-point `u64` ticks using **`COST_SCALE = 10_000.0`** (`0.0001` precision, rounded via `libm::round`, clamped `[1, INF_COST]`), and order the priority queue strictly by **`(cost_q: u64, tile_id: u64, cell_idx: u32)`** with canonical pre-sorted source seeding.

### Reasoning
Integer addition is associative and identical across every platform/engine. Pairing it with `(tile_id, cell_idx)` eliminates equal-cost nondeterminism on flat plains (`Q-R4-01`) and preserves identical results under permuted source insertion order.

### Alternatives Considered & Why Rejected
- **Raw `f64` `BinaryHeap` wrapper:** Rejected due to associative rounding divergence on near-ties across platforms/threads.
- **Coarser `COST_SCALE = 100.0`:** Rejected because fine-scale grade differences on gentle `0.5%–1.5%` rail slopes collapse into identical costs.

### Impact on WorldBuilder Invariants
Directly enforces Invariant #1 (cross-engine bit-exact parity) in `R4` and downstream `R5`/`R6` pathing.

### Revisit Trigger
Revisit `COST_SCALE` if continental `L2` paths (`> 10,000 km`) ever approach `INF_COST = u64::MAX / 4` (current headroom exceeds `4 × 10^14` cost units — safe by >6 orders of magnitude).

---

## LW-009 · Mandatory Soft Reserve-Depletion Guard in `P_m(x, t)`

- **Date:** `2026-12-19`
- **Status:** Accepted
- **Confidence:** `C3` (verified by `Gate R4-D`: mine-1 catchment share `0.458 → 0.375` at `lambda_dep = 2.2`)
- **Reversibility:** High

### Context
Open question `Q-R4-04` asked whether pure min-cost $P_m(x, t)$ (`LW-004`) would let a single giant low-cost deposit monopolize an entire continent indefinitely.

### Decision
Include the soft linear reserve-depletion multiplier in `C_extract(s, t)`:

$$C_{\text{extract}}(s, t) = C_{\text{base}}(s, t) \cdot \left(1 + \lambda_{\text{dep}} \cdot \frac{\text{Extracted}(s, t)}{\max(\text{Reserve}(s), \epsilon)}\right)$$

with default `lambda_dep = 2.2` (tunable per era/material during `R3` calibration).

### Reasoning
In `Gate R4-D`, turning on depletion cleanly reduced the exhausted mine's catchment share from **`45.8%`** to **`37.5%`**, shifting distant consumers onto secondary regional mines—producing authentic mining-boom-and-bust geography and supporting `R3` palimpsest ruins.

### Alternatives Considered & Why Rejected
- **Infinite-capacity mines (`lambda_dep = 0`):** Rejected; produces unrealistic single-mine continental dominance.
- **Full market equilibrium clearing:** Rejected as premature complexity until `R3` multi-epoch tests justify it.

### Impact on WorldBuilder Invariants
Zero extra memory overhead; deterministic scalar multiplier per deposit in `DepositRegistry`.

### Revisit Trigger
Revisit functional form (linear vs. convex quadratic near 90%+ depletion) during `R3` collapse/palimpsest prototyping.

---

## LW-010 · Compact `10 B/cell` `ResourceTileCell` With Lazy LRU Eviction

- **Date:** `2026-12-19`
- **Status:** Accepted
- **Confidence:** `C3` (verified by `Gate R1-E`: `size_of::<ResourceTileCell>() == 10`, `40 × 256 × 256` LRU = `25.00 MiB`)
- **Reversibility:** Medium

### Context
WorldBuilder's WASM linear heap ceiling is `< 1.2 GB` (stress baseline `3 × 10 km @ 1 m` = `1.025 GB`). Question `Q-R1-03` asked how compactly dense `R1` fields can be stored while keeping `Sample` at 30 bytes (`LW-002`).

### Decision
Store per-cell dense `R1` material fields in a `#[repr(C)]` **`ResourceTileCell` (`10 B/cell`)**: `stone_quality: u8`, `grain_frac: [u8; 4]` (sums to `255`), `weathering: u8`, `pozzolana: u8`, `hydro_wind: [u8; 2]` (log-quantized), and `flags: u8` (8 packed bitflags). Cache tiles lazily via a `40`-slot `O(1)` LRU ring matching WorldBuilder's `V6-16` cache architecture.

### Reasoning
Full un-evicted `30M`-cell storage would consume `286.10 MiB` (pushing peak heap past `1.2 GB` on top of `1.025 GB`). Lazy `40 × 256 × 256` LRU eviction holds active working memory to **`25.00 MiB`** (`26.21 MB` decimal) while preserving exact byte round-trip determinism (`BLAKE3` verified).

### Alternatives Considered & Why Rejected
- **Unbounded full-export `ResourceTile` allocation:** Rejected; `1.025 GB + 286 MiB ≈ 1.30 GB` breaches the `< 1.2 GB` WASM ceiling.
- **Float32 per channel (36–40 B/cell):** Rejected; `4×` worse heap footprint with no visual/routing benefit over quantized `u8` + log-scaled power channels.

### Impact on WorldBuilder Invariants
Directly protects Invariant #4 (`< 1.2 GB` WASM linear heap ceiling) and `LW-002` (30-byte `Sample` untouched).

### Revisit Trigger
Revisit during `C4` WASM profiling if `R2` PFT/timber channels share this side-channel or require a separate `6–8 B/cell` `BiosphereTileCell`.

---

## LW-011 · Compact `8 B/cell` `BiosphereTileCell` and Shared 5-PFT Transfer Function

- **Date:** `2026-12-19`
- **Status:** Accepted
- **Confidence:** `C3` (verified by `R2-E` & live `atlas` Stage 5 in [`reports/phase1-r2-and-atlas-validation.md`](reports/phase1-r2-and-atlas-validation.md))
- **Reversibility:** Medium

### Context
Track `R2` needs 5-PFT composition, standing timber volume, and agricultural potential at both macro (`k=8`–`L4`) and local (`L14`) scales without inflating WorldBuilder's 30-byte `Sample` (`LW-002`) or exceeding the `< 1.2 GB` WASM heap ceiling.

### Decision
Store dense `R2` fields in a separate `#[repr(C)]` **`BiosphereTileCell` (`8 B/cell`)**: `timber_m3_ha_q: u16` (scaled `0..1000 m³/ha`), `pft: [u8; 5]` (sum = `255`), and `arability: u8`. Evaluate the **exact same pointwise `pft_weights(...)` transfer function** at both macro and local scales.

### Reasoning
A `40 × 256 × 256` lazy LRU ring uses **`20.00 MiB`** (`25 + 20 = 45 MiB` combined with `LW-010` `ResourceTileCell`). Macro-vs-local L1 error measured **`0.3382`** (synthetic) and **`0.4405`** (live `atlas` Stage 5 with sharp wet/dry riverbeds), keeping both scales closely coupled while preserving exact BLAKE3 determinism.

### Alternatives Considered & Why Rejected
- **Separate macro and local biome classifiers:** Rejected; causes zoom-transition biome popping and drift between `R3` global history and `R7` local architecture.
- **Merging into `ResourceTileCell` (18 B/cell):** Rejected initially so abiotic `R1` runs stay lighter when biosphere/harvesting is disabled.

### Impact on WorldBuilder Invariants
Preserves 30-byte `Sample` (`LW-002`), `< 1.2 GB` WASM heap, and BLAKE3 determinism.

### Revisit Trigger
Revisit during `C4` if `0.44` wet/dry L1 error on large mixed coastal/river `L4` cells requires sub-pixel wet-fraction conditioning.

---

## LW-012 · Equilibrium Graded-Profile Delta Cap for Coarse `k=8` River Reaches

- **Date:** `2026-12-19`
- **Status:** Accepted
- **Confidence:** `C3` (verified directly on `1,000` real `codex/worldbuilder-v6.1` `1154a9f` `atlas` reaches)
- **Reversibility:** High

### Context
Live `atlas` validation revealed that `k=8` (`~28 km`) coastal delta receiver edges drop straight from land (`z_start med = +586.3 m`) to deep ocean (`z_end med = -599.1 m`), producing raw chord slopes of **`2.2%–7.9%` (`med 4.36%`)** and unphysical raw Shields **`D50 = 303.8 mm` (boulders)** on deltas.

### Decision
Never feed raw `k=8` land→ocean inter-cell chord slopes directly into Shields `D50`. When a coarse reach enters sea level (`z_end <= 0.0`) or `slope < 5e-4`, clamp sea level and apply the equilibrium graded-profile cap:

$$S_{\text{eq}}(q) = \min\!\left(S_{\text{raw}},\, 1.8 \times 10^{-4} \cdot \left(\frac{q}{100}\right)^{-0.45}\right)$$

plus distributary width amplification and suspended-load blend (`~0.18 mm`). Prefer Stage 3–5 (`L6–L12`) river profiles wherever zoomed tiles exist.

### Reasoning
Restores real `atlas` coastal delta `D50 p10/p50/p90` from **`[180.36, 303.80, 505.76] mm`** (boulders) to **`[1.023, 1.041, 1.055] mm`** (sand), keeping headwaters (`41.03 mm`) properly coarser than deltas.

### Alternatives Considered & Why Rejected
- **Raw `k=8` chord slope in Shields stress:** Rejected; completely inverts real river fining (`hw 41 mm < mid 169 mm < delta 304 mm`).

### Impact on WorldBuilder Invariants
Read-only proxy in `R1` side-channel; zero mutation of WorldBuilder `Planet` elevation or `FLOW`.

### Revisit Trigger
Replace or refine at `C4` once `L6–L12` Stage 3–5 river centerline profiles (`V6-14`) supply true local alluvial bed slopes.

---

## LW-013 · Contour-Detour-First Rail Routing With Explicit Tunnel Crossover

- **Date:** `2026-12-19`
- **Status:** Proposed
- **Confidence:** `C3` (measured on real `atlas` `32 × 32 km` Stage 3 mountain divide `1154a9f`)
- **Reversibility:** High

### Context
Track `R5` (`Q-R5-03`) needs a principled rule deciding when a high-grade transport corridor (`rail`, `highway`) takes a contour-hugging **surface detour** versus piercing a **tunnel** (`LW-006`).

### Decision
Route `R4` surface paths first using steep nonlinear grade cliffs (allowing realistic contour detours), then invoke `R5` tunnel piercing only where `direct_tunnel > 0` **and** `ΔL_detour / L_tunnel >= C_tunnel / C_surface`.

### Reasoning
On the real `atlas` `32 × 32 km` divide (`[1065.6..1712.2] m`), `rail` automatically found a gentle **`1.6%`** valley contour (**`52.08 km`**, **`+19.75 km` detour** over `32.33 km` straight) while `cart` took **`34.96 km` (`3.8%`)** and `foot` took **`33.49 km` (`5.1%`)**. Defaulting to detours matches real railroad economics and keeps costly 2.5D terrain cutouts (`LW-006`) sparse and purposeful.

### Alternatives Considered & Why Rejected
- **Straight-line tunnels whenever elevation exceeds grade ceiling:** Rejected; over-allocates expensive tunnels on divides that real rail lines contour around.

### Impact on WorldBuilder Invariants
Minimizes 2.5D cutout mask density (`LW-006`) and keeps `R4`/`R5` decoupled cleanly.

### Revisit Trigger
Promote to `Accepted` during `R5` prototype once tested on a sheer alpine wall fixture where `direct_tunnel > 0`.

---

## LW-014 · Evolution-First Priority & Narrow WorldBuilder V7+ Adapter Contract

- **Date:** `2026-12-19`
- **Status:** Accepted *(User-Confirmed)*
- **Confidence:** `C3` (project charter locked; `codex/worldbuilder-v7` verified at `1154a9f`)
- **Reversibility:** Medium

### Context
WorldBuilder is actively evolving (now `codex/worldbuilder-v7` at commit `1154a9f`). Early planning risked over-investing in heavy 3D civil features (such as dam spillways and reservoir backwater) before civilizational evolution existed.

### Decision
1. Prioritize **interactive millennia evolution and parameter-sensitivity experimentation** as the primary product; walking/driving/flying in `oc_html_fpv_sim` is the downstream payoff layer (`Hook D`).
2. Defer heavy hydro-engineering/dams/tunnels into **`R5b`**, separating them from lightweight road grading and bridges (**`R5a`**).
3. Decouple Living World from WorldBuilder internals behind a narrow **read-only adapter contract** (reading `Planet`, `Climate`, `STACKS`, `rock(0..5)`, `Sample`, and `reaches`) so future V7+ refactors mesh cleanly.

### Reasoning
Aligns effort directly with the user's stated goal (*"see the evolution and seeing how adjusting parameters changes future; navigating it on my own later is just a cherry on top"*) and shields Living World math from WorldBuilder churn.

### Alternatives Considered & Why Rejected
- **Building dams/spillways before settlements exist:** Rejected; high friction (`Q-R5-01`/`Q-R5-02`), zero visible evolution payoff.
- **Tightly coupling directly inside WorldBuilder V7 solver loops:** Rejected; slows iteration and breaks on V7+ changes.

### Impact on WorldBuilder Invariants
Zero modification to WorldBuilder V7 crates during research/prototyping.

### Revisit Trigger
Revisit adapter fields whenever `codex/worldbuilder-v7` alters `Planet`, `STACKS`, or `Sample` layouts.

---

## LW-015 · Generalized Physical Capability Space Replacing Baked Earth Eras

- **Date:** `2026-12-19`
- **Status:** Accepted *(User-Confirmed)*
- **Confidence:** `C3` (validated by `Gate R3-A` in [`reports/phase2-r3-evolution-validation.md`](reports/phase2-r3-evolution-validation.md))
- **Reversibility:** Medium

### Context
Earlier drafts referenced hardcoded Earth historical labels (*"Bronze Age → Roman → Victorian Rail"*). The user asked whether technological progression can be generalized instead of baked in.

### Decision
Model civilizational capability as a **continuous 5-dimensional physical capability vector** `C = [c_cal, c_therm, c_motive, c_struct, c_org] ∈ [0, 1]^5`:
- **Caloric/metabolic surplus (`c_cal`)** — carbs, water, preservation, freeing non-farming labor.
- **Process temperature (`c_therm`)** — `T_furnace = 250 + 1650 · c_therm^1.4` (`250 → 1900 °C`), unlocking clay, lime, Cu/Sn/glass, Fe/steel, cement/Al purely by local fuel + ore physics.
- **Motive power (`c_motive`)** — muscle → draft → hydro/wind → fossil/thermal → grid.
- **Structural span & binder (`c_struct`)** — earth/wood → masonry → hydraulic concrete → tension trusses/steel.
- **Transport & coordination scale (`c_org`)** — logistics, literacy, governance reach.

### Reasoning
A coal-free world naturally evolves hydro/wind/maritime civilization; a tin-free world skips bronze straight into bog iron; an ash+limestone coast discovers hydraulic concrete early — **zero hardcoded Earth tech tree**.

### Alternatives Considered & Why Rejected
- **Discrete Earth-era enum (`Stone → Bronze → Iron → Medieval → Industrial → Modern`):** Rejected; forces every planet into identical Earth history regardless of its actual resources and energy mix.

### Impact on WorldBuilder Invariants
Compact `5 B/node` (`u8[5]`) inside `MacroKeyframeCell`, fully deterministic under `libm`.

### Revisit Trigger
Revisit dimensionality during `R7` architecture grammar work if structural typologies require splitting binder vs. tensile metal capabilities.

---

## LW-016 · Strictly Top-Down Multi-Center Detail Abstraction

- **Date:** `2026-12-19`
- **Status:** Accepted *(User-Confirmed)*
- **Confidence:** `C3` (directly preserves WorldBuilder `export::invariant` and JSON seed sharing)
- **Reversibility:** Low

### Context
Simulating an entire planet at uniform `1 m` resolution is impossible, yet interconnected systems (trade, migration, depletion, empires) require planet-scale feedback. Users want to zoom into **one or more chosen centers of detail** while keeping the rest of the planet simulated at higher abstraction.

### Decision
Solve the **entire planet globally at coarse macro abstraction** (`R3`, e.g., `k=7`/`k=8`/land-node graph capturing circular global feedbacks), then run **unlimited strictly top-down read-only centers of detail** (`L4`–`L14`, `R5a`/`R6`/`R7`/`R8`). Opening, moving, or adding Center B **never** feeds back into the macro planet or alters Center A.

### Reasoning
Preserves exact JSON seed sharing (`LW-003`) and `export::invariant` while allowing arbitrary multi-spot zooming across a globally coherent living world.

### Alternatives Considered & Why Rejected
- **Two-way micro→macro feedback from open detail boxes:** Rejected; breaks `export::invariant` and makes Center A depend on whether the user opened Center B.

### Impact on WorldBuilder Invariants
Fully enforces Invariant #3 (`export::invariant`) and enables independent per-center lazy LRU caching (`< 1.2 GB` WASM).

### Revisit Trigger
None planned; relaxing top-down isolation would break shareable deterministic seeds.

---

## LW-017 · Human-Baseline Biology With Spatially Evolving Cultural Traits

- **Date:** `2026-12-19`
- **Status:** Accepted *(User-Confirmed)*
- **Confidence:** `C3` (validated by `Gate R3-B` in [`reports/phase2-r3-evolution-validation.md`](reports/phase2-r3-evolution-validation.md))
- **Reversibility:** High

### Context
The user confirmed human-baseline biological needs (carbohydrates, water, terrestrial thermal comfort) with tunable global sliders — while expecting different regions to **evolve those values organically over millennia**.

### Decision
Treat user cultural sliders (`innovation`, `trade_openness`, `stewardship`, `expansionism`) as **initial global priors** `Θ_0 ∈ [0.05, 0.95]^4` (plus a `drift_rate` slider). Each macro region carries its own evolving trait vector `Θ_i(t)` updated every epoch by:
1. Local environmental & historical selection toward `Θ_i*(env, trade_degree, depletion_stress, shock)`.
2. Anisotropic diffusion along neighbor/trade edges (modulated by `θ_trade` and climate similarity).

### Reasoning
Produces diverging regional cultures from identical starting sliders: coastal/trade hubs become mercantile and innovative, resource-stressed regions learn stewardship, and isolated interiors drift conservatively — making slider experiments genuinely rich.

### Alternatives Considered & Why Rejected
- **Static global slider constants across the whole planet for 10 kyr:** Rejected; prevents regional cultural divergence requested by the user.
- **Full alien biology niche sliders:** Deferred cleanly; human-baseline keeps `R2`/`R3` grounded first while leaving a parameterizable comfort band.

### Impact on WorldBuilder Invariants
Only `4 B/node` (`u8[4]`) inside `MacroKeyframeCell`; pure-Rust `libm` deterministic updates.

### Revisit Trigger
Revisit selection-target curves if `R3` runs converge too homogeneously or oscillate violently under high `drift_rate`.

---

## LW-018 · Compact `16 B/node` `MacroKeyframeCell` and `25 yr` Fixed-Step `R3` Solver

- **Date:** `2026-12-19`
- **Status:** Accepted
- **Confidence:** `C3` (verified by `Gate R3-D` `104.93 ms` & `Gate R3-E` `38.15 MiB` in [`reports/phase2-r3-evolution-validation.md`](reports/phase2-r3-evolution-validation.md))
- **Reversibility:** Medium

### Context
Track `R3` needs to simulate `10,000+` years globally in `< 1 s` (WASM budget, `Q-R3-01`) and store `250+` scrubbable timeline keyframes within `< 120 MiB` active heap (`Q-R3-02`, `V6-02`).

### Decision
Use a fixed **`Δt = 25 yr`** step (`400` epochs = `10,000 yr`) on the canonical sorted macro land-node graph, serializing each sampled keyframe as a `#[repr(C)]` **`16 B/node` `MacroKeyframeCell`** (`pop_q: u16`, `ruin_q: u8`, `cap: [u8; 5]`, `traits: [u8; 4]`, `stocks: [u8; 3]`, `flags: u8`).

### Reasoning
On `2,007` live WorldBuilder V7 (`1154a9f`) `atlas` nodes, `400` epochs finished in **`104.93 ms`** (`--release`, **`9.5×` faster** than `< 1 s`). `250` uncompressed keyframes across `10,000` nodes occupy **`38.15 MiB`** — well under `< 120 MiB` even before OPFS delta compression.

### Alternatives Considered & Why Rejected
- **1-year fixed step (`10,000` epochs):** Rejected; `25×` slower with negligible extra signal on macro civilizational timescales.
- **Unpacked `f64` keyframe snapshots:** Rejected; `~5×` larger heap footprint.

### Impact on WorldBuilder Invariants
Preserves `< 1.2 GB` WASM ceiling, `< 120 MiB` timeline ceiling, and bit-exact BLAKE3 parity (`LW-003`).

### Revisit Trigger
Re-benchmark inside single-threaded WASM at `C4` if node counts grow beyond `10,000`.

---

## LW-019 · Compact `20 B/building` `BuildingGrammarIR` and Physical 7-System Selector

- **Date:** `2026-12-19`
- **Status:** Accepted
- **Confidence:** `C3` (verified by `R7-A..R7-E` in [`reports/phase3-r7-grammars-validation.md`](reports/phase3-r7-grammars-validation.md))
- **Reversibility:** Medium

### Context
Track `R7` needs a compact, deterministic representation for entire cities (`Q-R7-01`), visual cohesion with WorldBuilder `rock(0..5)` cliffs (`Q-R7-02`, `V6-20`), and zero baked Earth eras (`LW-015`).

### Decision
Compile each parcel into a `#[repr(C)]` **`20 B` `BuildingGrammarIR`** (`seed: u32`, `span_dm/width_dm/depth_dm: u16`, plus 10 packed `u8` fields) selected by minimizing effective cost per floor-m² across 7 physically unlocked structural systems (`EarthThatch`, `TimberFrame`, `DryStone`, `MortaredMasonry`, `FiredBrick`, `HydraulicConcrete`, `SteelGlassFrame`). Stone walls inherit `site.rock_id` (`0..5`) verbatim.

### Reasoning
A `50,000`-building megacity fits in **`0.954 MiB`** (`<< 1.2 GB` WASM ceiling), preserves bit-exact BLAKE3 parity, scales cleanly with gravity (`[91, 48, 29]` max floors at `0.4/1.0/2.0 g`), and matches local rock PBR tokens automatically.

### Alternatives Considered & Why Rejected
- **Pre-baked mesh serialization per city:** Rejected; gigabytes of data violating JSON seed sharing (`LW-003`).
- **Hardcoded Earth architectural styles:** Rejected; violates `LW-015`.

### Impact on WorldBuilder Invariants
Zero `Sample` bloat (`LW-002`); additive sparse layer for `R8`.

### Revisit Trigger
Revisit during `R8` mesh expansion if facade articulation requires an extra `4 B` style/bay tag.

---

## LW-020 · Canonical City-Core Frame & `24 B` `ParcelRecord` for Seam-Free Cities

- **Date:** `2026-12-19`
- **Status:** Accepted
- **Confidence:** `C3` (verified by `R6-A..R6-E` in [`reports/phase4-r6-r5a-validation.md`](reports/phase4-r6-r5a-validation.md))
- **Reversibility:** Medium

### Context
Large metropolises span multiple `L10`/`L12` cubed-sphere tiles (`Q-R6-01`), risking torn streets and duplicated buildings if generated per tile.

### Decision
Compute every settlement inside its own **planet-fixed City-Core Frame** (`id = blake3_u64(city_id, gx, gy)`), storing each lot as a **`24 B` `ParcelRecord`**, and clip canonically to intersecting tiles via `clip_city_to_tile()`. Pair with `R2`'s live `atlas` moist-bank farming rule (zero submerged farms).

### Reasoning
Splitting a `614`-parcel city across `x = 0` produced `293 + 321 = 614` parcels with **bit-exact BLAKE3 parity** to the unclipped city; `50,000` parcels + `20 B` `R7` IR occupy only **`2.098 MiB`**.

### Alternatives Considered & Why Rejected
- **Per-tile independent street generation:** Rejected; guarantees street/block seams at tile borders.

### Impact on WorldBuilder Invariants
Preserves `export::invariant`, `LW-016` top-down isolation, and `< 1.2 GB` WASM heap.

### Revisit Trigger
Revisit during `R8` if multi-center metropolitan overlap needs a deterministic precedence rule.

---

## LW-021 · `AnthroMassLedger` Conservation & Reserved `16 B` `R5b` Extension Hooks

- **Date:** `2026-12-19`
- **Status:** Accepted
- **Confidence:** `C3` (verified by `R5a-A..R5a-E` in [`reports/phase4-r6-r5a-validation.md`](reports/phase4-r6-r5a-validation.md))
- **Reversibility:** Medium

### Context
Earthworks (`R5a`) move bedrock `B` and sediment `S`, risking violations of WorldBuilder Stage 5's `column_budget() <= 2e-7` (`Q-R5-02`), while heavy dams/tunnels (`R5b`) are deferred (`LW-014`).

### Decision
Route every cut/fill/quarry edit through `AnthroMassLedger { cut_bedrock_m3, cut_sediment_m3, fill_sediment_m3, quarry_export_m3 }`, forbid filling wetted river channels (`channel_fill == 0`), and reserve two `16 B` binary hooks (`WaterOverrideHook`, `CutoutPortalHook`) for deferred `R5b`.

### Reasoning
Achieved **`3.35e-10`** road mass-balance error and **`0.00e0`** quarry error (`>> 500×` tighter than WorldBuilder's `2e-7` requirement), while keeping `R5b` cleanly decoupled.

### Alternatives Considered & Why Rejected
- **Unaccounted heightfield stamping:** Rejected; silently breaks `column_budget()` conservation.

### Impact on WorldBuilder Invariants
Directly protects Invariant #2 (mass conservation) and prepares `LW-006` cutouts cleanly.

### Revisit Trigger
Expand hooks when activating deferred `R5b` dams/reservoirs/tunnels.

---

## LW-022 · `WBLW_V1\0` Additive Export Bundle, `MapDoc` v2 Adapter & Evolution Diff Overlay

- **Date:** `2026-12-19`
- **Status:** Accepted
- **Confidence:** `C3` (verified by `R8-A..R8-E` in [`reports/phase5-r8-realization-and-c4-blueprint.md`](reports/phase5-r8-realization-and-c4-blueprint.md))
- **Reversibility:** Medium

### Context
Track `R8` must hand off `R3`–`R7` outputs to both WorldBuilder's Globe Evolution Workbench (`LW-014`) and `oc_html_fpv_sim`'s frozen `MapDoc` v2 interface without touching WorldBuilder's core `.bin` files (`LW-002`).

### Decision
Ship an additive **`WBLW_V1\0` binary bundle** (`36 B` header + `24 B` `ParcelRecord` + `20 B` `BuildingGrammarIR` + `16 B` `R5b` hooks + trailing `32 B` BLAKE3 checksum), paired with `8,192 B` sparse `CutoutChunkMask` chunks, a read-only `MapDoc` v2 adapter, and a live `R3` counterfactual slider diff overlay.

### Reasoning
Full `614`-building bundle weighs **`27,116 B`** with tamper rejection; `50,000`-building megacity uses **`26` draw calls**, **`3.06 MiB` VRAM**, and **`0.003 MiB/s`** streaming @ `40 m/s`; live V7 diff highlights **`2,007 / 2,007`** changed nodes (`mean |dT_furnace| = 149.1 °C`).

### Alternatives Considered & Why Rejected
- **Modifying `elevation.bin` / `MapDoc` v2 schema directly:** Rejected; breaks frozen simulator contract and WorldBuilder ABI.

### Impact on WorldBuilder Invariants
Fully additive, BLAKE3-verified, and strictly obeys `LW-002`, `LW-003`, and `LW-014`.

### Revisit Trigger
Revisit during `C4`/`C5` GPU timer profiling (`V6-18`) if instanced shadow passes exceed target frame budget on low-end WebGL 2 hardware.

---

## LW-023 · Epistemic Audit & `C3` Evidence Bar

- **Date:** `2026-12-19`
- **Status:** Accepted (User-Approved Audit)
- **Confidence:** `C4` (governance rule grounded in direct code audit)
- **Reversibility:** High

### Context
A candid code audit after `R8` revealed that `R5a`, `R6`, `R7`, and especially `R8` had been rated `C3` based on thin struct/contract stubs, arithmetic budgets, a flat Cartesian parcel grid, a 1D smoothing pass with a tautological river-bridge assertion (`channel_fill_m3: 0.0` passed in and asserted back), and zero real rendering or physics tests. Meanwhile, `R1` live `atlas` ore intensities remained uncalibrated (`Cu = 9`, `Sn = 2,426`, `PbZn = 0`, `pozzolana = 0`) and `R3` live `atlas` ran over a flat Euclidean kNN graph with `ruins = 0` and flat trade sensitivity (`78,160 → 78,170`).

### Decision
1. **Recalibrate overstated tracks honestly:** Downgrade `R5a → C2`, `R6 → C2`, `R7 → C2+`, and `R8 → C2` in [`README.md`](README.md) and [`CONFIDENCE-AND-OPEN-QUESTIONS.md`](CONFIDENCE-AND-OPEN-QUESTIONS.md), and reopen `Q-R5-03`, `Q-R6-02`, `Q-R8-01`, `Q-R8-02`, and `Q-R8-03` at `C2`.
2. **Raise the `C3` evidence bar:** A track may only claim `C3` when its core mechanism is (a) non-trivial and genuinely coupled (no pass-through tautologies or hardcoded output counts), (b) stressed against real WorldBuilder V7+ fixtures so edge cases actually execute (e.g. non-zero cut/fill on real terrain, real folded-strata ores, real spherical/anisotropic transport barriers), and (c) accompanied by **visually inspectable diagnostic output** (HTML/Canvas/SVG/PNG) whenever spatial or evolutionary patterns are claimed.
3. **Prioritize the user's primary product (`LW-014`):** Fix `R5a`'s tautological test, recalibrate `R1` folded-strata ores on live `atlas`, and deeply couple `R1 + R4 + R3` (spherical great-circle + anisotropic terrain + maritime lanes + resource arbitrage + persistent ruins + interactive HTML5 Canvas Evolution Workbench) **before** deepening `R6`/`R7`/`R8` geometry.

### Alternatives Considered & Why Rejected
- **Leave `C3` ratings intact with footnotes:** Rejected; directly violates Invariant #5 (Epistemic honesty) and misleads future sessions into skipping foundational math.

### Impact on WorldBuilder Invariants
Restores strict alignment with Invariant #5 (Epistemic honesty) and strengthens `LW-014` (evolution-first prioritization).

### Revisit Trigger
Re-evaluate `R5a`, `R6`, `R7`, and `R8` for `C3` only when each satisfies the coupled, non-tautological, visually inspectable evidence bar above.

---

## LW-024 · Ground-Truth WorldBuilder V7 (`238bc51`) & `oc_html_fpv_sim` Physics Contracts

- **Date:** `2026-12-19`
- **Status:** Accepted
- **Confidence:** `C4` (audited directly against `codex/worldbuilder-v7` @ `238bc51` and `oc_html_fpv_sim` source)
- **Reversibility:** High

### Context
Prior Living World phases relied on offline CSV exports where `wind_ms = 1.000` everywhere and `strata()` depth used an assumed `* 0.15` proxy, while `Q-R8-01` assumed `oc_html_fpv_sim` lacked terrain cutout support in Rust physics.

### Decision
Lock the narrow read-only adapter (`src/v7_adapter.rs`) to V7's exact source contracts:
1. Pass exact `values[B][i] + climate[i].fold` into `strata(depth, province)` (`tile.rs:128-133`), isolating offline CSV reconstruction in `offline_csv_strata_rock_id()`.
2. Reconstruct physical wind speed (`m/s`) from V7's pre-normalized zonal-band + Froude blocking formula (`global.rs:990-1009`), since V7 stores `t.wind[i] = wind.unit()`.
3. Port V7's exact cubed-sphere `ADJ`, `basis`, `sphere`, `cube`, `rotate`, and `TileId::at` (`topology/src/lib.rs:58-129`), and use `CubeSpatialGrid` (`BTreeMap`, `O(N)`) whenever `Globe::adj` is unavailable offline.
4. Mirror `oc_html_fpv_sim`'s existing `rust/src/colliders.rs` serde JSON (`box`, `cylinder`, `tunnel`) and leverage `rust/src/world.rs:339-345` `Terrain::contact_ground` (`shapes.bore_floor(p)`) directly for tunnel cutouts.

### Reasoning
Eliminates guessing at V7 field semantics and proves `oc_html_fpv_sim` already has a working heightfield cutout mechanism for tunnels.

### Alternatives Considered & Why Rejected
- **Modify WorldBuilder V7 `t.wind` or `oc_html_fpv_sim` schema directly:** Rejected per `LW-014` (decoupled read-only adapter).

### Impact on WorldBuilder Invariants
Zero edits outside `docs/research/living-world/`; strengthens Invariant #1 (parity) and Invariant #5 (epistemic honesty).

### Revisit Trigger
Re-audit `v7_adapter.rs` whenever `codex/worldbuilder-v7` changes `tile.rs`, `global.rs`, or `topology/src/lib.rs`.

---

## LW-025 · Emergent Polities, Endogenous Boom-Bust Ruins, Real `R2→R3`, `20 B` Keyframe & WASM Parity

- **Date:** `2026-12-19`
- **Status:** Accepted
- **Confidence:** `C3` (verified by `R3-F`, `R3-G`, and `bench_wasm.mjs` bit-exact native↔WASM BLAKE3 parity)
- **Reversibility:** Medium

### Context
The post-Phase-8 clarity audit flagged four `R3` gaps: bypassed `R2` carrying capacities/timber ODE, no emergent polities/borders, shock-dominated ruins (`shock=0` rarely ruined nodes), and unmeasured single-threaded WASM timing on full `10,000`-node `k=8` scales.

### Decision
1. Wire real `r2_biosphere` (`pft_weights`, `carrying_capacities`, `climax_timber_m3_ha`, `step_timber_ode`) directly into `r3_evolution.rs`.
2. Expand `MacroKeyframeCell` from `16 B` to **`20 B`** (`polity_id: u16`, `style_seed: u16`; `250 × 10k` raw = **`47.68 MiB`**, `<< 120 MiB`), with civic nucleation, influence spread, capital-collapse fragmentation, and inter-polity border tariff friction.
3. Add zero-shock endogenous bust contractions triggered by un-substitutable ore depletion, timber depletion, or `> 55%` trade-flux loss.
4. Replace `O(N^2)` graph/coast scans with `CubeSpatialGrid` (`O(N)`) and verify single-threaded `wasm32-unknown-unknown` timing & bit-exact BLAKE3 parity (`bench_wasm.mjs`).

### Reasoning
Live `atlas` runs in **`326.72 ms`** (`2,007` nodes) and **`1,018.18 ms`** (`10,000` nodes) in real single-threaded WASM (`448,013 B` `.wasm`) with **bit-exact 32-byte native↔WASM BLAKE3 match**, producing `290` polities / `1,686` borders and `low_stew=161 > high_stew=81` zero-shock endogenous ruins.

### Alternatives Considered & Why Rejected
- **Continuous fields only without discrete polities:** Rejected; polities + border tariffs materially enrich trade redirection and architectural lineage (`style_seed`).

### Impact on WorldBuilder Invariants
Preserves Invariant #1 (verified bit-exact native↔WASM), Invariant #4 (`47.68 MiB << 120 MiB`), and `LW-014`.

### Revisit Trigger
Revisit `MacroKeyframeCell` sizing if multi-tier diplomacy or alliance graphs are added later.

---

## LW-026 · Missing Middle (`k=8 → L4 → L12`) Bridge, 12-Edge/8-Corner Seams & Unified Valley

- **Date:** `2026-12-19`
- **Status:** Accepted
- **Confidence:** `C3` (verified by `SB-A`, `SB-B/C`, `R5a-I`, `SB-D` in `src/scale_bridge.rs`)
- **Reversibility:** Medium

### Context
Tracks `R1`–`R8` previously ran on disconnected windows (`k=8` globe, `32 km` divide, `1 km` valley) with hardcoded `MaterialPrices`, hardcoded `0.35 rad` azimuth, flat 2-tile seams, and `R5a`/`R6` editing separate terrain copies.

### Decision
Establish `src/scale_bridge.rs` as the canonical cross-scale coupling layer:
1. `spawn_macro_settlements()` decomposes `R3` `k=8` nodes into Zipf-ranked capitals/towns/villages strictly top-down (`LW-016`), conserving population (`< 1e-6`) and rejecting water/cliffs.
2. Verify `R4` portal routing and `R6` City-Core clipping across **all `12` cube edges** and **all `8` 3-way cube corners** via V7 `sphere`/`cube`/`rotate` (`0` disconnected seams, `0.0000%` error).
3. Drape `R5a` hairpin switchbacks onto a real `28%` 2D DEM (`R5a-I`: `5` legs, `7.36%`, `err = 9.94e-16`).
4. Run `run_unified_atlas_valley()` (`SB-D`) connecting live `R1+R2+R4` prices & azimuth → `R3` polity/cap/ruin → `R5a` highway/bridge/quarry → `z_graded` + `exclusion_mask` → exclusion-aware `R6` (`234` parcels, `0` overlaps) → real-price `R7`.

### Reasoning
Eliminates every mocked handoff between `R1` and `R7` while proving zero cubed-sphere seam artifacts and exact `AnthroMassLedger` conservation (`5.05e-16`).

### Alternatives Considered & Why Rejected
- **Per-tile flat Cartesian seam tests:** Rejected; missed rotated tangent frames and 3-way cube corners.

### Impact on WorldBuilder Invariants
Directly enforces Invariant #2 (mass balance `5.05e-16`), Invariant #3 (`LW-016` top-down isolation), and `V6-15`-style seam safety.

### Revisit Trigger
Extend `SB-D` to additional WorldBuilder V7+ biome windows (arid desert, high-gravity plateau) during `C4`.

---

## LW-027 · 3-Tier Procedural-Facade + Instanced-Kit LOD2 & Flat `MapDoc` v2 / `ColliderShape` Contract

- **Date:** `2026-12-19`
- **Status:** Accepted
- **Confidence:** `C3` (verified by `R8-H`, `map-doc.js` `fromJSON()`/`toTerrainSpec()`, Python collider validation, and WebGL 2 viewer)
- **Reversibility:** High

### Context
Phase 8's naive AST mesh expanded `210` buildings into `398,430` triangles (`~1,900` tris/building), making `50,000`-building megacities impractical, and the Phase 8 `MapDoc` v2 export nested `heights` inside `terrain` instead of `map-doc.js`'s required flat top-level schema.

### Decision
1. Adopt a **3-tier rendering architecture**: LOD0 impostors (`> 600 m`), LOD1 merged per-material massing (`150..600 m`) with a **procedural GLSL facade shader** (`0` extra window triangles), and LOD2 (`< 150 m`) shared **`ArchitecturalKitAtlas`** (`6` kits = **`288` unique tris**, **`99.93%` reduction** vs. `398,430`) instanced via compact **`32 B` `KitInstance`** transforms.
2. Emit missing ground layers (`R6` draped curved street ribbons, `R2` instanced trees & moist-bank farm quads, `R5a` quarry walls & waterfront pier).
3. Export `MapDoc` v2 in `map-doc.js`'s **exact flat top-level schema** (`heights[]`, `zones[]`, `width_m`, `height_m`, `spacing_m`, `water_level_m`, `objects[]`) paired with `oc_html_fpv_sim.colliders.v1` (`box`, `cylinder`, `tunnel`).

### Reasoning
Drops the standalone WebGL 2 viewer from `2.19 MiB` to **`0.30 MiB`** while rendering all `234` buildings, streets, `497` trees, `83` farms, bridge, pier, and `2,808` instanced LOD2 kits; `50k` megacity camera sweep uses **`22` draws**, **`81,040` visible tris**, and **`3.27 MiB`** resident GPU buffers.

### Alternatives Considered & Why Rejected
- **Baked per-building LOD2 window/door boxes:** Rejected (`398k` tris for `210` buildings ≈ `95M` tris for `50k`).

### Impact on WorldBuilder Invariants
Keeps GPU/WASM memory minimal (`3.27 MiB << 1.2 GB`) and obeys the frozen `MapDoc` v2 ABI.

### Revisit Trigger
Measure real WebGL 2 GPU timer p95/p99 (`V6-18`) during `C4`/`C5` integration inside `oc_html_fpv_sim`.

---

## LW-028 · Whole-System `R1`–`R8` Consistency Audit & WorldBuilder V7.1.0 (`planet-living`) Drop-In Interface

- **Date:** `2026-12-20`
- **Status:** Accepted
- **Confidence:** `C3` (all `63/63` prototype tests, `wasm32` parity, `map-doc.js` validation, and `colliders.json` cross-parity verified)
- **Reversibility:** High

### Context
A whole-system audit across `R1`–`R8` and the live uncommitted WorldBuilder V7.1.0 workspace (`/Users/fuho/Repos/oc_html_fpv_sim-v6a/worldbuilder/`, namespace `worldbuilder-7.1.0`) identified 7 integration/parity issues (`A1`–`A7`), including two concrete `MapDoc`/collider export bugs in `r8_realization.rs` (`A4`, `A5`) and three live V7.1 API constraints (`A1`, `A2`, `A3`).

### Decision
1. **Macro prefix aggregation (`A1`):** Never run `R3` directly on V7.1's `k=8` (`655,362`-vertex) drainage mesh; reduce upward in $O(N)$ via `Globe.parents` onto `k=5` (`10,242` verts, default WASM) or `k=6` (`40,962` verts) per [`PLANET-LIVING-CRATE-SPEC.md`](PLANET-LIVING-CRATE-SPEC.md).
2. **Zero-copy `Packed` borrowing (`A2`):** `V7TileView` borrows `Arc<Vec<u8>>` directly from `Cache::tile()` (respecting V7.1's tightened **`288 MiB`** WASM tile-cache ceiling) and reconstructs climate/fold/wind from `Planet` at `cube.world(id.point(x, y))`.
3. **Stage-guarded side channels (`A3`):** `TileView::insolation_01()` and `biome_weights()` return `None` when `stage() < 5`, preventing misreads of private `pack_reach`/`reach_point` metadata (`tile.rs:1085-1108`).
4. **Climate forcing & namespace:** Drive `R3` `10 kyr` climate forcing from V7.1's `Planet.recent` (`1,001` 1 kyr samples) and key `planet-living` caches under `LIVING_NAMESPACE = b"worldbuilder-7.1.0-living-v1"`.
5. **Canonical `MapDoc` v2 `ZONE` & North-up parity (`A4`, `A5`):** Emit `ZONE.WATER = 2`, `ZONE.GRAVEL = 3`, `ZONE.GRASS = 0`, map physics `y_north = half_span - wy`, negate physics `yaw`, and map tree trunk cylinders using `py = t.pos[2]` (matching `map-doc.js` `toTerrainSpec()` and `rust/src/colliders.rs`).
6. **Zero-magic-number config (`A7`):** Consolidate remaining inline constants from `R1`/`R2`/`R4` into `LivingWorldConfig` when extracting `worldbuilder/crates/living/`.

### Reasoning
Prevents silent coordinate flips, inverted ground-zone semantics, private-channel corruption on stages `2–4`, and WASM heap blowups on day one of WorldBuilder V7.1 integration. `A4`/`A5` are already fixed and locked down by `gate_r8_i_mapdoc_zone_and_north_parity` (`63/63` tests passing; `map-doc.js` `zones=[3574, 0, 459, 63, 0]`; `br_xy=[-132.81, 85.94]`, `br_collider_xy=[-132.812, 85.938]`, `tunnel_entry_y=85.938`).

### Alternatives Considered & Why Rejected
- **Cloning `TileData` arrays out of WorldBuilder:** Rejected (`288 MiB` WASM budget + `818–1,063 MiB` peak export heap).
- **Running `R3` on raw `k=8` (`655k` verts):** Rejected (breaches `< 1 s` WASM & `< 120 MiB` keyframe budgets).

### Impact on WorldBuilder Invariants
Zero edits to `Sample` (`30 B`), `< 1.2 GiB` combined WASM heap preserved (`~880–1,050 MiB` with OPFS paging), `worldbuilder-7.1.0` namespace aligned, and full `MapDoc`/collider parity verified.

### Revisit Trigger
Refresh offline `atlas` fixtures (`21.066° S, 127.974° E`) and execute the 3-way native/single-WASM/6-thread-WASM BLAKE3 parity suite once V7.1 commits land in this repository.
