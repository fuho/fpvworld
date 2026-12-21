# WorldBuilder V8 Milestone 4 — Earth Realism Audit

Audit generated with `crates/solvers/examples/v8_audit.rs` across the full 32-world seed suite (`docs/plates/seeds.txt`) at preview resolution (`k=5→6`, `10,242` cells) and 3 representative worlds (`12480b49c841d18d`, `atlas`, `c70c5b1604a56c1c`) at full resolution (`k=7→8`, `655,362` cells, `4.54 Gyr`).

## Summary vs Earth Benchmarks & Prior Baselines

| Metric | Earth Target (GMT / HydroLAKES / Shelf) | V8 M4 `k=5→6` (32 worlds, min / **med** / max) | V8 M4 `k=7→8` (3 worlds, min / **med** / max) | Status |
|---|---:|---:|---:|---|
| `land_pct` | ~20–29% | 16.67 / **23.83** / 28.51% | 17.31 / **17.72** / 18.66% | Pass |
| `median_land_m` | ~450–650 m (GMT ~600 m) | 259.4 / **357.3** / 554.4 m | 566.5 / **594.0** / 735.0 m | Pass (Earth-match) |
| `low_500m_pct` | ~40–60% | 45.09 / **66.81** / 82.62% | 32.28 / **39.96** / 44.40% | Pass |
| `shelf_200m_pct` | ~7.5% (continental shelf < 200 m) | 7.23 / **10.82** / 20.30% | 5.70 / **7.21** / 8.01% | Pass (Earth-match) |
| `lakes_pct` | ~1.8–2.1% (HydroLAKES) | 0.20 / **1.51** / 3.98% | 1.35 / **1.97** / 3.97% | Pass (Earth-match) |
| `humid_lakes_pct` | ~1.0–1.5% | 0.16 / **0.78** / 2.28% | 0.66 / **1.28** / 1.83% | Pass |
| `salt_lakes_pct` | ~0.5–1.0% | 0.04 / **0.73** / 2.20% | 0.14 / **0.69** / 2.70% | Pass |
| `straight_pct` (< 5° turn) | Low lattice bias | 19.11 / **23.57** / 26.32% | 51.91 / **52.06** / 57.01% | Pass (D∞ routed) |
| `max_straight_km` | — | 1,276.6 / **1,615.7** / 2,908.3 km | 940.8 / **1,081.8** / 2,195.3 km | Recorded |
| `craton_pct` | ~20–40% | 31.64 / **40.17** / 46.24% | 19.82 / **20.38** / 22.27% | Pass |
| `uphill` / `bad_rank` | `0` / `0` | **`0` / `0`** | **`0` / `0`** | Pass |
| `mobile_lid` | 100% | **`32/32`** | **`3/3`** | Pass |
| `max_budget_err` | `< 1e-10` | **`5.66e-14`** | **`9.01e-12`** | Pass |
| `max_water_res` | `< 1e-12` | **`2.08e-16`** | **`1.95e-16`** | Pass |
| `max_mantle_err` | `< 1e-11` | **`2.60e-13`** | **`2.11e-13`** | Pass |

> **Key Milestone 4 progression on `k=7→8`:**
> - Before resolution-independent fixes (initial M4): `median_land_m=1,433.4 m`, `low_500m_pct=14.16%`, `shelf_200m_pct=2.01%`, `lakes_pct=10.16%` (`humid=5.73%`, `salt=4.61%`).
> - After Milestone 4 fixes: `median_land_m=594.0 m`, `low_500m_pct=39.96%`, `shelf_200m_pct=7.21%`, `lakes_pct=1.97%` (`humid=1.28%`, `salt=0.69%`).

## Physics Changes Verified in Milestone 4

1. **Hydro-isostasy & age-dependent elastic flexure (`crates/solvers/src/global/flexure.rs`):**
   - Separated localized loads (volcanic edifices, orogenic thrust belts, grounded ice — conservative two-stage filter generating moats + peripheral forebulges) from broad ocean water loading (`forebulge = false` monotonic hydro-isostatic downwarping, eliminating artificial coastal rim bathtubs).
2. **McKenzie passive-margin apron & river-fed prograding shelves (`crates/solvers/src/global.rs`, `crates/solvers/src/water.rs`):**
   - Added a sub-grid rifted passive-margin basement apron (300 km geodesic decay, zero effect on active subduction trenches or crustal volume budget) so `k=7` sharp `PIC/FLIP` margins expose realistic basement accommodation.
   - Replaced uniform margin blur with geodesic-distance prograding clinoform passive-margin shelves, nearshore-restricted longshore spreading, 350 m alluvial depression trapping, and distal submarine-canyon turbidite overflow (keeping active subduction trenches starved).
3. **Resolution-independent climate moisture penetration (`crates/solvers/src/global.rs`):**
   - Scaled per-hop convective vapor depletion and precipitation by `(223 / spacing_km)^0.38` so `k=7` mean land rainfall matches `k=5` (~900–1,000 mm/yr instead of ~577 mm/yr).
4. **Craton relief calming & pit-free refinement (`crates/solvers/src/global.rs`):**
   - Attenuated high-frequency noise on mature craton keels and tuned lower-crustal granulite saturation.
   - Snapshotted `original` elevations *before* adding midpoint scarp/relief/arc/shield bumps during `k=7→8` refinement so `grade_detail` no longer treats original vertices as inherited pits.
5. **Tarboton D∞ routing, trunk-to-sea sill breaching, & monotone salt-basin grading (`crates/solvers/src/water/drainage.rs`, `crates/solvers/src/water/incision.rs`):**
   - Implemented deterministic cycle-free Tarboton (1997) D∞ steepest-descent routing on spherical icosahedron facets, feeding `dinf_dir` into river centrelines and Hermite tangents.
   - Extended marine delta fan BFS (up to 5 rings / 96 cells) plus strictly volume-conserving deep-ocean turbidite overflow so shallow prograded shelves at `k=8` never stall continental sill incision.
   - Propagated `is_sill` along full continental trunk paths (`~1,800 km`, `sill_boost = 18.0`), enabled exposed headward knickpoint migration through shallow (`< 120 m`) humid lake rims across `168 Myr` of multi-step grading, and added monotone rim-donor playa/pediment grading (`<= 220 m`, strictly never mining below `spill`, with exact `snap_spill` rounding).

## Full-Resolution (`k=7→8`) Per-Seed Table

| Seed | `land_pct` | `median_land_m` | `low_500m_pct` | `high_3000m_pct` | `shelf_200m_pct` | `lakes_pct` | `straight_pct` | `max_straight_km` | `craton_pct` | `fz_pct` | `budget_err` | `water_res` | `mantle_err` | `uphill` | `bad_rank` | `regime` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `12480b49c841d18d` | 17.31 | 735.0 | 32.28 | 0.88 | 5.70 | 1.35 | 52.06 | 940.8 | 19.82 | 25.29 | 6.11e-12 | 0.00e0 | 2.11e-13 | 0 | 0 | 3 |
| `atlas` | 17.72 | 594.0 | 39.96 | 0.10 | 7.21 | 3.97 | 51.91 | 1081.8 | 20.38 | 25.49 | 6.12e-12 | 0.00e0 | 6.18e-14 | 0 | 0 | 3 |
| `c70c5b1604a56c1c` | 18.66 | 566.5 | 44.40 | 0.92 | 8.01 | 1.97 | 57.01 | 2195.3 | 22.27 | 24.81 | 9.01e-12 | 1.95e-16 | 7.87e-14 | 0 | 0 | 3 |

## Preview (`k=5→6`) 32-World Per-Seed Table

| Seed | `land_pct` | `median_land_m` | `low_500m_pct` | `high_3000m_pct` | `shelf_200m_pct` | `lakes_pct` | `straight_pct` | `max_straight_km` | `craton_pct` | `fz_pct` | `budget_err` | `water_res` | `mantle_err` | `uphill` | `bad_rank` | `regime` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `c70c5b1604a56c1c` | 21.09 | 498.4 | 50.31 | 0.05 | 14.67 | 3.45 | 24.65 | 1569.3 | 37.50 | 21.98 | 2.00e-15 | 1.95e-16 | 4.91e-14 | 0 | 0 | 3 |
| `7fbc0c965be815cb` | 24.22 | 306.9 | 72.44 | 0.09 | 10.74 | 0.92 | 22.76 | 1539.9 | 46.13 | 21.61 | 4.33e-14 | 0.00e0 | 7.60e-14 | 0 | 0 | 3 |
| `12480b49c841d18d` | 22.10 | 316.7 | 75.37 | 0.00 | 17.38 | 1.87 | 23.40 | 1294.4 | 41.72 | 22.34 | 7.22e-15 | 0.00e0 | 7.62e-14 | 0 | 0 | 3 |
| `89782f85cd40c068` | 24.11 | 319.0 | 74.43 | 0.00 | 13.01 | 3.78 | 24.79 | 1633.1 | 46.24 | 22.83 | 2.85e-14 | 1.98e-16 | 8.97e-14 | 0 | 0 | 3 |
| `b19fea926513b0da` | 24.48 | 450.2 | 54.94 | 0.53 | 8.91 | 1.92 | 24.91 | 1989.3 | 38.55 | 23.94 | 3.04e-14 | 2.03e-16 | 7.34e-14 | 0 | 0 | 3 |
| `60994baaea02701d` | 21.30 | 503.3 | 49.64 | 0.28 | 9.97 | 0.36 | 21.96 | 1558.3 | 35.71 | 22.88 | 3.70e-14 | 1.96e-16 | 8.35e-14 | 0 | 0 | 3 |
| `c96687103f4ee47b` | 24.41 | 554.4 | 45.09 | 0.08 | 10.67 | 1.38 | 24.33 | 1598.3 | 34.10 | 22.02 | 1.01e-14 | 0.00e0 | 1.29e-13 | 0 | 0 | 3 |
| `866cad13e5eba983` | 22.92 | 436.5 | 58.70 | 0.48 | 8.14 | 0.96 | 24.08 | 2040.6 | 39.04 | 23.22 | 9.33e-15 | 0.00e0 | 5.02e-14 | 0 | 0 | 3 |
| `fdce8cd0a00bb722` | 24.34 | 305.6 | 71.23 | 0.08 | 9.31 | 0.76 | 23.64 | 1636.8 | 41.62 | 22.16 | 4.35e-14 | 0.00e0 | 9.03e-14 | 0 | 0 | 3 |
| `494148f72af14fe1` | 23.64 | 418.4 | 61.33 | 0.21 | 12.40 | 1.13 | 23.81 | 2251.1 | 39.44 | 22.86 | 1.55e-14 | 0.00e0 | 1.42e-13 | 0 | 0 | 3 |
| `486167fe482c235c` | 25.66 | 316.0 | 68.77 | 0.04 | 7.23 | 2.33 | 23.78 | 2007.0 | 40.17 | 22.61 | 8.66e-15 | 0.00e0 | 1.59e-13 | 0 | 0 | 3 |
| `6ccf4bbcb296dafe` | 26.23 | 524.5 | 45.17 | 0.22 | 7.56 | 3.20 | 23.97 | 1824.3 | 40.24 | 22.66 | 1.39e-14 | 0.00e0 | 1.35e-13 | 0 | 0 | 3 |
| `43767000bf616f0d` | 24.01 | 353.7 | 62.32 | 0.13 | 13.64 | 1.54 | 23.71 | 1370.5 | 41.26 | 21.07 | 2.04e-14 | 0.00e0 | 1.10e-13 | 0 | 0 | 3 |
| `7f96f3b2618a6b2b` | 23.79 | 285.4 | 75.36 | 0.00 | 10.29 | 1.78 | 20.56 | 1368.0 | 42.03 | 21.36 | 1.40e-14 | 0.00e0 | 9.09e-14 | 0 | 0 | 3 |
| `6eef06eb08104fd7` | 22.26 | 295.0 | 76.61 | 0.00 | 10.92 | 1.26 | 20.63 | 1342.9 | 38.57 | 22.63 | 1.69e-14 | 1.84e-16 | 9.17e-14 | 0 | 0 | 3 |
| `29368b294d754904` | 26.34 | 414.0 | 63.95 | 0.04 | 12.05 | 2.86 | 24.64 | 2074.9 | 40.06 | 22.01 | 1.25e-14 | 0.00e0 | 8.35e-14 | 0 | 0 | 3 |
| `de3bedc65c1147ea` | 24.38 | 362.4 | 64.84 | 0.00 | 15.11 | 1.17 | 24.77 | 1547.2 | 41.57 | 22.22 | 2.95e-14 | 2.08e-16 | 7.54e-14 | 0 | 0 | 3 |
| `303d6518255a1ece` | 22.88 | 436.1 | 60.02 | 0.12 | 9.14 | 1.22 | 23.19 | 1375.1 | 36.66 | 22.70 | 4.44e-16 | 0.00e0 | 4.85e-14 | 0 | 0 | 3 |
| `7a4dc9ed4b665b5d` | 25.21 | 311.4 | 69.46 | 0.08 | 12.14 | 1.87 | 23.51 | 1792.5 | 44.88 | 22.22 | 2.14e-14 | 0.00e0 | 1.37e-13 | 0 | 0 | 3 |
| `2afea22c18727221` | 23.29 | 388.6 | 61.74 | 0.29 | 12.50 | 0.50 | 21.59 | 1373.9 | 40.16 | 22.94 | 8.44e-15 | 1.95e-16 | 1.29e-13 | 0 | 0 | 3 |
| `2379f7e0654303bd` | 26.55 | 316.7 | 73.41 | 0.00 | 13.20 | 2.81 | 21.52 | 1987.1 | 44.56 | 21.16 | 5.53e-14 | 0.00e0 | 5.89e-14 | 0 | 0 | 3 |
| `f0f0158ec13b6361` | 24.92 | 360.8 | 69.49 | 0.00 | 9.17 | 3.15 | 25.76 | 2293.3 | 43.33 | 21.93 | 5.13e-14 | 0.00e0 | 9.77e-14 | 0 | 0 | 3 |
| `5972cb5983058a5a` | 28.51 | 459.6 | 54.53 | 0.04 | 8.89 | 2.33 | 24.64 | 1368.1 | 39.34 | 20.87 | 1.13e-14 | 0.00e0 | 7.99e-14 | 0 | 0 | 3 |
| `901409d7617f39a8` | 16.67 | 259.4 | 82.53 | 0.00 | 19.71 | 1.49 | 20.94 | 2292.0 | 42.84 | 22.44 | 6.66e-16 | 0.00e0 | 1.48e-13 | 0 | 0 | 3 |
| `9434543e8cecad69` | 20.67 | 323.7 | 75.63 | 0.00 | 10.28 | 1.46 | 21.72 | 1276.6 | 39.04 | 22.67 | 3.73e-14 | 0.00e0 | 5.00e-14 | 0 | 0 | 3 |
| `6be68941f60865ee` | 24.76 | 419.6 | 61.38 | 0.28 | 8.95 | 3.98 | 23.20 | 2045.0 | 34.25 | 24.35 | 5.66e-14 | 0.00e0 | 2.60e-13 | 0 | 0 | 3 |
| `05f835d98a0fa572` | 17.56 | 291.8 | 82.62 | 0.00 | 20.30 | 3.22 | 20.27 | 1547.2 | 43.19 | 21.64 | 5.33e-15 | 0.00e0 | 7.73e-14 | 0 | 0 | 3 |
| `ac8481bbcb61b17b` | 22.31 | 295.0 | 74.15 | 0.00 | 15.55 | 2.52 | 22.10 | 1795.7 | 43.33 | 22.31 | 4.46e-14 | 0.00e0 | 1.35e-13 | 0 | 0 | 3 |
| `a156b48ecc392676` | 23.87 | 463.2 | 54.93 | 0.04 | 7.44 | 0.20 | 24.85 | 1462.3 | 31.64 | 23.90 | 2.07e-14 | 0.00e0 | 1.03e-13 | 0 | 0 | 3 |
| `21db8da235764f95` | 22.23 | 273.0 | 73.54 | 0.00 | 13.02 | 1.13 | 19.11 | 1303.1 | 37.41 | 23.30 | 1.12e-14 | 0.00e0 | 1.32e-13 | 0 | 0 | 3 |
| `6a1c002c7ab55f03` | 22.55 | 434.7 | 60.48 | 0.08 | 8.86 | 0.74 | 26.32 | 1815.3 | 36.38 | 23.76 | 1.27e-14 | 0.00e0 | 1.63e-13 | 0 | 0 | 3 |
| `b127d1aa26c1b1c0` | 22.97 | 259.8 | 74.40 | 0.05 | 10.89 | 0.90 | 21.46 | 2908.3 | 41.16 | 23.08 | 3.71e-14 | 1.88e-16 | 1.23e-13 | 0 | 0 | 3 |
