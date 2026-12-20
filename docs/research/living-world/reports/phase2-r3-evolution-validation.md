# Phase 2 Validation Report · Track `R3` Generalized Millennia Evolution (`C2 → C3`)

- **Date:** `2026-12-19`
- **WorldBuilder Fixture Source:** `codex/worldbuilder-v7` commit **`1154a9f`** (`atlas_planet_land.csv`, `2,007` land nodes)
- **Prototype Module:** [`../prototypes/phase0/src/r3_evolution.rs`](../prototypes/phase0/src/r3_evolution.rs) (pure-Rust `libm = "0.2"`, pure `blake3 = "1"`, `BTreeMap` only, zero `HashMap`/`HashSet`)
- **Verification Commands:**
  - `cargo clippy --offline --all-targets -- -D warnings` → **0 warnings, 0 errors**
  - `cargo test --offline` → **23 passed, 0 failed** (`0.41s`)
  - `cargo run --offline --release` → exact diagnostics recorded below
- **Confidence Transition:**
  - **Track `R3`:** `C2` → **`C3` (Toy-Validated + Live WorldBuilder V7 `atlas` 10 kyr Run)**
  - **Decisions:** `LW-015` and `LW-017` promoted `C2 → C3`; added **`LW-018`** (`16 B/node` `MacroKeyframeCell`, `Δt = 25 yr` fixed step).

> **Epistemic Honesty Note (`Invariant #5`):** Notice two honest tuning findings on the live `atlas` default run: `ruins = 0` at default stewardship `0.50` / `shock_amp = 0.65` (collapses fire cleanly when stewardship drops or shocks rise, as verified in `Gate R3-C`), and `high_trade` shifted global pop only slightly (`78160 → 78170`) because equilibrium carrying capacity was already near saturation on the coarse 2,007-node graph. Both are valuable calibration knobs for Phase 3 (`R6`/`R7` UI sliders).

---

## 1. Track `R3` — Gate Results (`src/r3_evolution.rs`)

| Gate | Status | Measured Output (`cargo run --offline --release`) | Takeaway |
|---|---|---|---|
| **R3-A · Emergent capability divergence** | **PASS** | Coal+iron+timber: **`T_furnace = 1131.8 °C`**, `struct = 0.640` · Zero-coal hydro+wind: **`T_furnace = 718.5 °C`**, **`motive = 0.736`** · Timber-poor ash+limestone+Cu coast: **`struct = 0.758`**. | Identical starting sliders evolve fundamentally different civilizations strictly from local energy + resources (**zero baked Earth tech tree**, `LW-015`). |
| **R3-B · Spatial cultural trait evolution** | **PASS** | Starting uniform `Θ_0 = [0.50; 4]`: `trade` hub **`0.724`** vs. interior **`0.581`** · `innov` hub **`0.749`** vs. interior **`0.622`** · `steward` stressed **`0.453`** vs. abundant **`0.375`** · std = `[0.0731, 0.0819, 0.0260, 0.0010]`. | Regional cultures diverge organically from identical starting sliders (`LW-017`). Fixing `stress` to include finite `ore_rem` depletion (not just timber/soil) unlocked stewardship divergence! |
| **R3-C · Collapse, depletion & palimpsest** | **PASS** | Low initial stewardship (`0.22`), `shock_amp = 1.15`: **`1`** collapsed ruin hub (**`max_ruin = 0.392`**), global population survival ratio = **`0.952`**. | Depletion + localized shocks create authentic abandoned ruins without triggering total planetary die-off (`Q-R3-03`). |
| **R3-D · Live V7 `atlas` `10 kyr` & sensitivity** | **PASS** | `n = 2,007` nodes, `400 × 25 yr` runtime = **`104.93 ms`** (`--release`, **`9.5×` faster** than `< 1 s` budget!). Folded rock histogram = **`{0: 1149, 1: 3, 2: 17, 3: 223, 4: 33, 5: 582}`**. Baseline **`T = 556.5 °C`**, `pop = 78,160` vs. `resource_mult = 0.25` → **`T = 415.9 °C`** vs. `high_trade` → `pop = 78,170`. BLAKE3 = `98274c91cdb1f55de19a64427d4913e70d26549b890b9cf47ee304f59935540c`. | Resolves **`Q-R3-01`** comfortably and confirms folded-depth `strata()` fixes Phase 1's missing limestone (`0 → 223`) and sandstone (`0 → 17`). |
| **R3-E · Determinism & OPFS budget** | **PASS** | `size_of::<MacroKeyframeCell>()` = **`16 B`** · `250 × 10,000` raw keyframes = **`38.15 MiB`** (`<< 120 MiB` budget, before OPFS delta compression). Permuted input node order yields identical BLAKE3 digest. | Resolves **`Q-R3-02`** and preserves exact JSON seed sharing (`LW-003`). |

---

## 2. Physical Calibration Fix Caught During `R3` Prototyping

- **Depletion stress missing `ore_rem`:** Initially `stress = 1 - min(timber_frac, soil_health)` ignored finite ore depletion. Once coal/iron mines exhausted in the smelting zone, timber/soil stayed healthy and `steward` barely diverged (`0.381` vs. `0.378`). Including `ore_rem` in `min_stock` when extractable ores exist (`coal + iron + copper > 0.01`) moved stressed-zone stewardship cleanly to **`0.453` vs. `0.375`**.

---

## 3. Open Question Status Impact

- **`Q-R3-01` → `C3`:** `400` epochs (`10,000 yr`) on `2,007` live WorldBuilder V7 `atlas` nodes runs in **`104.93 ms`** (`--release`, `< 1 s` target satisfied by `9.5×`). Re-benchmark inside single-threaded WASM at `C4`.
- **`Q-R3-02` → `C3`:** Packed `MacroKeyframeCell = 16 B/node`; `250 × 10,000` raw keyframes = **`38.15 MiB`** (`<< 120 MiB` heap ceiling even uncompressed).
- **`Q-R3-03` → `C3`:** Non-degenerate ruin/survival regime confirmed (`Gate R3-C`: `1` ruin at `0.392`, `95.2%` global survival). Note: tune default `shock_amp` / `steward` threshold if users expect ruins by default on `atlas` (`ruins = 0` at `default`).

---

## 4. Recommended Next Track

All four foundational & macro simulation tracks (**`R1`**, **`R2`**, **`R3`**, **`R4`**) are now **`C3` (Toy-Validated + Live WorldBuilder V7 `atlas`)**. Next highest-leverage tracks toward the user's evolution-and-parameter-experimentation goal:

1. **Track `R6` (Multi-Scale Settlement & Rural Land-Use Morphology):** Render top-down **centers of detail** (`LW-016`) driven directly by `R3` node populations, evolving capabilities (`C_i`), and ruin index (`ruin_i`).
2. **Track `R5a` (Lightweight Navigability Earthworks):** Road cut-and-fill + `wetted_width(q)` bridges (keeping dams/reservoirs deferred in `R5b` per `LW-014`).
3. **Track `R7` (Material- & Capability-Driven Architecture Grammars):** Map `R3`'s continuous `C_i` + `R4`'s $P_m(x, t)$ directly into building silhouettes and structural materials.
