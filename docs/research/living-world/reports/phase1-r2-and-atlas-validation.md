# Phase 1 Validation Report · Track `R2` (`C2 → C3`) & Live WorldBuilder V6.1 `atlas` Findings

- **Date:** `2026-12-19`
- **WorldBuilder Fixture Source:** `codex/worldbuilder-v6.1` commit **`1154a9f`** (exported offline to [`../prototypes/phase0/fixtures/`](../prototypes/phase0/fixtures/MANIFEST.md), combined BLAKE3: `93c0f03a12ad57c09658609787b01212fb6fd4c18db15b8a70e790e010bcc6ef`)
- **Prototype Crate:** [`../prototypes/phase0/`](../prototypes/phase0/) (`living-world-phase0`, `libm = "0.2"`, pure `blake3 = "1"`, `BTreeMap`/`BinaryHeap` only)
- **Verification Commands:**
  - `cargo clippy --offline --all-targets -- -D warnings` → **0 warnings, 0 errors**
  - `cargo test --offline` → **18 passed, 0 failed** (`0.05s`)
  - `cargo run --offline --release` → exact diagnostics recorded below
- **Confidence Transition:**
  - **Track `R2`:** `C2` → **`C3` (Toy-Validated + Live Atlas/Tilted Fixtures)**
  - **Tracks `R1` & `R4`:** **`C3` (Expanded with live WorldBuilder V6.1 `atlas` verification)** — surfaced **2 concrete `C4` integration fixes** in `R1` before live Rust/WASM merge.

> **Epistemic Honesty Note (`Invariant #5`):** Live `atlas` + `tilted-river` fixtures come directly from running WorldBuilder V6.1 (`1154a9f`) Stages 1–5 offline. Remaining **`C3 → C4`** gaps are full WASM 6-thread atomics parity, 12-edge cubed-sphere fuzz tests, and wiring `R1`/`R2`/`R4` into WorldBuilder's Rust crates.

---

## 1. Track `R2` — Prototype Gates (`src/r2_biosphere.rs`, `C2 → C3`)

| Gate | Status | Measured Output (`cargo run --offline --release`) | Takeaway |
|---|---|---|---|
| **R2-A · PFT zoning sanity** | **PASS** | Boreal → `needleleaf`, temperate fertile → `broadleaf`, steppe → `grass_steppe`, wetland → `wetland_reed`, desert → `arid_scrub`; bytes sum to `255`. | All 5 biomes peak cleanly under WorldBuilder's `T`, `M`, `WATER`, `F`, and slope inputs. |
| **R2-B · Sterile (`bare-river`) invariant** | **PASS** | `BIO = 0.0` → `timber_m3_ha_q = 0`, `arability = 0`. | Sterile mineral worlds carry zero timber and zero agriculture. |
| **R2-C · Extreme obliquity (`75°`, constant `T=14 °C`)** | **PASS** | `GS`: **`1.000 → 0.333`** · `K_agri`: **`47.40 → 12.68`** (`3.74×` drop) · `broadleaf`: **`0.402 → 0.117`** (`3.44×` drop). | 12-phase orbital sinusoid prevents runaway agriculture on high-tilt worlds. |
| **R2-D · Charcoal halo & regrowth** | **PASS** | Smelter rings `[4 / 12 / 25 km]` after 20 yr: **`[33.3, 217.9, 303.4] m³/ha`** (of `320`) · After 40 yr shutdown, ring 0 regrows to **`95.7 m³/ha`**. | Analytic logistic growth + harvest/fire step produces authentic deforestation halos and recovery. |
| **R2-E · Macro/local L1 & determinism** | **PASS** | Synthetic `16 × 16` patch L1 error = **`0.3382`** · `BiosphereTileCell` = **`8 B`** · `40 × 256 × 256` LRU = **`20.00 MiB`** · BLAKE3 = **`350b0cafd19472e0e9efab074a85e1bc2d9091472c0c1f97508104907ce0417a`**. | Compact `8 B/cell` (`LW-011`); combined `R1 + R2` 40-slot LRU = `25 + 20 = 45 MiB` (comfortably under `< 1.2 GB`). |

---

## 2. Live WorldBuilder V6.1 `atlas` & `tilted-river` Findings (`src/atlas_live.rs`)

### 2.1 Live `R1` — Coastal Delta `D50` & Metallogeny (`Q-R1-02`, `LW-012`)

- **Fixture:** `2,007` strided `k=8` land nodes (`152,471` total land, `2,045` salt basins, `radius_km = 6388.8`) + `1,000` sampled `k=8` river reaches (`300` headwaters / `300` mid / `400` coastal deltas from `114,792` hw / `5,109` mid / `5,276` delta with `q >= 5 m³/s`).
- **Measured `atlas` reach geometry (CRITICAL REAL-DATA FINDING):**
  - Headwaters (`n=300`): `z_start med = 2144.9 m`, `z_end med = 2017.3 m`, `q med = 18.2 m³/s`, `slope med = 0.00382`, **`D50 med = 41.03 mm`**.
  - Mid-reaches (`n=300`): `z_start med = 826.6 m`, `z_end med = -7.5 m`, `q med = 28.9 m³/s`, `slope med = 0.02855`, **`D50 med = 169.39 mm`**.
  - Coastal deltas (`n=400`): `z_start med = 586.3 m`, **`z_end med = -599.1 m`**, `q med = 156.6 m³/s`, **`slope p10/p50/p90 = [0.02176, 0.04361, 0.07923]`**, `w_med = 62.5 m`, `h_med = 0.52 m`.
- **Root Cause (`LW-012`):** At `k=8` (`~28 km` node spacing), coastal river receiver edges step straight from land (`+586.3 m`) into ocean floor (`-599.1 m`) — a **`1,185 m` submarine drop**! Feeding raw `k=8` chord slopes directly into Shields stress **inverts** the river profile and produces **raw delta `D50 p10/p50/p90 = [180.36, 303.80, 505.76] mm` (boulders!)**.
- **Verified Fix (`LW-012`):** Clamping sea level (`z_end <= 0`) and applying the equilibrium graded-profile cap `S_eq(q) = min(S_raw, 1.8e-4 * (q / 100)^-0.45)` + distributary width/washload blend restores coastal delta `D50 p10/p50/p90` to **`[1.023, 1.041, 1.055] mm` (sand)** while keeping headwaters (`41.03 mm`) coarser than deltas. For `C4`, couple fine `L6–L12` Stage 3–5 river slopes wherever available.
- **Measured `atlas` metallogeny (`strata(0.0, province)` exposure bug caught!):**
  - Land sample distribution: **`province 0 = 1937 (96.5%)`**, `province 2 = 65 (3.2%)`, `province 3 = 3`, `province 4 = 2`. `arc > 0.01 = 49 (2.4%)`, `arc > 0.25 = 23 (1.1%)`, `ash > 0.01 = 164 (8.2%, max 0.469)`.
  - Sampling at `depth = 0.0` yielded `rock_id = {0: 1937, 4: 65, 1: 5}` — **zero limestone (`3`) and zero sandstone (`2`)**, because `STACKS[0..4][0] = [0, 5, 4, 1, 1]`! That starved **`Cu = 9`**, **`PbZn = 0`**, and **`pozzolana = 0`**, while flooding **`Sn = 2426`** (`Fe = 574`, `Au = 108`, `salt = 38`). `Cu↔Sn` NN = `183.9 km`, intra-`Cu` = `219.3 km`, intra-`Sn` = `94.2 km`.
  - **Action required for `C4`:** Always query `strata(z_fold_depth, province)` (including `fold.amplitude`/erosion depth) — **never** `strata(0.0, province)` — and normalize `R1` Cox-process base intensities to real WorldBuilder province/arc frequencies (`Cu` up, `Sn` down, skarn/carbonate belts exposed).

### 2.2 Live `R2` — `atlas` Stage 5 & Real `75°` `tilted-river.json` (`Q-R2-01`, `Q-R2-02`)

- **Real `atlas` Stage 5 (`64 × 64`, `1000 × 1000 m`, `16.05 °C`, `sr = 11.55 °C`, `5067.1 mm/yr`):**
  - Mean PFT `[needle, broad, grass, reed, scrub]` = **`[0.049, 0.425, 0.407, 0.086, 0.033]`**.
  - Standing timber: mean = **`116.2 m³/ha`**, max = **`215.1 m³/ha`**.
  - Growing season `GS` = **`1.000`**.
  - Real `Q-R2-01` macro-vs-local L1 error = **`0.4405`** (vs. `0.3382` synthetic; higher due to sharp wet/dry river-bed contrast).
  - *Subtle finding:* `K_agri riparian = 0.26` vs. `upland = 35.31` because submerged channel cells (`WATER > 0.05`) correctly carry near-zero terrestrial `BIO`. For `R6`, floodplain farmland must target **adjacent dry/moist banks (`WATER <= 0.05, M > 0.5`)**, not submerged riverbeds.
- **Real `tilted-river.json` (`75°` axial tilt, `32 × 32` Stage 5):**
  - Real WorldBuilder climate shifted BOTH mean temperature and seasonal range: **`T = 4.37 °C`**, **`sr = 28.08 °C`**, `rain = 3532.8 mm/yr`.
  - `GS` fell **`1.000 → 0.583`**, `broadleaf` collapsed **`0.425 → 0.036`** (**`11.8×` drop**), and `K_agri mean` fell to **`1.23`**.

### 2.3 Live `R4` — Real `atlas` `32 × 32 km` Divide (`rail` vs `cart` vs `foot`, `Q-R4-02`, `Q-R5-03`)

- **Fixture:** `atlas_regional_ridge.bin` (`64 × 64 @ 500 m`, real Stage 3 at `(-22.53640, -84.88720)`, elevation **`[1065.6..1712.2] m`**, relief `646.5 m`).
- **Measured live routes across the mountain divide (`straight = 32.33 km`):**
  - `foot`: **`33.49 km`** (`maxG = 0.051` = `5.1%`, `+1.16 km` detour)
  - `cart`: **`34.96 km`** (`maxG = 0.038` = `3.8%`, `+2.63 km` detour)
  - `rail`: **`52.08 km`** (`maxG = 0.016` = **`1.6%`**, **`+19.75 km` detour — `61.1%` longer!**)
- **Tunnel-vs-detour note (`Q-R5-03`, `LW-013`):** On this gentle-saddle divide, straight-line grade stayed under the `35 m` envelope (`direct_tunnel = 0.00 km`) — proving real WorldBuilder Stage 3 valleys naturally offer contour-hugging **detour corridors** for `rail` (`19.75 km` extra surface track vs. tunneling!). On steeper alpine walls where `direct_tunnel > 0`, crossover occurs at `C_tunnel / C_surface >= ΔL_detour / L_tunnel`.
- **Live 2-tile cube-edge portal seam error (`Q-R4-02`):** Splitting the real `atlas` divide down `x = 32` into two `32 × 64` tiles yielded **`0.6810%`** relative error vs. seamless stitched Dijkstra!

---

## 3. Ready to Unlock Next

- **Phase 0 & Phase 1 (`R1`, `R2`, `R4`) are all at `C3`**, with real WorldBuilder V6.1 `atlas` validation complete.
- **Unblocked next tracks:** **`R3` (Demography, Eras & Palimpsest)** and **`R5` (Anthropogenic Geomorphology, Dams & Earthworks)**, plus `R1` `C4` calibration (sampling folded depth strata instead of `depth=0.0` + re-balancing real `province 0`/`arc` metallogeny intensities).
