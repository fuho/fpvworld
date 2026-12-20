# Track R5a · Lightweight Navigability Earthworks

- **Layer:** Layer 2 — Millennia Simulation (**Hook C / D**, Stage 6.2 → 7; runs inside top-down centers of detail per [`LW-016`](../DECISIONS.md#lw-016--strictly-top-down-multi-center-detail-abstraction))
- **Status:** Toy-Validated + Live WorldBuilder V7 `atlas` (`C3`)
- **Confidence:** `C3` (all 5 `R5a-A..R5a-E` gates passed; `< 1e-9` mass balance — see [`reports/phase4-r6-r5a-validation.md`](../reports/phase4-r6-r5a-validation.md))
- **Scope Boundary ([`LW-014`](../DECISIONS.md#lw-014--evolution-first-priority--narrow-worldbuilder-v7-adapter-contract)):** Covers **only lightweight navigability earthworks** (road cut-and-fill grading, river bridges, simple stepped quarries, footpath wear). Heavy hydro-engineering (**dams, reservoirs, canals, tunnels**) stays **deferred in `R5b`**, with clean reserved hooks (`WaterOverrideHook`, `CutoutPortalHook`) defined here so nothing needs rewriting later.
- **Dependencies:** [`R1`](R1-geochemistry-and-materials.md) (`C3`: `rock.angle`), [`R4`](R4-transport-and-material-economics.md) (`C3`: routed paths & `g_max`), [`R7`](R7-architecture-and-engineering-grammars.md) (`C3`: `compile_bridge()`)
- **Open Questions:** [`Q-R5-02`](../CONFIDENCE-AND-OPEN-QUESTIONS.md#2-open-questions-register), `Q-R8-03`
- **Relevant Decisions:** [`LW-002`](../DECISIONS.md#lw-002--preserve-the-30-byte-sample-struct-use-side-channels--sparse-layers), [`LW-006`](../DECISIONS.md#lw-006--hybrid-25d-heightfield--explicit-terrain-cutout--vector-collider-contract), [`LW-014`](../DECISIONS.md#lw-014--evolution-first-priority--narrow-worldbuilder-v7-adapter-contract)

---

## 1. Grade-Constrained Road Profile Solver

Given a polyline path with original ground elevations $z_0[k]$ and segment lengths $\Delta s_k$, compute graded elevations $z[k]$ obeying $|z[k+1] - z[k]| \le g_{\max} \cdot \Delta s_k$ via deterministic **projected forward–backward Gauss–Seidel relaxation**:

- Keep endpoints anchored softly to terrain (`z[0] = z_0[0]`, `z[n-1] = z_0[n-1]`).
- Smooth toward terrain (`z[k] ← 0.55 z[k] + 0.45 z_0[k]`), then enforce the Lipschitz grade clamp forward (`k = 0..n-1`) and backward (`k = n-1..0`) until `max_grade <= g_max + 1e-6`.
- Typical ceilings: `paved = 0.10`, `cart = 0.06`, `rail = 0.03` (or `0.02` mainline).

---

## 2. Exact Mass Conservation (`AnthroMassLedger`, `Q-R5-02`)

Every earthwork operation updates sediment `S` and bedrock `B` while recording exact displaced volumes (`m³`):

- **Cut (`z_new < z_old`, `dz = z_old - z_new`):** Removes unconsolidated `S` first (`cut_s = min(S, dz)`), then bedrock `B` (`cut_b = dz - cut_s`).
- **Fill (`z_new > z_old`, `dz = z_new - z_old`):** Deposits engineered embankment sediment `S += dz` (`fill_s = dz`).
- **Ledger invariant:**
  $$\text{net\_anthro\_flux\_m3} = \text{fill\_sediment\_m3} - \text{cut\_sediment\_m3} - \text{cut\_bedrock\_m3} - \text{quarry\_export\_m3}$$
  $$\left| \bigl(M_{\text{after}} - M_{\text{before}}\bigr) - \text{net\_anthro\_flux\_m3} \right| < 10^{-9}$$
  guaranteeing compatibility with WorldBuilder Stage 5's `column_budget() <= 2e-7`!

---

## 3. Bridges, Stepped Quarries & Footpath Wear

1. **River Bridges (`R7` + `Q-R8-03`):** On wetted channel cells (`WATER > 0.05`), earthwork stamping **forbids filling the channel** (`channel_fill == 0`). Span uses `r7_grammars::compile_bridge(q, cap, rock_id)` with exact abutment continuity (`|deck - bank| < 0.05 m`) and flyable under-clearance (`>= bridge.clearance_m`).
2. **Stepped Quarry (`rock.angle`):** Excavates circular/oval stepped benches (`4 m` vertical steps) tracked cleanly in `quarry_export_m3`.
3. **Footpath Wear:** Compresses humus slightly and suppresses on-path `BIO *= 0.15` leaving off-path vegetation untouched.

---

## 4. Reserved `R5b` Hooks (`LW-006`, `LW-014`)

Two compact, zero-overhead placeholder records reserved for deferred dams/reservoirs/tunnels:
- **`WaterOverrideHook` (`16 B`):** `{ region_id: u32, water_level_m: f32, silt_trap_frac: f32, flags: u32 }`
- **`CutoutPortalHook` (`16 B`):** `{ portal_id: u32, entry_x_dm: i32, entry_y_dm: i32, radius_dm: u16, flags: u16 }`

---

## 5. `C2 → C3` Verification Gates

Implemented in [`../prototypes/phase0/src/r5a_earthworks.rs`](../prototypes/phase0/src/r5a_earthworks.rs):

1. **Gate R5a-A · Grade clamping & mass conservation (`Q-R5-02`):** Clamp `22%` terrain down to `<= 10.0%` (`paved`) and `<= 3.0%` (`rail`); mass-balance error `< 1e-9`.
2. **Gate R5a-B · Bridge continuity & clearance (`Q-R8-03`):** Span `q = 55 m³/s` river with `MasonryArch`, `0.0` channel fill, abutment jump `< 0.05 m`, clearance `>= 7.5 m`.
3. **Gate R5a-C · Stepped quarry & footpath wear:** Benched `rock(3)` quarry mass error `< 1e-9`; footpath cuts `BIO >= 80%` on-path with off-path unchanged.
4. **Gate R5a-D · Live V7 `atlas` corridor grading:** Grade real `R4` `cart` and `rail` paths over `atlas_regional_ridge.bin` (`64 × 64 @ 500 m`) obeying `g_max` (`cart <= 0.06`, `rail <= 0.02`).
5. **Gate R5a-E · Determinism & reserved `R5b` hooks:** Bit-exact BLAKE3 digest; byte round-trip verified for `WaterOverrideHook` and `CutoutPortalHook`.

---

## 6. Empirical Prototype Results (`C3` — Phase 7 Deepened)

Verified in [`../prototypes/phase0/src/r5a_earthworks.rs`](../prototypes/phase0/src/r5a_earthworks.rs) (`cargo test --offline`: **48/48 passed**, `R5a`: **8/8**; `clippy -D warnings`: clean). Full report: [`../reports/phase7-r5a-r6-deep-validation.md`](../reports/phase7-r5a-r6-deep-validation.md). Interactive viewer: [`../reports/r5a-earthworks-viewer.html`](../reports/r5a-earthworks-viewer.html).

- **Gate R5a-A (`PASS`):** `22%` terrain clamped to `paved = 0.1000`, `rail = 0.0300`; mass error = **`1.02e-10`**.
- **Gate R5a-B (`PASS`):** Non-tautological `9`-cell wet transect (`3` wet cells), `MasonryArch`, clearance = **`7.5 m`**, `abut_jump = 0.0000 m`, measured channel fill = **`0.0 m³`**.
- **Gate R5a-C (`PASS`):** Stepped quarry exported **`11,500 m³`**, mass error = **`0.00e0`**; footpath `BIO` suppressed `85%`.
- **Gate R5a-D/E (`PASS`):** Live V7 `atlas_regional_ridge.bin`: `cartG = 0.0377`, `railG = 0.0162`, forced-steep direct transect **`0.0813 → 0.0300`** (`cut = 444,484 m³`, `fill = 367,123 m³`, `err = 2.75e-8`); BLAKE3 `e59cf23430a1af0677b23c13469dca578ecb42b8151da578d7feb9c3484eb5a3`.
- **Gate R5a-F (`PASS`):** 2D `rock(id).angle` batters on `40 × 40 @ 4 m`: Shale (`30°`) **`64,773 m³` (`480` cells)** vs Metamorphic (`41°`) **`55,097 m³` (`400` cells)**, mass err = **`4.37e-11`**.
- **Gate R5a-G (`PASS`):** `28%` escarpment switchbacks (`56 m / 200 m`, `g_max = 8%`): **`5` legs**, **`808.4 m`**, **`maxG = 0.0693`**, **`minR = 12.0 m`**; all 5 `CrossingRegime` transitions verified.
- **Gate R5a-H (`PASS`):** Live `atlas_river_local.bin` 2D cross-valley stamp (`y = 36`): **`0.5071 → 0.0800`**, **`cut = 92,355 m³` (`78` cells)**, **`fill = 16,146 m³` (`17` cells)**, **`wet_fill = 0.0 m³`**, mass err = **`2.91e-11`**.
