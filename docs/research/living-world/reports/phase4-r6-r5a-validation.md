# Phase 4 Validation Report · Tracks `R6` & `R5a` (`C2 → C3`)

- **Date:** `2026-12-19`
- **Prototype Modules:** [`../prototypes/phase0/src/r6_morphology.rs`](../prototypes/phase0/src/r6_morphology.rs) · [`../prototypes/phase0/src/r5a_earthworks.rs`](../prototypes/phase0/src/r5a_earthworks.rs)
- **Live Fixture Source:** `codex/worldbuilder-v7` commit **`1154a9f`** (`atlas_river_local.bin`, `atlas_regional_ridge.bin`)
- **Verification Commands:**
  - `cargo clippy --offline --all-targets -- -D warnings` → **0 warnings, 0 errors**
  - `cargo test --offline` → **38 passed, 0 failed** (`0.35s`)
  - `cargo run --offline --release` → exact diagnostics recorded below
- **Confidence Transition:**
  - **Track `R6`:** `C2` → **`C3` (Toy-Validated + Live WorldBuilder V7 `atlas`)**
  - **Track `R5a`:** `C2` → **`C3` (Toy-Validated + Live WorldBuilder V7 `atlas`)**
  - **Deferred:** **`R5b`** (heavy dams, reservoirs, canals, tunnels) stays cleanly deferred per [`LW-014`](../DECISIONS.md#lw-014--evolution-first-priority--narrow-worldbuilder-v7-adapter-contract).
- **Decisions Added:** **`LW-020`** (`R6` canonical City-Core Frame + `24 B` `ParcelRecord`) and **`LW-021`** (`R5a` `AnthroMassLedger` + reserved `R5b` hooks).

---

## 1. Track `R6` — Gate Results (`src/r6_morphology.rs`)

| Gate | Status | Measured Output (`cargo run --offline --release`) | Takeaway |
|---|---|---|---|
| **R6-A · 4-fold tensor field layering (`Q-R6-02`)** | **PASS** | Steep hillside (`0.16` slope): cross-field contour error `min(\|dir·∇z\|, \|perp·∇z\|)` = **`0.0000`**; flat outer grid aligns with trunk highway azimuth (`< 0.05 rad`). | Caught a 4-fold symmetry insight during testing: `cos(4θ), sin(4θ)` represents an orthogonal street cross, aligning one axis along contours and its cross-street upslope. |
| **R6-B · End-to-end `R6 → R7` compilation** | **PASS** | **`614`** parcels compiled directly via `r7_grammars::compile_building()`: `CivicCore` = **`19.2`** floors vs. `SuburbanLow` = **`5.0`** floors; **`99`** workshops → **`99`** `Sawtooth` roofs. | Seamless vertical slice from `R6` zoning straight into `R7` `20 B` Grammar IR. |
| **R6-C · Live V7 `atlas` rural moist-bank & anchors** | **PASS** | `water = 459`, **`arable = 3,257`**, **`watermills = 1`**, **`submerged_violations = 0`**. | Enforces Phase 1's moist-bank rule: zero farms inside submerged riverbeds, mill snapped to peak `FLOW` bank. |
| **R6-D · Cross-tile metropolis seam invariance (`Q-R6-01`)** | **PASS** | Split `W/E = 293 / 321` (`293 + 321 = 614`), **`exact = true`** (bit-exact BLAKE3 parity with unclipped city). | Canonical City-Core Frame guarantees zero torn/missing/duplicated parcels across cube-tile boundaries. |
| **R6-E · Determinism & compact budget** | **PASS** | `size_of::<ParcelRecord>()` = **`24 B`**; `50,000` parcels + `20 B` `R7` IR = **`2.098 MiB`**; BLAKE3 = `3ae9d32a16f5c300b0e985ee6498064b8ee12922f678ea7f1b6bf6d99f9c0154`. | Entire `50k`-building city layout + grammar fits in `2.1 MiB`. |

---

## 2. Track `R5a` — Gate Results (`src/r5a_earthworks.rs`)

| Gate | Status | Measured Output (`cargo run --offline --release`) | Takeaway |
|---|---|---|---|
| **R5a-A · Grade clamping & mass conservation (`Q-R5-02`)** | **PASS** | Steep `22%` profile clamped to `paved` = **`0.1000`**, `rail` = **`0.0300`**; road mass-balance error = **`3.35e-10`** (`<< 2e-7`). | Projected forward–backward Lipschitz clamping satisfies WorldBuilder's strict `column_budget()` conservation. |
| **R5a-B · Bridge continuity & clearance (`Q-R8-03`)** | **PASS** | `q = 55 m³/s` → **`MasonryArch`**, clearance = **`7.5 m`**, channel fill = **`0.0 m³`**. | Zero channel clogging; flyable FPV under-bridge clearance preserved. |
| **R5a-C · Stepped quarry & footpath wear** | **PASS** | Benched `rock(3)` quarry exported **`11,500 m³`**, mass error = **`0.00e0`**; footpath suppresses `BIO` by `85%` on-path only. | Exact rock extraction accounting (`quarry_export_m3`) cleanly feeds `R1`/`R3`. |
| **R5a-D · Live V7 `atlas` corridor grading** | **PASS** | `cart` maxG = **`0.0377`** (`<= 0.06`), `rail` maxG = **`0.0162`** (`<= 0.02`), `cut = 0 m³`, `fill = 0 m³`. | On the live `32 × 32 km` `atlas` divide, `R4`'s contour detour already respected grade ceilings — zero unnecessary earthworks! |
| **R5a-E · Determinism & reserved `R5b` hooks** | **PASS** | BLAKE3 = `2b8e0b771cc41e431d454ae42c6e3b8b8b5d14956c2bff38e9a46fb56d021afc`; `WaterOverrideHook` (`16 B`) & `CutoutPortalHook` (`16 B`) round-trip exact. | Clean extension seam preserved for deferred `R5b` dams/tunnels (`LW-006`, `LW-014`). |

---

## 3. Program Milestone Reached

**All 7 core mathematical tracks (`R1`, `R2`, `R3`, `R4`, `R5a`, `R6`, `R7`) are now `C3` (Toy-Validated + Live WorldBuilder V7 `atlas`), with `38/38` offline deterministic tests passing in `0.35s` and `0` clippy warnings.**

### Remaining Program Scope
1. **Track `R8` (Layer 3 Visual Realization, Streaming & `oc_html_fpv_sim` Walk/Drive/Fly Physics):** Expand `R6`/`R7` `44 B/building` streams into instanced 3-tier LOD meshes, roads/bridges, and colliders + additive export schema.
2. **Track `R5b` (Deferred):** Emergent dams, reservoir backwater, canals, and ridge-piercing tunnels using the reserved `16 B` `WaterOverrideHook` / `CutoutPortalHook` seams.
3. **`C3 → C4` Integration:** Wire `R1`–`R7` into WorldBuilder V7+ behind the narrow read-only adapter (`LW-014`), run 12-edge cubed-sphere fuzz tests, and verify single-threaded + 6-threaded WASM BLAKE3 parity.
