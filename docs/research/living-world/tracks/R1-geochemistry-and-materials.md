# Track R1 · Quantitative Geochemistry, Metallogeny & Aggregate Sorting

- **Layer:** Layer 1 — Physical & Ecological Foundations (Pipeline **Hook A**, Stages 1–2 + lazy tile side-channels)
- **Status:** Toy-Validated (`C3`) — synthetic + Atlas-parameterized fixtures
- **Confidence:** `C3` (bulk stone, binders, aggregates, energy, Cox-process metallogeny, `10 B/cell` storage — see [`reports/phase0-r1-r4-validation.md`](../reports/phase0-r1-r4-validation.md))
- **Dependencies:** None (uses existing WorldBuilder V6.1 `Planet`, `Climate`, `STACKS`, `rock(0..5)`, `reaches`)
- **Feeds Into:** `R2` (soil chemistry/fertility), `R3` (resource basins & depletion), `R4` (material source nodes `Sources(m)`), `R5` (quarryability, abutment rock strength, hydro sites), `R7` (local stone albedo/material tokens)
- **Open Questions:** [`Q-R1-01`](../CONFIDENCE-AND-OPEN-QUESTIONS.md#2-open-questions-register), `Q-R1-02`, `Q-R1-03`, `Q-R1-04`
- **Relevant Decisions:** [`LW-001`](../DECISIONS.md#lw-001--four-point-pipeline-coupling-hooks-ad), [`LW-002`](../DECISIONS.md#lw-002--preserve-the-30-byte-sample-struct-use-side-channels--sparse-layers), [`LW-003`](../DECISIONS.md#lw-003--planet-fixed-canonical-civilization-solve-on-r_cube-gridstiles), [`LW-005`](../DECISIONS.md#lw-005--treat-energy-sources-as-first-class-simulation-drivers)

---

## 0. Purpose & Design Goal

WorldBuilder V6.1 already computes far more planetary geology than it exposes to downstream systems. Track `R1` defines the **deterministic mathematical mapping** from those existing fields to every raw construction material, metal, energy feedstock, and consumable required by millennia of civilization—without expanding the 30-byte `Sample` struct (`LW-002`).

### Ground-Truth WorldBuilder V6.1 Inputs

- **`formation` (`Planet`):** `metallicity`, `core_iron_fraction`, `volatiles`, `bombardment`, `al26`, `uthk`, plus `planet.age_gyr`, `planet.mass`, `atmo.surface_pressure_bar`.
- **Tectonics & Volcanism (`Planet` / `Climate`):** `thickness`, `stress`, `slab`, `fold`, `velocity`, `arc`, `shield`, `hotspots`, `ash`, `splits`, `sutures`, `basin_age_myr`, `province` (`0` craton/shield, `1` orogenic belt, `2` sedimentary basin, `3` volcanic arc/rift, `4` oceanic/flood basalt).
- **Stratigraphy (`crates/solvers/src/global.rs`):**
  - `STACKS[0]` craton/shield: `[0, 0, 5, 0, 5, 0, 0, 3]`
  - `STACKS[1]` orogenic belt: `[5, 4, 3, 2, 5, 3, 4, 0]`
  - `STACKS[2]` sedimentary basin: `[4, 3, 4, 2, 3, 2, 4, 3]`
  - `STACKS[3]` volcanic arc/rift: `[1, 1, 3, 1, 0, 1, 4, 1]`
  - `STACKS[4]` oceanic/flood basalt: `[1; 8]`
- **Lithology (`rock(id)`):**
  - `0` Granite / plutonic: `k=0.24`, `perm=0.12`, `angle=38°`, `fert=0.30`
  - `1` Basalt / volcanic: `k=0.38`, `perm=0.45`, `angle=39°`, `fert=0.88`
  - `2` Sandstone: `k=0.80`, `perm=0.90`, `angle=34°`, `fert=0.69`
  - `3` Limestone / carbonate (karst): `k=0.68`, `perm=0.72`, `angle=33°`, `fert=0.40`
  - `4` Shale / mudstone (clay parent, impermeable): `k=1.30`, `perm=0.05`, `angle=30°`, `fert=0.82`
  - `5` Metamorphic (slate/gneiss/schist/marble): `k=0.26`, `perm=0.18`, `angle=41°`, `fert=0.55`
- **Hydrology & Climate (`Planet` / `Climate` / `Sample`):** `B`, `S`, `H`, `WATER`, `FLOW`, `TABLE`, `M`, `F`, `q`, `lake`, `salt`, `basin`, `reaches`, `receiver`, `drainage_rank`, `temp`, `summer`, `winter`, `rain`, `wind`, `ice`, `snow`, `wetted_width(q) = 5.0 * sqrt(q)`.

---

## 1. Complete Material & Energy Taxonomy

| Category | Material / Resource | Physical Genesis (WorldBuilder Binding) | Added Field / Registry Needed | Bulk vs. High-Value |
|---|---|---|---|---|
| **Bulk Stone** | Granite (`0`), Basalt (`1`), Sandstone (`2`), Limestone (`3`), Slate/Gneiss/Marble (`5`) | `rock(id)` + `STACKS[province]` + `fold`/`stress` | Stone quality / fracture index $Q_{\text{stone}}$, overburden `S` | Bulk (1–20 km overland) |
| **Sorted Aggregates** | Cobbles, **gravel**, **sharp sand** (concrete-grade) vs. rounded aeolian sand | Fluvial bedload sorting along `FLOW` & slope; glacial moraines (`V6-05`); wave beaches | Grain-size fraction vector `(boulder, gravel, sand, silt_clay)` + angularity flag | Bulk (1–30 km) |
| **Binders & Concrete** | Quicklime mortar, Portland cement, **Roman hydraulic concrete** | `rock(3)` limestone + `rock(4)` shale + **`Planet.ash` (pozzolana)** + evaporite gypsum | `pozzolana_score` coupling `ash` & `rock(3)`; gypsum evaporite probability | Bulk–Regional |
| **Earth & Ceramics** | Brick/tile clay, adobe/rammed earth, kaolin | Weathered `rock(4)` shale, floodplain overbank silt, glacial varve clay, loess | Floodplain fine-silt mask + chemical weathering index $W$ | Bulk (1–15 km) |
| **Glass Feedstocks** | Silica sand + flux (natron / soda ash / potash) + lime | Quartz-rich `rock(2)` sandstone / sharp sand + `salt` basin natron (or `R2` wood ash) + `rock(3)` | Quartz purity proxy from `province`/`rock(2)` | Regional |
| **Metallurgy** | **Iron** (BIF, skarn, **bog iron**) | BIF in old cratons (`province 0`, `planet.age_gyr`); skarn near `arc`+`rock(3)`; bog iron in wet `H` | Discrete ore deposits + bog-iron wetland mask | Regional–Continental |
| **Metallurgy** | **Copper** | Porphyry Cu in `arc`; volcanogenic/rift Cu in `splits`/`shield` | Discrete deposit registry (often disjoint from Sn!) | Continental |
| **Metallurgy** | **Tin** | Evolved plutonic granite (`rock(0)` in `province 0/1`) + alluvial cassiterite placers | Discrete lode + downstream placer trail | Continental |
| **Metallurgy** | **Gold / Silver** | Orogenic quartz veins (`fold`+`stress` in `province 1`), epithermal `arc`, **placer Au** in point bars | Lode deposits + downstream placer routing | Global (very low $\alpha_m$) |
| **Metallurgy** | **Lead / Zinc** | Carbonate-hosted (MVT) in `rock(3)` sedimentary basins (`province 2`) | Discrete deposit registry | Regional–Continental |
| **Metallurgy** | **Bauxite (Al)** | Deep chemical weathering $W$ on flat, hot, wet terrain (low slope, high `temp` & `rain`) | Derived `bauxite_grade` mask (modern era unlock) | Continental–Global |
| **Energy** | **Hydropower** | `FLOW` × reach drop $\Delta z$ along `reaches` / `V6-14` centerlines | Edge power field $P_{\text{hydro}}(e)$ (W) | Fixed (siting driver) |
| **Energy** | **Wind power** | `Climate.wind` speed distribution | Mean wind power density $P_{\text{wind}}$ (W/m²) | Fixed (siting driver) |
| **Energy** | **Peat** | Cool, wet, low-slope organic `H` bogs | Peat availability mask from `H`, `M`, `temp` | Bulk–Regional |
| **Energy** | **Coal** | Buried biomass in `province 2` sedimentary basins (`fold` preservation, `rock(4)` caprock) | Fossil basin polygon/field (era-gated industrial fuel) | Regional–Continental |
| **Energy** | **Oil, Gas & Bitumen** | `province 2` organic source rock + `fold` anticline trap + `rock(4)` impermeable seal | Structural trap registry (bitumen also for waterproofing/roads) | Continental–Global |
| **Energy** | **Geothermal** | `arc`, `shield`, `hotspots`, scaled by `formation.uthk` & `planet.age_gyr` | Heat-flux field $q_{\text{geo}}$ | Fixed (siting driver) |
| **Consumables** | **Potable springs & wells** | Permeability contrast (`rock(2/3)` over `rock(4)`) intersecting `TABLE` | Spring-line detector mask | Fixed (village magnet) |
| **Consumables** | **Salt** | Endorheic `Planet.salt` basins, coastal evaporative pans (high `temp`/low `rain`), rock salt | Salt source registry + solar-pan suitability | Regional–Continental |
| **Consumables** | **Mineral fertilizers** | `Planet.ash` tephra, floodplain silt, marl (`rock(3)`+`rock(4)`), guano/upwelling | Supplements `R2` soil arability $K_{\text{agri}}$ | Bulk–Regional |

> **Why this matters for trade & architecture:** Keeping **copper (`arc`/rift)** and **tin (evolved `rock(0)` granite)** geologically separated reproduces real Bronze Age long-distance trade networks automatically. Coupling **`Planet.ash` + `rock(3)` limestone** unlocks Roman hydraulic concrete for harbors, aqueducts, and early gravity dams.

---

## 2. Initial Mathematical Formulations

Every equation below uses pure-Rust `libm` and explicit division/clamp guards (`LW-003`).

### 2.1 Stone Quality & Extraction Cost $C_{\text{stone}}(x)$ — `C3`

Combines rock competence (inverse of erodibility $k$), tectonic fracturing (moderate fracturing aids quarrying; extreme shattering ruins dimension stone), and unconsolidated overburden thickness `S`. **Separated into raw quarrying vs. high-grade ashlar after `C3` prototype caught an inversion bug:**

$$q_{\text{frac}}(x) = \exp\!\left(-\frac{(\sigma_{\text{norm}}(x) - \sigma_{\text{opt}})^2}{2 w_\sigma^2}\right), \qquad Q_{\text{stone}}(x) = \text{clamp}\!\left(\frac{0.24}{\max(k(x), 0.12)} \cdot \bigl(0.45 + 0.55\, q_{\text{frac}}(x)\bigr),\, 0,\, 1\right)$$

$$C_{\text{stone}}(x, t) = c_0(t) \cdot \left(1 + \beta_S \cdot \max(S(x) - S_0, 0)\right) \cdot \left(1 + \beta_k \cdot \frac{k_{\text{ref}}}{\max(k(x), 0.12)}\right) \cdot \bigl(1 - 0.20\, q_{\text{frac}}(x)\bigr)$$

$$C_{\text{ashlar}}(x, t) = \frac{C_{\text{stone}}(x, t)}{\max(Q_{\text{stone}}(x),\, 0.35)}$$

- **Notes:** Hard granite (`k=0.24`) now properly costs more to quarry as raw stone (`2.217`) than softer sandstone (`1.225` at `era_c0=1.0`, `S=0.2 m`), while `Q_stone` applies exclusively to dimension-stone/ashlar waste (`C_ashlar`). Steep cliffs with low `S` minimize overburden removal.
- **Units:** $Q_{\text{stone}} \in [0, 1]$ dimensionless; $C_{\text{stone}}, C_{\text{ashlar}}$ in normalized extraction work-units/m³.

### 2.2 Fluvial Grain-Size Sorting ($D_{50}$) & Placer Concentration — `C2`

Uses Shields critical shear stress to distinguish boulders, **gravel**, **sharp sand** (concrete/mortar grade), and silt/clay along the drainage graph.

1. **Hydraulic depth estimate** (binding `Q-R1-02`, using `wetted_width(q) = 5.0 * sqrt(q)`):
   $$w = \max(5.0 \sqrt{q},\, 0.5), \qquad h = \left(\frac{q\, n_M}{w \sqrt{\max(S_{\text{slope}}, 10^{-5})}}\right)^{3/5}$$
   where $n_M \in [0.03, 0.06]$ is a Manning roughness proxy (lower on smooth sand/silt, higher on bedrock/boulder channels) and $S_{\text{slope}} = \max(|\nabla z|, 10^{-5})$.
2. **Median bedgrain size $D_{50}$ at threshold Shields stress $\tau_c^* \approx 0.045$:**
   $$D_{50}(x) = \frac{\rho_w\, g_{\text{planet}}\, h\, S_{\text{slope}}}{(\rho_s - \rho_w)\, g_{\text{planet}}\, \tau_c^*} = \frac{\rho_w\, h\, S_{\text{slope}}}{(\rho_s - \rho_w)\, \tau_c^*}$$
   (Note: $g_{\text{planet}}$ cancels in $\tau^*$ for sediment of fixed density ratio $\rho_s/\rho_w \approx 2.65$, leaving $D_{50} \approx h\, S_{\text{slope}} / 0.07425$ — an elegant sanity check! Gravity still affects $h$ indirectly via velocity in Manning's formula, $v \propto g^{1/2}$.)
3. **Partition sediment `S` into 4 fractions** via smooth log-normal CDF centered at $\ln D_{50}(x)$ with standard deviation $\sigma_{\ln D} \approx 0.8$:
   - **Boulder / Cobble:** $D > 64\text{ mm}$
   - **Gravel:** $2\text{ mm} < D \le 64\text{ mm}$
   - **Sand (sharp, fluvial):** $0.0625\text{ mm} < D \le 2\text{ mm}$ (flag `angularity = high` for fluvial/glacial; `low` for wind-reworked arid aeolian sand where `rain < 150 mm/yr` and `M < 0.1` — unsuitable for structural concrete!)
   - **Silt / Clay:** $D \le 0.0625\text{ mm}$ (enhanced on floodplain overbanks where `WATER` is shallow and $S_{\text{slope}} < 0.003$).
4. **Heavy-mineral placer concentration (Au, Sn):**
   For any discrete lode deposit $s$ of mineral $m \in \{\text{Au}, \text{Sn}\}$, trace downstream along WorldBuilder's `receiver` chain (`reaches`) with exponential decay & hydraulic trapping weight proportional to sharp drop in shear stress (inner point bars, confluences, gorge exits):
   $$A_{\text{placer}}(j) \leftarrow A_{\text{placer}}(j) + A_{\text{placer}}(i)\, e^{-\ell_{ij}/L_m}\, \bigl(1 + \gamma_p \max(0, \Delta \tau_{ij}^*)\bigr)$$

### 2.3 Chemical Weathering Index $W$ (Clay, Kaolin, Bauxite) — `C2`

Arrhenius-like kinetic proxy modulated by moisture availability and geomorphic residence time (steep slopes erode faster than rock chemically weathers):

$$W(x) = \text{clamp}\!\left(\exp\!\left(\frac{T_K - 288.15}{18.0}\right) \cdot \frac{\max(P_{\text{mm}}, 0)}{P_{\text{mm}} + 800.0} \cdot \frac{1}{1 + (S_{\text{slope}} / 0.12)^2},\; 0,\; 1\right)$$

- High $W$ + `rock(4)` shale → **brick/tile clay**; high $W$ + `rock(0)` granite → **kaolin** (porcelain/ceramics); extreme $W$ (`> 0.72`) + flat slope + `rock(1)`/`rock(4)` → **bauxite (aluminum)** ore.
- **Note:** Guard `temp` below freezing (`T_C <= 0` → multiply by `0.02` freeze-inhibitor; glacial varve clay is handled separately via `ice` retreat proxy).

### 2.4 Metallogenic Point Process (Cox Process) $\lambda_m(\mathbf{x})$ — `C1`

Discrete mineral deposits cannot be smoothly blurred across continents without destroying mining towns and trade corridors. Generate discrete deposits deterministically on `k=8` / `L2` cells using a **log-Gaussian / tectonic-conditioned inhomogeneous Poisson (Cox) process**:

- **Global metallicity multiplier:**
  $$M_{\text{global}} = \text{clamp}\!\left(\text{origins.metallicity} \cdot \left(0.5 + 0.5 \frac{\text{core\_iron\_fraction}}{0.32}\right),\, 0.1,\, 4.0\right)$$
- **Per-mineral tectonic intensity** (expected deposits per `10^6 km²`, to be calibrated in `C3` sweep — `Q-R1-01`):
  - **Iron (BIF):** $\lambda_{\text{Fe-BIF}} \propto M_{\text{global}} \cdot \mathbb{1}[\text{prov}=0] \cdot f_{\text{age}}(\text{planet.age\_gyr})$ (peaks for ancient Archean/Proterozoic cratons; **also** secondary **bog iron** field in acidic cool wetlands where `H > 0.3, M > 0.6`).
  - **Copper (porphyry/rift):** $\lambda_{\text{Cu}} \propto M_{\text{global}} \cdot (\text{arc}(x) + 0.4\,\text{rift}(x))$.
  - **Tin (granitic):** $\lambda_{\text{Sn}} \propto M_{\text{global}} \cdot \mathbb{1}[\text{rock}=0 \land \text{prov}\in\{0,1\}] \cdot (1 - \text{clamp}(2\,\text{arc}(x)))$ (deliberate anti-correlation with active arc Cu!).
  - **Gold/Silver (orogenic/epithermal):** $\lambda_{\text{Au}} \propto M_{\text{global}} \cdot (\text{arc}(x) + \text{fold}(x)\,\text{stress\_mag}(x))$.
  - **Lead/Zinc (carbonate MVT):** $\lambda_{\text{PbZn}} \propto M_{\text{global}} \cdot \mathbb{1}[\text{rock}=3 \land \text{prov}=2]$.
- **Deterministic sampling (`LW-003`):** For each canonical `L2` tile `tid` and mineral `m`, derive `rng = SplitMix64(blake3("wb-lw-r1", stage, m, tid))`, sample count $N \sim \text{Poisson}(\lambda_m \cdot \text{Area})$ using Knuth's algorithm (pure `libm::exp`), and sample tonnage/grade from a bounded log-normal distribution. Store sorted in a `BTreeMap<DepositId, Deposit>`.

### 2.5 Hydraulic Power, Wind Power & Spring Lines — `C2`

1. **Hydropower potential** on each directed drainage edge $e = (u \to v)$ in `reaches` / `V6-14` centerlines:
   $$P_{\text{hydro}}(e) = \eta\, \rho_w\, g_{\text{planet}}\, q_e\, \max(z_u - z_v,\, 0) \qquad [\text{W}]$$
   Use $\eta \approx 0.65$ (pre-industrial waterwheel ~`0.45`, modern turbine ~`0.85`). Flags millable knickpoints (watermills) and large gorge sites (passed to `R5` for dam siting).
2. **Wind power density** (proxy assuming Rayleigh wind speed distribution from mean `v = |Climate.wind|`, where $\mathbb{E}[v^3] = \frac{6}{\pi} (\mathbb{E}[v])^3$):
   $$P_{\text{wind}}(x) = \frac{1}{2}\, \rho_{\text{air}}(p_{\text{bar}}, T_K)\, \frac{6}{\pi}\, v^3 = \frac{3}{\pi}\, \rho_{\text{air}}\, v^3 \approx 0.955\, \rho_{\text{air}}\, v^3 \qquad [\text{W/m}^2]$$
3. **Potable spring lines:**
   Detect cells where a permeable rock (`rock(2)` sandstone or `rock(3)` limestone, `perm >= 0.70`) sits stratigraphically above impermeable `rock(4)` shale (`perm = 0.05`) in `STACKS[province]` **and** groundwater `TABLE` approaches surface (`TABLE < 2.5 m`) or intersects local hillside slope.

### 2.6 Fossil Fuels & Evaporites — `C1`

- **Coal probability:** `province == 2` (sedimentary basin) × `rock(4)` present in stack × historical climate warmth/humidity proxy (or paleolatitude/age proxy — **note:** WorldBuilder V6.1 does not store full Phanerozoic paleobiomass, so flag this honestly as a reduced proxy!).
- **Oil / Gas / Bitumen traps:** `province == 2` × `fold` anticline curvature (`> 0`) × impermeable `rock(4)` seal caprock overhead × burial depth proxy.
- **Salt / Evaporites:** Direct use of `Planet.salt == true` endorheic basins, **plus** coastal solar-pan suitability where `dist_to_coast < 5 km`, `temp > 18 °C`, `rain < 600 mm/yr`, and slope `< 2°`.

---

## 3. Storage Architecture & Invariant Budget (`LW-002`)

Keep WorldBuilder's 30-byte `Sample` struct **untouched**. Add two lazy side-channel structures:

1. **`DepositRegistry` (Global / `k=8`–`L2`, sparse `BTreeMap`):**
   - Stores discrete deposits: `Deposit { id: u64, kind: MineralKind, tile: TileId, pos: [f32; 3], reserve: f32, grade: f32, overburden_m: f32, depth_m: f32 }`.
   - Typical budget: `~2,000–20,000` deposits globally → `< 1 MB` RAM.
2. **`ResourceTile` (Per-tile lazy side-channel, `L4`–`L14`, target `≤ 12 B/cell`):**
   - `stone_quality: u8` (0..255)
   - `grain_frac: [u8; 4]` (boulder, gravel, sharp/rounded sand, silt-clay; sum = 255)
   - `weathering: u8` (clay / kaolin / bauxite driver)
   - `pozzolana: u8` (`ash` + `rock(3)` hydraulic binder score)
   - `hydro_wind: [u8; 2]` (log-quantized $P_{\text{hydro}}$, $P_{\text{wind}}$)
   - `flags: u8` (bitmask: `AEOLIAN_ROUNDED`, `SPRING_LINE`, `BOG_IRON`, `SALT_PAN`, `PLACER_SN`, `PLACER_AU`, `PEAT`, `COAL_POTENTIAL`)
   - **Total: `10 B/cell`** (plus 2 B alignment or padding for future energy flags). Computed lazily on demand and evictable via `O(1)` LRU (`V6-16`).

---

## 4. Immediate Actions & `C2 → C3` Verification Gates

Build a standalone deterministic prototype script/crate reading exported or fixture WorldBuilder V6.1 `Planet` + `TileData` dumps (do not edit WorldBuilder production crates yet). Pass all 5 gates to advance `R1` to **`C3`**:

1. **Gate R1-A · Bronze Age Cu/Sn separation:** Across 20 random seeds (`metallicity ∈ [0.5, 2.0]`), median nearest-neighbor distance between a `Cu` deposit and an `Sn` deposit is significantly greater than intra-type spacing (validates non-trivial Bronze trade).
2. **Gate R1-B · Roman pozzolana coupling:** Cells downwind of active `arc` vents (`Planet.ash > 0.1`) over `rock(3)` limestone yield `pozzolana > 0.6`; limestone without ash or basalt without limestone yields `< 0.2`.
3. **Gate R1-C · Fluvial vs. aeolian aggregate sorting:** On the Atlas river fixture, $D_{50}$ monotonically decreases downstream (boulder/gravel in steep gorge → sharp sand in mid-reach → silt/clay in delta). Dry low-rain desert cells flag `AEOLIAN_ROUNDED` rather than sharp structural sand.
4. **Gate R1-D · Spring line & hydro sanity:** Synthetic `rock(2)`-over-`rock(4)` escarpment triggers `SPRING_LINE`; Atlas steep high-`Q` reach produces peak $P_{\text{hydro}}$; `0% ocean` fixture handles endorheic salt cleanly (`Q-R1-04`).
5. **Gate R1-E · Determinism & memory:** Running the prototype twice (and with permuted tile order) produces identical BLAKE3 hashes; verify `ResourceTile` byte count keeps simulated `3 × 10 km @ 1 m` heap under `< 1.2 GB` (`Q-R1-03`).

---

## 5. Empirical Prototype Results (`C3`)

Verified in standalone pure-Rust crate [`../prototypes/phase0/src/r1_materials.rs`](../prototypes/phase0/src/r1_materials.rs) (`cargo test --offline`: 5/5 R1 gates passed; `cargo clippy --offline --all-targets -- -D warnings`: clean). Full report: [`../reports/phase0-r1-r4-validation.md`](../reports/phase0-r1-r4-validation.md).

- **Gate R1-A (`PASS`, recalibrated Phase 6):** 20-seed sweep across `metallicity ∈ [0.5, 2.0]` yielded median `Cu↔Sn` NN = **`586.9 km`** vs. intra-`Cu` **`111.8 km`** and intra-`Sn` **`152.1 km`**. Extreme sweep (`0.1..3.0`, `age 0.5..8.0 Gyr`) produced **`10..498`** deposits per `12.8M km²` continent. Live `atlas` (`2,007` folded-strata nodes): **`382` deposits (`Fe=119, Cu=31, Sn=51, Au=111, PbZn=70`), `18` pozzolana, `Cu–Sn NN = 676.7 km`**. Note: live V7 uses exact `values[B] + climate.fold` in `strata()` (`LW-024`).
- **Gate R1-B (`PASS`):** `pozzolana_score` = **`0.769`** (`rock(3)`+ash), **`0.000`** (`rock(3)` no ash), **`0.000`** (`rock(1)` basalt+ash).
- **Gate R1-C (`PASS`):** Atlas-parameterized `D50` (mm) `[gorge..delta]` = **`[321.6, 134.3, 39.65, 7.544, 1.8637]`** (lowland delta at `s=2.5e-5`; see `Q-R1-02` caveat for `C4`). Placer peaked at reach `2` (**`2.115`**). Arid desert cell flags `FLAG_AEOLIAN_ROUNDED`.
- **Gate R1-D (`PASS`):** Gorge hydro = **`56.02 MW`**, Rayleigh wind (`10 m/s`) = **`1169.80 W/m²`**, `STACKS[2]` spring-line triggers accurately, `0% ocean` all-land yields `2` endorheic salt basins and `0` coastal pans.
- **Gate R1-E (`PASS`):** `ResourceTileCell` = **`10 B`**, `40 × 256 × 256` LRU ring = **`25.00 MiB`** (`26.21 MB` decimal), invariant BLAKE3 digest `32449bf6597285f6457f5dcc43f4733a0cb316163de3d75c5274e4bb9d6d5628` across forward/reversed/interleaved tile orders.
- **Calibrated Bug Fix:** Caught and corrected the raw-quarrying vs. ashlar-quality inversion in `§2.1` (granite `2.217` vs. sandstone `1.225`).

### 5.1 Live WorldBuilder V6.1 `atlas` Findings (`1154a9f`, [`phase1-r2-and-atlas-validation.md`](../reports/phase1-r2-and-atlas-validation.md))

- **Coastal delta `k=8` chord cliff (`Q-R1-02`, `LW-012`):** Real `atlas` `k=8` coastal delta reaches drop straight from land (`z_start med = 586.3 m`) to ocean floor (`z_end med = -599.1 m`), yielding raw chord slopes `p10/p50/p90 = [0.0218, 0.0436, 0.0792]` and unphysical raw Shields **`D50 = [180.36, 303.80, 505.76] mm` (boulders)**. Applying `LW-012` equilibrium graded-profile cap (`z_end <= 0` → `S_eq(q) = min(S_raw, 1.8e-4 * (q/100)^-0.45)`) restores realistic coastal sand **`[1.023, 1.041, 1.055] mm`** (headwaters `41.03 mm` > deltas).
- **Stratigraphy depth & province-bias bug (`C4` action item):** Sampling `strata(0.0, province)` returned `{0: 1937, 4: 65, 1: 5}` (zero limestone `3`, zero sandstone `2`) because `STACKS[0..4][0] = [0, 5, 4, 1, 1]`, starving `Cu = 9`, `PbZn = 0`, `pozzolana = 0` while flooding `Sn = 2426` (`province 0 = 96.5%`, `arc > 0.01 = 2.4%`). At `C4`, **always query `strata(z_fold_depth, province)`** and recalibrate Cox-process base intensities to real WorldBuilder province/arc frequencies.
