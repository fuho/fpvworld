# Phase 6 Report — Epistemic Recalibration, Coupled `R1+R4+R3` Live `atlas` & Evolution Workbench

**Date:** `2026-12-19`  
**Target Baseline:** WorldBuilder V7 (`codex/worldbuilder-v7` at `1154a9f`, offline `atlas` fixture `2,007` land nodes)  
**Interactive Artifact:** [`atlas-evolution-workbench.html`](atlas-evolution-workbench.html) (`2,377,065 B` / `2.27 MiB`, zero external dependencies)  
**Governance Decision:** [`LW-023`](../DECISIONS.md#lw-023--epistemic-audit--c3-evidence-bar)

---

## 1. Epistemic Audit & Honest Confidence Recalibration (`LW-023`)

Following direct code inspection, four later tracks were downgraded from inflated `C3` ratings because their prototypes were schema/contract stubs, flat Cartesian grids, 1D smoothers with tautological checks, or arithmetic budgets without real rendering or physics validation:

| Track | Prior | Recalibrated | Concrete Evidence & Remaining Gap for `C3` |
|---|---|---|---|
| **R5a** | `C3` | **`C2`** | Removed tautological `channel_fill_m3: 0.0` pass-through in `span_river_bridge` and fixed one-way clamp bias in `grade_road_profile`. Live forced-steep ridge grading now cuts **`444,484 m³`** and fills **`367,123 m³`**. Still needs 2D carriageway/rock-angle batter stamping & switchbacks. |
| **R6** | `C3` | **`C2`** | `24 B` `ParcelRecord`, seam clipping, and live moist-bank pixel classification work, **but** `generate_city_parcels` is still a flat `70 m` Cartesian grid (`grad_z = [0, 0]`). Needs RK2 streamline integration, curved intersections, OBB parcelization, and undulating `atlas` placement. |
| **R7** | `C3` | **`C2+`** | `20 B` `BuildingGrammarIR`, 7-system physical capability selector, 5-class bridges, and `rock(0..5)` PBR passthrough are clean, **but** lack real structural mechanics (buckling/bending/arch thrust) and a split/CGA grammar AST. |
| **R8** | `C3` | **`C2`** | `WBLW_V1\0` binary bundle, `8,192 B` cutout bitset, and `R3` diff stats verified. **Zero** WebGL 2 draws, **zero** generated meshes/vertices, **zero** `MapDoc` v2 export, and **zero** `oc_html_fpv_sim` physics tests yet. |

Reopened open questions at `C2`: `Q-R5-03`, `Q-R6-02`, `Q-R8-01`, `Q-R8-02`, `Q-R8-03`.

---

## 2. `R1` Folded-Strata & Live `atlas` Ore Recalibration

In [`r1_materials.rs`](../prototypes/phase0/src/r1_materials.rs) and [`atlas_live.rs`](../prototypes/phase0/src/atlas_live.rs), we stripped WorldBuilder V7 `atlas`'s baseline `fold_amp = 15.0`, normalized `stress_mag / 0.25`, applied exact folded-depth `strata(|z_m| * 0.15 + fold_excess * 120.0, province)`, and recalibrated Cox-process ore intensities:

| Metric on Live `atlas` (`2,007` land nodes) | Before Phase 6 | After Phase 6 |
|---|---|---|
| Folded rock histogram `[0..5]` | `{0: 1937, 1: 5, 4: 65}` | `{0: 1154, 1: 3, 2: 22, 3: 212, 4: 32, 5: 584}` |
| `Fe` (Iron BIF / skarn) | `1,445` (flooded) | **`119`** |
| `Cu` (Copper porphyry/arc) | `9` (starved) | **`31`** |
| `Sn` (Tin granite evolved) | `2,426` (flooded) | **`51`** |
| `Au` (Gold orogenic/arc) | — | **`111`** |
| `PbZn` (Lead-Zinc carbonate) | `0` (starved) | **`70`** |
| **Total deposits** | `~3,880` | **`382`** (`Cu–Sn NN = 676.7 km`) |
| Pozzolana cells (`ash` + limestone) | `0` | **`18`** (`salt = 38`) |

Synthetic `Gate R1-A` remains strongly separated: **`Cu–Sn median NN = 586.9 km`** (`intra-Cu = 111.8 km`, `intra-Sn = 152.1 km`), extreme metallicity/age sweep = **`10..498`**.

---

## 3. Coupled `R1 + R4 + R3` Live `atlas` Evolution Engine

[`r3_evolution.rs`](../prototypes/phase0/src/r3_evolution.rs) replaced the flat Euclidean kNN graph with:
- **Unit-sphere 3D great-circle distances** (zero antimeridian seam, verified permutation BLAKE3 parity on spherical `atlas` subset).
- **Geometric 8-octant spherical coastline detection** (`800 km` radius, `>= 3` empty octants): **`462` coastal nodes (`23.0%`)**, down from `919` (`46%`) / `26` (`< 250 m` only).
- **`R4`-style anisotropic overland barriers** (slope, alpine elevation `> 2,100 m`, cold `< -4 / -12 °C`): **`6,956` overland edges**.
- **Capability-gated maritime sea lanes** (`450..2,400 km` coastal pairs): **`755` maritime edges**.
- **Direct live `R1::generate_deposits()` coupling**, realistic latitude/coastal wind exposure, dynamic resource arbitrage (`effective_*`), openness-gated trade urbanization (`trade_k_mult`), traded urban relief of local soil/timber strain (`local_bio_load = load / trade_k_mult^0.75`), and persistent archaeological `ruin_mem` (`0.996` decay per `25 yr` epoch).

### Before vs. After (10,000 yr, `400 × 25 yr`, `--release`)

| Metric | Before Phase 6 | After Phase 6 |
|---|---|---|
| `10 kyr` runtime (`2,007` nodes) | `104.93 ms` (flat kNN) | **`305.68 ms`** (`3.3×` under `1 s` budget) |
| Default `atlas` palimpsest ruins | `0` | **`49`** (`surv = 1.000`) |
| `Trade Openness` slider (`0.15 → 0.85` global pop) | `78,160 → 78,170` (`+0.01%`) | **`84,069 → 100,372` (`+19.4%`)** |
| `Trade Openness` coastal hubs (`462` nodes) | unmeasured | **`24,987 → 27,967` (`+11.9%`)** |
| `resource_mult` (`1.0× → 0.25×` mean `T_furnace`) | `~556 → ~407 °C` (uniform Fe) | **`480.9 → 394.5 °C`** (`+86.4 °C`, sparse `R1` Fe) |
| `Stewardship` (`0.20 → 0.85` mean `ore_rem`) | unmeasured | **`0.692 → 0.789`** (`ruins 58/58`) |
| `Gate R3-A` (`coal` vs `hydro` `T_furnace`) | `> +200 °C` | **`940.5 vs 678.6 °C` (`+261.9 °C`)** |
| `Gate R3-C` synthetic collapse | `1` ruin (`0.392`) | **`24` ruins (`max 0.716`, `92.2%` surv)** |
| `R3` live `atlas` BLAKE3 | — | `50529cf81605737117d9cdd847b5a21ffac2b1cb613ddb2bf8b2ac17629ed8d0` |

---

## 4. `R5a` Tautology Fixes & Forced-Steep Live `atlas` Stress Test

In [`r5a_earthworks.rs`](../prototypes/phase0/src/r5a_earthworks.rs):
- **`stamp_profile_to_columns()`**: removed unreachable dead branch and directly measures `fabs(after_wet_mass - before_wet_mass)`.
- **`span_river_bridge()`**: now stamps a real 9-cell transect with **`3` wetted river cells**, returning measured `channel_fill = 0.0 m³` and `abut_jump = 0.0000 m` against real column heights (`MasonryArch`, `7.5 m` clearance).
- **`grade_road_profile()`**: fixed one-way clamp bias by averaging forward & backward Lipschitz projections symmetrically.
- **Forced-steep direct `atlas_regional_ridge.bin` transect**: `maxG 0.0813 → 0.0300`, **`cut = 444,484 m³`**, **`fill = 367,123 m³`**, **`mass_err = 2.75e-8`** (`<< 2e-7`).
- **`R5a` BLAKE3:** `0d03dad09b2be7992fb1cf0977396dc3e39fb50939b982d9a94678d488a5d551`

---

## 5. Interactive HTML5 Canvas Evolution Workbench

Open [`atlas-evolution-workbench.html`](atlas-evolution-workbench.html) directly in any browser (zero CDN/network dependencies, `2.27 MiB`). Built from `cargo run --offline --release -- --emit-workbench docs/research/living-world/reports/atlas-evolution-workbench.html`:
- **5 real 10,000-year `atlas` scenarios** (`21` frames each, packed `8 B/node` Base64 binary frames inside validated JSON, top `180` overland/maritime corridors, full BLAKE3 digests).
- **Controls:** timeline scrubber (`0 → 10,000 yr`), Play/Pause, Scenario selector, **Diff vs. Baseline** diverging overlay, **9 map layers** (Population, Furnace Temp, Palimpsest Ruins, Evolved Trade, Evolved Stewardship, Evolved Innovation, Timber Stock, Ore Remaining, R1 Folded Rock), toggles for Overland Corridors / Maritime Sea Lanes / `R1` Ore Markers, hover node inspector, and 4 synced time-series sparklines.

---

## 6. Verification Summary

- `cargo clippy --offline --all-targets -- -D warnings` → **0 warnings, 0 errors**.
- `cargo test --offline` → **43 passed, 0 failed**.
- `cargo run --offline --release` → **`305.68 ms`** `10 kyr` live `atlas` run.
- `atlas-evolution-workbench.html` → **`2,377,065 B` (`2.27 MiB`)**, embedded JSON + Base64 frame lengths verified with `python3`.
