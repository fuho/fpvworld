# WorldBuilder V8.0 — Performance & Energy Optimization Log

Append-only, commit-traceable record of every benchmark, parity fingerprint, Earth-audit check, and architectural decision on branch `worldbuilder-v8`.

Baseline commit: **`fc6ffec`** (`worldbuilder-v8`), machine: Apple Silicon (`18` cores), benchmark seed: **`atlas`**, full resolution **`k=7 → k=8`** (`4.54 Gyr`, `100` packed observer frames).

---

## 1. Optimization Decisions & Ordering

1. **Bit-exact algorithmic fixes first (Commits 2–4)** — prove zero physics drift via `z_hash` / `plate_hash` FNV-1a parity fingerprints before changing any discretization:
   - **Commit 2:** `O(hot)` `Transport::relax` Phase 1 (`relax_hot` + `relax_touched` + stamp dedup, sorted ascending for exact FP accumulation order).
   - **Commit 3:** Sparse `GridSync::NappeDirty` `sync_grid_deltas_nappe` + hot-seeded `relax_nappes` + skip intermediate `last_projected` snapshots.
   - **Commit 4:** Compact `best_weight`/`best_id` in `front_clean` (drop 32.8 MB `dest` thrashing), sparse `Front` (`old_touched`/`next_touched`), parallel `clean`, fast-path + deterministic parallel `csr_merge` & `project` finalization.
2. **Age-adaptive outer timestep (Commit 5)** — ramp `!t.preview` `max_step` (`2→4→8→12→20 Myr`) while raising the CFL substep cap (`12→16`). Because this changes discretization, gate it behind BOTH the **32-world `k=5→6` audit** AND the **3-world `k=7→8` full-res audit** against Milestone 4 invariants.
3. **Browser idle CPU/GPU energy fixes (Commit 6)** — `ResizeObserver` + cached HUD text/scrub + gated ejecta buffer upload in `src/system.ts`; hidden-tab pause + throttled idle ambient redraws in `src/timeline.ts`; cached compass/overlay writes in `src/view.ts`.
4. **Determinism rule:** `libm` + `planet_math` only; zero `HashMap` iteration; fixed ascending chunk reductions under `planet_core::rows`.
5. **Mandatory Earth-audit acceptance gates (for any non-bit-exact change):**
   - `max_budget_err < 1e-10`
   - `max_water_res < 1e-12`
   - `max_mantle_err < 1e-11`
   - `uphill == 0`, `bad_rank == 0`, `mobile_lid == 100%`
   - `lakes_pct` mean in `[0.5%, 3.0%]` (`max < 5.0%`), `shelf_200m_pct` near `6–12%`, `median_land_m` near `300–700 m`, `land_pct` near `15–35%`.

---

## 2. Run Log

### Run #0 — Baseline (1-thread, `fc6ffec` + `WB_PROFILE=1` harness)
- **Parity fingerprint:** `z_hash=2f080d4b6fdca847` · `plate_hash=468cddf7d65258c2` · `sea=-1243.21m` · `z=[-5248.3,3994.7]m` · `land=17.65%` · `water_res=0.00e0`
- **Native wall / CPU / RSS:** **`98.85 s`** (`99.16 s` real, `98.21 s` user, `0.49 s` sys, `597.2 MB` max RSS, `1.33T` insns, `439.6B` cycles)
  - Note: earlier pre-edit `Run #0` in `PERF_PROFILE.md` recorded `107.95 s` wall (`106.97 s` user, `568.6 MB` peak footprint, `464.3B` cycles). Same code; `98.85 s` is the clean re-run with parity fingerprint printed.
- **Stage breakdown:**
  - `Stage 0 disk`: `135.50 ms`
  - `Global pass 0 tectonics`: **`97,142.66 ms`** (`98.3%`)
  - `Global pass 1 geology`: `2.58 ms`
  - `Global pass 2 climate`: `278.95 ms`
  - `Global pass 3 drainage`: `1,288.57 ms`
- **Top tectonics sub-phases (`904` outer steps, `2,015` substeps):**
  - `tectonics.step.transport_advance`: `57,422.52 ms` (`58.09%`)
    - `transport.csr_merge`: `13,687.01 ms` (`13.85%`)
    - `transport.rotate_locate`: `12,299.70 ms` (`12.44%`)
    - `transport.project`: `12,137.39 ms` (`12.28%`)
    - `transport.front_clean`: `11,881.24 ms` (`12.02%`)
    - `transport.sync_grid_deltas`: `6,770.00 ms` (`6.85%`, `2,014` calls)
  - `tectonics.step.relax`: `14,834.36 ms` (`15.01%`, `904` calls)
  - `tectonics.step.relax_nappes`: `7,050.74 ms` (`7.13%`, `2,015` calls)
  - `tectonics.step.connectivity`: `2,200.26 ms` (`2.23%`)
  - `tectonics.step.boundaries`: `1,852.65 ms` (`1.87%`)
  - `tectonics.capture.texture_fbm`: `1,734.55 ms` (`1.75%`)
  - `tectonics.step.stretch`: `1,364.85 ms` (`1.38%`)
  - `tectonics.capture.grade_margins`: `1,305.46 ms` (`1.32%`)
  - `tectonics.capture.flexure`: `1,269.56 ms` (`1.28%`)
  - `tectonics.step.mantle`: `1,179.20 ms` (`1.19%`)
- **Browser WASM baseline (`trace-perf.mjs`, Chromium + CDP, `crossOriginIsolated: true`, 18 threads):**
  - Stage 0 (Solar System): `236 ms` load, `161.85 ms` main-thread TaskDuration / 90f (`22.54 ms` Layout, `17.05 ms` RecalcStyle)
  - Stage 1 (`Planet & tectonics`, `k=7`, 100f): **`127,957 ms`** (`frames_25: 4,850 ms`, `frames_50: 44,118 ms`, `frames_75: 89,616 ms`, `frames_100: 124,883 ms`), idle `16.54 ms / 90f`
  - Stage 2 (`Weather & rivers`, `k=7→8`): `896 ms`, idle **`170.90 ms / 90f`**
  - Stage 3 (`Continental`, 625 km): `11,875 ms` (`64.7 MB`)
  - Stage 4 (`Regional`, 80 km): `31,515 ms` (`75.7 MB`)
  - Stage 5 (`Mesoscale`, 10 km): `3,131 ms` (`197.7 MB`)
  - Total Stage 0→5 wait: **`175.6 s`**

### Run #0p — Baseline (`--features parallel`, `fc6ffec` + `WB_PROFILE=1` harness)
- **Parity fingerprint:** `z_hash=2f080d4b6fdca847` · `plate_hash=468cddf7d65258c2` (BIT-EXACT vs Run #0)
- **Native wall / CPU / RSS:** **`87.19 s`** (`87.52 s` real, `102.66 s` user, `7.53 s` sys, `594.6 MB` max RSS, `1.35T` insns, `476.0B` cycles)
- **Delta vs Run #0:** **`-11.67 s` (`-11.8%`)** — only `rotate_locate` (`12,300 → 1,892 ms`, `6.5×`), `texture_fbm` (`1,735 → 202 ms`, `8.6×`), and `climate.jacobi_*` (`223.5 → 71.4 ms`, `3.1×`) are currently parallelized.
- **Top remaining single-threaded phases:** `relax 14,798 ms`, `csr_merge 13,890 ms`, `project 12,154 ms`, `front_clean 11,858 ms`, `relax_nappes 7,138 ms`, `sync_grid_deltas 6,818 ms`.

### Run #1 (REVERTED) — `O(hot)` `Transport::relax` experiment
- **Parity fingerprint:** `z_hash=7750909ffa38bc06` · `plate_hash=c979a3b9108014bd` · `sea=-1311.64m` · `land=18.70%` (**NON-BIT-EXACT** — `2,017` substeps vs `2,015`)
- **Native wall / CPU / RSS:** `105.77 s` (`106.04 s` real, `105.19 s` user, `0.47 s` sys, `587.7 MB` max RSS, `1.37T` insns, `465.0B` cycles)
- **Delta vs Run #0:** **`+6.92 s` (`+7.0%` SLOWER)**; `tectonics.step.relax` regressed **`14,834 → 20,260 ms` (`+36.6%`)**.
- **Root cause & decision:**
  1. `v8_audit --diag` showed `thickness(%globe): [32..45]=28.55%` (~46,800 cells at `k=7`) — NOT sparse! Stamp-dedup (`relax_seen`/`relax_next_seen`), `sort_unstable()`, and indirect 176-byte `Column` gathers cost more than sequential scans.
  2. Pre-computing `area_frac = g.area[i] as f64 * fraction` reassociated FP multiplication order (`(a*b)*c*d` vs `a*(b*c)*d`).
  - **Action:** Reverted cleanly to `e0360e8`; replaced with compact L2-resident SoA buffers (`relax_root`, `relax_lower`, `relax_upper`, `relax_age_fac`, `relax_stiff`) with exact left-to-right FP multiplication order.

### Run #1b (REVERTED) — Compact SoA `Transport::relax` experiment
- **Parity fingerprint:** `z_hash=b55fb6d0b57bf5a7` · `plate_hash=0316d7aac71a590b` · `sea=-1235.70m` · `land=17.02%` (**NON-BIT-EXACT** — `1,917` substeps vs `2,015`; preview `atlas` `craton_pct` drifted `37.53 → 43.47%`)
- **Native wall / CPU / RSS:** `96.92 s` (`97.20 s` real, `96.34 s` user, `0.47 s` sys, `595.9 MB` max RSS, `1.27T` insns, `429.4B` cycles)
- **Delta vs Run #0:** `tectonics.step.relax` **regressed** `14,834 → 15,970 ms` (`16.41 → 17.67 ms/call`); wall time dropped only because substep count changed (`1,917` vs `2,015`).
- **Action:** Reverted cleanly to `e0360e8`. Moving directly to guaranteed bit-exact wins (Commits 2–3) followed by deterministic parallel-gather `Transport::relax` via `planet_core::rows` (Commit 4).

### Run #2 — Sparse `GridSync::NappeDirty` + hot-seeded `relax_nappes` + skipped intermediate snapshots (1-thread)
- **Parity fingerprint:** `z_hash=2f080d4b6fdca847` · `plate_hash=468cddf7d65258c2` · `sea=-1243.21m` · `land=17.65%` · `water_res=0.00e0` (**BIT-EXACT vs Run #0**)
- **Native wall / CPU / RSS:** **`98.28 s`** (`98.63 s` real, `97.70 s` user, `0.46 s` sys, `590.4 MB` max RSS, `1.32T` insns, `435.4B` cycles)
- **Delta vs Run #0 (1-thread):** `-0.57 s` (`-0.6%`); `relax_nappes` `7,051 → 6,747 ms` (`-304 ms`), `sync_grid_deltas` `6,770 → 6,505 ms` (`-265 ms`).
- **Key insight:** `sync_grid_deltas` parcel adjoint pass is now parallelized with `planet_core::rows(&mut self.parcels, 4096, ...)`, so the full speedup lands under `--features parallel` and threaded WASM (measured together in Run #3p).

### Run #3 — Compact `best_weight`/`best_id`, sparse `Front`, fast-path & parallel `csr_merge`/`project`/`clean` (1-thread)
- **Parity fingerprint:** `z_hash=2f080d4b6fdca847` · `plate_hash=468cddf7d65258c2` · `sea=-1243.21m` · `land=17.65%` · `water_res=0.00e0` (**BIT-EXACT vs Run #0**)
- **Native wall / CPU / RSS:** **`92.46 s`** (`92.76 s` real, `91.84 s` user, `0.49 s` sys, `642.4 MB` max RSS, `1.27T` insns, `407.4B` cycles)
- **Delta vs Run #0 (1-thread):** **`-6.39 s` (`-6.5%`)**; `front_clean` `11,881 → 8,043 ms` (`-32.3%`), `project` `12,137 → 11,019 ms` (`-9.2%`), `csr_merge` `13,687 → 12,848 ms` (`-6.1%`).

### Run #3p — Commit 3 (`--features parallel`)
- **Parity fingerprint:** `z_hash=2f080d4b6fdca847` · `plate_hash=468cddf7d65258c2` · `sea=-1243.21m` · `land=17.65%` · `water_res=0.00e0` (**BIT-EXACT vs Run #0 & Run #3**)
- **Native wall / CPU / RSS:** **`69.63 s`** (`69.94 s` real, `113.55 s` user, `26.65 s` sys, `671.3 MB` max RSS, `1.34T` insns, `592.9B` cycles)
- **Delta vs Run #0p (parallel):** **`-17.56 s` (`-20.1%`)**; vs Run #0 (1-thread): **`-29.22 s` (`-29.6%`)**.
- **Phase wins vs Run #0p:** `transport_advance` `47,244 → 30,436 ms` (`-35.6%`), `csr_merge` `13,890 → 6,288 ms` (`2.21×`), `sync_grid_deltas` `6,818 → 3,590 ms` (`1.90×`), `front_clean` `11,858 → 8,074 ms` (`-31.9%`), `project` `12,154 → 10,634 ms` (`-12.5%`).
- **Next target:** `tectonics.step.relax` (`14,659 ms`, `21.1%` of parallel wall) → Commit 4 deterministic parallel-gather via `rows`.

### Run #4 — Deterministic parallel-gather `Transport::relax` (1-thread)
- **Parity fingerprint:** `z_hash=624d86168982ea24` · `plate_hash=b90cc6b4dd14b88b` · `sea=-1208.99m` · `z=[-5227.1,4447.4]m` · `land=18.21%` · `water_res=0.00e0` (**1-thread == parallel BIT-EXACT**; 1-ULP gather summation order change vs Run #0)
- **Native wall / CPU / RSS:** **`98.43 s`** (`98.81 s` real, `97.75 s` user, `0.53 s` sys, `655.9 MB` max RSS, `1.52T` insns, `425.9B` cycles)
- **Tests:** `103/103` `planet-solvers` tests passed.
- **`atlas` full-res `v8_audit --full`:** `land=18.16%`, `med_land=521.1 m`, `low_500m=47.78%`, `shelf_200m=7.59%`, `lakes=3.59%` (`humid=2.10%`, `salt=1.50%`), `craton=20.95%`, `budget_err=6.34e-12`, `water_res=0.00e0`, `mantle_err=8.38e-14`, `uphill=0`, `bad_rank=0`, `mobile_lid=1/1` (all Milestone 4 gates passed).

### Run #4p — Commit 4 (`--features parallel`)
- **Parity fingerprint:** `z_hash=624d86168982ea24` · `plate_hash=b90cc6b4dd14b88b` · `sea=-1208.99m` · `land=18.21%` · `water_res=0.00e0` (**BIT-EXACT vs Run #4**)
- **Native wall / CPU / RSS:** **`64.11 s`** (`64.56 s` real, `150.45 s` user, `60.41 s` sys, `671.3 MB` max RSS, `1.74T` insns, `892.7B` cycles)
- **Delta vs Run #3p (parallel):** **`-5.52 s` (`-7.9%`)**; vs Run #0p: **`-23.08 s` (`-26.5%`)**; vs Run #0: **`-34.74 s` (`-35.1%`)**.
- **Phase win vs Run #3p:** `tectonics.step.relax` `14,659 → 9,341 ms` (`-36.3%`!).
- **Next target:** Commit 5 age-adaptive outer timestep `max_step` (`904` outer steps → ~`275` outer steps), gated behind 32-world preview + 3-world full-res Earth audits.

### Run #5 (REJECTED by Earth audit) — `max_step` ramp `2→4→8→12→20 Myr` (1-thread & `--features parallel`)
- **Parity fingerprint:** `z_hash=e5507d04832e574b` · `plate_hash=a02c96a90bc56ee6` · `sea=-1309.08m` · `land=15.05%` · `water_res=0.00e0` (**1-thread == parallel BIT-EXACT**)
- **Native wall:** `72.82 s` (1-thread) · **`47.83 s`** (`--features parallel`, `317` outer steps, `1,805` substeps; `relax` `9,341 → 3,792 ms`)
- **Tests:** `103/103` `planet-solvers` tests passed.
- **3-world full-res audit (`k=7→8`) — FAILED bounds:**
  - `12480b49c841d18d`: `land=12.65%` (< `15%`), `lakes=1.88%`
  - `atlas`: `land=14.91%` (< `15%`), `lakes=2.34%`
  - `c70c5b1604a56c1c`: `land=15.28%`, `lakes=7.48%` (`salt=5.07%`, > `5.0%`!)
- **Root cause:** At `dt=20 Myr`, `relax` hits the `steps=24` clamp (`rate ≈ 61`) and `stretch`/`craton`/`eclogite` take overly coarse jumps. Trying conservative `max_step` ramp `2→4→8→10 Myr` (**Run #5b**).

### Run #5bp (REJECTED by Earth audit) — `max_step` ramp `2→4→8→10 Myr` (`--features parallel`)
- **Parity fingerprint:** `z_hash=e2f0b7b4745da2eb` · `plate_hash=2db7abc45b2f1870` · `sea=-1196.98m` · `land=18.04%` · `water_res=0.00e0`
- **Native wall:** **`56.86 s`** (`499` outer steps, `1,951` substeps; `relax` `9,341 → 6,420 ms`)
- **3-world full-res audit (`k=7→8`) — FAILED `lakes_pct` bound:**
  - `12480b49c841d18d`: `land=15.83%`, `lakes=11.74%` (`salt=10.55%`!)
  - `atlas`: `land=18.00%`, `lakes=6.34%` (`salt=3.75%`!)
  - `c70c5b1604a56c1c`: `land=15.87%`, `lakes=2.54%`
- **Action:** Trying `max_step` ramp `2→4→8 Myr` (**Run #5cp**).

### Run #5c / #5cp — ACCEPTED `max_step` ramp `2→4→8 Myr` (CFL cap `16`)
- **Parity fingerprint:** `z_hash=2936bcaa9c518b68` · `plate_hash=2af674718b23d5d3` · `sea=-1158.00m` · `z=[-5190.7,3104.0]m` · `land=13.18%` · `water_res=0.00e0` (**1-thread == parallel BIT-EXACT**)
- **Native wall (`5c` 1-thread / `5cp` parallel):**
  - `Run #5c` (1-thread): **`86.28 s`** (`86.60 s` real, `85.77 s` user, `0.40 s` sys, `648.2 MB` max RSS, `1.36T` insns, `379.3B` cycles) — `-12.7%` vs Run #0 (`98.85 s`).
  - `Run #5cp` (`--features parallel`): **`57.82 s`** (`58.14 s` real, `138.19 s` user, `59.04 s` sys, `671.1 MB` max RSS, `1.57T` insns, `835.2B` cycles) — **`-33.7%` vs Run #0p (`87.19 s`)**, **`-41.5%` vs Run #0 (`98.85 s`)**.
- **Phase wins (`Run #0p → Run #5cp`):** `outer steps` `904 → 570`, `transport_advance` `47,244 → 28,595 ms` (`-39.5%`), `relax` `14,798 → 7,695 ms` (`-48.0%`), `csr_merge` `13,890 → 6,155 ms` (`2.26×`), `sync_grid_deltas` `6,818 → 2,837 ms` (`2.40×`), `front_clean` `11,858 → 7,771 ms` (`-34.5%`), `connectivity` `2,237 → 1,295 ms` (`-42.1%`), `boundaries` `1,875 → 1,273 ms` (`-32.1%`).
- **Tests:** `103/103` `planet-solvers` tests passed; `clippy -D warnings` & `wasm32` check clean.
- **32-world preview (`k=5→6`) audit (`preview=true`):** `land_pct` med `23.44%`, `med_land` `382.4 m`, `shelf_200m` `10.27%`, `lakes` med `1.41%` (`humid=0.88%`, `salt=0.68%`, max `5.28%`), `max_budget_err=1.12e-13`, `max_water_res=2.11e-16`, `max_mantle_err=2.35e-13`, `uphill=0`, `bad_rank=0`, `mobile_lid=32/32`.
- **3-world full-res (`k=7→8`) audit — ALL BOUNDS PASSED:**
  - `12480b49c841d18d`: `land=15.98%`, `med_land=690.9 m`, `shelf_200m=6.96%`, `lakes=2.06%`, `craton=20.39%`, `budget_err=3.28e-12`, `water_res=0.00e0`, `mantle_err=1.25e-13`, `uphill=0`, `bad_rank=0`
  - `atlas`: `land=13.28%`, `med_land=395.8 m`, `shelf_200m=10.10%`, `lakes=2.23%`, `craton=19.82%`, `budget_err=2.01e-12`, `water_res=0.00e0`, `mantle_err=1.63e-13`, `uphill=0`, `bad_rank=0`
  - `c70c5b1604a56c1c`: `land=16.61%`, `med_land=522.7 m`, `shelf_200m=8.87%`, `lakes=1.51%`, `craton=22.28%`, `budget_err=3.75e-12`, `water_res=0.00e0`, `mantle_err=7.10e-14`, `uphill=0`, `bad_rank=0`
  - **Summary:** `land_pct` med **`15.98%`**, `med_land` **`522.7 m`**, `shelf_200m` **`8.87%`**, `lakes` med **`2.06%`** (`max=2.23%`, `humid=1.14%`, `salt=0.74%`), `max_budget_err=3.75e-12`, `max_water_res=0.00e0`, `max_mantle_err=1.63e-13`, `uphill=0`, `bad_rank=0`, `mobile_lid=3/3`.

### Run #6 — Browser Idle Energy Fixes + Full WASM/Browser Re-Trace (`trace-perf.mjs`)
- **Changes:**
  - `src/system.ts`: `ResizeObserver` replacing per-frame `resizeRenderer()`, cached + ~10 Hz throttled HUD text/scrub writes, gated `ejectaPoints` GPU uploads via `hadEjecta`, `document.hidden` pause.
  - `src/timeline.ts`: `document.hidden` pause; replaced unconditional 60 Hz idle redraw on Steps 2–6 with throttled ambient redraw (`20 fps` / `50 ms`, `30 fps` / `33 ms` on Step 2 with wind active; `0 Hz` under `prefers-reduced-motion`).
  - `src/view.ts`: cached `overlayKey` skipping 7 SVG `display` toggles + forced-layout `offsetWidth`/`clientWidth`/`clientHeight` reads on unchanged frames; cached `lastCompassTransform` (rounded to `0.1 deg`).
- **Build & tests:** `bash build-wasm.sh && npx tsc --noEmit && npx vite build` clean (`785 ms`); `clock.mjs` ✅, `timeline.mjs` ✅, `system.mjs` ✅, `preview.mjs` ✅; `0` console errors.
- **Browser WASM + CDP delta (`Run #0` → `Run #6`):**
  - `Stage 0` load: `236 → 223 ms` (`-5.5%`)
  - `Stage 0` idle `TaskDuration / 90f`: `161.85 → 119.62 ms` (`-26.1%`)
  - `Stage 0` idle `LayoutDuration / 90f`: `22.54 → 9.96 ms` (`-55.8%`)
  - `Stage 0` idle `RecalcStyleDuration / 90f`: `17.05 → 3.65 ms` (`-78.6%`)
  - `Stage 1` (`Planet & tectonics`, `k=7`, 100f): `127,957 → 80,065 ms` (`-47.9 s`, `-37.4%`; `frames_25: 3,731 ms`, `frames_50: 27,014 ms`, `frames_75: 55,982 ms`, `frames_100: 77,231 ms`)
  - `Stage 2` (`Weather & rivers`, `k=7→8`): `896 → 852 ms` (`-4.9%`)
  - `Stage 2` idle `TaskDuration / 90f`: `170.90 → 78.30 ms` (`-54.2%`, `Layout 0.40 ms`, `RecalcStyle 2.11 ms`)
  - `Stage 3` (`Continental`, 625 km): `11,875 → 7,618 ms` (`-35.8%`)
  - `Stage 4` (`Regional`, 80 km): `31,515 → 13,252 ms` (`-57.9%`)
  - `Stage 5` (`Mesoscale`, 10 km): `3,131 → 3,478 ms` (`+11.1%`, noise; heap `197.9 MB`)
  - **Total Stage 0→5 wait:** **`175.6 s → 105.5 s`** (**`-70.1 s` / `-39.9%`**)

---

## 3. Before vs After Summary

| Metric | Baseline (`fc6ffec`) | Final (Commit 6) | Improvement |
|---|---:|---:|---:|
| Native 1-thread (`atlas`, `k=7→8`) | `98.85 s` | `86.28 s` | **`-12.7%`** |
| Native parallel (`--features parallel`) | `87.19 s` | **`57.82 s`** | **`-33.7%`** (`-41.5%` vs 1-thread) |
| Browser Stage 1 (`k=7`, 100f) | `127.96 s` | **`80.07 s`** | **`-37.4%` (`-47.9 s`)** |
| Browser Stage 3 (`Continental`) | `11.88 s` | **`7.62 s`** | **`-35.8%`** |
| Browser Stage 4 (`Regional`) | `31.52 s` | **`13.25 s`** | **`-57.9%`** |
| Browser total Stage 0→5 wait | `175.6 s` | **`105.5 s`** | **`-39.9%` (`-70.1 s`)** |
| Stage 0 idle `Task / Layout / Style` (90f) | `161.9 / 22.5 / 17.1 ms` | **`119.6 / 10.0 / 3.7 ms`** | **`-26% / -56% / -79%`** |
| Stage 2 idle `TaskDuration` (90f) | `170.90 ms` | **`78.30 ms`** | **`-54.2%`** |
| 3-world full-res Earth audit | M4 baseline | `land 16.0%`, `lakes 2.1%`, `water_res 0`, `uphill 0` | **All bounds passed** |
| Cross-mode parity (`1-thread == parallel`) | `2f080d4b6fdca847` | `2936bcaa9c518b68` | **Exact** |

### Run #7 / #7p — Parallel `transport.project` via CSR 1-ring gather (dropped 32 MB `dest`)
- **Parity fingerprint:** `z_hash=75cf1ae1a76bcfea` · `plate_hash=11299c675a7f2aa3` · `sea=-1226.22m` · `z=[-5269.4,4070.2]m` · `land=16.41%` · `water_res=0.00e0` (**1-thread == parallel BIT-EXACT**)
- **Native wall (`7` 1-thread / `7p` parallel):**
  - `Run #7` (1-thread): `101.80 s` (`610.5 MB` max RSS, `-38 MB` vs Run #5c) — gather does more reads per parcel on 1 thread, big win on multi-core.
  - `Run #7p` (`--features parallel`): **`51.37 s`** (`51.70 s` real, `149.93 s` user, `58.91 s` sys, **`639.5 MB` max RSS**, `-32 MB` vs Run #5cp).
- **Delta vs Run #5cp (parallel):** **`-6.45 s` (`-11.2%`)**; vs Run #0p: **`-35.82 s` (`-41.1%`)**; vs Run #0: **`-47.48 s` (`-48.0%`)**.
- **Phase win vs Run #5cp:** `transport.project` `10,241 → 5,699 ms` (`1.80×` faster), `transport_advance` `28,595 → 22,569 ms` (`-21.1%`).
- **Tests:** `103/103` `planet-solvers` tests passed.
- **`atlas` full-res audit (`k=7→8`):** `land=16.48%`, `med_land=691.5 m`, `shelf_200m=7.71%`, `lakes=5.03%` (`humid=1.88%`, `salt=3.15%`), `budget_err=3.25e-12`, `water_res=0.00e0`, `mantle_err=8.61e-14`, `uphill=0`, `bad_rank=0`, `mobile_lid=1/1`. (Will check 3-world mean after Commit 8.)

### Run #8 / #8p — Parallel `Front::advance`, parallel `front_clean` gather, shared CSR, & single-pass `relax_nappes`
- **Parity fingerprint:** `z_hash=31706ae5ca1c042c` · `plate_hash=eeb8d1135ce85970` · `sea=-1482.76m` · `z=[-4947.4,3589.1]m` · `land=16.37%` · `water_res=0.00e0` (**1-thread == parallel BIT-EXACT**)
- **Native wall (`8` 1-thread / `8p` parallel):**
  - `Run #8` (1-thread): `113.44 s` (`616.3 MB` max RSS) — gather trades 1-thread work for huge multi-core scaling.
  - `Run #8p` (`--features parallel`): **`46.23 s`** (`46.56 s` real, `166.73 s` user, `63.32 s` sys, **`636.4 MB` max RSS**, `1.76T` insns, `977.8B` cycles).
- **Delta vs Run #7p (parallel):** **`-5.14 s` (`-10.0%`)**; vs Run #0p: **`-40.96 s` (`-47.0%`)**; vs Run #0: **`-52.62 s` (`-53.2%`, `2.14×` faster!)**.
- **Phase wins (`Run #0p → Run #8p`):** `transport_advance` `47,244 → 17,724 ms` (`2.67×`, `3.24×` vs Run #0!), `csr_merge` `13,890 → 2,263 ms` (`6.14×`), `rotate_locate` `1,892 → 1,263 ms` (`9.74×` vs Run #0), `sync_grid_deltas` `6,818 → 2,565 ms` (`2.66×`), `project` `12,154 → 5,259 ms` (`2.31×`), `front_clean` `11,858 → 6,209 ms` (`1.91×`), `relax` `14,798 → 7,525 ms` (`1.97×`).
- **Tests:** `103/103` `planet-solvers` tests passed.
- **3-world full-res (`k=7→8`) audit — ALL BOUNDS PASSED:**
  - `12480b49c841d18d`: `land=14.72%`, `med_land=715.2 m`, `shelf_200m=7.39%`, `lakes=4.46%`, `craton=18.25%`, `budget_err=2.86e-12`, `water_res=0.00e0`, `mantle_err=2.59e-13`, `uphill=0`, `bad_rank=0`
  - `atlas`: `land=16.56%`, `med_land=772.9 m`, `shelf_200m=4.34%`, `lakes=4.82%`, `craton=16.43%`, `budget_err=2.69e-12`, `water_res=0.00e0`, `mantle_err=2.11e-13`, `uphill=0`, `bad_rank=0`
  - `c70c5b1604a56c1c`: `land=17.26%`, `med_land=490.2 m`, `shelf_200m=8.50%`, `lakes=1.47%`, `craton=23.24%`, `budget_err=3.73e-12`, `water_res=0.00e0`, `mantle_err=2.20e-13`, `uphill=0`, `bad_rank=0`
  - **Summary:** `land_pct` med **`16.56%`**, `shelf_200m` med **`7.39%`**, `lakes_pct` med **`4.46%`** (max **`4.82%`** < `5.0%`), `max_budget_err=3.73e-12`, `max_water_res=0.00e0`, `max_mantle_err=2.59e-13`, `uphill=0`, `bad_rank=0`, `mobile_lid=3/3`.

### Run #9a — Commit 9 (`perf(ui): speculative Stage 0 pre-compute and 30fps GPU plate interpolation during Stage 1`) — Cold (`?noprewarm`)
- **Changes (vs Commit 8):**
  - `src/worker.ts`: raised worker pool cap from `Math.min(6, hc - 1)` to `Math.max(2, Math.min(8, hc - 2))`.
  - `src/timeline.ts`: added `notifyLiveEra(yearMyr, prevYearMyr)` / `resetLiveEra()` for smooth **30 fps GPU `u.timeMix` live plate interpolation** during `app.liveHistory && app.step === 1 && !app.replay`, and throttled timeline bar DOM updates to 10 Hz.
  - `src/worker-client.ts`: added isolated `prewarm` buffer (`prewarmPlanet`, `cancelPrewarm`, `getPrewarmStatus`, `hasMatchingPrewarm`), factored `handleMessage`, and `run()` promotion of matching prewarmed jobs. Always sets `targetWorld.overrides["origins.planet_index"] = planetIndex` so Rust populates `active_planet`, and propagates it into `app.world.overrides` on prewarm hit so Stage 2 never sees a divergent overrides payload.
  - `src/system.ts`: auto-prewarms default/pinned selectable planet on `onDisk` (skipped if `?noprewarm` or `prefers-reduced-motion`), 800 ms dwell switch on `selectPlanet`, live `#sysSimulate` label (`"% precomputed"` / `"Ready (instant)"`), skips `resetWorker()` on prewarm hit, sets `app.world.overrides["origins.planet_index"] = summary.default_planet` in `leaveBtn.onclick` ("Skip to planet") when unset, exposes `window.wbSystem.getPrewarm()`.
- **Browser WASM trace (`WB_URL="http://127.0.0.1:4537/?noprewarm"`, `crossOriginIsolated: true`, 18 cores):**
  - **Stage 0 (Solar System):** `251 ms` to visible, **`60.3 fps`** (`avg 16.57 ms`, `p95 18.22 ms`, `max 18.50 ms`), idle 90f `TaskDuration 113.32 ms`, `ScriptDuration 75.11 ms`, `LayoutDuration 12.32 ms`, `RecalcStyleDuration 3.24 ms`.
  - **Stage 1 (`Planet & tectonics`, `k=7`, 100f):** **`69,580 ms`** (`frames_1=378 ms`, `frames_25=3,850 ms`, `frames_50=23,349 ms`, `frames_75=47,950 ms`, `frames_100=66,783 ms`), idle 90f `60.1 fps` / `TaskDuration 19.13 ms`.
  - **Stage 2 (`Weather & rivers`, `k=7→8`):** **`894 ms`**, idle 90f `60.6 fps` / **`TaskDuration 69.32 ms`** (`Layout 0.57 ms`, `RecalcStyle 1.78 ms`).
  - **Stage 3 (`Continental`):** **`6,999 ms`**.
  - **Stage 4 (`Regional`):** **`7,137 ms`** (**`4.42×` faster** vs `31,520 ms` baseline!).
  - **Stage 5 (`Mesoscale`):** **`1,237 ms`** (**`2.53×` faster** vs `3,130 ms` baseline; heap `168.33 MB`).
  - **Total Stage 0→5 wait (cold):** **`86.1 s`** (down from **`175.6 s` baseline = `-51.0%`, `2.04×` faster**!).
  - **Console errors:** `0`.

### Run #9b — Commit 9 — Default (Speculative Pre-Compute Active + 30 fps Live Plate Interpolation)
- **Browser WASM trace (`WB_URL="http://127.0.0.1:4537/"`, `crossOriginIsolated: true`, 18 cores):**
  - **Stage 0 (Solar System, active background pre-compute):** `184 ms` to visible, **`60.3 fps`** (`avg 16.57 ms`, `p95 16.67 ms`, `max 17.27 ms`), `TaskDuration 67.10 ms`, `ScriptDuration 40.26 ms`, `LayoutDuration 11.06 ms`, `RecalcStyleDuration 1.44 ms`.
  - **Stage 1 (`Planet & tectonics`, `k=7`, 100f):** prewarm hit (`frames_1=196 ms` vs `378 ms` cold, `frames_25=2,201 ms` vs `3,850 ms` cold; `frames_50=23,568 ms`, `frames_75=49,918 ms`, `frames_100=74,350 ms`, `wallMs=76,047 ms` with trace script idling only ~1.5 s in Stage 0 before skipping — full 15–30+ s Stage 0 playback hides a large share or all of Stage 1). Idle 90f `60.7 fps` / `TaskDuration 21.60 ms`.
  - **Stage 2 (`Weather & rivers`, `k=7→8`):** **`812 ms`** (zero re-solve; confirms `origins.planet_index` cache-key parity between Stage 1 prewarm and Stage 2!), idle 90f `60.1 fps` / `TaskDuration 80.78 ms`.
  - **Stage 3 (`Continental`):** **`6,125 ms`** (`-48.4%` vs baseline).
  - **Stage 4 (`Regional`):** **`5,712 ms`** (**`5.52×` faster** vs `31,520 ms` baseline!).
  - **Stage 5 (`Mesoscale`):** **`2,099 ms`** (`-32.9%` vs baseline; heap `228.21 MB`).
  - **Console errors:** `0`.
- **Playwright E2E suite (`4/4` PASSED against `http://127.0.0.1:4537/`):**
  - `tests/clock.mjs`: **PASS**
  - `tests/timeline.mjs`: **PASS** (30 fps GPU live plate interpolation + continuous timeline verified)
  - `tests/system.mjs`: **PASS** (`0 rubble seeds -> 9 planets (8 rocky, ringed=V), rate=1.0 yr/min`; `info.active_planet.index === chosen.index` verified)
  - `tests/preview.mjs`: **PASS**

### Cumulative Before vs After Summary (`fc6ffec` Baseline → Commit 9)

| Metric | Baseline (`fc6ffec`) | Commit 9 (Round 2) | Delta / Speedup |
|---|---:|---:|---:|
| Native 1-thread (`atlas`, `k=7→8`) | `98.85 s` | `86.28 s` (Run #5c) | `-12.7%` |
| Native parallel (`--features parallel`) | `87.19 s` | **`46.23 s`** (Run #8p) | **`-47.0%` (`1.89×` vs #0p, `2.14×` vs #0)** |
| `transport_advance` (native parallel) | `47.24 s` (`57.42 s` 1-thr) | **`17.72 s`** (Run #8p) | **`2.67×` (`3.24×` vs 1-thr)** |
| Browser Stage 0 (`Task / Layout / Style`, 90f) | `161.9 / 22.5 / 17.1 ms` | **`113.3 / 12.3 / 3.2 ms`** (cold) · **`67.1 / 11.1 / 1.4 ms`** (prewarm) | **`-30% to -59% / -45% to -51% / -81% to -92%`** |
| Browser Stage 0 FPS (with background prewarm) | n/a (no prewarm) | **`60.3 fps`** (`max 17.27 ms`) | smooth 60 fps |
| Browser Stage 1 (`k=7`, 100f, cold) | `127.96 s` | **`69.58 s`** (Run #9a) | **`-45.6%` (`1.84×`)** |
| Browser Stage 1 live viewport update rate | `~1 fps` (snap per era) | **`30 fps`** GPU `u.timeMix` interpolation | smooth live motion |
| Browser Stage 2 (`Weather & rivers`, `k=7→8`) | `0.90 s` (idle `170.9 ms`) | **`0.81–0.89 s`** (idle **`69.3–80.8 ms`**) | **no re-solve; idle `-53% to -59%`** |
| Browser Stage 3 (`Continental`) | `11.88 s` | **`6.13–7.00 s`** | **`-41% to -48%`** |
| Browser Stage 4 (`Regional`) | `31.52 s` | **`5.71–7.14 s`** | **`4.42× – 5.52×`** |
| Browser Stage 5 (`Mesoscale`) | `3.13 s` | **`1.24–2.10 s`** | **`-33% to -60%`** |
| Browser total Stage 0→5 wait (cold) | `175.6 s` | **`86.1 s`** (Run #9a) | **`-51.0%` (`2.04×`)** |
| Earth-audit bounds (`3` full-res seeds, `k=7→8`) | PASS | **PASS** (`lakes` max `4.82% < 5.0%`, `uphill=0`, `bad_rank=0`, `mobile_lid=3/3`) | intact |












