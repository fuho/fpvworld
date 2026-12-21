# WorldBuilder V8.0 — Performance & Energy Profile

Measured on Apple Silicon (`18` hardware threads), baseline commit `fc6ffec` (`worldbuilder-v8`), seed `"atlas"`, full resolution (`k=7→8`, `4.54 Gyr`, `100` packed frames).

> **Update — Optimization Campaign Results (Rounds 1 + 2):** See [PERF_LOG.md](PERF_LOG.md) for every individual commit, parity fingerprint, Earth-audit run, and reverted experiment.
>
> | Metric | Baseline (`fc6ffec`) | After (Commit 9 / Run #8p–#9b) | Delta |
> |---|---:|---:|---:|
> | Native 1-thread (`atlas`, `k=7→8`) | `98.85 s` | `86.28 s` | `-12.7%` |
> | Native parallel (`--features parallel`) | `87.19 s` | **`46.23 s`** | **`-47.0%` (`2.14×` vs #0)** |
> | Browser Stage 1 (`k=7`, 100f, cold) | `127.96 s` | **`69.58 s`** | **`-45.6%`** |
> | Browser Stage 1 live viewport rate | `~1 fps` | **`30 fps`** GPU interpolation | smooth motion |
> | Browser Stage 3 (`Continental`) | `11.88 s` | **`6.13–7.00 s`** | **`-41% to -48%`** |
> | Browser Stage 4 (`Regional`) | `31.52 s` | **`5.71–7.14 s`** | **`4.42× – 5.52×`** |
> | Browser Stage 5 (`Mesoscale`) | `3.13 s` | **`1.24–2.10 s`** | **`-33% to -60%`** |
> | Browser total Stage 0→5 wait (cold) | `175.6 s` | **`86.1 s`** | **`-51.0%` (`2.04×`)** |
> | Stage 0 `Task / Layout / Style` (90f) | `161.9 / 22.5 / 17.1 ms` | **`67.1 / 11.1 / 1.4 ms`** (prewarm) | **`-59% / -51% / -92%`** |
> | Stage 0 active-prewarm FPS | n/a | **`60.3 fps`** (`max 17.27 ms`) | speculative pre-compute |
> | Stage 2 idle `TaskDuration` (90f) | `170.90 ms` | **`69.32–80.78 ms`** | **`-53% to -59%`** |

---

## 1. Executive Summary

- **Native full-res (`k=7→8`, Stage 0 + passes 0–3):** **`107.95 s`** wall, **`106.97 s` user CPU**, `0.70 s` sys, `568.6 MB` peak RAM, `1.33T` instructions, `464.3B` cycles.
  - **Effective parallelism: `0.99×` (1 core out of 18)** — virtually the entire simulation runs single-threaded.
- **Browser WASM end-to-end (Stages 0 → 5, `crossOriginIsolated: true`, threaded WASM loaded):**
  - **Stage 0 (Solar System):** `236 ms` to visible, `60 fps` — **but burns `161.9 ms` main-thread CPU per 1.5 s (~10.8% core) + continuous GPU even when idle.**
  - **Stage 1 (`Planet & tectonics`, `k=7`, 100 frames):** **`127.96 s`** (**`72.9%` of total Stage 0→5 wait!**). Only `16.5 ms` / 1.5 s idle once ready.
    - Frame 1: `0.38 s` · Frame 25: `4.85 s` · Frame 50: `44.12 s` · Frame 75: `89.62 s` · Frame 100: `124.88 s`
  - **Stage 2 (`Weather & rivers`, `k=7→8`):** **`0.90 s`** — **but burns `170.9 ms` main-thread CPU per 1.5 s (~11.4% core) while idle.**
  - **Stage 3 (`Continental`, 625 km):** **`11.88 s`** (`6.8%` of wait)
  - **Stage 4 (`Regional`, 80 km):** **`31.52 s`** (`17.9%` of wait)
  - **Stage 5 (`Mesoscale`, 10 km):** **`3.13 s`** (`1.8%` of wait; JS heap jumps to `197.7 MB`)
  - **Total browser Stage 0 → 5 wait:** **`175.6 s`** (excluding user interaction).

> **Bottom line:** **`tectonics` (`transport_advance` + `relax` + `relax_nappes`) is `80.2%` of the entire global solve (`86.5 s` native / `~125 s` browser)**, running `2,015` substeps single-threaded across `163,842` cells (`~330M` parcel updates). Fixing the top 4 bottlenecks below can realistically cut Stage 1 from **`128 s → ~10–18 s` (~7–12× faster, ~5–8× less CPU energy)** while keeping identical physics.

---

## 2. Native Sub-Phase Breakdown (`WB_PROFILE=1`, `atlas`, `k=7→8`)

| Phase | Calls | Total ms | Avg ms/call | % Wall | Notes |
|---|---:|---:|---:|---:|---|
| **`tectonics.step.transport_advance`** | **2,015** | **61,408.4** | **30.48** | **56.89%** | Parent of the 5 `transport.*` phases below |
| **`tectonics.step.relax`** | **904** | **17,639.7** | **19.51** | **16.34%** | Up to 24 full-grid sweeps/step over 163k cells |
| ↳ `transport.csr_merge` | 2,015 | 14,771.4 | 7.33 | 13.68% | Serial CSR build + per-cell parcel merge |
| ↳ `transport.project` | 2,015 | 13,222.0 | 6.56 | 12.25% | Serial scatter-add to `dest` + grid writeback |
| ↳ `transport.front_clean` | 2,015 | 12,835.9 | 6.37 | 11.89% | Serial scan of all 327,680 tris + majority clean |
| ↳ `transport.rotate_locate` | 2,015 | 12,661.6 | 6.28 | 11.73% | Parcel rotation + `locate_hint` |
| **`tectonics.step.relax_nappes`** | **2,015** | **7,493.7** | **3.72** | **6.94%** | Scans all 163k cells every substep; returns `true` 2,014/2,015× |
| ↳ `transport.sync_grid_deltas` | 2,014 | 7,196.0 | 3.57 | 6.67% | Triggered on 99.95% of substeps! |
| `tectonics.step.connectivity` | 904 | 2,268.4 | 2.51 | 2.10% | |
| `tectonics.step.boundaries` | 904 | 2,091.9 | 2.31 | 1.94% | |
| `tectonics.capture.texture_fbm` | 100 | 1,769.9 | 17.70 | 1.64% | 4-octave FBM noise on 163k cells |
| `tectonics.step.stretch` | 904 | 1,487.0 | 1.65 | 1.38% | |
| `tectonics.capture.grade_margins` | 100 | 1,394.5 | 13.95 | 1.29% | Dijkstra `614 ms` + longshore `288 ms` + flood `190 ms` |
| `tectonics.capture.flexure` | 100 | 1,310.7 | 13.11 | 1.21% | |
| `tectonics.step.mantle` | 958 | 1,212.3 | 1.27 | 1.12% | |
| `drainage.route_water` (`k=8`) | 1 | 982.4 | 982.35 | 0.91% | `grading_route` `666 ms` (`dinf` `459 ms`), `level_loop` `161 ms` |
| `tectonics.step.events` | 904 | 807.6 | 0.89 | 0.75% | |
| `tectonics.step.craton` | 958 | 780.5 | 0.82 | 0.72% | |
| `tectonics.step.hotspots` | 904 | 773.3 | 0.86 | 0.72% | |
| `tectonics.capture.equilibrate` | 100 | 695.3 | 6.95 | 0.64% | |
| `tectonics.capture.airy` | 100 | 562.4 | 5.62 | 0.52% | |
| `tectonics.capture.mckenzie_apron` | 84 | 438.6 | 5.22 | 0.41% | |
| `tectonics.capture.surface_advance` | 100 | 305.5 | 3.06 | 0.28% | |
| `climate` (total: setup+LGM+present+ice+budget) | 1 | 282.8 | 282.75 | 0.26% | Already fast |
| `drainage.reaches` | 1 | 225.0 | 225.03 | 0.21% | |
| `tectonics.capture.observer_pack` | 100 | 172.5 | 1.72 | 0.16% | 93.75 MB raw packed across 100 frames |
| `disk.simulate` + `disk.pack_frames` | 1 | 137.3 | 137.32 | 0.13% | Already fast |
| `tectonics.init` | 1 | 120.7 | 120.73 | 0.11% | |
| `drainage.refine` | 1 | 91.3 | 91.26 | 0.08% | |
| `geology.total` | 1 | 2.6 | 2.62 | 0.00% | Negligible |

---

## 3. Ranked Optimization Opportunities (Highest Impact First)

### P0 — Biggest Immediate Wins (~5–8× speedup on Stage 1, minimal risk)

1. **Make `tectonics.step.relax` O(hot) instead of 24 full-grid sweeps (`-15–17 s` native / `-18–20 s` browser)**
   - Location: `crates/solvers/src/global/transport.rs` (`Transport::relax`, lines ~1242–1294).
   - Currently runs up to `24` full sweeps over all `163,842` cells × `904` steps (`~3.5B` cell visits), even though only a tiny fraction of cells have `f.root > 34.0`.
   - Fix: collect active cells with `f.root > 34.0 && f.lower_km > 0.` once per step (just like `relax_nappes`), maintain an active frontier + stamp-deduplicated touched list, and skip Phase 1 completely when empty. Also skip `ensure_layers()`/`sync_root()` full passes when unchanged.

2. **Cut unnecessary `sync_grid_deltas` + `relax_nappes` full scans (`-12–14 s` native / `-15–17 s` browser)**
   - Location: `crates/solvers/src/global/transport.rs` (`relax_nappes`) and `crates/solvers/src/global.rs` (~line 806).
   - Currently `relax_nappes` scans all `163,842` cells on every single substep (`2,015` times) AND returns `true` whenever `nappe_hot` is non-empty — triggering `sync_grid_deltas` on **`2,014 / 2,015` substeps (`7.20 s`)**!
   - Fix:
     - Only trigger `sync_grid_deltas` when `nappe_touched` actually moved mass (`!self.nappe_touched.is_empty()`), and pass the sparse `touched` slice directly to `sync_grid_deltas` instead of scanning all 163,842 cells!
     - Track `max_root` / dirty cells during `transport.advance_step` so `relax_nappes` starts from hot cells instead of scanning the entire globe every substep.

3. **Adaptive outer time step `max_step` + CFL-based substepping (`-25–45 s` native / `-30–55 s` browser)**
   - Location: `crates/solvers/src/global.rs` (~lines 654–666, 792–794).
   - Right now `preview=false` clamps `max_step = 5.0 Myr` for the entire `140 → 4,540 Myr` span, creating **`904` outer steps and `2,015` transport substeps** (note Frame 25→100 takes `120 s` out of `125 s` — **96% of Stage 1 time is spent past 250 Myr!**).
   - Fix: scale `max_step` smoothly with cooling/mobility (e.g. `2–5 Myr` during Hadean/Archean `< 800 Myr`, ramping to `10–20 Myr` in the calmer Proterozoic/Phanerozoic while preserving exact `CFL` substeps via `parts` and exact capture timestamps). Even keeping the exact same `transport` cost per substep, halving redundant outer steps cuts `relax`, `connectivity`, `boundaries`, `stretch`, `mantle`, `craton`, `hotspots`, and `events` by **~2×** AND avoids splitting `sub_dt` unnecessarily!

### P1 — True Multi-Core & Algorithmic Wins (`-25–40 s` more on Stage 1)

4. **Skip unnecessary `transport.project` on intermediate substeps + parallelize `transport` & `front`**
   - Location: `crates/solvers/src/global/transport.rs`, `crates/solvers/src/global/front.rs`.
   - `transport.front_clean` (`12.84 s`) scans all `327,680` triangles serially every substep; most triangles are interior to a single plate — maintaining an active boundary-triangle list cuts it **~5–10×** trivially!
   - `transport.csr_merge` (`14.77 s`) and `transport.project` (`13.22 s`) run completely serially even though the browser loads threaded WASM (18 cores idle!). Also, on intermediate substeps (`parts > 1`) when `relax_nappes` doesn't need grid projection, `fields` doesn't need a full writeback until the final substep.
   - `transport.rotate_locate` (`12.66 s`): check `rows(...)` parallelism and avoid `g.locate_hint` when the parcel didn't cross a triangle edge (fast barycentric check on cached `m.tri` first).

5. **Eliminate continuous idle CPU/GPU battery drain in Stage 0 & Stage 2**
   - Stage 0 (`src/system.ts`): burns **`161.9 ms` main-thread TaskDuration / 1.5 s (~10.8% core)** with `22.5 ms` layout + `17.1 ms` style recalc every 90 frames — throttle HUD/DOM text updates (only mutate `textContent` when string changes, max ~10–15 Hz instead of 60 Hz) and consider pausing/throttling `rAF` when the tab is hidden or camera/animation is settled.
   - Stage 2 (`src/view.ts` / `src/main.ts`): burns **`170.9 ms` / 1.5 s (~11.4% core)** idle (vs `16.5 ms` on Stage 1!). Inspect what animates continuously on Step 2 and gate DOM updates / wind particle rebuilds cleanly.

### P2 — Secondary Stages (After Stage 1 is fast)

6. **Profile & optimize Stage 4 (`Regional`, `31.5 s`) and Stage 3 (`Continental`, `11.9 s`)**
   - Together they are `43.4 s` in the browser (`25%` of total Stage 0→5 wait). Add `WB_PROFILE` scopes inside `crates/solvers/src/terrain.rs` and `crates/export/src/lib.rs` to find whether time is spent in repeated tile solves, missing cache reuse, or single-threaded `512×512` sweeps.
7. **Stage 5 memory spike (`197.7 MB` JS heap)**
   - Audit tile retention/eviction between Steps 3–5 so mobile/laptop browsers don't balloon memory.
8. **Enable `planet-core/parallel` for native audit/profile binaries** (optional)
   - Currently native builds run single-threaded (`0.99×` parallelism), making `v8_audit --full` and `planet-solvers` tests slower than necessary on multi-core machines.

---

## 4. Reproducing These Traces

```bash
# Native full-res profile + CPU/RSS stats
cd worldbuilder
WB_PROFILE=1 /usr/bin/time -l cargo run --release -p planet-export --example v8_profile

# Live browser WASM + CDP main-thread/idle energy trace
WB_URL=http://127.0.0.1:4537/ node /Users/fuho/.gemini/antigravity/brain/3ced45eb-7dec-41eb-b46b-ce5fddf16124/scratch/trace-perf.mjs
```
