# Phase 3 Validation Report · Track `R7` Architecture & Engineering Grammars (`C2 → C3`)

- **Date:** `2026-12-19`
- **Prototype Module:** [`../prototypes/phase0/src/r7_grammars.rs`](../prototypes/phase0/src/r7_grammars.rs) (`living-world-phase0`, pure-Rust `libm = "0.2"`, pure `blake3 = "1"`, `BTreeMap` only)
- **Live Fixture Source:** `codex/worldbuilder-v7` commit **`1154a9f`** (`atlas_river_local.bin` & `tilted_river_local.bin`)
- **Verification Commands:**
  - `cargo clippy --offline --all-targets -- -D warnings` → **0 warnings, 0 errors**
  - `cargo test --offline` → **28 passed, 0 failed** (`0.33s`)
  - `cargo run --offline --release` → exact diagnostics recorded below
- **Confidence Transition:**
  - **Track `R7`:** `C2` → **`C3` (Toy-Validated + Live WorldBuilder V7 `atlas`/`75°`)**
  - **Decision Added:** **`LW-019`** (`BuildingGrammarIR` `20 B/building` + physical 7-system selector inheriting `rock(0..5)` PBR tokens).

---

## 1. Gate Results (`src/r7_grammars.rs`)

| Gate | Status | Measured Output (`cargo run --offline --release`) | Takeaway |
|---|---|---|---|
| **R7-A · Vernacular & capability divergence + gravity** | **PASS** | Winners: boreal → **`1`** (`TimberFrame`), floodplain → **`4`** (`FiredBrick`), arid → **`0`** (`EarthThatch`), ash+limestone coast (`~950 °C`, no coal/steel) → **`5`** (`HydraulicConcrete` + `DomeVault`), high-density `>1500 °C` → **`6`** (`SteelGlassFrame`, **`22` floors**, **`58%` WWR**). Gravity floors (`0.4 / 1.0 / 2.0 g`): **`[91, 48, 29]`**. | Pure physical cost + capability optimization (`LW-015`) produces rich regional architecture with **zero baked Earth eras**. |
| **R7-B · Climate & foundation adaptation** | **PASS** | Roof pitch: boreal **`42°`** vs. arid **`5°`**. Floodplain brick foundation: **`2`** (`Pilings`); steep slope (`0.22`) → `SteppedRetaining`; dry flat → `ShallowSpread`. | Roof silhouettes and foundations respond automatically to snow, rain, slope, and water table. |
| **R7-C · Bridge typology ladder** | **PASS** | `[SteppingStonesOrLog, TimberBeamOrTrestle, MasonryArch, Truss, SuspensionOrCableStayed]` across `q = [1, 12, 55, 350, 1400] m³/s`; masonry arch `clearance_m >= 5.0 m`. | River width (`wetted_width(q)`) + `C_i` selects bridges cleanly with flyable FPV under-clearance. |
| **R7-D · Ruin decay & material durability** | **PASS** | Effective ruin @ `ruin_index = 0.65`: `HydraulicConcrete` = **`0.469`** (`RoofCollapsed`) vs. `EarthThatch` = **`0.741`** (`OvergrownFoundation`). `ruin_index = 0.60` masonry sets `FLAG_FLYABLE_OPENING`. | Durable stone/concrete ruins outlast earth/timber structures and expose flyable bando openings. |
| **R7-E · `20 B` IR, PBR coupling, live V7 & determinism** | **PASS** | `size_of::<BuildingGrammarIR>()` = **`20 B`** → `50,000` buildings = **`0.954 MiB`**. `DryStone`/`MortaredMasonry` inherit `wall_rock_token == site.rock_id` (`2`, `5`). Live pitch: **`atlas` = `22°`** vs. **`75° tilted` = `44°`**. BLAKE3 = `0a95aacae3fdfa76c5590768fe8a5af6c6a874b725b5aecb1510876ed22e32c2`. | Resolves **`Q-R7-01`** and **`Q-R7-02`** cleanly; permutation-invariant determinism verified. |

---

## 2. Open Question Status Impact

- **`Q-R7-01` → `C3`:** Exact `20 B` packed `BuildingGrammarIR` stores a `50,000`-building megacity in **`0.954 MiB`**.
- **`Q-R7-02` → `C3`:** Stone walls inherit WorldBuilder `V6-20` `rock(0..5)` PBR tokens verbatim (`wall_rock_token == site.rock_id`).

---

## 3. Next Tracks (Per User Sequence)

1. **`R6` · Multi-Scale Settlement & Rural Land-Use Morphology** (top-down centers of detail consuming `R3` populations/capabilities + `R7` footprints/heights).
2. **`R5a` · Lightweight Navigability Earthworks** (road cut-and-fill grading, `wetted_width(q)` bridges, simple quarries — keeping dams deferred in `R5b`).
