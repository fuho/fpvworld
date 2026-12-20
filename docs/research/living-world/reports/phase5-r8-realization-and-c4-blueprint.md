# Phase 5 Validation Report · Track `R8` (`C2 → C3`) & `C3 → C4` WorldBuilder V7+ Blueprint

- **Date:** `2026-12-19`
- **Prototype Module:** [`../prototypes/phase0/src/r8_realization.rs`](../prototypes/phase0/src/r8_realization.rs)
- **Live Fixture Source:** `codex/worldbuilder-v7` commit **`1154a9f`** (`2,007` land nodes)
- **Verification Commands:**
  - `cargo clippy --offline --all-targets -- -D warnings` → **0 warnings, 0 errors**
  - `cargo test --offline` → **43 passed, 0 failed** (`0.44s`)
  - `cargo run --offline --release` → exact diagnostics recorded below
- **Program Milestone:** **All 8 active research tracks (`R1`, `R2`, `R3`, `R4`, `R5a`, `R6`, `R7`, `R8`) are now `C3` (Toy-Validated + Live WorldBuilder V7 `atlas`).** Only deferred `R5b` (heavy dams/reservoirs/tunnels) remains outside the active math base.

---

## 1. Track `R8` — Gate Results (`src/r8_realization.rs`)

| Gate | Status | Measured Output (`cargo run --offline --release`) | Takeaway |
|---|---|---|---|
| **R8-A · `WBLW_V1\0` bundle & BLAKE3 tamper check** | **PASS** | **`27,116 B`** (`26.5 KiB`) for `614` parcels + `614` IR + `R5b` hooks + `32 B` BLAKE3 (`roundtrip = true`; corrupted byte rejected). | Fixed header length typo (`32 → 36 B`) caught immediately by round-trip test. |
| **R8-B · Foundations & flyable hollow ruins (`Q-R8-03`)** | **PASS** | Sloped `0.22` parcel (`min corner = 97.80 m`) embeds foundation at **`97.30 m`** (`-0.50 m`). `RoofCollapsed` ruin emits **`4`** hollow perimeter walls with **`9.10 m`** open aperture. | Zero floating buildings; unobstructed FPV bando flight interior. |
| **R8-C · Hybrid 2.5D cutout mask (`Q-R8-01`, `LW-006`)** | **PASS** | `size_of::<CutoutChunkMask>()` = **`8,192 B`** (`256 × 256` 1-bit); `terrain_contact_active` toggles `false` inside hole / `true` outside. | Shared single bit-grid between Three.js chunk shaders and `oc_html_fpv_sim` Rust physics. |
| **R8-D · LOD draw calls & `40 m/s` streaming (`Q-R8-02`)** | **PASS** | `50,000`-building megacity: **`26` draw calls**, **`3.06 MiB` VRAM**, **`0.003 MiB/s`** streaming @ `40 m/s` FPV speed. | Comfortably below `<= 32` draws, `< 32 MiB` VRAM, `< 4 MiB/s` budget. |
| **R8-E · Live V7 Evolution Workbench diff overlay** | **PASS** | `base` vs. `resource_mult = 0.25`: **`2,007 / 2,007` nodes changed**, **`mean |dT_furnace| = 149.1 °C`**, BLAKE3 `8fa50d11239ff7fcfde392b67648702d27a78130b41bbc978f7001af62c85cb4`. | Powers the primary interactive globe-diff experience (`LW-014`). |

---

## 2. `C3 → C4` WorldBuilder V7+ Integration Blueprint

Because WorldBuilder V7+ is actively evolving (`LW-014`), integrate Living World as a **standalone crate (`planet-living`)** depending on a single narrow read-only `LivingWorldAdapter` trait (`Planet`, `Climate`, `STACKS`, `rock(0..5)`, `Sample`, `reaches`) — **zero changes to WorldBuilder's 30-byte `Sample` (`LW-002`)** and **zero edits to `oc_html_fpv_sim`'s frozen `MapDoc` v2 contract**.

### Four Sequential Integration Waves

1. **Wave W1 · Layer 1 Side-Channels (`R1` + `R2` → `C4`):**
   - Plug in `ResourceTileCell` (`10 B`, `LW-010`) + `BiosphereTileCell` (`8 B`, `LW-011`) behind `40 × 256 × 256` `O(1)` LRU caches (`45 MiB` total).
   - **Fix the two Phase 1 live `atlas` issues:** always query **`strata(z_fold_depth, province)`** (never `depth = 0.0`), apply **`LW-012`** graded-profile delta `D50` cap on coarse `k=8` sea transitions, and recalibrate `R1` Cox-process intensities to real V7 `province 0`/`arc` base rates.
2. **Wave W2 · Globe Evolution Workbench (`R3` + `R4` → `C4`):**
   - Wire `R3` (`16 B/node` `MacroKeyframeCell`, `LW-018`) + `R4` (`COST_SCALE = 10_000` fixed-point routing, `LW-008`, `LW-009` depletion) into WorldBuilder's persistent logarithmic timeline (`V6-12`).
   - Expose user sliders (`initial_traits`, `drift_rate`, `resource_mult`, `shock_amp`) + live **counterfactual diff overlay** (`Gate R8-E`).
   - Tune default `shock_amp` / `steward` priors so default `atlas` worlds visibly spawn ancient ruins.
3. **Wave W3 · Top-Down Multi-Center Detail (`R6` + `R7` + `R5a` → `C4`):**
   - Allow users to pin unlimited independent centers of detail (`LW-016`): `R6` canonical City-Core Frame (`24 B` `ParcelRecord`, `LW-020`) → `R7` `20 B` `BuildingGrammarIR` (`LW-019`) → `R5a` `AnthroMassLedger` grading + `wetted_width(q)` bridges (`LW-021`).
   - Run 12-edge/8-corner cubed-sphere seam fuzz tests (`V6-15`) across `R4` portals and `R6` clipped cities.
4. **Wave W4 · Export, Sim Handoff & WASM Parity (`R8` → `C4 → C5`):**
   - Emit additive `living_world.bin` (`WBLW_V1\0`) + `anthropogenic_vectors.geojson` + `MapDoc` v2 adapter into `oc_html_fpv_sim`.
   - Verify **single-threaded WASM vs. 6-threaded WASM atomics vs. native `planet-cli` BLAKE3 parity**, `< 1.2 GB` WASM linear heap, `< 1 s` WASM `10 kyr` timing, real GPU presentation frame times (`V6-18`), and walk/drive/fly playtest (`C5`).

### Deferred Scope (`R5b`)
Activate dams, reservoir backwater, canals, and ridge-piercing tunnels only after `W1–W4` land cleanly — plugging straight into the already-tested `16 B` `WaterOverrideHook` & `CutoutPortalHook` seams (`LW-021`) and `8 KiB` `CutoutChunkMask` (`LW-022`).
