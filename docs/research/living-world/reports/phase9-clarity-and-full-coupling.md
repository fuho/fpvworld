# Phase 9 Report — Closing All Remaining Living World Clarity Gaps

**Date:** `2026-12-19`  
**Target Baselines Audited:** WorldBuilder V7 (`codex/worldbuilder-v7` at `238bc51`, read-only) · `oc_html_fpv_sim` (`frontend/src/maps-editor/map-doc.js`, `palette.js`, `rust/src/colliders.rs`, `rust/src/world.rs`, read-only)  
**ADRs Added:** [`LW-024`–`LW-027`](../DECISIONS.md)  
**Interactive Artifacts:**
- Upgraded Evolution Workbench (Polities & Borders + 4-Planet Switcher): [`atlas-evolution-workbench.html`](atlas-evolution-workbench.html) (zero external deps)
- Upgraded Unified Valley WebGL 2 Viewer (5-kind `R7` roofs, hollow ruins, 6 distinct Rust-emitted instanced LOD2 kit VAOs + procedural facade shader + curved highway/bridge + streets/trees/farms/pier): [`r8-3d-city-viewer.html`](r8-3d-city-viewer.html)
- Unified `MapDoc` v2 Export (validated via `map-doc.js` `fromJSON()` + `toTerrainSpec()`): [`atlas-living-city-mapdoc-v2.json`](atlas-living-city-mapdoc-v2.json)
- Exact `oc_html_fpv_sim` `ColliderShape` Export (`box`/`cylinder`/`tunnel`): [`atlas-living-city-colliders.json`](atlas-living-city-colliders.json) (`353` shapes)

---

## 1. WorldBuilder V7 (`238bc51`) & `oc_html_fpv_sim` Ground-Truth Audit (`v7_adapter.rs`)

Read-only inspection of `codex/worldbuilder-v7` (`238bc51`) and `oc_html_fpv_sim` resolved every previously ambiguous field contract:

| Contract | Ground-Truth Source Finding | Adapter Implementation (`v7_adapter.rs`) |
|---|---|---|
| **`strata()` / `Sample.rock`** | `tile.rs:128-133`: `strata(values[B][i] + climate[i].fold, province)` (exact `B + fold` sum, zero `* 0.15` scaling). | `v7_strata_rock_id(bedrock_m, fold_offset_m, province)` matches V7 verbatim; offline CSV fallback explicitly isolated in `offline_csv_strata_rock_id()`. |
| **`wind` magnitude** | `global.rs:990-1009`: V7 stores `t.wind[i] = wind.unit()` (unit direction only!). | `reconstruct_v7_wind_speed_ms(lat_rad, wind_cells, slope, is_coastal)` reproduces V7's pre-normalization zonal band + topographic Froude blocking law. |
| **`k=8` Adjacency** | `topology/src/ico.rs:5-11`: `Globe` exposes `adj: Vec<[u32; 6]>`, `length`, `area` (`O(N)` overland). | Offline node subsets use `CubeSpatialGrid` (cubed-sphere `BTreeMap` spatial hash, `O(N)` overland + `O(N_coast)` sea lanes), verified identical to brute-force across seams. |
| **Cubed-Sphere Topology** | `topology/src/lib.rs:58-129`: exact `ADJ`, `basis`, `sphere`, `cube`, `rotate`, `TileId::at`. | Ported verbatim with round-trip `< 1e-11` error and orthogonal length preservation across all 12 cube edges. |
| **FPV Terrain Cutout & Colliders** | `rust/src/world.rs:339-345`: `Terrain::contact_ground` **already** suppresses heightfield contact whenever `shapes.bore_floor(p).is_some()` (`ColliderShape::Tunnel`). | `FpvColliderShape` mirrors `rust/src/colliders.rs` serde JSON (`box`, `cylinder`, `tunnel`) verbatim in physics coordinates (`x` east, `y` north, `z` up). |

---

## 2. Macro Realism (`R3`): Real `R2→R3`, Polities/Borders, Boom-Bust Ruins, Multi-Planet & Real WASM Parity

- **Real `R2 → R3` coupling:** Replaced the inline `rain_f * temp_f` proxy in [`r3_evolution.rs`](../prototypes/phase0/src/r3_evolution.rs) with real calls to `r2_biosphere::{pft_weights, growing_season, effective_fertility, climax_timber_m3_ha, carrying_capacities, step_timber_ode}` (4-livelihood `K_forage`, `K_pasture`, `K_agri`, `K_fishery` + dynamic timber ODE).
- **Emergent regional polities & borders (`PolityParams`, `LW-025`):** Expanded `MacroKeyframeCell` from `16 B` to **`20 B`** (`polity_id: u16`, `style_seed: u16`; `250 × 10k` raw = **`47.68 MiB`**, well under `< 120 MiB`). Explicit `min_capital_spacing_km = 1350`, `vassalize_ratio = 1.55`, and empire absorption consolidate live `atlas` from `290` micro-states into **`49` regional polities** and **`516` border edges**.
- **Zero-shock endogenous boom-bust ruins (`Gate R3-F`):** At **`shock_amp = 0.0`**, ore/timber depletion (when un-substitutable by trade) and `> 55%` trade-flux busts now drive authentic ruins: **`low_stew = 168` vs. `high_stew = 80`**, **`scarce (0.25x) = 116`** ruins!
- **Live `atlas` default sensitivity (`Gate R3-D`):** `trade 0.15 → 0.85` lifts global pop **`77,675 → 94,131` (`+21.2%`)** and coastal pop **`36,527 → 41,622` (`+13.9%`)**; `resource_mult` drops mean `T_furnace` **`457.8 → 385.9 °C`** (`-71.9 °C`); `stew 0.20 → 0.85` shifts ruins **`184 → 137`** and `ore_rem` **`0.705 → 0.784`**.

### Real Single-Threaded WASM Timing & Bit-Exact Native Parity (`bench_wasm.mjs`)

| Workload (`400 × 25 yr = 10 kyr`) | Native `aarch64` (`--release`) | Single-Threaded `wasm32-unknown-unknown` (`452,035 B` `.wasm`) | Final Pop | BLAKE3 Parity |
|---|---:|---:|---:|---|
| Live `atlas` (`2,007` nodes) | `219.35 ms` | **`526.01 ms`** (`1.9×` under `1 s`) | `90,208.72` | **`b1338e78982abb562c7b8531bcf0ded9a620e27694b3d67ff86bf6bdd65d24ad`** ✅ **EXACT** |
| Full-`k=8`-scale Globe (`10,000` nodes) | `1,036.41 ms` | **`1,871.88 ms`** (`1.87 s`) | `668,675.32` | **`593b6e091bb800f96ef9199d6b810024f6f842cca2ed707a4b3baa5f09aaa1ee`** ✅ **EXACT** |

### 4-Planet Non-Earth Stress Suite (`Gate R3-G`, Analytical `GraphTopologyParams` + Spherical-Harmonic Continents)

| Planet (`1,000` nodes, `280` epochs) | Gravity | Coast % | Overland / Maritime | Maritime Share | Pop | Mean `T_furnace` | Mean Binder | Polities | Ruins | `R7` Max Masonry Floors | BLAKE3 Prefix |
|---|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---|
| **Desert 0% Ocean** | `1.0 g` | `0.0%` | `3,165 / 0` | `0.00` | `44,478` | `495.0 °C` | `0.27` | `68` | `22` | `27` | `a2c4621f839360b6` |
| **Super-Earth 2.5g** | `2.5 g` | `8.0%` | `3,176 / 143` | `0.04` | `68,535` | `842.6 °C` | `0.19` | `17` | `88` | **`11`** | `9c3df8d6ce3d2fa9` |
| **Archipelago 80% Ocean** | `1.0 g` | `25.3%` | `3,281 / 437` | **`0.12`** | `133,141` | `656.1 °C` | `0.22` | `28` | `487` | `27` | `64877bbd7424dabb` |
| **Low-Metal Volcanic** | `1.0 g` | `12.5%` | `3,187 / 218` | `0.06` | `133,106` | `565.4 °C` | **`0.91`** | `21` | `133` | `27` | `e200dc2354859599` |

Every planet now forms connected continental overland corridors (analytical equal-area spacing $d_{\text{char}} = R\sqrt{4\pi f_{\text{land}} / N}$) and realistic geometric 8-octant coastlines, with zero isolated-dot fragmentation!

---

## 3. The Missing Middle (`scale_bridge.rs`): `k=8 → L4 → L12`, 12-Edge/8-Corner Seams & Unified Valley

- **`Gate SB-A` (Settlement Spawning & `LW-016` Top-Down Invariance):** `spawn_macro_settlements()` decomposes a `k=8` node into Zipf-ranked `CapitalCity`, `MarketTown`, and `Village` nuclei over an `L4`/`L6` suitability raster, conserving total population (`|sum - node_pop| < 1e-6`), rejecting water and cliffs (`slope > 0.25`), resolving overlaps by `(pop DESC, id ASC)`, and proving bit-exact isolation when querying Window B alongside Window A.
- **`Gate SB-B/C` (True Continuous-Field Stitched 12-Edge & 8-Corner Cubed-Sphere Seams):** Sampled one continuous `spherical_elev_m(p)` field on $\mathbb{S}^2$ across **all `12` cube edges** (stitched 2-face graph reference vs. 2-stage portal routing) and **all `8` 3-way cube corners** (stitched 3-face graph reference vs. multi-hop portal transfer) using exact V7 `sphere`/`cube`: **`0` disconnected seams**, **`edge_err = 0.0000%`**, **`corner_err = 0.0000%`**, cube-edge `R6` city split **`(98, 98)` (`exact = true`)**, and 3-way cube-corner `R6` city split **`[63, 63, 70]` (`exact = true`)**.
- **`Gate R5a-I` (2D-DEM-Draped Mountain Switchbacks):** `5`-leg hairpin polyline draped and stamped directly onto a steep `28%` `64 × 64 @ 15.625 m` DEM: **`1,253.9 m`**, **`maxG = 7.36%`**, **`cut = 2,464 m³`**, **`fill = 255,010 m³`**, **`mass_err = 9.94e-16`**.
- **`Gate SB-D` (Unified End-to-End Live `atlas` Valley — Zero Shortcuts):** Zero hardcoded rows, truncations, or disconnected prices on `atlas_river_local.bin` (`64 × 64 @ 15.625 m`):
  - **All-source `R4` multi-source Dijkstra landed prices (`MaterialPriceModel`):** **`timber=0.72, stone=1.47, lime_brick=1.19, concrete=1.43, steel=1.27`**.
  - **Actual curved `R4` highway stamped** between lowest dry West pass and East pass, deriving real tangent azimuth **`az = 0.695 rad` (`39.8°`)** and real crossing bridge coordinate.
  - Real `R3` context: polity **`#17`** (`cap`/`ruin_mem` from coupled live `atlas` run).
  - Real `R5a` curved highway + batters + `MasonryArch` bridge + terraced hillside quarry (`5,859 m³`): **`wet_fill = 0.0 m³`**, **`mass_err = 4.98e-16`**.
  - Exclusion-aware `R6` on `z_graded`: **`290` parcels**, **`0` overlaps with highway/batters/river/quarry**, **`0` parcel-parcel overlaps**.
  - **Verified `R4 → R7` price coupling:** real prices select **`{1: 290}` (`TimberFrame`)**, while raising timber price `4.5×` shifts the entire valley to **`{2: 290}` (`DryStone`)**!

---

## 4. Scalable Instanced LOD2, Missing Visual Layers & `oc_html_fpv_sim` Runtime Contract (`R8-H`)

- **Real multi-part base kit meshes (`build_kit_base_meshes()`):** Eliminated hardcoded tri counts; all 6 base kits (`WindowFrame=60`, `Doorway=48`, `Balcony=48`, `Chimney=24`, `Cornice=24`, `RoofTrim=36` → **`240` unique tris**, **`99.94%` reduction** vs. `398,430` unique tris) pass `verify_mesh_integrity()` (`0` degenerate tris) and render as **6 distinct WebGL 2 instanced VAOs** (`5,800` `32 B` `KitInstance` transforms on live `atlas`), paired with a **procedural GLSL LOD1 facade shader** + **real 5-kind `R7` roofs & hollow 4-wall ruins**!
- **`50,000`-building megacity camera sweep (`LodRingParams`):** **`22` visible draw calls**, **`94,536` visible tris**, **`3.28 MiB`** resident GPU buffers.
- **Missing visual layers emitted & verified:** **`986` draped curved `R6` street ribbon tris** (`0` degenerate tris, unit normals), **`496` `R2` instanced trees**, **`86` moist-bank farm quads** (`0` submerged), `R5a` bridge positioned on the real curved highway crossing + terraced quarry + waterfront wooden pier.
- **`oc_html_fpv_sim` validation (`PASS`):**
  - `atlas-living-city-mapdoc-v2.json` flat top-level schema (`heights`, `zones`, `width_m`, `height_m`, `spacing_m`, `water_level_m`, `objects[]`) — **`fromJSON()` + `toTerrainSpec()` PASS**.
  - `atlas-living-city-colliders.json` validated against `rust/src/colliders.rs` schema: **`353` shapes** (including `box`, `cylinder`, `1` `tunnel` directly activating `world.rs:339-345` `bore_floor()` cutout!).
  - *Phase 10 audit follow-up (`A4`/`A5`, [`phase10-system-audit-and-v71-interface.md`](phase10-system-audit-and-v71-interface.md)):* fixed `MapDoc` `ZONE` enum (`WATER=2, GRAVEL=3, GRASS=0`) and North-up `y_north = half_span - wy` + negated physics `yaw` parity across `MapDoc` and `colliders.json` (`111,785 B`, `34,695 B`, `gate_r8_i` PASS).

---

## 5. Verification Summary

- `cargo clippy --offline --all-targets -- -D warnings` → **0 warnings, 0 errors**.
- `cargo test --offline` → **62 passed, 0 failed** (up from 52).
- `cargo build --target wasm32-unknown-unknown --lib --release --offline` → **0 warnings, 0 errors (`452,035 B`)**.
- `node bench_wasm.mjs <atlas_hex> <10k_hex>` → **bit-exact 32-byte native ↔ WASM BLAKE3 match** (`526.01 ms` / `1,871.88 ms`).
- `node` `map-doc.js` validation → **PASS**; Python `colliders.json` & all 4 HTML viewers (`<= 2.62 MiB` each) → **ALL PASS**.
