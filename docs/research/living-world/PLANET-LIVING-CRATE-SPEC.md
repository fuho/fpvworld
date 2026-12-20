# `crates/living` (`planet-living`) & WorldBuilder V7.1 `LivingWorldAdapter` Specification

**Status:** Drop-in ready design (`C3 → C4` interface contract)  
**Date:** `2026-12-20`  
**Target Workspace:** WorldBuilder V7.1.0 (`worldbuilder/`, cache namespace `worldbuilder-7.1.0`, `manifest.json` `model_revision: "7.1"`)  
**Downstream Sim Contract:** `oc_html_fpv_sim` (`frontend/src/maps-editor/map-doc.js` v2 flat schema + `rust/src/colliders.rs` serde JSON)  
**Related ADR:** [`LW-028`](DECISIONS.md#lw-028--whole-system-r1r8-consistency-audit--worldbuilder-v710-planet-living-drop-in-interface)

---

## 1. Non-Negotiable Integration Invariants

1. **Zero edits to `planet_solvers::Sample` (`30 B`):** All Living World state lives in additive side-channels (`ResourceTileCell = 10 B`, `BiosphereTileCell = 8 B`, `MacroKeyframeCell = 20 B`, `ParcelRecord = 24 B`, `BuildingGrammarIR = 20 B`, `KitInstance = 32 B`, `CutoutChunkMask = 8,192 B`).
2. **Zero clones of WorldBuilder tile buffers:** `V7Adapter` borrows `Packed` (`Arc<Vec<u8>>`) directly from `Cache::tile(w, p, stage, id)` and unpacks cells lazily on demand, respecting V7.1's **`288 MiB`** WASM tile-cache ceiling (`tile.rs:521-526`).
3. **Pure determinism & 3-way parity:** `libm`, `blake3` (`pure`), `SplitMix64`, `BTreeMap` only (no `HashMap` iteration order), fixed-point `COST_SCALE = 10_000` Dijkstra priority keys. Native `planet-cli`, single-threaded WASM, and 6-threaded `wasm-bindgen-rayon` must emit identical 32-byte BLAKE3 digests under `LIVING_NAMESPACE = b"worldbuilder-7.1.0-living-v1"`.
4. **Zero magic numbers:** Every tunable coefficient, spacing factor, price weight, and LOD ring lives in `LivingWorldConfig` (Section 5), serialized canonically into the BLAKE3 world key.

---

## 2. Workspace Placement & `Cargo.toml`

Add `worldbuilder/crates/living/` (automatically picked up by `members = ["crates/*"]` in `worldbuilder/Cargo.toml`):

```toml
# worldbuilder/crates/living/Cargo.toml
[package]
name = "planet-living"
version = "0.1.0"
edition = "2021"

[lib]
crate-type = ["rlib"]

[features]
default = []
parallel = ["planet-core/parallel"] # matches crates/wasm's 6-thread rayon mode

[dependencies]
libm = { workspace = true }
blake3 = { workspace = true }
serde = { workspace = true }
serde_json = { workspace = true }
planet-math = { workspace = true }
planet-topology = { workspace = true }
planet-core = { workspace = true }
planet-solvers = { workspace = true } # read-only consumption; zero Sample changes
```

> **Note:** `planet-living` must **not** depend on `planet-export`, avoiding cycles so both `planet-export` (optional additive `living_world.bin` emitter) and `planet-wasm` (`Studio`) can depend on `planet-living`.

---

## 3. Module Layout (`worldbuilder/crates/living/src/`)

| Module | Maps From Prototype (`prototypes/phase0/src/`) | Responsibility |
|---|---|---|
| `lib.rs` | `lib.rs` | Public facade, `LivingWorldEngine`, `LIVING_NAMESPACE = b"worldbuilder-7.1.0-living-v1"` |
| `config.rs` | scattered param structs (`A7`) | Explicit `LivingWorldConfig` + canonical BLAKE3 config hash |
| `adapter.rs` | new trait boundary | Read-only `MacroPlanetView` & `TileView` traits (unit-testable with mock fixtures) |
| `v7_adapter.rs` | `v7_adapter.rs` | Zero-copy `V7MacroView<'a>` & `V7TileView` over live V7.1 `Planet`, `Globe`, `Cache` |
| `materials.rs` | `r1_materials.rs` | `R1` `ResourceTileCell` (`10 B`), folded-strata ores, `S_eq(q)` fluvial $D_{50}$, pozzolana |
| `biosphere.rs` | `r2_biosphere.rs` | `R2` `BiosphereTileCell` (`8 B`), shared 5-PFT transfer, timber ODE, `K_forage/pasture/agri/fishery` |
| `evolution.rs` | `r3_evolution.rs` | `R3` `MacroKeyframeCell` (`20 B`), `PolityParams`, zero-shock endogenous ruins, `Planet.recent` forcing |
| `transport.rs` | `r4_transport.rs` | `R4` fixed-point `COST_SCALE = 10_000` Dijkstra, Physarum network, $P_m(x, t)$ |
| `earthworks.rs` | `r5a_earthworks.rs` | `R5a` 2D corridor/batters, DEM switchbacks, bridges, quarries, reserved `16 B` `R5b` hooks |
| `morphology.rs` | `r6_morphology.rs` | `R6` RK2 streamlines, half-edge blocks, OBB lots, `ParcelRecord` (`24 B`), exclusion mask |
| `grammars.rs` | `r7_grammars.rs` | `R7` structural mechanics, split/CGA `GrammarAST`, `BuildingGrammarIR` (`20 B`) |
| `realization.rs` | `r8_realization.rs` | `R8` 3-tier LOD, 6 real kit base meshes (`240` tris), `KitInstance` (`32 B`), `CutoutChunkMask` (`8,192 B`) |
| `bridge.rs` | `scale_bridge.rs` | Top-down `k=5/k=6 → L4 → L12` Zipf settlement spawning & 12-edge/8-corner seam routing |
| `bundle.rs` | `r8_realization.rs` I/O | `WBLW_V1\0` codec, OPFS 8-frame Deflate+XOR keyframes, `MapDoc` v2 & `FpvColliderShape` JSON |

---

## 4. Exact `LivingWorldAdapter` Traits & Zero-Copy V7.1 Implementation

### 4.1 Read-Only Trait Boundary (`adapter.rs`)

```rust
use planet_core::Physics;
use planet_math::V;
use planet_solvers::history::ClimatePoint;
use planet_solvers::tile::Sample;
use planet_topology::{ico::Globe, Rotation, TileId};

/// Aggregated macro node at icosphere level `target_k` (k=5 -> 10,242 or k=6 -> 40,962 verts).
/// Solves Audit Finding A1: keeps R3 within WASM time/memory ceilings instead of running on k=8 (655k).
#[derive(Clone, Copy, Debug)]
pub struct MacroNodeInput {
    pub ico_id: u32,
    pub pos: V,                 // unit sphere, planet-fixed
    pub area_m2: f64,
    pub z_m: f32,
    pub q_m3_s: f32,
    pub temp_c: f32,
    pub summer_c: f32,
    pub winter_c: f32,
    pub rain_mm_yr: f32,
    pub ice_m: f32,
    pub wind_ms: f32,           // reconstructed physical 10 m speed (V7 stores unit wind only)
    pub ash: f32,
    pub arc: f32,
    pub shield: f32,
    pub stress_mag: f32,
    pub thickness_m: f32,
    pub fold_amp: f32,
    pub fold_offset_m: f32,
    pub province: u8,
    pub salt: bool,
    pub is_land: bool,
    pub basin_id: u32,
    pub coast_dist_km: f32,
}

/// Read-only view of a completed WorldBuilder V7.1 Planet for R1/R2/R3/R4.
pub trait MacroPlanetView {
    fn world_key(&self) -> String;
    fn physics(&self) -> &Physics;
    fn globe(&self) -> &Globe;
    fn cube_rotation(&self) -> Rotation;
    /// V7.1's 1,001 dated 1 kyr samples over the last 1 Myr (`Planet.recent`).
    fn recent_climate(&self) -> &[ClimatePoint];
    /// Target macro prefix level (5 = 10,242 verts, 6 = 40,962 verts).
    fn macro_level(&self) -> u8;
    /// O(N) upward reduction from k=8 drainage (655,362 verts) onto `0..N_k` via `Globe.parents`.
    fn aggregate_macro_nodes(&self, target_k: u8) -> Vec<MacroNodeInput>;
    /// Adjacency restricted to `0..N_k` using `Globe.adj[i]` (O(1) per node).
    fn macro_adj(&self, target_k: u8, ico_id: u32) -> [u32; 6];
    /// Folded stratigraphic depth & province at any planet-fixed unit vector `p`.
    fn fold_at(&self, p: V) -> (f64, u8);
}

/// Read-only, zero-copy view of one packed WorldBuilder V7.1 tile (`Cache::tile()`).
/// Solves Audit Findings A2 (Packed has no apron/Climate) & A3 (stage < 5 SUN/weights guard).
pub trait TileView {
    fn tile_id(&self) -> TileId;
    /// Stage index (2=Continental, 3=Regional, 4=Mesoscale, 5=Local).
    fn stage(&self) -> u8;
    /// Interior side length (`n = 128` preview/strip, `512` full). No apron is stored in `Packed`.
    fn side(&self) -> usize;
    fn cell_spacing_m(&self) -> f64;
    /// Unpack sample at interior `(x, y)` directly from `Arc<Vec<u8>>` at stride 30 B.
    fn sample(&self, x: usize, y: usize) -> Sample;
    /// Safe insolation accessor: returns `Some(sun_01)` ONLY when `stage() == 5`.
    /// For `stage() < 5`, `Sample.v[SUN]` carries private `pack_reach` metadata (`tile.rs:1085-1108`).
    fn insolation_01(&self, x: usize, y: usize) -> Option<f32> {
        (self.stage() == 5).then(|| self.sample(x, y).v[planet_solvers::tile::SUN])
    }
    /// Safe biome-affinity accessor: returns `Some(weights)` ONLY when `stage() == 5`.
    /// For `stage() < 5`, `Sample.weights` carries private `reach_point` metadata.
    fn biome_weights(&self, x: usize, y: usize) -> Option<[u8; 4]> {
        (self.stage() == 5).then(|| self.sample(x, y).weights)
    }
    /// Reconstructed climatic/stratigraphic query mapped via `cube.world(id.point(x, y))`.
    fn climate_and_strata(&self, x: usize, y: usize) -> (f64, u8, f32, f32, f32);
}
```

### 4.2 Zero-Copy `V7MacroView<'a>` & `V7TileView` (`v7_adapter.rs`)

- **`V7MacroView<'a>`:** Holds `world: &'a World` and `planet: &'a Planet`.
  - `world_key()` delegates directly to `self.world.key(4, self.planet.preview, None)` (which incorporates `b"worldbuilder-7.1.0"`).
  - `aggregate_macro_nodes(target_k)`:
    - Determines `n_k`: `10_242` (`target_k = 5`, ~240 km spacing, `~3,000–3,800` land nodes — **matches `atlas` speed `~330–526 ms` WASM!**) or `40_962` (`target_k = 6`, ~120 km spacing, `~12,000–15,000` land nodes).
    - Because icosphere subdivision appends child midpoints after parent vertices, vertices `0..n_k` **are** the exact coarse mesh. Walk vertices `i = (len - 1)..n_k` in reverse, accumulating weighted `z`, `q`, `rain`, `temp`, `summer`, `winter`, `ash`, `arc`, `shield`, `thickness`, `fold_amp`, `is_land`, and `salt` into `Globe.parents[i]` (`[a, b]`, weight `0.5` each) in one $O(N)$ pass!
    - For `fold_offset_m`, call `self.planet.fold_at(pos, idx, w)` directly on the prefix vertex.
    - For `wind_ms`, call `reconstruct_v7_wind_speed_ms(lat_rad, self.planet.phys.wind_cells, slope, is_coastal)` because `Planet.wind[i]` is unit-normalized (`global.rs:990-1009`).
    - For `coast_dist_km`, run a deterministic BFS seeded from wet vertices across `Globe.adj` at `target_k` (`O(N_k)`).
- **`V7TileView<'a>`:** Holds `planet: &'a Planet`, `id: TileId`, `stage: u8`, `side: usize`, `dx: f64`, and `packed: planet_solvers::tile::Packed` (`Arc<Vec<u8>>` clone = pointer bump only, **zero byte copy!**).
  - `sample(x, y)` computes `off = (y * self.side + x) * 30` and returns `Sample::unpack(&self.packed[off..off + 30])`.
  - When `stage < 5`, `R2` computes PFT weights strictly from `climate_and_strata(x, y)` + `Sample.v[M]` + `Sample.v[WATER]` (never touching `Sample.v[SUN]` or `Sample.weights`).
  - `strata(bedrock_m + fold_offset_m, province)` uses exact V7.1 `planet_solvers::strata(...)` (`tile.rs:141-146`).
  - **V7.1 `recent_climate()` hook:** `evolution::step_epoch()` samples `planet_solvers::history::sample(view.recent_climate(), before_yr)` to apply real `1 kyr` rainfall/ice/cover anomalies across the `10 kyr` Living World run (falls back to constant baseline only if `recent.is_empty()`).

---

## 5. Zero-Magic-Number Configuration (`config.rs`)

```rust
#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
pub struct LivingWorldConfig {
    pub seed_salt: u64,
    pub materials: MaterialsParams,     // R1: Shields tau_c*, rel_density, Cox lambdas, pozzolana half-sat
    pub biosphere: BiosphereParams,     // R2: PFT optima/sigmas, timber r/K, frost threshold, livelihoods
    pub evolution: EvolutionParams,     // R3: macro_k (5|6), dt_yr (25.0), epochs (400), GraphTopologyParams, PolityParams, trait sliders
    pub transport: TransportParams,     // R4: COST_SCALE (10_000), mode grades/phis, Physarum alpha/lambda_dep
    pub earthworks: EarthworksParams,   // R5a: carriageway width, batter angle fallback, switchback radius/max_grade
    pub morphology: MorphologyParams,   // R6: streamline step, block min area, OBB split width/depth, exclusion margin
    pub grammars: GrammarParams,        // R7: compressive/buckling/deflection limits, snow/wind factors, ruin decay rates
    pub realization: RealizationParams, // R8: LodRingParams, MaterialPriceModel, tree spacing, farm bank radius
}
```

`LivingWorldConfig::config_blake3(&self) -> [u8; 32]` hashes `LIVING_NAMESPACE` + canonical `serde_json` (`float_roundtrip`), guaranteeing that changing **any** slider deterministically invalidates only downstream caches.

---

## 6. WASM (`crates/wasm/src/lib.rs`) & OPFS Contract

Additive methods on `Studio` (keeping all existing WorldBuilder V7.1 JS bindings untouched):

| `Studio` Method | Input | Output | Budget / Behavior |
|---|---|---|---|
| `run_living_macro(cfg_json: &str)` | `LivingWorldConfig` JSON | `String` (summary + BLAKE3 + polity/ruin counts) | Runs `R1+R2+R4+R3` on `k=5`/`k=6` prefix; `~0.33–1.87 s` single-threaded WASM |
| `living_keyframe_group(group_idx: u32)` | `0..31` (8 frames/group) | `Vec<u8>` (raw or Deflate+XOR group) | Matches `V6-02` OPFS 8-frame chunking (`47.68 MiB` raw @ `250 × 10k`, `~10–14 MiB` compressed) |
| `living_diff_overlay(alt_cfg_json: &str)` | Counterfactual config | `Vec<f32>` (per-node `ΔT_furnace`, `Δpop`, `Δpolity`, `Δruin`) | Powers interactive slider comparison (`Gate R8-E`) |
| `living_center_detail(lat: f64, lon: f64, radius_m: f64)` | Pinned center | `Vec<u8>` (`WBLW_V1\0` binary bundle) | Top-down `LW-016` isolated solve using `V7TileView` (`Cache::tile`) |
| `living_export_mapdoc(lat: f64, lon: f64, span_m: f64)` | Extract window | `String` (`MapDoc` v2 flat JSON) | Canonical North-up `row 0 = +half_span`, `ZONE` `{0,1,2,3,4}` (`A4`/`A5` fixed) |
| `living_export_colliders(lat: f64, lon: f64, span_m: f64)` | Extract window | `String` (`oc_html_fpv_sim.colliders.v1` JSON) | Physics `(x_east, y_north, z_up)` matching `rust/src/colliders.rs` incl. `Tunnel` |

---

## 7. Combined WASM Linear Heap Budget (Target `< 1.2 GiB`)

| Allocation | Size (`wasm32`) | Notes |
|---|---:|---|
| WorldBuilder V7.1 `Cache` (enforced in `tile.rs:521-526`) | **`288.0 MiB`** | Borrowed zero-copy by `V7TileView` |
| `planet-living` `R1` `ResourceTileCell` LRU (`40 × 256² × 10 B`) | `25.0 MiB` | Lazy; evicted independently |
| `planet-living` `R2` `BiosphereTileCell` LRU (`40 × 256² × 8 B`) | `20.0 MiB` | Lazy; evicted independently |
| `planet-living` `R3` keyframes (`250 × 10,242 × 20 B`) | `48.8 MiB` | Raw ceiling (`~10–14 MiB` resident with `V6-02` OPFS groups) |
| `planet-living` `R8` resident GPU kit/LOD buffers (`50k` sweep) | `3.3 MiB` | `240` unique kit tris × `32 B` instances |
| WorldBuilder V7.1 solver/export working headroom | `~450–600 MiB` | Observed peak V7.1 heavy export: `818–1,063 MiB` (`VERIFICATION.md:92-98`) |
| **Total (with OPFS paging active)** | **`~880–1,050 MiB`** | **Below `1.2 GiB` ceiling** (recommend `k=5` default on `wasm32`) |

---

## 8. Post-Landing 3-Way Parity Gate (`C4` Exit Criteria)

1. `cargo clippy --workspace --all-targets -- -D warnings` passes cleanly.
2. **3-way BLAKE3 parity** on identical `atlas` (`21.066° S, 127.974° E`), `tilted-river.json`, and 1 non-Earth seed: `planet-cli` native == single-threaded `wasm32` == 6-threaded `wasm-bindgen-rayon`.
3. `export::invariant` extended to cover `living_center_detail()` (changing extract box width/height/heading leaves parcel positions, grammar IRs, and building hashes invariant at identical planetary coordinates).
4. `MapDoc` v2 output parses cleanly through `frontend/src/maps-editor/map-doc.js` `fromJSON()` + `toTerrainSpec()` with exact `ZONE` codes and North-up collider alignment.
