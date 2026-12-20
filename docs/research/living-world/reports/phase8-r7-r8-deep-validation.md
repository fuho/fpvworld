# Phase 8 Report — Deep `R7` (`C2+ → C3`) & `R8` (`C2 → C3`) Validation

**Date:** `2026-12-19`  
**Target Baseline:** WorldBuilder V7 (`codex/worldbuilder-v7` at `1154a9f`, live `atlas_river_local.bin` `64 × 64 @ 15.625 m`)  
**Artifacts:**
- Interactive WebGL 2 3D City & Terrain Viewer: [`r8-3d-city-viewer.html`](r8-3d-city-viewer.html) (`2,300,070 B` / `2.19 MiB`, zero external dependencies)
- Real `oc_html_fpv_sim` `MapDoc` v2 export: [`atlas-living-city-mapdoc-v2.json`](atlas-living-city-mapdoc-v2.json) (`94,576 B`, `64 × 64`, `211` objects, validated read-only against `frontend/src/maps-editor/map-doc.js`)  
**Evidence Bar:** [`LW-023`](../DECISIONS.md#lw-023--epistemic-audit--c3-evidence-bar) — all 8 active tracks (`R1`–`R8`, with `R5b` deferred `C1`) now honestly meet `C3`.

---

## 1. Track `R7` — Structural Mechanics & Split-Grammar AST (`C2+ → C3`)

Upgraded [`r7_grammars.rs`](../prototypes/phase0/src/r7_grammars.rs) with real engineering calculations (`eval_structural_mechanics`) and an explicit recursive split/CGA grammar AST (`expand_building_grammar`):

| Gate | Metric | Verified Result |
|---|---|---|
| **R7-A..E** | 7-system selector, `20 B` IR, PBR `rock(0..5)`, bridges, ruins | All 5 passed; `50k` city = `0.954 MiB`; `atlas` `22°` vs `75° tilted` `44°`; BLAKE3 `9310d9a400eb94f25a4aaf342d8c515182125015384ea7e1778e62cdca4a61c4` |
| **R7-F** | **Compressive stress, Euler buckling, bending, `L/300` deflection, arch thrust** | `22`-floor steel frame: **`SF_comp = 48.26`**, **`SF_buck = 512.64`**, **`defl = 0.00159` (`<= 0.00333`)**, **`L_max = 40.0 m`**; `MortaredMasonry` `f_max_phys` decreases strictly across `0.4g > 1.0g > 2.0g`; heavy snow (`3.0 kPa`) shrinks timber clear span; masonry arch thrust ratio verified `(0, 1]` |
| **R7-G** | **Explicit split/CGA `GrammarAST`** | Floor count, doors (`>= 1`), windows (`>= 20`), `actual_wwr` within `±0.14` of `ir.wwr_pct`, all 5 `RoofKind` AST branches (`DomeVault`, `GableRoof`, `FlatRoof`, `HipRoof`, `SawtoothBay`), `RoofCollapsed` removes roof and emits `4` perimeter `RuinWallSegment`s, bit-exact `ast_blake3` |

---

## 2. Track `R8` — Real `Mesh3D`, GPU Batches, `MapDoc` v2 & WebGL 2 Viewer (`C2 → C3`)

Upgraded [`r8_realization.rs`](../prototypes/phase0/src/r8_realization.rs) from hardcoded triangle counts and arithmetic budgets to real emitted geometry and real downstream `oc_html_fpv_sim` validation:

| Gate | Metric | Verified Result |
|---|---|---|
| **R8-A** | `WBLW_V1\0` additive binary bundle | **`54,792 B`** exact wire length for real `R6` RK2+OBB `1 km` city; tamper rejected |
| **R8-B** | Foundation skirt + hollow ruin colliders + **real emitted tris** | Embedded **`97.30 m`** (`-0.50 m` below corner); `4` hollow walls (`9.10 m` aperture); sample **`LOD1 = 12` / `LOD2 = 60` real tris** |
| **R8-C** | `8,192 B` `CutoutChunkMask` contract | Exact bitset toggle verified (in-engine Rust terrain collider hook remains for `C4`) |
| **R8-D** | 50k megacity streaming estimate | `26` draws, `3.06 MiB` VRAM, `0.003 MiB/s` @ `40 m/s` (in-engine `V6-18` p95/p99 GPU timing remains for `C4`/`C5`) |
| **R8-E** | Live V7 `atlas` Evolution Diff Overlay | **`1,932 / 2,007`** changed nodes, **`mean |dT_furnace| = 93.6 °C`**, BLAKE3 `65b47e69aa943b9421c1ae8295668c27d5abe50252a108999a146409369738fe` |
| **R8-F** | **Real `Mesh3D` integrity across all 5 `RoofKind`s × LOD1/LOD2** | All finite vertices, in-bounds indices, unit normals (`|len - 1| < 1e-3`), **`0` degenerate tris**, `min_y <= 98.51 m` |
| **R8-G** | **Live `210`-building `atlas` GPU batches + `MapDoc` v2 export** | **`3` LOD1 material draw calls**, **`6,610` LOD1 tris (`0.530 MiB` VRAM)**, **`398,430` full-AST LOD2 tris**; **`MapDoc` v2 = `64 × 64`, `211` objects, `94,576 B`**, BLAKE3 `b3ac5315934136bd71d0984e243bc833953e4d580578e046f4970ec9c70095d7` |

### Read-Only `oc_html_fpv_sim` `map-doc.js` Validation (`PASS`)
```text
fromJSON() + toTerrainSpec() on atlas-living-city-mapdoc-v2.json -> PASS
name: "Atlas Living River Valley (V7 1154a9f)"
cols: 64, rows: 64, width_m: 984.375, spacing_m: 15.625, water_level_m: 175.74
origin: { lat: 22.55953, lon: -48.42344, alt_m: 175.7, x_m: 0, y_m: 0 }
objects: 211 (210 living_world_building + 1 MasonryArch living_world_bridge)
```

---

## 3. Standalone WebGL 2 Viewer (`r8-3d-city-viewer.html`)

Open [`r8-3d-city-viewer.html`](r8-3d-city-viewer.html) in any browser:
- Real `64 × 64` `atlas_river_local.bin` 3D terrain mesh (`R5a` stamped road/cut/fill + river + lithology shading)
- Real `R5a`/`R7` cross-valley `MasonryArch` river bridge
- All `210` real emitted `Mesh3D` buildings (LOD 1: all `210` buildings; LOD 2 toggle: expands full `R7` AST geometry with windows/doors/balconies/chimneys on the hollow ruin + 3 civic-core showcase towers to keep file size at `2.19 MiB`)
- Orbit/Zoom drag, **FPV Fly (`WASD` + `Q/E` + drag look)**, **Cutout Hole `discard` shader toggle**, **Focus Ruin** button, and live HUD (`FPS`, `draw calls`, `verts`, `tris`, `MapDoc` v2 BLAKE3).

---

## 4. Verification Summary

- `cargo clippy --offline --all-targets -- -D warnings` → **0 warnings, 0 errors**.
- `cargo test --offline` → **52 passed, 0 failed**.
- `cargo run --offline --release` → clean (`R3` `10 kyr` live `atlas`: `151.64 ms`).
- `atlas-living-city-mapdoc-v2.json` → validated with `node` against `frontend/src/maps-editor/map-doc.js`.
- `r8-3d-city-viewer.html` → `2,300,070 B` (`2.19 MiB`), JSON + Base64 `Float32Array` buffer lengths verified via `python3`.
