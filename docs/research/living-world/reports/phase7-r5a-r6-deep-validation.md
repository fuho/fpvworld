# Phase 7 Report — Deep `R5a` (`C2 → C3`) & `R6` (`C2 → C3`) Validation

**Date:** `2026-12-19`  
**Target Baseline:** WorldBuilder V7 (`codex/worldbuilder-v7` at `1154a9f`, live `atlas_river_local.bin` `64 × 64 @ 15.625 m`, `1 km × 1 km`)  
**Interactive Viewers:**
- [`r5a-earthworks-viewer.html`](r5a-earthworks-viewer.html) (`90,060 B` / `0.09 MiB`, 4 Canvas panels)
- [`r6-morphology-viewer.html`](r6-morphology-viewer.html) (`186,644 B` / `0.18 MiB`, interactive `1 km × 1 km` live `atlas` city)  
**Evidence Bar:** [`LW-023`](../DECISIONS.md#lw-023--epistemic-audit--c3-evidence-bar) (`R7` stays `C2+`; `R8` stays `C2`).

---

## 1. Track `R5a` — 2D Earthworks, Rock-Angle Batters & Switchbacks (`C2 → C3`)

Upgraded [`r5a_earthworks.rs`](../prototypes/phase0/src/r5a_earthworks.rs) from a 1D polyline smoother into a real 2D carriageway + `rock(id).angle` batter stamper + circular hairpin switchback generator (`Q-R5-03`):

| Gate | Metric | Verified Result |
|---|---|---|
| **R5a-A** | 1D `22%` clamp + mass conservation | `paved = 0.1000`, `rail = 0.0300`, `err = 1.02e-10` |
| **R5a-B** | Non-tautological wet-channel bridge (`3` wet cells) | `MasonryArch`, `7.5 m` clearance, `abut_jump = 0.0000 m`, `channel_fill = 0.0 m³` |
| **R5a-C** | Stepped `4 m` quarry + footpath wear | `11,500 m³` exported, `err = 0.00e0` |
| **R5a-D/E** | Forced-steep `atlas_regional_ridge.bin` transect | `0.0813 → 0.0300`, `cut = 444,484 m³`, `fill = 367,123 m³`, `err = 2.75e-8` |
| **R5a-F** | **2D Shale (`30°`) vs Metamorphic (`41°`) batters** | Shale **`64,773 m³` (`480` cells)** vs Meta **`55,097 m³` (`400` cells)**, `err = 4.37e-11` |
| **R5a-G** | **28% escarpment switchbacks (`56 m / 200 m`) + ladder** | **`5` legs**, **`808.4 m`**, **`maxG = 0.0693`**, **`minR = 12.0 m`**, all 5 `CrossingRegime`s |
| **R5a-H** | **Live `atlas_river_local.bin` 2D valley stamp (`y=36`)** | **`0.5071 → 0.0800`**, **`cut = 92,355 m³` (`78` cells)**, **`fill = 16,146 m³` (`17` cells)**, **`wet_fill = 0.0 m³`**, `err = 2.91e-11` |

- **`R5a` BLAKE3:** `e59cf23430a1af0677b23c13469dca578ecb42b8151da578d7feb9c3484eb5a3`
- **Inspect visually:** open [`r5a-earthworks-viewer.html`](r5a-earthworks-viewer.html) (live valley cut/fill heatmap + bridge, longitudinal profile, Shale vs Metamorphic batter slice, and 5-leg hairpin switchback plan).

---

## 2. Track `R6` — Real RK2 Streamlines, Blocks & OBB Parcels (`C2 → C3`)

Replaced the flat `70 m` Cartesian grid in [`r6_morphology.rs`](../prototypes/phase0/src/r6_morphology.rs) with real `TerrainField` sampling, RK2 tensor-field streamline tracing using live `grad_z`, segment planarization, directed half-edge block extraction (with nested-face deduplication), and exact Sutherland–Hodgman recursive OBB parcel subdivision:

| Gate | Metric | Verified Result |
|---|---|---|
| **R6-A/B** | Synthetic valley RK2 → OBB → `R7` | **`1,245` verts, `1,255` edges, `15` blocks, `593` parcels**, heading std **`28.1°`**, **`0` overlaps**, `civic = 19.2` vs `suburban = 5.0` floors, `82` workshops → `82` sawtooth roofs |
| **R6-C** | Live `atlas_river_local.bin` rural moist-bank | `water = 459`, `arable = 3,257`, `watermills = 1`, `submerged = 0` |
| **R6-D/E** | Cross-tile `x = 0` seam & `24 B` budget | `W/E = 295 / 298`, **`exact = true`**, `50k + R7 IR = 2.098 MiB` |
| **R6-F** | Disjoint OBB subdivision & organic headings | `heading_std = 28.1°`, **`overlap_count = 0`** |
| **R6-G** | **Live undulating `atlas_river_local.bin` city + `c_org`** | **`452` verts, `465` edges, `16` blocks, `210` lots**, **`2` distinct `R7` foundations**, **`seam = true`**, `org (0.20) = 24.15°` vs `grid (0.90) = 15.44°` (`-8.71°` error) |

- **`R6` BLAKE3:** `11bd44c3a9d6f1c18f965c281033d51f87d4680a69f3a3c4bd5a541f0db69980`
- **Downstream effect on `R8`:** `sample_bundle()` now packs the real RK2+OBB `1 km` city (`~1,240` lots, `54,792 B` exact wire length verified by `gate_r8_a`).
- **Inspect visually:** open [`r6-morphology-viewer.html`](r6-morphology-viewer.html) (toggle Organic `c_org = 0.20` vs Organized `c_org = 0.90`, `x = 0` seam, rural moist-bank, block outlines, Zone/System/Foundation/Floors coloring, and hover any lot).

---

## 3. Verification Suite

- `cargo clippy --offline --all-targets -- -D warnings` → **0 warnings, 0 errors**.
- `cargo test --offline` → **48 passed, 0 failed**.
- `cargo run --offline --release` → clean across all tracks (`R3` `10 kyr` live `atlas`: `156.32 ms`).
- Both HTML viewers validated via `python3` (valid JSON, zero unresolved placeholders, `0.09 MiB` & `0.18 MiB`).
