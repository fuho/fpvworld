# Track R7 · Material-, Climate- & Capability-Driven Architecture and Engineering Grammars

- **Layer:** Layer 3 — Realization (**Hook D**, Stage 7; executes inside each top-down center of detail per [`LW-016`](../DECISIONS.md#lw-016--strictly-top-down-multi-center-detail-abstraction))
- **Status:** Toy-Validated + Live WorldBuilder V7 `atlas` (`C3`)
- **Confidence:** `C3` (all 5 `R7-A..R7-E` gates passed; `20 B/building` IR — see [`reports/phase3-r7-grammars-validation.md`](../reports/phase3-r7-grammars-validation.md))
- **Dependencies:** [`R1`](R1-geochemistry-and-materials.md) (`C3`: `rock(0..5)` PBR tokens, `pozzolana`), [`R2`](R2-living-biosphere.md) (`C3`: timber/reeds, `BIO`), [`R3`](R3-millennia-evolution.md) (`C3`: continuous `C_i`, `ruin_index`, `Θ_i`), [`R4`](R4-transport-and-material-economics.md) (`C3`: local `P_m(x, t)` tensor)
- **Feeds Into:** `R6` (building footprint/height constraints per parcel), `R8` (mesh instantiation, LOD pyramid, colliders & flyable ruin openings)
- **Open Questions:** [`Q-R7-01`](../CONFIDENCE-AND-OPEN-QUESTIONS.md#2-open-questions-register), `Q-R7-02`
- **Relevant Decisions:** [`LW-003`](../DECISIONS.md#lw-003--planet-fixed-canonical-civilization-solve-on-r_cube-gridstiles), [`LW-004`](../DECISIONS.md#lw-004--spatial-material-price-tensor-p_mx-t-as-unifying-bridge), [`LW-015`](../DECISIONS.md#lw-015--generalized-physical-capability-space-replacing-baked-earth-eras), [`LW-016`](../DECISIONS.md#lw-016--strictly-top-down-multi-center-detail-abstraction)

---

## 0. Purpose & Zero-Hardcoded-Eras Design

Track `R7` turns the continuous physical outputs of `R1`–`R4` into **compact, deterministic building, bridge, and ruin specifications** — with **zero hardcoded Earth eras** (`LW-015`). Every silhouette, roof pitch, wall thickness, window ratio, foundation, bridge span, and collapse opening follows directly from:

- **Process temperature & capability (`R3`):** $T_{\text{furnace}} = 250 + 1650 \cdot c_{\text{therm}}^{1.4}$ °C, `c_struct`, `c_motive`, `ruin_index`.
- **Local landed material prices (`R4`):** `P_m(x, t)` for earth/clay, timber, raw stone, lime/brick, pozzolana/concrete, iron/steel, and glass.
- **Physics & climate (`V7` + `R1`):** `temp_c`, `rain_mm`, `snow_load_kpa`, `wind_m_s`, `table_m`, `slope`, surface gravity `g`, and underlying `rock(0..5)` PBR token (`V6-20`, `Q-R7-02`).

---

## 1. Seven Physical Structural Systems (Cost + Physics Selector)

All structurally unlocked systems are scored by **effective cost per usable floor-m²**; the lowest-cost feasible system wins automatically:

| ID | System | Physical Unlock Gate | Base $F_{\max}$ (1g) | Base $L_{\max}$ (1g) | Primary Price Term | Environmental Modifiers |
|---|---|---|---:|---:|---|---|
| `0` | `EarthThatch` | $T \ge 250\ ^\circ\text{C}$ | 2 | 4.0 m | `P_earth` | Heavy rain penalty above `900 mm/yr`; weak seismic/flood durability |
| `1` | `TimberFrame` | $T \ge 250\ ^\circ\text{C}$ | 4 | 7.5 m | `P_timber` | Fire/rot risk in wet tropics; cheap in boreal/temperate forests |
| `2` | `DryStone` | $T \ge 250\ ^\circ\text{C}$ | 2 | 4.5 m | `P_stone` | High durability; inherits `rock(0..5)` PBR token directly (`Q-R7-02`) |
| `3` | `MortaredMasonry` | $T \ge 850\ ^\circ\text{C},\; c_{\text{struct}} \ge 0.30$ | 6 | 11.0 m | `0.65 P_stone + 0.35 P_lime_brick` | Inherits `rock(0..5)`; high durability |
| `4` | `FiredBrick` | $T \ge 850\ ^\circ\text{C},\; c_{\text{struct}} \ge 0.28$ | 6 | 9.0 m | `P_lime_brick` | Floodplain clay winner; warm thermal mass |
| `5` | `HydraulicConcrete` | `(pozzolana > 0.45 && T ≥ 850 °C) \|\| T ≥ 1450 °C`, `c_struct ≥ 0.45` | 10 (unreinf.) / 24 (reinf.) | 18.0 m | `P_concrete` | Volcanic-ash + limestone coasts unlock early; dominates marine/wet sites |
| `6` | `SteelGlassFrame` | $T \ge 1450\ ^\circ\text{C},\; c_{\text{struct}} \ge 0.72,\; c_{\text{motive}} \ge 0.65$ | 48 | 32.0 m | `0.65 P_steel + 0.35 P_glass` | Wins under high urban `density_pressure` once rail/shipping cuts `P_steel` |

### Gravity Scaling (`0.4–2.5 g`)
$$F_{\max}(g) = \max\!\left(1,\; \left\lfloor F_{\max,\oplus} \cdot \left(\frac{g_\oplus}{g}\right)^{0.7} \right\rfloor\right), \qquad L_{\max}(g) = L_{\max,\oplus} \cdot \left(\frac{g_\oplus}{g}\right)^{0.5}$$

### Effective Cost per Usable Floor-m²
$$C_{\text{eff}}(s) = \frac{C_{\text{mat}}(s) \cdot \phi_{\text{rain}}(s) \cdot \phi_{\text{height}}(s)}{1 + \gamma_d \cdot \text{density\_pressure} \cdot \ln(1 + F_s)}$$
where `F_s = clamp(ceil(1 + density_pressure * 18), 1, F_max(g))` balances urban land scarcity against structural ceiling.

---

## 2. Climate Adaptation, Foundations, Bridges & Ruins

1. **Roof pitch & kind:**
   - Pitch: $\theta_{\text{roof}} = \text{clamp}\!\bigl(4^\circ + 18^\circ \cdot \text{clamp}(\text{rain}/1600, 0, 1) + 28^\circ \cdot \text{clamp}(\text{snow\_kpa}/2.5, 0, 1),\; 3^\circ,\; 58^\circ\bigr)$ (capped softly on flat-vaulted concrete/arid earth domes when snow is zero and rain `< 250 mm/yr`).
   - Kind: `DomeVault` (hydraulic concrete + low snow or arid masonry), `Sawtooth` (industrial high-motive workshops), `Flat` (low rain `< 220 mm`, zero snow), `Gable` / `Hip` (rainy/snowy pitched roofs).
2. **Window-to-Wall Ratio (`WWR`):** Gated by glass capability ($T \ge 1100\ ^\circ\text{C}$) and `P_glass` (`0.08..0.16` pre-glass shutters → `0.18..0.38` mullion glass → `0.45..0.72` steel-glass curtain wall), tempered downward under extreme heat/cold swing.
3. **Foundations:**
   - `slope > 0.14` → `SteppedRetaining`
   - `table_m < 1.2 m` (or soft wet floodplain) → `Pilings`
   - otherwise → `ShallowSpread`
4. **Civil Bridge Typology (from `span = wetted_width(q) = 5√q`, `C`, `P_m`):**
   - `SteppingStonesOrLog`: `span <= 8 m` (or zero-motive fallback)
   - `TimberBeamOrTrestle`: `span <= 24 m`, cheap timber
   - `MasonryArch`: `span <= 65 m`, `T >= 850 °C` & `c_struct >= 0.30` (multi-arch piers as needed)
   - `Truss`: `span <= 180 m`, `T >= 1450 °C` & `c_struct >= 0.65`
   - `SuspensionOrCableStayed`: `span > 180 m`, `T >= 1450 °C` & `c_struct >= 0.78`
   - Every bridge exports exact `pier_count` and flyable `clearance_m` (for FPV flight under bridges, `LW-006`).
5. **Material-Weighted Ruin Decay:**
   $$\text{eff\_ruin} = \text{clamp}\!\bigl(\text{ruin\_index} \cdot (1.25 - 0.55 \cdot \text{durability}(s)),\; 0,\; 1\bigr)$$
   - `< 0.15` `Intact` · `0.15..0.40` `Weathered` · `0.40..0.70` `RoofCollapsed` (**sets `FLAG_FLYABLE_OPENING`** for FPV bando flying!) · `> 0.70` `OvergrownFoundation`.

---

## 3. Compact Grammar IR (`BuildingGrammarIR`, Exact `20 B`, `Q-R7-01`) & PBR Coupling (`Q-R7-02`)

```rust
#[repr(C)]
pub struct BuildingGrammarIR {
    pub seed: u32,           // 4 B — deterministic detail/facade seed
    pub span_dm: u16,        // 2 B — structural bay span (decimetres)
    pub width_dm: u16,       // 2 B — footprint width (dm)
    pub depth_dm: u16,       // 2 B — footprint depth (dm)
    pub system: u8,          // 1 B — 0..6 StructuralSystem
    pub floors: u8,          // 1 B — 1..48
    pub roof_kind: u8,       // 1 B — RoofKind
    pub roof_pitch_deg: u8,  // 1 B — 0..60
    pub foundation: u8,      // 1 B — FoundationKind
    pub wall_rock_token: u8, // 1 B — 0..5 = V6-20 rock(id), 6=Adobe, 7=Brick, 8=Timber, 9=Concrete, 10=SteelGlass
    pub wwr_pct: u8,         // 1 B — window-to-wall ratio %
    pub ruin_stage: u8,      // 1 B — RuinStage
    pub bio_overgrowth: u8,  // 1 B — moss/vine reclamation [0..255]
    pub flags: u8,           // 1 B — FLYABLE_OPENING | CHIMNEY | BALCONY | WORKSHOP | ...
} // Total: 4 + 6 + 10 = 20 B exact (zero padding, align 4)
```
- **Megacity footprint (`Q-R7-01`):** `50,000` buildings = **`1,000,000 B` (`0.95 MiB`)**!
- **PBR rock coupling (`Q-R7-02`):** `DryStone` and `MortaredMasonry` pass `site.rock_id` (`0..5`) verbatim into `wall_rock_token`, matching WorldBuilder's single Rust→GLSL `STACKS`/`rock()` palette (`V6-20`) so buildings visually belong to their cliffs and quarries.

---

## 4. `C2 → C3` Verification Gates

Implemented in [`../prototypes/phase0/src/r7_grammars.rs`](../prototypes/phase0/src/r7_grammars.rs):

1. **Gate R7-A · Vernacular & capability divergence + gravity scaling:** Distinct winners across boreal timber, floodplain brick+pilings, arid earth/flat, ash+limestone hydraulic concrete dome, and steel-glass high-rise; `F_max` decreases strictly monotonically across `0.4g`, `1.0g`, `2.0g`.
2. **Gate R7-B · Climate & foundation adaptation:** Snowy peak vs. arid desert roof-pitch separation; `slope = 0.22` → `SteppedRetaining`; `table_m = 0.5` → `Pilings`; dry flat rock → `ShallowSpread`.
3. **Gate R7-C · Bridge typology ladder:** `q = [1, 12, 55, 350, 1200] m³/s` spans all 5 bridge classes with positive flyable `clearance_m`.
4. **Gate R7-D · Ruin decay & durability:** `ruin_index = 0.60` triggers `RoofCollapsed` + `FLAG_FLYABLE_OPENING`; hydraulic concrete / masonry outlast earth / timber at equal `ruin_index = 0.65`.
5. **Gate R7-E · `20 B` IR, PBR coupling, live V7 `atlas`/`75°` & determinism:** Exact `20 B` (`0.95 MiB` for `50k` buildings); `wall_rock_token == site.rock_id`; permutation-invariant BLAKE3; live `atlas` vs. cold `tilted-river.json` roof adaptation verified.

---

## 5. Empirical Prototype Results (`C3` — Phase 8 Deepened)

Verified in [`../prototypes/phase0/src/r7_grammars.rs`](../prototypes/phase0/src/r7_grammars.rs) (`cargo test --offline`: **52/52 passed**, `R7`: **7/7**; `clippy -D warnings`: clean). Full report: [`../reports/phase8-r7-r8-deep-validation.md`](../reports/phase8-r7-r8-deep-validation.md).

- **Gate R7-A..E (`PASS`):** Boreal → `TimberFrame` (`42°`), floodplain → `FiredBrick` (`Pilings`), arid → `EarthThatch` (`5°`), ash+limestone coast → `HydraulicConcrete` (`DomeVault`), modern → `SteelGlassFrame` (**`22` floors**, **`58%` WWR**). Gravity floors (`0.4 / 1.0 / 2.0 g`): **`[91, 48, 29]`**. `BuildingGrammarIR = 20 B` (`50k` = **`0.954 MiB`**); live V7 pitch **`atlas` `22°`** vs. **`75° tilted` `44°`**; BLAKE3 `9310d9a400eb94f25a4aaf342d8c515182125015384ea7e1778e62cdca4a61c4`.
- **Gate R7-F (`PASS`):** Real structural mechanics (`eval_structural_mechanics`): `22`-floor steel frame **`SF_comp = 48.26`**, **`SF_buck = 512.64`**, **`defl = 0.00159` (`<= L/300`)**, **`L_max = 40.0 m`**; `MortaredMasonry` `f_max_phys` decreases strictly with gravity (`0.4g > 1.0g > 2.0g`); heavy snow shrinks timber clear span; arch thrust ratio verified.
- **Gate R7-G (`PASS`):** Explicit split/CGA `GrammarAST` (`expand_building_grammar`): exact floor count, doors/windows, `actual_wwr` within `±0.14` of `ir.wwr_pct`, all 5 `RoofKind` AST branches, `RoofCollapsed` omits roof and emits `4` perimeter `RuinWallSegment`s, bit-exact `ast_blake3`.
