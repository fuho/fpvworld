# Test Audit — Inventory & Runtime Analysis

_Generated 2026-06-19. All timings from live `vitest run --reporter=json` and `cargo test` runs._

---

## Corpus summary

| Layer | Files | Tests | Wall time |
|---|---|---|---|
| **vitest (frontend)** | 142 | 3 774 | ~1.5 s (cold: ~4 s transform + ~5 s import + ~3.3 s tests) |
| **Rust unit (lib)** | 30 src files with `#[test]` | 255 | ~67 s |
| **Rust integration** | 10 files in `rust/tests/` | 87 | ~0.6 s |
| **Total** | — | **4 116** | — |

Vitest version: 4.1.8. Environment: `node` (no jsdom/happy-dom). Single setup file: `frontend/src/test-setup.js` (localStorage + minimal document stub).

---

## Frontend test areas

| Area | Files | Tests | Wall ms |
|---|---|---|---|
| `frontend/src/` (root) | 121 | 3 223 | ~3 200 |
| `frontend/src/maps-editor/` | 14 | 240 | ~146 |
| `frontend/src/assets/` | 2 | 65 | ~17 |
| `frontend/src/bundled-challenges/` | 1 | 161 | ~15 |
| `frontend/src/builder/` | 3 | 63 | ~12 |
| `frontend/src/edit-core/` | 1 | 22 | ~3 |

22 files take >20 ms each and account for ~3 200 ms (~80 %) of test wall time. The remaining 120 files share ~620 ms.

---

## Slowest frontend test files (measured)

| Rank | File | Wall ms | Tests | Root cause |
|---|---|---|---|---|
| 1 | `src/world-layout-groundH.test.js` | ~1 000 ms | 11 | 6× dynamic `await import('./world-layout.js')` per test group; `world-layout.js` is 979 LOC and re-imports THREE + BufferGeometryUtils each time (no `vi.resetModules` but each `await import` re-evaluates the full THREE mock closure) |
| 2 | `src/world-layout-perf.test.js` | ~380 ms | 2 | **Intentional benchmark**: 1 000 000-iteration `groundH` loop + `buildWorldLayout` on a 512×512 Float32Array terrain (512² = 262 144 heightmap entries); this is a performance regression guard |
| 3 | `src/tuning-panel.dom.test.js` | ~300 ms | 21 | `vi.resetModules()` + `await import('./tuning-panel.js')` in every `beforeEach`; tuning-panel has a deep import graph (renderer, drone roster, THREE) |
| 4 | `src/finish-screen.test.js` | ~250 ms | 57 | Same `vi.resetModules()` + `await import` pattern in shared `beforeEach` (line 128); also uses `vi.useFakeTimers()` per suite block |
| 5 | `src/renderer-sun-alloc.test.js` | ~175 ms | 7 | `await import('./renderer.js')` inside each test; renderer.js is 1 369 LOC with 15 imports; THREE (1.3 MB module.js) must be resolved each time |
| 6 | `src/autotune-panel.dom.test.js` | ~140 ms | 30 | 4 separate `vi.resetModules()` + `await import` blocks; each reimports autotune-panel + all transitive deps |
| 7 | `src/builtin-tunes-panel.dom.test.js` | ~120 ms | 11 | Same `resetModules` + dynamic import pattern |
| 8 | `src/drone-roster.test.js` | ~110 ms | 29 | Lazy dynamic import inside each test (Phase A/B compatibility shim); requires full module graph including renderer |
| 9 | `src/bando-layout.test.js` | ~90 ms | 29 | THREE mock is a large inline class tree; bando-layout + canyon-layout both imported at module level |
| 10 | `src/step-response-view.test.js` | ~80 ms | 2 | `await import('./step-response-view.js')` inside each test; canvas stub overhead + module re-evaluation |
| 11 | `src/weather.test.js` | ~75 ms | 4 | `vi.resetModules()` + `await import` per test; THREE real import (not mocked) |
| 12 | `src/spectral-view.test.js` | ~65 ms | 1 | Single test, but `await import('./spectral-view.js')` carries heavy FFT canvas-drawing module |
| 13 | `src/assets/props.test.js` | ~60 ms | 21 | Real THREE.js objects constructed (no mock); comment in file says "THREE is fully available"; each `createCrate` / `createFencePanel` etc. allocates real BufferGeometry |

---

## Root causes, ranked by impact

### 1. `vi.resetModules()` + `await import` per test / beforeEach — ~1 200 ms total

Files: `tuning-panel.dom`, `finish-screen`, `autotune-panel.dom`, `builtin-tunes-panel.dom`, `weather`, `spectral-view`, `step-response-view`.

Each `vi.resetModules()` purges the module registry, forcing Vite to re-transform and re-execute the full transitive import graph (often including `renderer.js` at 1 369 LOC + 15 imports). In files with 20–30 tests that each hit `beforeEach`, this multiplies cost significantly.

### 2. Repeated dynamic `await import` without `resetModules` — ~1 000 ms total

Files: `world-layout-groundH` (6× dynamic imports), `drone-roster` (lazy import per test), `renderer-sun-alloc` (import inside each test).

Even without `resetModules`, each dynamic import resolves the full graph from Vite's cache. The `world-layout-groundH.test.js` file is the single most expensive test file and does 6 separate `await import('./world-layout.js')` in different test functions.

### 3. Intentional perf benchmarks embedded in the test suite — ~380 ms

File: `world-layout-perf.test.js` — 1 000 000-loop groundH benchmark + 512×512 terrain construction. This is a correctness/regression guard written as a vitest test. It always runs with the full suite. It reports a "budget" of 200 ms and asserts against it, so it cannot be naively skipped without losing the regression guard.

### 4. THREE.js real-object construction — ~60 ms

File: `assets/props.test.js` — instantiates real THREE `BufferGeometry`, `MeshStandardMaterial`, etc. for `createCrate/createFencePanel/createLampPost/createTyreStack`. THREE's parse+exec cost (1.3 MB unminified module) is paid once per file, but geometry allocation is real.

### 5. Fake-timer setup overhead — minor (<30 ms combined)

Files: `finish-screen`, `replay-panel`, `training-cycle-tips`, `training-hud`, `maps-editor/editor-toast` — all use `vi.useFakeTimers()`. Cost is minor individually but compounds with other patterns in the same file.

### 6. Large test files with heavy fixture construction — moderate

- `training.test.js` (1 037 LOC, 116 tests): large fixture objects per test, but no dynamic imports or THREE; runs fast (~9 ms).
- `replay-pure-logic.test.js` (856 LOC, 77 tests): Float32Array motor samples, but pure logic; ~55 ms.
- `drone-json-schema.test.js` (123 tests): heavy JSON schema validation loop; ~13 ms.

---

## Rust test hotspot

| Module | Tests | Wall time | Root cause |
|---|---|---|---|
| `tuner::tests` | 7 | ~80 s | 5 tests call `evaluate()` or `tune()`; each `evaluate` runs a 3-axis scripted flight at `TUNER_DT=0.001` (1 kHz), ~9 900 physics steps per evaluation; `smoke_tuning` runs Nelder-Mead with `max_iters=25` (est. ~38 evaluations = ~376 000 sim steps); `flight_is_deterministic` runs evaluate twice |
| `physics::realistic::tests` | 79 | ~1.3 s | Per-drone physics unit tests; many run short sim bursts (50–500 steps); fast in aggregate |
| `validation_fingerprint` | 10 | ~0.5 s | Integration: golden-hash checks against recorded flight fingerprints; runs full BURST_STEPS (500 steps) per drone per test |
| `world::tests` | 40 | ~0.8 s | Terrain bilinear sampling, collision, gate tests; each test is a few microseconds but there are 40 of them |

**Rust total wall time is dominated by `tuner::tests` at ~80 s** (single-threaded), the rest is under 3 s total.

---

## Vitest overhead breakdown (from reporter)

From a representative cold run:
- `transform`: 3.9–4.2 s — Vite ESM transform of all source files (includes transpiling THREE.js on first load)
- `import`: 4.8–4.9 s — module evaluation (includes THREE.js class hierarchy, world-layout.js, renderer.js)
- `setup`: ~960 ms — `test-setup.js` x 142 workers
- `tests`: 3.2–3.4 s — actual assertion execution time
- `environment`: ~7 ms — negligible (node env, no jsdom)

On warm runs (Vite cache hot), transform drops to ~2 s but import stays high due to module re-evaluations triggered by `vi.resetModules`.

---

## Recommendations (ranked by ROI)

1. **Hoist `await import` out of `beforeEach` in `tuning-panel.dom`, `finish-screen`, `autotune-panel.dom`, `builtin-tunes-panel.dom`, `renderer-sun-alloc`** — move the import to module scope (or a `beforeAll`) and reset only the mutable state between tests; estimated saving ~800–1 000 ms. Requires auditing which side-effects actually need reset. See `test-audit-speed.md` for prior art.

2. **Move `world-layout-perf.test.js` behind a `SLOW_TESTS=1` env gate or `vitest.bench`** — the 1M-iteration benchmark does not need to run on every `npm test`; gating it saves ~380 ms. The budget assertion can be kept as a separate `vitest bench` suite.

3. **Replace real THREE.js in `assets/props.test.js` with the same inline fake used by `bando-layout.test.js`** — avoids real geometry allocation; estimated saving ~40–60 ms.

4. **Consolidate `world-layout-groundH.test.js`'s 6 dynamic imports into one** — one `const { buildWorldLayout }` at the top of each `describe` block, not inside each `it`; the module stays mocked for all tests in the file; estimated saving ~700 ms.

5. **Shard Rust tuner tests with `#[ignore]` + a `cargo test --include-ignored` step** — the 7 `tuner::tests` at ~80 s are the bottleneck for the full Rust run. Marking `smoke_tuning` and `calibration_gate_tuned_preset_measures_sane` as `#[ignore]` (run in CI but not in dev `cargo test`) reduces dev loop to ~5 s. Requires CI config change.

6. **Reduce `smoke_tuning` Nelder-Mead iterations from `max_iters=25` to `max_iters=8`** — still validates that tuning converges (objective drops) but cuts evaluate calls by ~3×; saves ~50 s on the tuner block. The correctness guarantee is preserved with fewer iterations.

7. **Add `singleFork: true` or `poolOptions.threads.maxThreads` to `vitest.config.js`** — currently vitest uses default thread pool; for 142 files that are mostly I/O-light, a single-fork mode with `--pool=forks` can reduce Node.js worker spawn overhead. Low risk, easy to try.
