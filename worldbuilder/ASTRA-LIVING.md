# Living World Step 7 UI & Globe Overlays (Handoff to Codex Astra)

Work locally in `/Users/fuho/Repos/oc_html_fpv_sim/worldbuilder`. Do **not** touch anything outside `worldbuilder/` (28 unstaged `map-editor-v2` / `world_gen` WIP files sit outside `worldbuilder/` — leave them untouched). Do **not** modify `worldbuilder/crates/*`, `worldbuilder/src/living/contract.ts`, or `worldbuilder/src/worker.ts` (those are owned by Antigravity and verified with 3-way BLAKE3 parity). Use your own isolated Playwright Chromium only. Never open Vivaldi. Do not publish or push.

## Already Done (W1 → W2 Rust/WASM/Worker Contract)

- Standalone crate `worldbuilder/crates/living/` (`planet-living`) wired into `worldbuilder/Cargo.toml` and `worldbuilder/crates/wasm/Cargo.toml`.
- Zero edits to `planet_solvers::Sample` (`30 B`) and zero clones of `Cache` tile buffers (`V7TileView` borrows `Packed` `Arc`).
- Locked 3-band adaptive `50 ka → Present` schedule (`LivingWorldConfig`):
  - `50,000 → 12,000 yr BP`: `dt = 200 yr` (keyframe every 5 steps, `1,000 yr` cadence, `38` intervals + `t₀`)
  - `12,000 → 2,000 yr BP`: `dt = 50 yr` (keyframe every 2 steps, `100 yr` cadence, `100` intervals)
  - `2,000 → 0 yr BP`: `dt = 10 yr` (keyframe every 2 steps, `20 yr` cadence, `100` intervals)
  - Total: `590` physics steps, **`239` keyframes** (`30` OPFS 8-frame groups), hitting `50,000`, `12,000`, `2,000`, `0 yr BP` exactly.
- Additive `Studio::living_*` WASM exports built into both `public/single` and `public/threaded`.
- Typed TypeScript contract & OPFS keyframe archive ready at `src/living/contract.ts`:
  - `LIVING_KEYFRAME_STRIDE` (`20`), `LIVING_FLAGS`, `LIVING_MATERIALS`, `decodeKeyframeCell()`, `decodePopDensity()`, `furnaceTempC()`, `LivingKeyframeStore`
  - Worker messages handled by `src/worker.ts` via `d.livingAction`:
    - `"config"` → `"living_config"` (`{ config }`)
    - `"run"` (`{ job, livingAction: "run", world, config, preview?, single? }`) → `"living_ready"` (`{ summary, positions, meta, icoIds, icoToNode, triangles, seaLevelCurve, packed, corridors, memory }`)
    - `"corridors"` (`{ job, livingAction: "corridors", frameIdx, maxSegs? }`) → `"living_corridors"` (`{ frameIdx, corridors }`, stride `8` f32: `[ax, ay, az, bx, by, bz, flux_norm, kind]`, `kind`: `0 = overland`, `1 = maritime`, Three.js Y-up)
    - `"price"` (`{ job, livingAction: "price", frameIdx, materialId }`) → `"living_price"` (`{ frameIdx, materialId, prices }`, `n_active` normalized `[0, 1]`)
    - `"pinBaseline"` → `"living_baseline"` (`{ baseline }`)
    - `"clearBaseline"` → `"living_baseline"` (`{ baseline: null }`)
    - `"diff"` (`{ job, livingAction: "diff", config }`) → `"living_diff"` (`{ overlay, summary }`, stride `4` f32: `[delta_t_furnace_c, delta_log_pop, polity_changed_01, delta_ruin_01]`)
    - `"exportFpv"` (`{ job, livingAction: "exportFpv", lat, lon, span_m }`) → `"living_export_fpv"` (`{ lat, lon, span_m, bundle, mapdoc, colliders }`)

## Your Ownership & Task (Step 7 · Living World Visuals & Workbook UI)

Create clean, cohesive Three.js / WebGL 2 presentation & workbook UI matching WorldBuilder V7.1's visual polish:

1. **Additive Step 7 · Living World tab** (`src/ui/common.ts`, `src/ui/workbook.ts`, `src/main.ts`, `src/ui/layers.ts`, `src/ui/panels.ts`, `src/worker-client.ts`, `src/timeline.ts`, `src/style.css`):
   - Add `"Living world"` as **Step 7** in `steps` / `titles` (do not renumber Steps 1–6 or break `clock.ts` knots `0..7`!).
   - Users can click **7 · Living world** straight from Step 2 (or any step) — trigger `livingAction: "run"` automatically on first visit if not yet computed for the active `world` key.
   - Keep `counter` cleanly formatted (`"Step 07 / 07"` or `"07 · Living world"`).

2. **Three.js Globe Overlay Shell (`src/living/overlay.ts`)**:
   - Render a `k=5`/`k=6` icosphere choropleth overlay mesh at `r = 1.0006` (above land `1.0`, below clouds `1.003`) using `triangles`, `icoToNode`, and `positions` (Three.js Y-up unit sphere vectors). Leave V7.1's `k=7`/`k=8` globe shaders intact!
   - Smoothly sync globe sea level (`full.u.lowstand.value`) and glacial ice mix to `seaLevelCurve[frameIdx]` as the user scrubs or plays the `50 ka → Present` timeline.
   - Render `corridors` using `LineSegments2` (`overland` vs `maritime` visual distinction, brightness/opacity scaled by `flux_norm`).
   - Render instanced / point markers for active urban hubs, ruin sites, and user-pinned centers of detail (`PinnedCenter[]`).
   - Support the **7 Step 7 Map Layers** in `#popover` (with crisp color ramps & `#legend`):
     0. `Surface + Civilization` (default: transparent choropleth revealing V7.1 terrain, soft polity tint, corridors, hubs)
     1. `Polities & Borders` (distinct deterministic palette per `polity_id`, crisp dark border accent)
     2. `Population & Urban Hubs` (log-density ramp using `pop_log_cap`)
     3. `Thermal Capability (T_furnace °C)` (`250 → 1900 °C` ramp via `furnaceTempC`)
     4. `Ruins & Palimpsest` (amber/ochre highlight for `ruin` & `FLAG_RUIN_SITE`)
     5. `Material Prices P_m(x, t)` (with material dropdown from `LIVING_MATERIALS`)
     6. `Counterfactual Diff (B − A)` (diverging cyan ↔ neutral ↔ orange ramp when Baseline A is pinned)

3. **Left Sidebar Living World Controls (`src/living/panel.ts`)**:
   - Macro resolution selector (`k=5` Fast / `k=6` Detailed) + `Run evolution` button.
   - Live KPI grid (`Final Pop`, `Polities`, `Active Hubs`, `Ruins`, `Max T_furnace`, `Deposits`, short `BLAKE3` badge with full tooltip).
   - Top-level cultural prior sliders: `Innovation`, `Trade openness`, `Stewardship`, `Expansionism`, `Cultural drift`.
   - **Counterfactual Comparison**: `Pin Baseline A` / `Clear` buttons + live `Δ` readout (`ΔPop`, `Mean |ΔT_furnace|`, `ΔPolities`, `ΔRuins`, `Changed nodes`).
   - **Pinned Centers of Detail (`LW-016`)**: click-on-globe pin list (strictly read-only top-down centers) with `Open in Local Extract` (moves Step 6 focus to that lat/lon) and `Export FPV` (downloads `WBLW_V1.bin`, `mapdoc-v2.json`, and `colliders.json`).
   - Collapsible `<details>` drawers for remaining `LivingWorldConfig` parameters (`Substep schedule`, `Biosphere & energy`, `Polities & collapse`).

4. **Bottom Timeline (`#timeline`) on Step 7**:
   - Switch `#time` scrubber cleanly to `0..frame_count - 1` (`239` frames, `50 ka → Present`) with the **3 adaptive band markers** (`50 ka LGM` · `12 ka Neolithic` · `2 ka Classical` · `Present`).
   - Overlay V7.1's blue glacial ice curve from `seaLevelCurve` (`ice_01`).
   - Page frames asynchronously via `LivingKeyframeStore` (`src/living/contract.ts`) and fetch `corridors` on demand for smooth forward/reverse scrubbing & playback.

5. **Verification & Visual Inspection**:
   - Run `npx tsc --noEmit`, `npx vite build`, and `npm run test:clock`.
   - Add `tests/living-ui.mjs` (headless Playwright Chromium with COOP/COEP) that opens Step 7, waits for `living_ready`, verifies no console/page errors, captures screenshots into `artifacts/living-ui/` across:
     - `01-surface-present.png` (`Surface + Civilization` @ Present)
     - `02-polities-present.png` (`Polities & Borders`)
     - `03-thermal-lgm.png` (`50 ka` / Band 1 glacial sea level + `Thermal` layer)
     - `04-diff-overlay.png` (`Pin Baseline A` + shift `trade_openness`/`stewardship` + `Counterfactual Diff`)
   - Visually inspect every screenshot and verify contrast, legends, overlays, timeline markers, and sidebar spacing look crisp and intentional.
