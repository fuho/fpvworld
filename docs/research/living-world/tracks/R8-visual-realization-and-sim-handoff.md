# Track R8 · Multi-Scale Visual Realization, Evolution Workbench & `oc_html_fpv_sim` Handoff

- **Layer:** Layer 3 — Realization (**Hook D**, export & runtime)
- **Status:** Toy-Validated + Live WorldBuilder V7 `atlas` (`C3`)
- **Confidence:** `C3` (all 5 `R8-A..R8-E` gates passed; GPU presentation & live simulator playtest remain for `C4`/`C5` — see [`reports/phase5-r8-realization-and-c4-blueprint.md`](../reports/phase5-r8-realization-and-c4-blueprint.md))
- **Dependencies:** [`R1`](R1-geochemistry-and-materials.md)–[`R4`](R4-transport-and-material-economics.md), [`R5a`](R5a-navigability-earthworks.md), [`R6`](R6-settlement-morphology.md), [`R7`](R7-architecture-and-engineering-grammars.md) (all **`C3`**)
- **Downstream Consumer:** `oc_html_fpv_sim` (`frontend/src/WORLD-EDITORS-INTERFACE.md`, `MapDoc` v2 — **read-only**, zero edits to frozen interface)
- **Open Questions:** [`Q-R8-01`](../CONFIDENCE-AND-OPEN-QUESTIONS.md#2-open-questions-register), `Q-R8-02`, `Q-R8-03`
- **Relevant Decisions:** [`LW-002`](../DECISIONS.md#lw-002--preserve-the-30-byte-sample-struct-use-side-channels--sparse-layers), [`LW-003`](../DECISIONS.md#lw-003--planet-fixed-canonical-civilization-solve-on-r_cube-gridstiles), [`LW-006`](../DECISIONS.md#lw-006--hybrid-25d-heightfield--explicit-terrain-cutout--vector-collider-contract), [`LW-014`](../DECISIONS.md#lw-014--evolution-first-priority--narrow-worldbuilder-v7-adapter-contract), [`LW-016`](../DECISIONS.md#lw-016--strictly-top-down-multi-center-detail-abstraction)

---

## 0. Dual Visual Mission (`LW-014`)

1. **Tier 0 · Globe Evolution Workbench (`> 5 km`, Primary Goal):**
   - Renders scrubbable `R3` `MacroKeyframeCell` (`20 B/node`, `LW-025`) overlays directly on WorldBuilder's `k=8` globe: population/city lights, **polities & borders**, process temperature $T_{\text{furnace}}$, motive power, cultural traits `[innov, trade, steward, expand]`, resource depletion, palimpsest ruins, and **4-planet switcher**.
   - **Counterfactual Slider Diff Overlay:** Runs two deterministic `R3` trajectories (baseline vs. user-tweaked slider) and shades `ΔT_furnace`, `Δpop`, and `Δtraits` directly across the globe!
2. **Tier 1 · Flight LOD (`100 m – 5 km`):**
   - Instanced 2-primitive building hulls (`<= 24` tris/building) batched by the `11` PBR material tokens (`rock(0..5)` from WorldBuilder `V6-20` + `6=Adobe, 7=Brick, 8=Timber, 9=PozzolanaConcrete, 10=SteelGlass`), plus road/field decals and forest impostors.
3. **Tier 2 · Walk / Drive / FPV (`0.25 m – 100 m`, Payoff Layer):**
   - Full grammar mesh & collider expansion inside `oc_html_fpv_sim`: foundation skirts penetrating `>= 0.5 m` below lowest terrain corner (**zero floating bases**), bridges with flyable under-clearance (`R5a`/`R7`), and **4-wall hollow ring colliders** on `RoofCollapsed` ruins (`FLAG_FLYABLE_OPENING`) so FPV pilots can fly straight inside ruins!

---

## 1. Additive Export Bundle (`WBLW_BUNDLE_V1`) & `MapDoc` v2 Adapter

WorldBuilder V7's existing files (`elevation.bin`, `soil_hydro.bin`, `masks.bin`, `hydrology_vectors.geojson`, `manifest.json`) stay **untouched** (`LW-002`). Living World appends:

- **`living_world.bin` (`WBLW_V1\0`):**
  - Header (`36 B`): magic `b"WBLW_V1\0"`, `version: u32`, `parcel_count: u32`, `ir_count: u32`, `water_hook_count: u32`, `portal_hook_count: u32`, `reserved: u32`, `flags: u32`.
  - Packed `ParcelRecord` array (`24 B` × `parcel_count`, `R6`).
  - Packed `BuildingGrammarIR` array (`20 B` × `ir_count`, `R7`).
  - Reserved `R5b` hook arrays (`16 B` `WaterOverrideHook` + `16 B` `CutoutPortalHook`).
  - Trailing `32 B` **BLAKE3 checksum** over the entire preceding payload.
- **`anthropogenic_vectors.geojson`:** Spacing-independent splines for roads/rail/bridges/fields (mirrors `hydrology_vectors.geojson`).
- **`MapDoc` v2 Adapter (`oc_html_fpv_sim`, read-only):**
  - `origin`: center-of-detail `(lat, lon, alt_m, 0, 0)` (`LW-016`)
  - `heights`: `elevation.bin` `total_height_m` resampled to `(cols × rows)`
  - `zones`: `0=GRASS`, `1=SAND` (aeolian/delta sand), `2=WATER` (`WATER > 0.05`), `3=GRAVEL` (`D50` gravel / roads), `4=ROCKS` (`S < 0.25 m` / quarries)
  - `objects[]`: emitted from `ParcelRecord + BuildingGrammarIR + BridgeGrammarIR` with `{ generator, seed, params, x, y, z, yaw, scale }`

---

## 2. Hybrid 2.5D Terrain Cutout Bitmask (`Q-R8-01`, `LW-006`)

- **`CutoutChunkMask` (`256 × 256`, 1 bit/cell = `8,192 B` exact per active chunk):**
  - Stored sparsely only for chunks intersecting a tunnel/underpass portal (`CutoutPortalHook`).
  - **Single bit-grid** read identically by both Three.js terrain fragment shader (`discard` when bit == `1`) and `oc_html_fpv_sim` Rust terrain contact (`terrain_contact_active(mask, x, y) == false` when bit == `1`).

---

## 3. Streaming, Draw-Call & Navigability CI Budgets (`Q-R8-02`, `Q-R8-03`)

- **50,000-building megacity targets (`WebGL 2`, `40 m/s` FPV speed):**
  - Instanced Tier 1 building draw calls: **`<= 32`** (11 PBR material batches × ≤ 2 passes + bridges).
  - Tier 1 GPU instance buffer VRAM: **`< 32 MiB`** (`64 B` instance matrix+color+token × `50,000` ≈ `3.05 MiB`!).
  - Chunk streaming bandwidth at `40 m/s`: **`< 4 MiB/s`** (streaming `44 B/building` `Parcel+IR` records + `8 KiB` cutouts).
- **Automated Navigability CI Assertions (`Q-R8-03`):**
  - Zero floating foundations (`foundation_base_z <= min(ground_corners_z) - 0.5`).
  - Unobstructed ruin apertures (`open_aperture_m >= 3.0 m` on `FLAG_FLYABLE_OPENING`).
  - Drivable grades (`R5a-A`), zero channel fill (`R5a-B`), positive bridge under-clearance (`R7-C`).

---

## 4. `C2 → C3` Verification Gates

Implemented in [`../prototypes/phase0/src/r8_realization.rs`](../prototypes/phase0/src/r8_realization.rs):

1. **Gate R8-A · Bundle round-trip & BLAKE3 tamper detection:** Pack `R6` (`614` parcels) + `R7` (`614` IR) + `R5b` hooks into `WBLW_V1\0` (`<= 32 KiB`), assert exact round-trip and corrupt-byte rejection.
2. **Gate R8-B · Foundations & flyable hollow ruins (`Q-R8-03`):** Sloped `0.22` parcel extends foundation below lowest corner; `RoofCollapsed` ruin emits `4` wall colliders with `>= 3.0 m` central aperture.
3. **Gate R8-C · Hybrid 2.5D cutout mask (`Q-R8-01`):** `size_of::<CutoutChunkMask>() == 8192`, exact round-trip, `terrain_contact_active` toggles cleanly inside vs. outside tunnel hole.
4. **Gate R8-D · LOD draw calls & `40 m/s` FPV streaming (`Q-R8-02`):** `50,000`-building megacity stays `<= 32` draw calls, `< 32 MiB` VRAM, `< 4 MiB/s` streaming bandwidth.
5. **Gate R8-E · Live V7 `atlas` Evolution Workbench diff overlay:** Comparing `R3` baseline vs. `resource_mult = 0.25` across `2,007` live `atlas` nodes highlights `> 1,500` changed nodes with `mean_abs_dt_furnace > 80 °C` and identical BLAKE3 digest.

---

## 5. Empirical Prototype Results (`C3` — Phase 8 Deepened)

Verified in [`../prototypes/phase0/src/r8_realization.rs`](../prototypes/phase0/src/r8_realization.rs) (`cargo test --offline`: **52/52 passed**, `R8`: **7/7**; `clippy -D warnings`: clean). Full report: [`../reports/phase8-r7-r8-deep-validation.md`](../reports/phase8-r7-r8-deep-validation.md). Artifacts: [`../reports/r8-3d-city-viewer.html`](../reports/r8-3d-city-viewer.html) (`2.19 MiB`) and [`../reports/atlas-living-city-mapdoc-v2.json`](../reports/atlas-living-city-mapdoc-v2.json) (`94,576 B`).

- **Gate R8-A (`PASS`):** `WBLW_V1\0` bundle = **`54,792 B`** exact wire length for real `R6` RK2+OBB `1 km` city; corrupt-byte rejected.
- **Gate R8-B (`PASS`):** Foundation skirt embedded at **`97.30 m`** (`-0.50 m` below corner); `4` hollow perimeter walls (`9.10 m` aperture); real emitted sample **`LOD1 = 12 tris` / `LOD2 = 60 tris`**.
- **Gate R8-C/D/E (`PASS`):** `CutoutChunkMask = 8,192 B` exact; `50k` budget estimate (`26` draws, `3.06 MiB`, `0.003 MiB/s`); live V7 diff **`1,932 / 2,007` nodes changed**, **`mean |dT_furnace| = 93.6 °C`**, BLAKE3 `65b47e69aa943b9421c1ae8295668c27d5abe50252a108999a146409369738fe`.
- **Gate R8-F (`PASS`):** Real `Mesh3D` emission verified across all 5 `RoofKind`s × LOD1/LOD2 (all finite, in-bounds indices, unit normals, **`0` degenerate tris**, `min_y <= 98.51 m`).
- **Gate R8-G (`PASS`, Phase 9b):** Live `290`-building unified `atlas` valley (`scale_bridge::run_unified_atlas_valley()`): flat-schema `MapDoc` v2 JSON (`64 × 64`, **`292` objects**, **`111,244 B`**, BLAKE3 `efd11dc73a2b7c42e47f3a00cc14814079f5691bcec7afa7eb35e2d2edda9ada`) validated via `node` against `frontend/src/maps-editor/map-doc.js` (`fromJSON()` + `toTerrainSpec()` **PASS**); `atlas-living-city-colliders.json` (`353` shapes: `box`, `cylinder`, `1` `tunnel`) validated against `rust/src/colliders.rs`.
- **Gate R8-H (`PASS`, Phase 9b):** 3-tier scalable LOD solved Phase 8's `398,430`-tri LOD2 explosion: procedural GLSL LOD1 facade shader + **6 real multi-part Rust base kit meshes** (`build_kit_base_meshes()`: **`240` unique tris**, **`5,800` `32 B` instances**, **`99.94%` reduction**!) rendered as **6 distinct WebGL 2 instanced VAOs** alongside real 5-kind `R7` roofs & hollow 4-wall ruins. `50,000`-building megacity camera sweep (`LodRingParams`): **`22` draws**, **`94,536` visible tris**, **`3.28 MiB`** GPU buffers. Missing layers emitted: `986` draped curved street tris, `496` instanced trees, `86` moist-bank farms, waterfront pier. Standalone viewer [`r8-3d-city-viewer.html`](../reports/r8-3d-city-viewer.html) = **`0.47 MiB`**.

## 6. `oc_html_fpv_sim` Drop-In Generator Contract (`palette.js` + `rust/src/colliders.rs`)

When integrating into `oc_html_fpv_sim` (`C4 → C5`, zero edits during research), register three additive entries inside `frontend/src/maps-editor/palette.js`'s `builtIns` map returning `{ group: THREE.Group, colliders: ColliderShape[] }`:

| `MapDoc` v2 `generator` ID | `params` Keys | Three.js Mesh Output | `rust/src/colliders.rs` Shapes |
|---|---|---|---|
| `living_world_building` | `system, floors, rock_id, width_m, depth_m, wwr_pct, ruin_stage, polity_id` | Procedural-facade massing box (+ `ArchitecturalKitAtlas` instanced kits `< 150 m`) with `rock_id` PBR tint & `-0.5 m` foundation skirt | `box` (intact) or 4-wall hollow `box[]` (when `ruin_stage >= 2`) |
| `living_world_bridge` | `kind, span_m, clearance_m` | Deck, abutments, piers matching `R7::compile_bridge()` | `box` deck (`z = clearance_m`) + pier `box[]` |
| `living_world_street` | `width_m, major, points[]` | Triangulated draped ribbon at `z_graded + 0.08 m` | None (uses heightfield + `tunnel` `bore_floor()` for underpasses) |

> **Tunnel Cutout Hook:** `rust/src/world.rs:339-345` (`Terrain::contact_ground`) **already** delegates terrain contact to `shapes.bore_floor(p)` whenever a `ColliderShape::Tunnel { entry, exit, radius, clearance }` is loaded — no Rust physics schema changes are required to fly or drive through `R5b` tunnels!
