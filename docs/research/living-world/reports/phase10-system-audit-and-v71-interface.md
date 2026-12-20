# Phase 10 Report — Whole-System `R1`–`R8` Consistency Audit & Gate B Pre-Landing Matrix

**Date:** `2026-12-20`  
**Audited Corpus:** `docs/research/living-world/` (`R1`–`R8`, `scale_bridge.rs`, `v7_adapter.rs`, `prototypes/phase0/` — **63 tests**)  
**Audited Live Targets (read-only):** WorldBuilder V7.1.0 (`/Users/fuho/Repos/oc_html_fpv_sim-v6a/worldbuilder/`, `worldbuilder-7.1.0`) · `oc_html_fpv_sim` (`map-doc.js`, `palette.js`, `test-fly.js`, `rust/src/colliders.rs`, `rust/src/world.rs`)  
**Companion Drop-In Spec:** [`../PLANET-LIVING-CRATE-SPEC.md`](../PLANET-LIVING-CRATE-SPEC.md)  
**ADR Added:** [`LW-028`](../DECISIONS.md#lw-028--whole-system-r1r8-consistency-audit--worldbuilder-v710-planet-living-drop-in-interface)

---

## 1. Cross-Track Binary Layout & Invariant Audit (`R1`–`R8`)

Every packed record matches its `size_of::<T>()` unit-test assertion and upstream/downstream contract:

| Struct | Module | Exact Size | Alignment / Serialization | Contract Status |
|---|---|---:|---|---|
| `ResourceTileCell` | `r1_materials.rs` | **`10 B`** | `#[repr(C)]`, explicit `to_bytes()`/`from_bytes()` | ✅ Matches `LW-010` (`40 × 256² = 25.00 MiB`) |
| `BiosphereTileCell` | `r2_biosphere.rs` | **`8 B`** | `#[repr(C)]`, `u16`-first zero padding | ✅ Matches `LW-011` (`40 × 256² = 20.00 MiB`) |
| `MacroKeyframeCell` | `r3_evolution.rs` | **`20 B`** | incl. `polity_id: u16`, `style_seed: u16` | ✅ Matches `LW-025` (`250 × 10k = 47.68 MiB`) |
| `WaterOverrideHook` | `r5a_earthworks.rs` | **`16 B`** | Reserved `R5b` seam | ✅ Matches `LW-021` |
| `CutoutPortalHook` | `r5a_earthworks.rs` | **`16 B`** | Reserved `R5b` seam | ✅ Matches `LW-021` |
| `ParcelRecord` | `r6_morphology.rs` | **`24 B`** | `x_dm/y_dm` decimetre quantization | ✅ Matches `LW-020` |
| `BuildingGrammarIR` | `r7_grammars.rs` | **`20 B`** | `50k` megacity = `0.954 MiB` | ✅ Matches `LW-019` |
| `CutoutChunkMask` | `r8_realization.rs` | **`8,192 B`** | `256 × 256` 1-bit mask | ✅ Matches `LW-022` |
| `KitInstance` | `r8_realization.rs` | **`32 B`** | 6 real kit meshes (`240` unique tris) | ✅ Matches `LW-027` |

**Cross-track couplings verified:**
- `R1 → R3` (`generate_deposits`, `pozzolana_score`, `L2CellInput`) and `R2 → R3` (`pft_weights`, `carrying_capacities`, `climax_timber_m3_ha`, `step_timber_ode`) are live and tested.
- `R4 → R5a → R6 → R7 → R8` unified valley (`scale_bridge.rs`) passes all-source landed material prices, stamps the actual curved `R4` highway polyline, excludes highway/batters/river/quarry from `R6`, shifts `R7` systems under counterfactual prices (`{1: 290}` `TimberFrame` vs. `{2: 290}` `DryStone`), and aligns `MapDoc` v2 + `ColliderShape` JSON to the exact curved crossing.
- `R3` bit-exact native ↔ single-threaded `wasm32-unknown-unknown` (`452,035 B`) BLAKE3 parity re-verified after fixes:
  - `atlas` (`2,007` nodes): **`327.58 ms`** WASM, `pop=90,208.72`, BLAKE3 `b1338e78982abb562c7b8531bcf0ded9a620e27694b3d67ff86bf6bdd65d24ad` ✅
  - `globe10k` (`10,000` nodes): **`1,033.56 ms`** WASM, `pop=668,675.32`, BLAKE3 `593b6e091bb800f96ef9199d6b810024f6f842cca2ed707a4b3baa5f09aaa1ee` ✅

---

## 2. Audit Findings (`A1`–`A7`) & Dispositions

| ID | Severity | Finding | Disposition |
|---|---|---|---|
| **`A1`** | **Critical** | WorldBuilder V7.1 `k=8` drainage mesh has **`655,362`** vertices (`~152k` land), exceeding `R3`'s `< 1 s` / `<= 10k`-node WASM budget if ingested directly. | **Specified in [`PLANET-LIVING-CRATE-SPEC.md`](../PLANET-LIVING-CRATE-SPEC.md#41-read-only-trait-boundary-adapterrs):** `V7MacroView::aggregate_macro_nodes(target_k)` reduces `k=8 → k=5` (`10,242` verts, default WASM) or `k=6` (`40,962` verts) in one $O(N)$ pass via `Globe.parents`. |
| **`A2`** | **High** | `Cache::tile(w, p, stage, id)` returns `Packed` (`Arc<Vec<u8>>`, no apron, no `Climate` vec), **not** `TileData`. | **Specified:** `V7TileView` borrows `Packed` zero-copy (respecting V7.1's `288 MiB` WASM cache ceiling) and queries `Planet.mesh.locate`/`fold_at` + `reconstruct_v7_wind_speed_ms`. |
| **`A3`** | **High** | For `stage < 5`, `Sample.v[SUN]` and `Sample.weights` hold private `pack_reach`/`reach_point` metadata (`tile.rs:1085-1108`), not insolation or biome weights. | **Specified:** `TileView::insolation_01()` and `biome_weights()` return `None` when `stage() < 5`; `R2` uses `climate_and_strata` + `M` + `WATER` on stages 2–4. |
| **`A4`** | **High** | `r8_realization.rs` emitted inverted `MapDoc` `ZONE` values (`water → 1` `SAND`, `exclusion → 2` `WATER`) vs. `map-doc.js:20-26` (`GRASS=0, SAND=1, WATER=2, GRAVEL=3, ROCKS=4`). | **FIXED & VERIFIED:** Now emits `WATER=2`, `GRAVEL=3`, `GRASS=0` (`zones = [3574, 0, 459, 63, 0]`). Covered by `gate_r8_i_mapdoc_zone_and_north_parity` + `map-doc.js` validation. |
| **`A5`** | **High** | `r8_realization.rs` flipped North–South sign in `MapDoc` objects & `ColliderShape`s (`py = wy - half_span` vs. `map-doc.js` `row 0 = north = +half_span`, and tree cylinder `py = -t.pos[2]` vs. `+t.pos[2]`), and left `yaw` un-negated. | **FIXED & VERIFIED:** Added `to_phys_y = |wy| half_span - wy`, negated physics `yaw`, fixed tree cylinder `py = t.pos[2]`. Verified exact bridge/tunnel/building/pier/tree alignment: `br_xy=[-132.81, 85.94]`, `br_collider_xy=[-132.812, 85.938]`, `tunnel_entry_y=85.938`, `br_yaw=-0.6947`. |
| **`A6`** | **Medium** | Stale V6.1 / Phase-6 / Phase-8 numbers in `README.md`, `CONFIDENCE-AND-OPEN-QUESTIONS.md`, `DECISIONS.md`; offline `atlas` fixture predates V7.1's `21.066° S, 127.974° E` focus & `worldbuilder-7.1.0` cache key. | **Docs synced** in this phase; fixture refresh explicitly queued for `C4` once V7.1 commits land in this repo. |
| **`A7`** | **Low** | Remaining inline physical constants in `r1_materials.rs`, `r2_biosphere.rs`, and `r4_transport.rs` (older pre-Phase-9b modules). | **Consolidated** into `LivingWorldConfig` sub-structs in [`PLANET-LIVING-CRATE-SPEC.md`](../PLANET-LIVING-CRATE-SPEC.md#5-zero-magic-number-configuration-configrs) for extraction when creating `crates/living`. |

---

## 3. Re-Emitted & Verified Artifacts (Post `A4`/`A5` Fix)

- **`cargo clippy --offline --all-targets -- -D warnings`** → `0` warnings, `0` errors.
- **`cargo test --offline`** → **`63 passed, 0 failed`** (added `gate_r8_i_mapdoc_zone_and_north_parity`).
- **`atlas-living-city-mapdoc-v2.json`** → **`111,785 B`**, `64 × 64`, `292` objs (`290` bldgs + bridge + pier), BLAKE3 `c052892b96ba832151ba8df568a52a33945c02ebc9baa23bdb3710c3f561edc3`, **`map-doc.js` `fromJSON()` + `toTerrainSpec()` PASS** (`zones = [3574, 0, 459, 63, 0]`, `water = 168.64`, `width = 984.375`).
- **`atlas-living-city-colliders.json`** → **`34,695 B`**, **`353` shapes** (`{'box': 292, 'cylinder': 60, 'tunnel': 1}`), **cross-parity with `MapDoc` PASS**.

---

## 4. Gate B Pre-Landing GO / WAIT Assessment

| Gate B Workstream | Status Before V7.1 Lands | Rationale |
|---|---|---|
| **Gate B.5 — `oc_html_fpv_sim` vertical slice (`palette.js` + Test Fly)** | **GO NOW** | **100% decoupled from WorldBuilder V7.1.** `frontend/src/maps-editor/palette.js` (`builtIns`), `test-fly.js` (`toTerrainSpec()` + `placeColliders()`), and `rust/src/world.rs` (`bore_floor()`) already exist in this repo. Registering `living_world_building` and `living_world_bridge` generators lets you load [`atlas-living-city-mapdoc-v2.json`](atlas-living-city-mapdoc-v2.json) and fly a drone through the hollow ruins, bridges, and valley **today** while the team migrates V7.1. |
| **Gate B.0 — Create `worldbuilder/crates/living/` crate** | **WAIT** | Avoids temporary workspace/path churn until `worldbuilder/Cargo.toml` lands here. Interface is fully specified and drop-in ready. |
| **Gate B.1 — Live `V7Adapter` (`Planet`/`Cache`/`Planet.recent`)** | **WAIT** | Depends directly on live V7.1 `planet-core`, `planet-topology`, `planet-solvers`. |
| **Gate B.2 — WASM worker + OPFS 8-frame archive + 6-thread parity** | **WAIT** | Depends on `worldbuilder/crates/wasm`, `src/worker.ts`, and `worldbuilder-7.1.0` cache keys. |
| **Gate B.3 — Workbook Evolution UI & Three.js overlays** | **WAIT** | Depends on `worldbuilder/src/` UI/view architecture. |
| **Gate B.4 — Multi-tile `L4→L14` streaming & `export::invariant`** | **WAIT** | Depends on `planet-export::Engine` and live `Cache::tile()`. |
