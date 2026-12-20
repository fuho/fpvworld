# Track R3 · Generalized Millennia Evolution Engine

- **Layer:** Layer 2 — Millennia Simulation (Pipeline **Hook C**, Stage 6.1; planet-scale macro abstraction feeding unlimited top-down centers of detail per [`LW-016`](../DECISIONS.md#lw-016--strictly-top-down-multi-center-detail-abstraction))
- **Status:** Toy-Validated + Live WorldBuilder V7 `atlas` (`C3`)
- **Confidence:** `C3` (all 7 `R3-A..R3-G` gates passed; real `R2→R3`, `49` regional polities/`516` borders, endogenous zero-shock ruins, connected 4-planet suite, **single-threaded WASM `526.01 ms` `atlas` / `1,871.88 ms` `10k` with bit-exact BLAKE3 parity** — see [`reports/phase9-clarity-and-full-coupling.md`](../reports/phase9-clarity-and-full-coupling.md))
- **Dependencies:** [`R1`](R1-geochemistry-and-materials.md) (`C3`: ores, fuels, limestone/ash, hydro/wind, springs), [`R2`](R2-living-biosphere.md) (`C3`: calories/carrying capacities, timber stock), [`R4`](R4-transport-and-material-economics.md) (`C3`: anisotropic transport links & $P_m$)
- **Feeds Into:** `R5a` (lightweight road grading & bridges), `R5b` (deferred emergent dams/tunnels), `R6` (settlement nuclei & historic rings), `R7` (local capability & ruin states for architecture grammars)
- **Open Questions:** [`Q-R3-01`](../CONFIDENCE-AND-OPEN-QUESTIONS.md#2-open-questions-register), `Q-R3-02`, `Q-R3-03`
- **Relevant Decisions:** [`LW-003`](../DECISIONS.md#lw-003--planet-fixed-canonical-civilization-solve-on-r_cube-gridstiles), [`LW-005`](../DECISIONS.md#lw-005--treat-energy-sources-as-first-class-simulation-drivers), [`LW-014`](../DECISIONS.md#lw-014--evolution-first-priority--narrow-worldbuilder-v7-adapter-contract), [`LW-015`](../DECISIONS.md#lw-015--generalized-physical-capability-space-replacing-baked-earth-eras), [`LW-016`](../DECISIONS.md#lw-016--strictly-top-down-multi-center-detail-abstraction), [`LW-017`](../DECISIONS.md#lw-017--human-baseline-biology-with-spatially-evolving-cultural-traits)

---

## 0. Purpose, User Sliders & Narrow V7+ Adapter

`R3` is the **primary simulation core** of the Living World program (`LW-014`): watching human-baseline populations expand across a planet, **evolve diverging physical capabilities and cultural traits**, deplete finite forests/soils/ores, suffer shocks and collapses, and leave layered palimpsest ruins over **10,000+ years** — while staying fast enough (`< 1 s` in WASM release) for interactive slider experiments and bit-exact JSON seed sharing (`LW-003`).

### Read-Only WorldBuilder V7+ Adapter Inputs (`LW-014`)
Each macro land node supplies only:
`id, pos_km, temp_c, seasonal_range_c, rain_mm, z_m, province, rock_id (folded-depth strata!), ash, arc, shield, fold_amp, stress_mag, is_salt, wind_ms`.

### Tunable Global User Sliders (`EvolutionConfig`)
- **Initial cultural priors:** `initial_traits = [innovation, trade_openness, stewardship, expansionism] ∈ [0.05, 0.95]^4` (starting point — regions evolve away locally over millennia!).
- **Cultural plasticity:** `drift_rate` (how rapidly local selection & diffusion reshape `Θ_i(t)`).
- **Resource abundance multiplier:** `resource_mult` (scales ore/coal/hydro/timber richness for counterfactual experiments).
- **Historical shock amplitude:** `shock_amp` (strength of deterministic BLAKE3-seeded volcanic/climate shocks).

---

## 1. Compact Macro State Vector & OPFS Delta Budget (`Q-R3-02`)

### 1.1 Generalized Capability Vector `C ∈ [0, 1]^5` (`LW-015`)
Replaces hardcoded Earth eras with 5 continuous physical capabilities unlocked by **unified energy** (calories, biomass/charcoal, hydro, wind, fossil) and **local resource access**:

| Component | Physical Meaning | Key Unlock / Coupling |
|---|---|---|
| `c_cal` | Caloric / metabolic surplus (carbs, preservation, irrigation) | Base `R2` arability + `c_motive` + `c_org`; frees non-farming labor |
| `c_therm` | Process temperature: **$T_{\text{furnace}} = 250 + 1650 \cdot c_{\text{therm}}^{1.4}$** (`250 → 1900 °C`) | Clay (~300 °C) → lime (~750 °C) → Cu/Sn/glass (~1100 °C) → Fe/steel (~1500 °C) → cement/Al (~1800 °C), gated by fuel (`timber`, `coal`) + ores |
| `c_motive` | Motive power per worker (muscle → draft → hydro/wind → fossil/grid) | Draft/steppe + `R1` hydro/wind + `coal` thermal power |
| `c_struct` | Structural span & binder mechanics (earth/wood → masonry → hydraulic concrete → steel/tension) | `c_therm` + `timber` + `stone` + **`ash`+`rock(3)` pozzolana** + `iron` |
| `c_org` | Transport & coordination scale (logistics, storage, governance) | Local surplus + neighbor `θ_trade` + population density |

### 1.2 Spatially Evolving Cultural Traits `Θ ∈ [0.05, 0.95]^4` (`LW-017`)
- `θ_innov`: rate of local capability discovery when energy/resources permit.
- `θ_trade`: capability diffusion rate, migration permeability, and network openness.
- `θ_steward`: reduces extraction waste/depletion (`1 - 0.75 * θ_steward`) and aids timber/soil recovery.
- `θ_expand`: drives outward migration pressure toward underpopulated habitable nodes.

### 1.3 Packed Timeline Keyframe (`MacroKeyframeCell`, Exact `20 B/node`, Updated `LW-025`)
```rust
#[repr(C)]
pub struct MacroKeyframeCell {
    pub pop_q: u16,      // log-scaled population density (person/km^2)
    pub ruin_q: u8,      // palimpsest ruin index [0..255]
    pub cap: [u8; 5],    // [c_cal, c_therm, c_motive, c_struct, c_org]
    pub traits: [u8; 4], // [innov, trade, steward, expand]
    pub stocks: [u8; 3], // [timber_frac, soil_health, ore_rem]
    pub flags: u8,       // ACTIVE_HUB | RUIN_SITE | SHOCKED | DEPLETED | ...
}
```
- **Memory budget (`Q-R3-02`):** `250` keyframes across `10,000` macro land nodes = **`50,000,000` bytes (`47.68 MiB` raw, incl. `polity_id: u16` & `style_seed: u16`)** — comfortably `< 120 MiB` active heap even *before* OPFS delta compression!

---

## 2. Coupled Millennia Evolution Equations (`Δt = 25 yr`, `400` Epochs = `10 kyr`)

All transcendentals use pure-Rust `libm` (`LW-003`). Per epoch at node $i$:

1. **Unified carrying capacity (carbohydrates + energy):**
   $$K_i = \text{soil}_i \cdot \bigl(K_{\text{forage},i} + K_{\text{pasture},i} + K_{\text{fishery},i} + K_{\text{agri},i}\,(1 + 1.8\,c_{\text{cal},i} + 1.2\,c_{\text{motive},i} + 0.8\,c_{\text{org},i})\bigr)$$
   modulated downward during active deterministic climate/volcanic shocks.
2. **Logistic growth + anisotropic migration (`θ_expand`, `θ_trade`):**
   $$p_i' = p_i + r_p\, p_i \left(1 - \frac{p_i}{\max(K_i, 0.2)}\right)\Delta t + \sum_{j \in N(i)} w_{ij}\, \bigl(\mu_{\text{mig}}(\theta_{\text{expand},j})\, \text{surplus}_j - \mu_{\text{mig}}(\theta_{\text{expand},i})\, \text{surplus}_i\bigr)$$
3. **Resource- & energy-gated capability evolution (`LW-015`):**
   - Each capability dimension $d \in \{0..4\}$ has a local **physical ceiling** $C^{\max}_{i,d}(\text{fuel}, \text{ore}, \text{hydro}, \text{wind}, \text{ash}, \text{limestone}, \text{timber})$.
   - Local growth: $\Delta C_{i,d} = \alpha_d\, \theta_{\text{innov},i}\, \text{surplus\_labor}_i\, (C^{\max}_{i,d} - C_{i,d})^+ - \delta_{\text{dark}} \cdot \text{collapse\_loss}_i$
   - **Trade-corridor diffusion:** Diffuses `C_j → C_i` weighted by edge conductance × `θ_trade` × iso-climate similarity $\exp(-|T_i - T_j| / 12 - |\text{lat}_i - \text{lat}_j| / 30)$, **capped softly** by `C_max` (a coal-free island can import ideas, yet still leans on hydro/wind/timber physically!).
4. **Spatial cultural trait evolution (`LW-017`):**
   - Local selection target $\Theta^*_i$ responds to: trade-hub degree & coastal access (boosts `θ_trade`, `θ_innov`), local depletion stress `1 - min(timber_frac, soil_health)` (selects strongly for `θ_steward`!), and frontier surplus (boosts `θ_expand`).
   - Update: $\Theta_i \leftarrow \text{clamp}\!\bigl(\Theta_i + \text{drift\_rate} \cdot (\Theta^*_i - \Theta_i) + D_\Theta \sum_j w_{ij} (\Theta_j - \Theta_i),\; 0.05,\; 0.95\bigr)$.
5. **Depletion, shocks & palimpsest ruins:**
   - Timber, soil health, and ore reserves deplete proportional to extraction × **`(1 - 0.75 * θ_steward)`**; timber and soil slowly regenerate when lightly loaded.
   - Deterministic `SplitMix64(blake3("wb-lw-r3", epoch, seed, node_id))` fires occasional localized volcanic/drought shocks scaled by `shock_amp`.
   - **Palimpsest ruin index:** `peak_pop_i = max(peak_pop_i, p_i)`, `peak_struct_i = max(peak_struct_i, c_struct_i)`, `ruin_i = clamp(1 - p_i / peak_pop_i, 0, 1) * peak_struct_i`.

---

## 3. `C2 → C3` Verification Gates

Implemented in [`../prototypes/phase0/src/r3_evolution.rs`](../prototypes/phase0/src/r3_evolution.rs):

1. **Gate R3-A · Emergent capability divergence (no baked Earth tech tree):** Identical config on (1) coal+iron+timber, (2) zero-coal hydro+wind+timber, and (3) timber-poor ash+limestone+copper worlds yields measurably distinct capability signatures.
2. **Gate R3-B · Spatial cultural trait evolution:** From uniform `Θ_0 = [0.5; 4]`, coastal/trade hubs evolve higher `θ_trade`/`θ_innov` than isolated interiors, stressed zones evolve higher `θ_steward` than abundant zones, and spatial std dev `> 0.04`.
3. **Gate R3-C · Collapse, depletion & palimpsest (`Q-R3-03`):** Low initial stewardship + finite ores + shock produces ≥ 1 collapsed formerly populous hub (`ruin > 0.35`) while global population survives (`> 20%` of peak).
4. **Gate R3-D · Live WorldBuilder V7 (`1154a9f`) `atlas` `10 kyr` & sensitivity (`Q-R3-01`):** Folded-depth `strata()` exposes real limestone (`3`) and sandstone (`2`); `400` epochs on `2,007` live `atlas` nodes finish `< 1,000 ms` in `--release`; sweeping `trade_openness` and `resource_mult` shifts final mean `T_furnace` and global population deterministically.
5. **Gate R3-E · Determinism & OPFS budget (`Q-R3-02`):** `size_of::<MacroKeyframeCell>() == 16`; `250 × 10,000` raw keyframes `<= 40 MB` (`<< 120 MiB`); identical BLAKE3 digest under repeated runs and permuted input node ordering.

---

## 4. Empirical Prototype & Live WorldBuilder V7 `atlas` Results (`C3`)

Verified in [`../prototypes/phase0/src/r3_evolution.rs`](../prototypes/phase0/src/r3_evolution.rs) (`cargo test --offline`: **23/23 passed**; `clippy -D warnings`: clean). Full report: [`../reports/phase2-r3-evolution-validation.md`](../reports/phase2-r3-evolution-validation.md).

- **Gate R3-A (`PASS`):** Coal+iron+timber reached **`T_furnace = 1131.8 °C`** (`struct = 0.640`); zero-coal hydro+wind reached **`T_furnace = 718.5 °C`**, **`motive = 0.736`**; timber-poor ash+limestone+Cu coast led on **`struct = 0.758`** — zero baked Earth tech tree (`LW-015`).
- **Gate R3-B (`PASS`):** From uniform `[0.50; 4]`, `trade` hub **`0.724`** vs. interior **`0.581`**, `innov` hub **`0.749`** vs. interior **`0.622`**, stressed `steward` **`0.453`** vs. abundant **`0.375`**, std `[0.0731, 0.0819, 0.0260, 0.0010]` (`LW-017`).
- **Gate R3-C (`PASS`):** Low-stewardship/shock fixture yielded **`1`** collapsed ruin hub (**`max_ruin = 0.392`**) with **`95.2%`** global population survival.
- **Gate R3-D (`PASS`, Phase 9b):** Live `atlas` (`2,007` nodes × `400` epochs = `10,000 yr`) ran in **`219.35 ms` native `--release` / `526.01 ms` single-threaded WASM** (`10k` globe: **`1,036.41 ms` native / `1,871.88 ms` WASM**, **bit-exact BLAKE3 match**!). Real `R2` carrying capacities + `O(N)` `CubeSpatialGrid` + `PolityParams` (`49` regional polities, `516` borders). Sliders shifted `T_furnace` (`457.8 → 385.9 °C` at `resource_mult = 0.25`), global pop (`77,675 → 94,131`, **`+21.2%`**), and coastal pop (`36,527 → 41,622`, **`+13.9%`**). BLAKE3: `b1338e78982abb562c7b8531bcf0ded9a620e27694b3d67ff86bf6bdd65d24ad`.
- **Gate R3-E (`PASS`, Phase 9b):** `MacroKeyframeCell = 20 B`, `250 × 10,000` raw = **`47.68 MiB`** (`<< 120 MiB` OPFS budget, `LW-025`), permutation-invariant BLAKE3 verified.
- **Gate R3-F (`PASS`, Phase 9b):** Zero-shock (`shock_amp = 0.0`) endogenous boom-bust ruins: `low_stew = 168` vs `high_stew = 80`, `scarce (0.25x) = 116` ruins; **`49` consolidated regional polities / `516` border edges**.
- **Gate R3-G (`PASS`, Phase 9b):** Connected 4-planet non-Earth stress suite (`Desert 0% Ocean` `3,165 ov / 0 mar`, `Super-Earth 2.5g` `3,176 ov / 143 mar`, `Archipelago 80% Ocean` `3,281 ov / 437 mar`, `Low-Metal Volcanic` `3,187 ov / 218 mar`) verified end-to-end (`R1 → R2 → R3 → R7`).
