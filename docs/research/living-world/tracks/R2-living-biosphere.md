# Track R2 · Living Biosphere, Timber Economy & Carrying Capacity

- **Layer:** Layer 1 — Physical & Ecological Foundations (Pipeline **Hook B**, Stage 5B + macro priors)
- **Status:** Toy-Validated + Live Atlas/Tilted (`C3`)
- **Confidence:** `C3` (all 5 `R2-A..R2-E` gates passed; validated on real `codex/worldbuilder-v6.1` `1154a9f` `atlas` + `75°` `tilted-river.json` — see [`reports/phase1-r2-and-atlas-validation.md`](../reports/phase1-r2-and-atlas-validation.md))
- **Dependencies:** [`R1`](R1-geochemistry-and-materials.md) (`C3`: soil weathering `W`, `ash`/pozzolana fertility, `peat`, mineral fertilizers)
- **Feeds Into:** `R3` (era carrying capacities $K$ & deforestation feedback), `R4` (replaces biome-impedance stub $\phi_{\text{surface}}$ & supplies timber source nodes), `R6` (rural field & sawmill anchors), `R7` (softwood vs. hardwood vs. reed/thatch architectural tokens)
- **Open Questions:** [`Q-R2-01`](../CONFIDENCE-AND-OPEN-QUESTIONS.md#2-open-questions-register), `Q-R2-02`
- **Relevant Decisions:** [`LW-001`](../DECISIONS.md#lw-001--four-point-pipeline-coupling-hooks-ad), [`LW-002`](../DECISIONS.md#lw-002--preserve-the-30-byte-sample-struct-use-side-channels--sparse-layers), [`LW-003`](../DECISIONS.md#lw-003--planet-fixed-canonical-civilization-solve-on-r_cube-gridstiles), [`LW-005`](../DECISIONS.md#lw-005--treat-energy-sources-as-first-class-simulation-drivers)

---

## 0. Purpose & Design Goal

WorldBuilder V6.1 outputs scalar vegetation cover (`BIO ∈ [0, 1]`), 4 packed biome weights (`weights: [u8; 4]`), soil moisture (`M`), fertility (`F`), sunlight (`SUN`), humus (`H`), and seasonal temperature bounds (`temp`, `seasonal_range`). Track `R2` upgrades those signals into:

1. **5 Plant Functional Types (PFTs)** driving both ecology and vernacular construction (`R7`: softwood logs, hardwood timber frames, reeds/thatch, grass/steppe, arid scrub).
2. **Standing timber & charcoal fuel volume** $V(x, t)$ ($\text{m}^3/\text{ha}$) coupled to logistic regrowth, human harvesting halos, and Stage 5 wildfire risk (`LW-005`).
3. **Era-dependent carrying capacities** ($K_{\text{forage}}, K_{\text{pasture}}, K_{\text{agri}}, K_{\text{fishery}}$) and draft-animal domestication corridors feeding `R3` demography.

---

## 1. Ground-Truth WorldBuilder V6.1 Bindings

- **From `Sample` (30 B, untouched per `LW-002`):** `BIO`, `weights[0..4]`, `F`, `M`, `SUN`, `H`, `WATER`, `TABLE`.
- **From `Climate`:** `temp` (°C annual mean), `seasonal_range` (°C peak-to-peak), `rain` (mm/yr), `ice`, `wind`, `lat`.
- **From `R1` side-channel (`C3`):** `ash` / volcanic fertility bonus, `weathering` $W$, `grain_frac[3]` (floodplain fine silt/clay), `FLAG_PEAT`, `FLAG_SPRING_LINE`.
- **Compact Side-Channel Target (`BiosphereTileCell`, `8 B/cell`, lazy LRU):**
  - `pft: [u8; 5]` (sum = `255`: `[needleleaf, broadleaf, grass_steppe, wetland_reed, arid_scrub]`)
  - `timber_m3_ha: u16` (scaled `0..1000 m³/ha` → `0.015 m³/ha` resolution)
  - `arability: u8` (`0..255` baseline agricultural potential)

---

## 2. Initial Mathematical Formulations (`C2`)

All transcendentals use pure-Rust `libm` (`LW-003`).

### 2.1 Shared 5-PFT Transfer Function (`Q-R2-01` Reconciliation)

To prevent divergence between macro `k=8`–`L4` envelopes (needed globally by `R3`) and local `L14` `Stage 5` tiles, **both scales evaluate the exact same pointwise affinity function `pft_weights(...)`**, using aggregated mean inputs at macro scale and local `Sample` values at `L14`:

Let $T = \text{temp}$, $R_s = \text{seasonal\_range}$, $P = \text{rain}$, $M = \text{moisture}$, $W_d = \text{WATER}$, $F_{\text{eff}} = \text{clamp}(F + 0.35\,\text{ash} + 0.25\,\text{silt}, 0, 1)$, and $s = |\nabla z|$.

$$\begin{aligned}
a_{\text{needle}} &= \text{gauss}(T,\, 3.0,\, 8.5) \cdot \text{sat}(M,\, 0.25) \cdot \text{damp}(W_d,\, 0.25) \cdot \text{clamp}(1.2 - 0.5\, F_{\text{eff}},\, 0.4,\, 1.0) \\
a_{\text{broad}} &= \text{gauss}(T,\, 18.0,\, 9.5) \cdot \text{sat}(M,\, 0.35) \cdot \text{damp}(W_d,\, 0.20) \cdot (0.4 + 0.6\, F_{\text{eff}}) \cdot \text{frost\_pen}(T - 0.5 R_s) \\
a_{\text{grass}} &= \text{gauss}(T,\, 14.0,\, 13.0) \cdot \text{sat}(M,\, 0.14) \cdot \bigl(1 - 0.7\,\text{sat}(M,\, 0.55)\bigr) \cdot \text{damp}(W_d,\, 0.20) \\
a_{\text{reed}} &= \text{clamp}\!\bigl(W_d / 0.35,\, 0,\, 1\bigr) \cdot \text{sat}(M,\, 0.65) \cdot \text{damp}(s,\, 0.04) \cdot \text{clamp}((T + 2.0) / 14.0,\, 0,\, 1) \\
a_{\text{scrub}} &= \text{clamp}\!\bigl((0.35 - M) / 0.30,\, 0.02,\, 1\bigr) \cdot \text{clamp}((T + 8.0) / 25.0,\, 0.1,\, 1)
\end{aligned}$$

where `gauss(x, μ, σ) = exp(-((x-μ)/σ)²)`, `sat(x, x0) = x / (x + x0)`, `damp(x, x0) = 1 / (1 + (x/x0)²)`, and `frost_pen(T_min) = 0.15 + 0.85 * sigmoid((T_min + 12.0) / 4.0)`. Normalize to sum to `1.0` (quantized to `[u8; 5]` summing to `255`).

- **Note:** Zero-vegetation sterile runs (`examples/bare-river.json`, `detail.colonization = 0`) zero all woody/grass biomass cleanly via multiplying outputs by `BIO`.
- **Reconciliation bound (`Q-R2-01`):** Macro prior error is tracked as the L1 norm between `pft(mean(tile))` and `mean(pft(tile))` on `L14` tiles.

### 2.2 Standing Timber Volume & Harvest/Regrowth ODE

Maximum climax stock $V_{\max}(x)$ ($\text{m}^3/\text{ha}$) weights woody PFT fractions by `BIO` and site productivity:

$$V_{\max}(x) = \text{BIO}(x) \cdot \bigl(380\, p_{\text{needle}} + 460\, p_{\text{broad}}\bigr) \cdot \bigl(0.35 + 0.65\, F_{\text{eff}}\bigr) \cdot \text{clamp}(0.4 + 0.6\, \text{SUN},\, 0.2,\, 1.0)$$

Per epoch step $\Delta t$ (years), standing stock evolves with logistic growth minus anthropogenic harvest (construction timber + charcoal smelting halos from `R3`/`R1`) and WorldBuilder Stage 5 wildfire loss $r_{\text{fire}}$:

$$\frac{dV}{dt} = r_g(T, M, \text{GS})\, V \left(1 - \frac{V}{\max(V_{\max}, 1)}\right) - H_{\text{anthro}}(x, t) - r_{\text{fire}}\, V$$

Analytic integration of the growth term within each epoch mirrors WorldBuilder's `DECISIONS.md #17` humus decay discipline.

### 2.3 Growing Season & Extreme Obliquity Modulation (`Q-R2-02`)

Using annual mean `temp` ($T$) and seasonal swing `seasonal_range` ($R_s$) approximated as a sinusoid $T(\theta) = T + 0.5\, R_s \cos(\theta)$:

- Sample 12 evenly spaced orbital phases $\theta_k = \frac{2\pi k}{12}$ ($k=0..11$).
- Count **frost-free & heat-viable growing fraction** $\text{GS} \in [0, 1]$ where $T(\theta_k) \in [4^\circ\text{C},\, 38^\circ\text{C}]$.
- On high-obliquity worlds (`75° tilt`, `examples/tilted-river.json`), huge $R_s$ (`> 60 °C`) naturally collapses $\text{GS}$ into short intense growing windows — preventing runaway agricultural or broadleaf forest scores despite a mild annual mean temperature!

### 2.4 Era-Dependent Carrying Capacities (`person / km²`)

| Livelihood | Core Formula (WorldBuilder-Bound) | Key Drivers & Notes |
|---|---|---|
| **Foraging** ($K_{\text{forage}}$) | $0.8 \cdot \text{GS} \cdot (0.3 + 0.7\,\text{BIO}) \cdot (1 + 1.5\,\text{spring\_or\_river})$ | Riparian/coastal boost; low density baseline |
| **Pastoral** ($K_{\text{pasture}}$) | $8.0 \cdot \text{GS} \cdot (p_{\text{grass}} + 0.35\,p_{\text{scrub}}) \cdot (0.4 + 0.6\,M) \cdot \text{damp}(s, 0.25)$ | Thrives on steppe/grasslands too dry for crops |
| **Agriculture** ($K_{\text{agri}}$) | $K_0(\text{era}) \cdot \text{GS}^{1.2} \cdot F_{\text{eff}} \cdot \text{sat}(M, 0.28) \cdot \text{damp}(s, 0.14) \cdot (1 + 0.5\,\text{flood\_silt})$ | $K_0$: Neolithic `35`, Bronze/Iron `95`, Industrial `260`, Modern `600` |
| **Fisheries** ($K_{\text{fishery}}$) | $45.0 \cdot \bigl(w_{\text{coast}} \cdot u_{\text{upwell}} + w_{\text{river}} \cdot \text{sat}(q, 40)\bigr) \cdot (1 - \text{ice})$ | Anchors early coastal/estuary & large-river towns |

- **Draft-animal / haulage bonus:** East–west iso-climate steppe corridors (`p_grass > 0.4`, low `|Δlat|`, low `slope`) flag lower overland haulage multipliers consumed by `R4`.

---

## 3. Immediate Actions & `C2 → C3` Verification Gates

Add a standalone `src/r2_biosphere.rs` module inside [`../prototypes/phase0/`](../prototypes/phase0/) (pure-Rust `libm`, `BTreeMap`, BLAKE3 digest). Pass all 5 gates to advance `R2` to **`C3`**:

1. **Gate R2-A · PFT zoning sanity:** Boreal (`T=2°C`), temperate fertile (`T=16°C, F=0.8`), steppe (`T=14°C, M=0.2`), wetland (`WATER=0.3`), and arid desert (`M=0.05`) cells peak on `needleleaf`, `broadleaf`, `grass_steppe`, `wetland_reed`, and `arid_scrub` respectively; normalized bytes sum to `255`.
2. **Gate R2-B · Sterile (`bare-river`) invariant:** Setting `BIO = 0` (`detail.colonization = 0`) zeroes `timber_m3_ha` and caps `K_agri` at `0`.
3. **Gate R2-C · Extreme obliquity (`75° tilt`, `Q-R2-02`):** Holding annual mean `T = 14°C` constant, raising `seasonal_range` from `16°C` (Earth-like) to `75°C` (`tilted-river.json`) cuts `GS` and `K_agri` significantly and shifts dominance from broadleaf to hardy grass/needleleaf.
4. **Gate R2-D · Charcoal deforestation halo & regrowth:** Simulating an active iron smelter consuming timber inside a `20 km` radius creates a measurable concentric timber-depletion halo; shutting down the smelter restores `V` toward `V_max` monotonically via logistic regrowth.
5. **Gate R2-E · Macro-vs-local reconciliation (`Q-R2-01`) & determinism:** Measure L1 error between macro `pft(mean)` and aggregated `mean(pft)` over a heterogeneous `16 × 16` cell patch (document error bound explicitly); assert `size_of::<BiosphereTileCell>() <= 8` and permutation-invariant BLAKE3 digest.

---

## 4. Empirical Prototype & Live Atlas Results (`C3`)

Verified in [`../prototypes/phase0/src/r2_biosphere.rs`](../prototypes/phase0/src/r2_biosphere.rs) and [`../prototypes/phase0/src/atlas_live.rs`](../prototypes/phase0/src/atlas_live.rs) (`cargo test --offline`: 18/18 passed; `clippy -D warnings`: clean). Full report: [`../reports/phase1-r2-and-atlas-validation.md`](../reports/phase1-r2-and-atlas-validation.md).

- **Synthetic gates (`R2-A..R2-E`):** All 5 passed — 5-biome PFT peaks exact (`sum = 255`), sterile `BIO = 0` zeroes timber & `K_agri`, constant-`T=14°C` `75°` tilt cuts `GS` `1.000 → 0.333` / `K_agri` `47.40 → 12.68` / `broadleaf` `0.402 → 0.117`, smelter halo `[33.3, 217.9, 303.4] m³/ha` regrows to `95.7 m³/ha`, macro/local L1 = **`0.3382`**, `BiosphereTileCell` = **`8 B`** (`40×256×256` LRU = **`20.00 MiB`**, BLAKE3 `350b0cafd19472e0e9efab074a85e1bc2d9091472c0c1f97508104907ce0417a`).
- **Live WorldBuilder V6.1 `atlas` Stage 5 (`16.05 °C`, `sr=11.55 °C`, `5067.1 mm/yr`):** Mean PFT `[0.049, 0.425, 0.407, 0.086, 0.033]`, timber mean **`116.2`** / max **`215.1 m³/ha`**, `GS = 1.000`, real macro/local L1 = **`0.4405`**. Riparian note: submerged channel cells (`WATER > 0.05`) yield `K_agri = 0.26` vs. upland `35.31` — `R6` floodplain farms must target adjacent moist banks, not wet beds.
- **Live `tilted-river.json` (`75°` axial tilt):** Coupled climate shifted to `T = 4.37 °C`, `sr = 28.08 °C` (`3532.8 mm/yr`); `GS` dropped **`1.000 → 0.583`**, `broadleaf` collapsed **`0.425 → 0.036`** (`11.8×`), `K_agri mean = 1.23`.
