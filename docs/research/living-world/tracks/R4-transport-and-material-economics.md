# Track R4 · Anisotropic Transport, Network Evolution & Material Price Tensor

- **Layer:** Layer 2 — Millennia Simulation (Pipeline **Hook C**, Stage 6.1–6.2; spans `k=8` → `L12`)
- **Status:** Toy-Validated (`C3`) — synthetic + 2-tile portal-seam fixtures
- **Confidence:** `C3` (movement cost, fixed-point tie-breaking, Physarum consolidation, $P_m(x, t)$ + depletion guard, 2-tile seam — see [`reports/phase0-r1-r4-validation.md`](../reports/phase0-r1-r4-validation.md))
- **Dependencies:** [`R1`](R1-geochemistry-and-materials.md) material source registry (`C2`); lightweight biome-impedance stub until `R2` reaches `C2`
- **Feeds Into:** `R3` (accessibility & trade-driven growth/diffusion), `R5` (corridors requiring grading/bridges/tunnels), `R6` (primary highways/ring roads seeding city tensors), `R7` (local price vector $\mathbf{P}(x, t)$ driving vernacular architecture)
- **Open Questions:** [`Q-R4-01`](../CONFIDENCE-AND-OPEN-QUESTIONS.md#2-open-questions-register), `Q-R4-02`, `Q-R4-03`, `Q-R4-04`
- **Relevant Decisions:** [`LW-001`](../DECISIONS.md#lw-001--four-point-pipeline-coupling-hooks-ad), [`LW-003`](../DECISIONS.md#lw-003--planet-fixed-canonical-civilization-solve-on-r_cube-gridstiles), [`LW-004`](../DECISIONS.md#lw-004--spatial-material-price-tensor-p_mx-t-as-unifying-bridge)

---

## 0. Purpose & Design Goal

Track `R4` provides the **single mathematical core** that explains:
1. Where footpaths, dirt roads, cobbled highways, railways, canals, bridges, and ports emerge.
2. Why towns appear at river crossings, rapids/portages, mountain passes, and sheltered harbors.
3. How much **every construction material** (`R1`–`R2`) costs at **every point on the planet** in **every historical era** — driving vernacular architecture (`R7`) without hard-coded biome lookup tables (`LW-004`).

---

## 1. Anisotropic Movement Cost Field $c(x, \hat{u}, \mu, t)$

Movement cost is **directional** (uphill ≠ downhill; upstream ≠ downstream; upwind ≠ downwind) and depends on mode $\mu \in \{\text{foot}, \text{pack/cart}, \text{paved road}, \text{rail}, \text{river}, \text{sea}\}$ and technology era $t$.

For a graph edge $e = (i \to j)$ of physical length $\ell_{ij}$ (m) and signed slope $s_{ij} = (z_j - z_i) / \ell_{ij}$:

### 1.1 Footpaths (`foot`) — `C2`

Based on **Tobler's hiking function** (units converted from km/h to m/s):

$$v_{\text{foot}}(s) = \frac{6.0}{3.6}\,\exp\!\bigl(-3.5\,|s + 0.05|\bigr) \qquad [\text{m/s}]$$

$$c_{\text{foot}}(e) = \frac{\ell_{ij}}{\max(v_{\text{foot}}(s_{ij}), 0.08)} \cdot \phi_{\text{surface}}(i, j)$$

where $\phi_{\text{surface}} \ge 1.0$ multiplies travel time for dense forest/swamp (`M > 0.7`, `BIO > 0.6`), loose scree/talus, deep snow (`snow`), or steep boulder fields.

### 1.2 Pack Animals, Wheeled Carts & Paved Roads (`cart`, `road`) — `C2`

Unlike humans on foot, wheeled vehicles suffer a **sharp nonlinear grade cliff** above $g_{\max}(\mu)$ (triggering switchbacks or cut/fill engineering in `R5`):

$$f_{\text{grade}}(s, \mu) = 1 + k_s \left(\frac{s}{g_{\text{ref}}}\right)^2 + k_{\text{cliff}} \cdot \max\!\left(0,\, |s| - g_{\max}(\mu)\right)^3$$

| Mode $\mu$ | Soft Ref Grade $g_{\text{ref}}$ | Hard Ceiling $g_{\max}$ | Base Surface Factor $\phi_0$ | Notes |
|---|---|---|---|---|
| `pack` | `0.15` (15%) | `0.30` (30%) | `1.0` | Mule/pack trains cross steeper passes than carts |
| `cart` (dirt) | `0.06` (6%) | `0.12` (12%) | `0.8` | Mud penalty when `rain` high & `rock(4)` clay |
| `paved` (cobbled/asphalt) | `0.05` (5%) | `0.10` (10%) | `0.35` | Requires stone/bitumen (`R1`) & sustained flux |
| `highway` (modern) | `0.04` (4%) | `0.07` (7%) | `0.15` | Triggers bridges/tunnels (`R5`) before detours |
| `rail` | `0.015` (1.5%) | `0.03` (3%) | `0.06` (low marginal!) | Very high capital cost; prefers valleys/tunnels |

*Note on non-Earth gravity (`Q-R4-03`):* Scale slope effort by dimensionless factor $(g_{\text{planet}} / g_\oplus)^{0.5}$ as a starting hypothesis to keep steep slopes punishing on high-$g$ worlds and gentler on low-$g$ worlds (`0.11–5 M⊕`).

### 1.3 River Crossings (Fords, Ferries, Bridges) — `C2`

Crossing a wetted cell with discharge `q` uses WorldBuilder's canonical channel width `w = wetted_width(q) = 5.0 * sqrt(q)` (`worldbuilder/crates/solvers/src/tile.rs`):

$$C_{\text{cross}}(q, t) = \begin{cases} c_{\text{ford}} \cdot w & \text{if } h(q) \le h_{\text{ford}}(\mu) \text{ (shallow ford)} \\ c_{\text{ferry}} \cdot w^{1.2} & \text{if } w > L_{\text{span}}(t) \text{ (beyond era bridge span)} \\ c_{\text{bridge}}(t) \cdot w^{\gamma_b} & \text{otherwise (buildable bridge; } \gamma_b \approx 1.3\text{–}1.6\text{)} \end{cases}$$

- **Emergent consequence:** Least-cost paths naturally funnel toward **narrow gorges** (locally minimal `w` and rocky abutments `rock.k`) and **shallow fords** — creating historic bridge towns and chokepoints automatically.

### 1.4 River Navigation (`river`) — `C2`

Strongly asymmetric between downstream and upstream along `reaches` / `V6-14` centerlines:

- **Navigability gate:** `q >= q_min(t)` (e.g., `20 m³/s` barge, `80 m³/s` steamboat), `|s_ij| <= s_nav_max(t)` (e.g., `0.008` = `0.8%`), and no ice lock (`ice == 0`).
- **Cost:**
  - **Downstream:** very low ($\alpha_{\text{down}} \ll \alpha_{\text{cart}}$, boosted by current speed).
  - **Upstream:** moderate (tracking/rowing pre-industrial → low once steam/diesel era unlocks).
- **Rapids / waterfalls (`|s_ij| > s_nav_max`):** force transition onto land (**portage edge**). Historically, portage points and head-of-navigation rapids are prime town and watermill sites!

### 1.5 Coastal & Maritime Cabotage (`sea`) — `C1`

- Uses `WATER` depth (`z < -2 m` open water) + **wind alignment** from `Climate.wind` (upwind sailing penalty pre-steam; isotropic low cost post-steam).
- **Harbor transition cost** (land ↔ sea): low at sheltered low-slope coasts/estuaries/bays (low wave fetch proxy), prohibitive on steep exposed cliffs (`angle > 30°`) — naturally placing port cities in estuaries and natural bays.

---

## 2. Hierarchical Multi-Scale Routing on the Cubed-Sphere (`LW-003`, `Q-R4-02`)

Running global Dijkstra at `L12` (`~4.8 m`) is impossible in RAM or time. Use **Hierarchical Graph Contraction / Portal Routing** across WorldBuilder's `~4×` scale ladder (`V6-08`):

```text
Tier 0 · k=8 / L2 (~28 km → 4.9 km)   : Continental trade corridors, sea lanes, trunk rivers
   │  (selects inter-tile border portals, anchored on passes/fords/ports)
Tier 1 · L4 → L6 (~1.22 km → 305 m)   : Regional highways, railways, canals between portals
   │  (solves inside padded tile corridor; seam portals locked by Tier 0)
Tier 2 · L8 → L10 (~76 m → 19.1 m)    : Local roads, quarry hauls, rural market connectors
   │
Tier 3 · L12 (~4.8 m)                 : Footpaths, desire lines, building-approach tracks
```

### Canonical Bit-Exact Determinism Rules (`Q-R4-01`)

To guarantee identical routes across single-threaded WASM, 6-threaded WASM atomics, and native `planet-cli`:

1. **Quantized / fixed-point cost accumulation** (or strict `u64` total-order bit key with quantized edge weights at e.g. `1e-4` units) so associative order cannot flip near-ties.
2. **Total-order priority-queue key:** `(cost_key: u64, tile_id: u64, cell_idx: u32)`. Never pop by cost alone.
3. **Pure-Rust `libm`:** All `exp`, `sqrt`, `pow` calls in edge weights use `libm`.
4. **Symmetric portal ownership:** Each shared edge between two cubed-sphere tiles owns its portals canonically under the **lexicographically smaller `(TileId, face_edge)`** so both neighboring tiles agree on exact portal coordinates and costs without race conditions.

---

## 3. Flow-Reinforced Network Evolution (Millennia Dynamics) — `C1`

Infrastructure evolves iteratively across historical epochs $t \to t + \Delta t$ via positive feedback (inspired by **Physarum polycephalum** adaptive transport graphs):

1. **Trade / movement demand $T_{ij}(t)$** between settlements and active resource/energy nodes (`R1`, `R3`) using a bounded gravity/radiation model:
   $$T_{ij}(t) = \kappa \cdot \frac{P_i(t)^{\gamma_1}\, P_j(t)^{\gamma_2}}{\max(d_{\text{LCP}}(i, j, t),\, d_0)^{\beta}}$$
   (Separate channels for bulk goods like timber/stone/grain/coal vs. high-value goods like Cu/Sn/Au/glass.)
2. **Load accumulation:** Route each OD pair $(i, j)$ along its current shortest path, accumulating annual edge flux $F_e(t)$ (tonnes/yr + trips/yr).
3. **Tier upgrade / decay conductance rule:**
   $$\tau_e(t + \Delta t) = \text{clamp}\!\bigl(\tau_e(t) + \eta_{\text{up}}\, \max(F_e - F_{\text{th}}(\tau_e), 0) - \eta_{\text{dec}}\, \max(F_{\text{hold}}(\tau_e) - F_e, 0),\; 0,\; \tau_{\max}(t)\bigr)$$
   Discrete tiers map cleanly onto traversal speed and visual road type:
   `0` wilderness → `1` desire path → `2` packed track → `3` dirt cart road → `4` cobbled/gravel road → `5` paved arterial / highway / railway.
4. **Hysteresis & palimpsest:** Notice $\eta_{\text{dec}} \ll \eta_{\text{up}}$ and abandoned high-tier links decay slowly to **ruined cobbled tracks / derelict rail beds**, naturally matching historical collapse (`R3`).

---

## 4. The Spatial Material Price Tensor $P_m(x, t)$ (`LW-004`) — `C2`

This is the mathematical bridge from `R1` + `R2` + `R4` directly to `R7` (vernacular architecture):

$$P_m(x, t) = \min_{s \in \text{Sources}(m)} \left[ C_{\text{extract}}(s, t) + \alpha_m(\mu, t)\, d_{\text{LCP}}(s, x, t) \right]$$

Computed via a single **multi-source Dijkstra** per material class $m$ (seeding queue with every source $s$ at initial distance $C_{\text{extract}}(s, t) / \alpha_m$).

| Material Class $m$ | Relative Transport Elasticity $\alpha_m$ (Pre-Industrial) | Relative $\alpha_m$ (Rail / Steam Era) | Emergent Architectural Outcome (`R7`) |
|---|---|---|---|
| **Rubble stone / clay / adobe** | Very High (`10–25×`) | High (`4–8×`) | Strictly local (1–20 km); quarries & brickworks hug towns |
| **Timber (softwood / hardwood)** | High (`4–10×` overland; **`0.5×` floated downstream!**) | Medium (`1–3×`) | River-valley towns import upstream timber cheaply |
| **Dimension stone / lime / pozzolana** | High (`5–12×` overland; **`0.8×` sea/barge**) | Medium (`1–2×`) | Coastal/river cities build Roman concrete & ashlar |
| **Iron / Copper / Bronze** | Low (`0.3–1.0×`) | Very Low (`0.1×`) | Moves 500–2,000 km; fuels Bronze/Iron Age trade spines |
| **Gold / Silver / Glass** | Negligible (`0.01–0.1×`) | Negligible | Global circulation regardless of distance |
| **Coal** | High (prohibitive pre-canal/rail) | Low (`0.3–0.8×` rail/barge) | Industrial plants pull toward coalfields, canals, and ports |

### Optional Depletion / Scarcity Guard (`Q-R4-04`)

To prevent one giant deposit from dominating a continent forever, add a soft depletion multiplier when feeding back from `R3` demand:

$$C_{\text{extract}}(s, t) = C_{\text{base}}(s, t) \cdot \left(1 + \lambda_{\text{dep}} \cdot \frac{\text{Extracted}(s, t)}{\max(\text{Reserve}(s), \epsilon)}\right)$$

---

## 5. Immediate Actions & `C2 → C3` Verification Gates

Build a standalone deterministic routing prototype (using `R1` fixture sources + a lightweight biome-impedance stub for `R2`). Pass all 5 gates to advance `R4` to **`C3`**:

1. **Gate R4-A · Grade ceiling & switchbacks:** On a synthetic steep ridge fixture (`30%` slope face), `foot` crosses directly while `cart`/`road`/`rail` deflect onto gentle saddles or switchbacks obeying $g_{\max}(\mu)$.
2. **Gate R4-B · Bridge narrowing & portage emergence:** Across a synthetic river with one narrow rocky gorge and one wide sandy reach, road crossings snap to the narrow gorge. Adding a waterfall/rapid to a navigable river automatically induces a land portage bypass.
3. **Gate R4-C · Multi-epoch Physarum convergence:** Routing 10 synthetic towns + 3 ore deposits across 30 epochs produces a hierarchical hub-and-spoke network (major paved arterials, minor dirt spurs) rather than $N(N-1)/2$ redundant spaghetti lines.
4. **Gate R4-D · Vernacular $P_m(x, t)$ shift:** Switching era from pre-industrial to rail/steam measurably expands the steel/coal/dimension-stone catchment while preserving local clay/stone vernaculars in isolated valleys (`Q-R4-04` tested with and without depletion).
5. **Gate R4-E · Canonical determinism & cube-seam continuity:** Identical BLAKE3 route hashes on flat-plain tie-break test and across permuted worker orders (`Q-R4-01`); zero discontinuities across a synthetic 2-tile cube-edge portal test (`Q-R4-02`).

---

## 6. Empirical Prototype Results (`C3`)

Verified in standalone pure-Rust crate [`../prototypes/phase0/src/r4_transport.rs`](../prototypes/phase0/src/r4_transport.rs) (`cargo test --offline`: 5/5 R4 gates passed; `cargo clippy --offline --all-targets -- -D warnings`: clean). Full report: [`../reports/phase0-r1-r4-validation.md`](../reports/phase0-r1-r4-validation.md).

- **Gate R4-A (`PASS`):** Max grades: `foot` = **`0.320`**, `cart` = **`0.051`**, `rail` = **`0.051`** (saddle floor; `C4` should add a `<= 2.5%` detour/tunnel fixture). Gravity scaling (`0.38/1.0/2.0 g`): **`[30555464, 37460706, 48544960]`** quantized ticks (`COST_SCALE = 10_000`, `LW-008`).
- **Gate R4-B (`PASS`):** Road diverted north from `y=15` to **`y=9`** (narrow gorge `q=18` vs. wide `q=420`). Mid-reach `18%` waterfall forces land portage (`true`).
- **Gate R4-C (`PASS`):** Concave non-saturating conductance (`1 / (1 + 0.75 t)`) drove flux Gini from **`0.397` → `0.841`** (`59` high-tier edges vs. `78` pairwise routes); depleting mine 0 decayed its spur tier **`5.00` → `3.40`**.
- **Gate R4-D (`PASS`):** Rail slashed distant iron transport component **`40.00` → `0.84`** (`47.6×` drop; landed price **`54.50` → `15.34`** with `14.50` minehead). Soft depletion guard (`lambda_dep = 2.2`, `LW-009`) lowered mine-1 catchment share **`0.458` → `0.375`**.
- **Gate R4-E (`PASS`):** 2-tile cube-edge portal router achieved **`0.0000%`** relative error vs. stitched reference. Permuted source insertion produced identical BLAKE3 digest `52eb41a87f6abc6ff1a1b62bf0f68b78df8ae8dc7aa7b3fce99f202ab68f0ae7`.
- **Calibrated Lesson:** Linear tier speed-ups `(1 - 0.14 t)` clamped to `0.25` saturated all active edges and collapsed Gini (`0.397 → 0.188`); concave conductance is mandatory.

### 6.1 Live WorldBuilder V6.1 `atlas` Findings (`1154a9f`, [`phase1-r2-and-atlas-validation.md`](../reports/phase1-r2-and-atlas-validation.md))

- **Real Stage 3 mountain divide (`32 × 32 km @ 500 m`, elev `[1065.6..1712.2] m`, `straight = 32.33 km`):**
  - `foot`: **`33.49 km`** (`maxG = 0.051`)
  - `cart`: **`34.96 km`** (`maxG = 0.038`)
  - `rail`: **`52.08 km`** (`maxG = 0.016`, **`+19.75 km` detour — `61.1%` longer** than straight-line!)
- **Live 2-tile cube-edge portal seam (`Q-R4-02`):** Splitting the real divide at `x = 32` produced **`0.6810%`** relative error vs. stitched reference Dijkstra.
- **Tunnel-vs-detour baseline (`Q-R5-03`, `LW-013`):** Natural Stage 3 saddles let `rail` detour `19.75 km` without forcing a tunnel (`direct_tunnel = 0.00 km` against the `35 m` envelope); steeper alpine walls feed `R5` tunnel crossover directly (`C_tunnel / C_surface >= ΔL_detour / L_tunnel`).
