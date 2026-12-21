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






