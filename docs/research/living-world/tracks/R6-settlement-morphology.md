# Track R6 · Multi-Scale Settlement & Rural Land-Use Morphology

- **Layer:** Layer 2 — Millennia Simulation (**Hook C**, Stage 6.3; executes inside each strictly top-down center of detail per [`LW-016`](../DECISIONS.md#lw-016--strictly-top-down-multi-center-detail-abstraction))
- **Status:** Toy-Validated + Live WorldBuilder V7 `atlas` (`C3`)
- **Confidence:** `C3` (all 5 `R6-A..R6-E` gates passed; end-to-end `R6 → R7` + live `atlas` — see [`reports/phase4-r6-r5a-validation.md`](../reports/phase4-r6-r5a-validation.md))
- **Dependencies:** [`R1`](R1-geochemistry-and-materials.md) (`C3`: `rock(3)`, `FLOW`), [`R2`](R2-living-biosphere.md) (`C3`: `BIO`, `M`, moist-bank finding), [`R3`](R3-millennia-evolution.md) (`C3`: population, `C_i`, `ruin_index`), [`R4`](R4-transport-and-material-economics.md) (`C3`: trunk road azimuths), [`R7`](R7-architecture-and-engineering-grammars.md) (`C3`: `compile_building()`, `L_max`)
- **Feeds Into:** `R5a` (urban street grading / river bridges), `R8` (instancing, field decals, streaming)
- **Open Questions:** [`Q-R6-01`](../CONFIDENCE-AND-OPEN-QUESTIONS.md#2-open-questions-register), `Q-R6-02`
- **Relevant Decisions:** [`LW-003`](../DECISIONS.md#lw-003--planet-fixed-canonical-civilization-solve-on-r_cube-gridstiles), [`LW-015`](../DECISIONS.md#lw-015--generalized-physical-capability-space-replacing-baked-earth-eras), [`LW-016`](../DECISIONS.md#lw-016--strictly-top-down-multi-center-detail-abstraction), [`LW-019`](../DECISIONS.md#lw-019--compact-20-byte-buildinggrammarir-and-physical-7-system-selector)

---

## 0. Purpose & Design Goals

Track `R6` expands a macro settlement node from `R3` into a believable **historic core, ring-boulevard expansion, industrial/rail strip, outer orthogonal grid, and moist-bank rural hinterland** — completely seamless across cubed-sphere tile boundaries (`Q-R6-01`) and free of hardcoded Earth eras (`LW-015`).

---

## 1. Canonical City Core Frame (`LW-016`, `Q-R6-01`)

To eliminate cross-tile street/block tearing when a metropolis spans 4+ `L10`/`L12` cubed-sphere tiles:

- Every city owns a **planet-fixed local tangent frame** anchored at `(center_x, center_y)` in `R_cube` space.
- All street tensors, ring roads, parcels, and deterministic parcel IDs (`id = blake3_u64(city_id, local_i, local_j)`) are computed **exclusively inside this canonical city frame**.
- Any cubed-sphere tile simply calls `clip_city_to_tile(parcels, tile_bounds)`, guaranteeing **bit-exact zero duplicate, zero missing, zero torn parcels** across arbitrary tile splits.

---

## 2. Blended 2D Symmetric Street Tensor Field (`Q-R6-02`)

At any city-frame point $(x, y)$ with radius $r = \sqrt{x^2 + y^2}$, slope gradient $\nabla z = (g_x, g_y)$, incoming trunk road azimuth $\theta_{\text{road}}$, and organizational capability $c_{\text{org}} \in [0, 1]$ (`R3`):

1. **Historic Core Radial/Ring Tensor:**
   - Angle $\theta_{\text{core}} = \text{atan2}(y, x) + \pi/2$ (tangential rings + radial spokes).
   - Weight $w_{\text{core}} = \exp(-(r / r_{\text{core}})^2)$.
2. **Topographic Contour Tensor:**
   - Angle $\theta_{\text{topo}} = \text{atan2}(g_y, g_x) + \pi/2$ (streets hug elevation contours!).
   - Weight $w_{\text{topo}} = 2.2 \cdot \text{clamp}(|\nabla z| / 0.10,\; 0,\; 1)$.
3. **Trunk-Aligned Orthogonal Grid Tensor:**
   - Angle $\theta_{\text{grid}} = \theta_{\text{road}}$.
   - Weight $w_{\text{grid}} = 1.6 \cdot \text{clamp}(c_{\text{org}} - 0.30,\; 0,\; 1) \cdot (1 - w_{\text{core}})$.

Blend as **period-$\pi/2$ (4-fold cross-field) vectors** so orthogonal grids never cancel at $90^\circ$:
$$X = \sum_k w_k \cos(4\theta_k), \qquad Y = \sum_k w_k \sin(4\theta_k), \qquad \theta_{\text{street}} = \frac{1}{4}\text{atan2}(Y, X)$$

---

## 3. Parcelization, Zoning & `R7` Coupling

- **Ring-to-grid zoning:**
  - `CivicCore`: $r < 0.45\, r_{\text{core}}$ (highest `density_pressure = 0.70..0.98`)
  - `DenseResidential`: $0.45\, r_{\text{core}} \le r < 1.15\, r_{\text{core}}$ (`density_pressure = 0.42..0.72`)
  - `WorkshopIndustrial`: near rail/highway strip ($|y_{\text{road}}| < 85\text{ m}$ and $r \ge 0.5\, r_{\text{core}}$) or riverfront ($d_{\text{river}} < 70\text{ m}$); sets `workshop = true` so `R7` produces `Sawtooth` roofs under high `c_motive`
  - `SuburbanLow`: outer ring (`density_pressure = 0.08..0.28`)
- **Hard water exclusion:** Reject any parcel landing where `WATER > 0.05` (no buildings standing inside river channels!).
- **Compact `ParcelRecord` (`24 B/parcel` exact, align 8):**
  - `id: u64` (8 B) · `x_dm: i32` (4 B) · `y_dm: i32` (4 B) · `width_dm: u16` (2 B) · `depth_dm: u16` (2 B) · `heading_deg: u8` (1 B) · `zone: u8` (1 B) · `density_q: u8` (1 B) · `flags: u8` (1 B) → **24 B exact, zero padding!**
  - Combined with `20 B` `R7` `BuildingGrammarIR`: `44 B/building` → **`50,000`-parcel city = `2.10 MiB`**.

---

## 4. Rural Land-Use & Moist-Bank Farming (`R2` Live `atlas` Rule)

From Phase 1's live `atlas` finding (`K_agri = 0.26` inside submerged riverbeds vs. `35.31` upland):

- `WATER > 0.05` → `WaterChannel` (**never farmed**)
- `WATER <= 0.05 && M > 0.35 && slope < 0.18` → `ArableField` (contour terraces flagged on `slope ∈ [0.10, 0.18)`)
- High-`FLOW` bank cell (dry neighbor of peak `FLOW > 0.2`) → `Watermill` anchor
- `BIO > 0.55` forest margin → `Sawmill` / `Forestry`
- `rock_id == 3` outcrop → `LimeKiln` candidate
- Otherwise steep/arid → `PastureOrWild`

---

## 5. `C2 → C3` Verification Gates

Implemented in [`../prototypes/phase0/src/r6_morphology.rs`](../prototypes/phase0/src/r6_morphology.rs):

1. **Gate R6-A · Tensor field layering (`Q-R6-02`):** Historic core aligns tangentially, steep hillside (`slope = 0.16`) aligns along contour (`|dot(dir, grad_z)| < 0.25`), flat outer high-`c_org` district aligns with trunk road azimuth.
2. **Gate R6-B · End-to-end `R6 → R7` compilation:** Full generated city compiles directly via `r7_grammars::compile_building()`; mean `CivicCore` floors > mean `SuburbanLow` floors; ≥ 1 `WorkshopIndustrial` triggers `FLAG_WORKSHOP`/`Sawtooth`; `0` submerged parcels.
3. **Gate R6-C · Live V7 `atlas` rural moist-bank & anchors:** On `atlas_river_local.bin` (`64 × 64`), `0` `ArableField` cells where `WATER > 0.05`, positive moist-bank farmland, ≥ 1 `Watermill` snapped to peak `FLOW`.
4. **Gate R6-D · Cross-tile metropolis seam invariance (`Q-R6-01`):** Splitting a `2 km × 2 km` city at `x = 0` yields zero duplicates, zero missing parcels, and bit-exact BLAKE3 parity with the full unclipped city.
5. **Gate R6-E · Determinism & compact budget:** `size_of::<ParcelRecord>() == 24`; `50,000`-parcel city + `R7` IR `<= 2.2 MiB`; identical BLAKE3 digest across repeated runs.

---

## 6. Empirical Prototype Results (`C3` — Phase 7 Deepened)

Verified in [`../prototypes/phase0/src/r6_morphology.rs`](../prototypes/phase0/src/r6_morphology.rs) (`cargo test --offline`: **48/48 passed**, `R6`: **7/7**; `clippy -D warnings`: clean). Full report: [`../reports/phase7-r5a-r6-deep-validation.md`](../reports/phase7-r5a-r6-deep-validation.md). Interactive viewer: [`../reports/r6-morphology-viewer.html`](../reports/r6-morphology-viewer.html).

- **Gate R6-A/B/F (`PASS`):** Synthetic valley real RK2 + half-edge + OBB subdivision: **`1,245` verts, `1,255` edges, `15` closed blocks, `593` parcels, heading std `28.1°`, `0` overlaps**, compiled straight through `R7::compile_building()` (`CivicCore` **`19.2`** vs. `SuburbanLow` **`5.0`** floors; **`82`** workshops → **`82`** `Sawtooth` roofs); hill cross-field contour error = **`0.0000`**.
- **Gate R6-C (`PASS`):** Live V7 `atlas_river_local.bin`: `water = 459`, **`arable = 3,257`**, **`watermills = 1`**, **`submerged_violations = 0`**.
- **Gate R6-G (`PASS`):** Live undulating `atlas_river_local.bin` city: **`452` verts, `465` edges, `16` closed blocks, `210` lots** (`0` overlaps, `0` submerged), **`2`** distinct `R7` foundation types from real slopes, exact cross-tile seam parity (`seam = true`); `c_org = 0.20` (`24.15°` align err, `19` blocks / `263` lots) vs. `c_org = 0.90` (**`15.44°`**, `-8.71°` error).
- **Gate R6-D/E (`PASS`):** Cross-tile split `W/E = 295 / 298`, **`exact = true`**; `ParcelRecord = 24 B` (`50k + R7 IR` = **`2.098 MiB`**); BLAKE3 `11bd44c3a9d6f1c18f965c281033d51f87d4680a69f3a3c4bd5a541f0db69980`.
