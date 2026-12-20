# Phase 0 Validation Report · Tracks `R1` & `R4` (`C2 → C3`)

- **Date:** `2026-12-19`
- **Prototype Crate:** [`../prototypes/phase0/`](../prototypes/phase0/) (`living-world-phase0`, pure-Rust `libm = "0.2"`, `blake3 = { version = "1", features = ["pure"] }`, `BTreeMap`/`BinaryHeap` only, zero `HashMap`/`HashSet`)
- **Verification Commands:**
  - `cargo clippy --offline --all-targets -- -D warnings` → **0 warnings, 0 errors**
  - `cargo test --offline` → **10 passed, 0 failed** (`0.04s`)
  - `cargo run --offline --release` → exact diagnostics recorded below
- **Confidence Transition:**
  - **Track `R1`:** `C1–C2` → **`C3` (Toy-Validated, synthetic + Atlas-parameterized fixtures)**
  - **Track `R4`:** `C1–C2` → **`C3` (Toy-Validated, synthetic + 2-tile portal-seam fixtures)**

> **Epistemic Honesty Note (`Invariant #5`):** These `C3` results verify the mathematical formulations, determinism, tie-breaking, and memory sizing on **synthetic and Atlas-parameterized fixtures**. Live integration against real WorldBuilder V6.1 `Planet` / `TileData` binary dumps, 6-threaded WASM atomics, and 12-edge cubed-sphere fuzz tests remains **required for `C4`**.

---

## 1. Track `R1` — Gate Results (`src/r1_materials.rs`)

| Gate | Status | Measured Output (`cargo run --offline --release`) | Key Validation Takeaway |
|---|---|---|---|
| **R1-A · Bronze Age Cu/Sn separation** | **PASS** | Median `Cu↔Sn` NN = **`511.6 km`** vs. intra-`Cu` = **`114.8 km`**, intra-`Sn` = **`99.4 km`** (`4.5×–5.1×` separation). Extreme sweep (`Q-R1-01`, `metallicity ∈ [0.1, 3.0]`, `age_gyr ∈ [0.5, 8.0]`): **`27..966`** deposits across 64 `L2` tiles (`~12.8M km²`). | Anti-correlating granitic `Sn` with active arc `Cu` naturally generates Bronze Age long-distance trade demand across a wide metallicity/age envelope. |
| **R1-B · Roman pozzolana coupling** | **PASS** | Limestone+ash = **`0.769`** · Limestone (no ash) = **`0.000`** · Basalt+ash = **`0.000`** | Clean gating for hydraulic concrete unlock near volcanic arcs with carbonate rock. |
| **R1-C · Fluvial $D_{50}$, placers & aeolian sand** | **PASS** | Atlas-parameterized `D50` (mm) `[gorge..delta]`: **`[321.6, 134.3, 39.65, 7.544, 1.8637]`** · Placer peak reach = **`2`** (`2.115`) · Desert cell flags `AEOLIAN_ROUNDED` (`grain_frac` sum = `255`). | Strictly monotonic fining downstream; boulder/cobble gorge → sand/silt delta. Placer traps accumulate across sequential shear-stress drops. |
| **R1-D · Springs, hydro, wind & `0% ocean`** | **PASS** | Gorge hydro (`140 m³/s`, `48 m` head, `η=0.85`) = **`56.02 MW`** · Rayleigh wind (`10 m/s`, `1.01325 bar`, `15 °C`) = **`1169.80 W/m²`** · All-land (`Q-R1-04`): endorheic salt basins = **`2`**, coastal salt pans = **`0`**. | Exact `(3/π) ρ_air v³` matches theory; `STACKS[2]` limestone-over-shale escarpment triggers `SPRING_LINE` when `TABLE < 2.5 m`. |
| **R1-E · Determinism & memory budget** | **PASS** | `size_of::<ResourceTileCell>()` = **`10 B`** · `30M` cells raw = **`286.10 MiB`** · `40 × 256 × 256` LRU ring = **`25.00 MiB`** (`26.21 MB` decimal) · BLAKE3 (fwd/rev/interleaved) = **`32449bf6597285f6457f5dcc43f4733a0cb316163de3d75c5274e4bb9d6d5628`**. | Lazy LRU side-channel keeps the packed 30-byte `Sample` untouched (`LW-002`) and adds only `25 MiB` active heap (fits under `< 1.2 GB` ceiling alongside `1.025 GB` baseline). |

### Formula Bugs Caught & Fixed During `R1` Prototyping

1. **Stone extraction cost inversion (`R1 §2.1`):** The draft equation divided raw quarrying cost by `Q_stone = 0.24 / k`. That penalized soft sandstone (`k=0.80` → `Q_stone=0.30`) by `3.33×`, making sandstone *more expensive* to quarry than hard granite (`2.354` vs. `4.688`). Fixed by separating:
   - `stone_extraction_cost(...)` (raw rubble/quarrying: granite **`2.217`** vs. sandstone **`1.225`** at `era_c0=1.0`, `S=0.2 m`).
   - `ashlar_stone_cost(...)` (monumental dimension stone: applies `1 / max(Q_stone, 0.35)` waste penalty separately).
2. **Lowland delta Shields slope sensitivity (`Q-R1-02`):** Using `slope = 0.0002` with `q = 300 m³/s` and WorldBuilder's `wetted_width(q) = 5√q` produced `D50 = 8.55 mm` (pebble gravel!) because Manning depth `h = 3.17 m` yielded excessive bed shear. Lowland deltas operate at much gentler slopes (`1e-5..5e-5`; test uses `2.5e-5` → **`1.8637 mm`** sand). *For `C4`:* investigate whether real WorldBuilder delta tiles need a suspended-load/bankfull-width correction alongside `wetted_width(q)`.

---

## 2. Track `R4` — Gate Results (`src/r4_transport.rs`)

| Gate | Status | Measured Output (`cargo run --offline --release`) | Key Validation Takeaway |
|---|---|---|---|
| **R4-A · Grade ceiling & gravity scaling** | **PASS** | Max path grade: `foot` = **`0.320`**, `cart` = **`0.051`**, `rail` = **`0.051`** · Gravity cost (`0.38 / 1.0 / 2.0 g`): **`[30555464, 37460706, 48544960]`** quantized ticks (`COST_SCALE = 10_000`). | Foot crosses the `32%` ridge directly while wheeled modes divert onto the gentle saddle pass; gravity scaling increases haulage effort monotonically (`+22.6%` at `1.0g vs 0.38g`, `+29.6%` at `2.0g vs 1.0g`). *Fixture note:* the saddle itself bottoms out at `5.1%` slope; add a `< 2.5%` detour/tunnel fixture in `C4` to verify `rail` vs `cart` divergence. |
| **R4-B · Bridge narrowing & portage** | **PASS** | Road diverted north from `y=15` to cross at **`y=9`** (narrow gorge `q=18`, `w=21.2 m` vs. wide `q=420`, `w=102.5 m`) · `18%` waterfall forces portage = **`true`**. | WorldBuilder's `wetted_width(q)` drives bridge-town emergence at narrow gorges; rapids `> 0.8%` automatically trigger land portage. |
| **R4-C · Physarum convergence & decay** | **PASS** | High-tier edges (`>= 3.5`) = **`59`** vs. pairwise = **`78`** · Flux Gini: epoch 1 = **`0.397`** → epoch 20 = **`0.841`** · Depleted mine-0 spur tier: **`5.00` → `3.40`**. | Non-saturating concave conductance (`1 / (1 + 0.75 t)`) is essential for genuine hub-and-spoke concentration; hysteresis decays abandoned spurs into derelict tracks cleanly. |
| **R4-D · Price tensor $P_m(x, t)$ & depletion** | **PASS** | Distant cell iron landed price: `pre` = **`54.50`** vs. `rail` = **`15.34`** (minehead = `14.50`, so **transport component fell `40.00 → 0.84`, a `47.6×` drop**) · Mine-1 catchment share: `no_dep` = **`0.458`** vs. `with_dep` = **`0.375`**. | Validates `LW-004` (`P_m(x, t)`) and proves the soft depletion guard (`LW-009`) shifts catchment share toward secondary regional mines, preventing single-mine continental monopolies. |
| **R4-E · Determinism & 2-tile portal seam** | **PASS** | 2-tile cube-edge portal seam rel error = **`0.0000%`** · Flat-plain BLAKE3 (permuted source insertion order) = **`52eb41a87f6abc6ff1a1b62bf0f68b78df8ae8dc7aa7b3fce99f202ab68f0ae7`**. | Quantized `u64` fixed-point costs + `(cost_q, tile_id, cell_idx)` total-order priority queue eliminate floating-point tie-break drift (`LW-008`). |

### Tuning Lesson Caught During `R4` Prototyping

- **Physarum conductance saturation:** An initial linear multiplier `(1 - 0.14 t)` clamped to `0.25` saturated almost all 63 active edges to the same floor, *decreasing* flux Gini from `0.397` → `0.188` and preventing trunk formation. Switching to non-saturating concave conductance `1 / (1 + 0.75 t)` with a higher trunk threshold drove Gini cleanly to **`0.841`**.

---

## 3. Open Question Status Impact

- **`Q-R1-01` → `C3` (answered on synthetic continent):** Extreme `metallicity ∈ [0.1, 3.0]` / `age_gyr ∈ [0.5, 8.0]` yields `27..966` deposits per `12.8M km²` continent; playable scarcity holds across the full range.
- **`Q-R1-02` → `C3` (partial — delta caveat noted):** Manning + `wetted_width(q) = 5√q` works cleanly for gorge/valley reaches; lowland deltas require checking slope range (`~2.5e-5`) or adding a bankfull-width/suspended-load correction during `C4` Atlas integration.
- **`Q-R1-03` → `C3`:** Packed `ResourceTileCell` is exactly `10 B/cell`; `40 × 256 × 256` lazy LRU ring uses **`25.00 MiB`** (`26.21 MB` decimal).
- **`Q-R1-04` → `C3`:** `0% ocean` all-land guard cleanly routes evaporites to endorheic basins with zero coastal salt pans.
- **`Q-R4-01` → `C3`:** Fixed-point `COST_SCALE = 10_000` + `(cost_q, tile_id, cell_idx)` yields identical BLAKE3 digests under permuted source insertion. Cross-engine WASM/native parity check remains for `C4`.
- **`Q-R4-02` → `C3` (partial — 2-tile fixture):** Canonical `min(tile_a, tile_b)` portal ownership gave `0.0000%` error on the 2-tile sinusoid test; 12-edge cubed-sphere fuzz test remains for `C4`.
- **`Q-R4-03` → `C3`:** Dimensionless `sqrt(g / g_earth)` slope effort scaling behaves monotonically across `0.38 g`, `1.0 g`, and `2.0 g`.
- **`Q-R4-04` → `C3`:** Soft depletion guard (`lambda_dep = 2.2`) cuts single-mine catchment dominance from `45.8%` → `37.5%`, justifying `LW-009`.

---

## 4. Recommended Next Steps

1. Promote **Track `R2` (Living Biosphere, Timber Economy & Carrying Capacity)** to Active (`C2`) — completed alongside this report in [`../tracks/R2-living-biosphere.md`](../tracks/R2-living-biosphere.md).
2. Add a small `R2` prototype module to `prototypes/phase0/` to validate `R2-A..R2-E` (`C2 → C3`).
3. When ready for **`C4`**, export one real WorldBuilder V6.1 `atlas` `Planet` + `TileData` fixture (`codex/worldbuilder-v6.1`) and re-run `R1`/`R4` gates against live terrain/river geometry (specifically inspecting delta $D_{50}$ and `rail` vs `cart` saddle/tunnel thresholds).
