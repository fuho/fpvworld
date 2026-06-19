# Test-Audit: Speed the Run

**Date:** 2026-06-19  
**Scope:** 142 JS test files (~3 774 tests), 257 Rust tests (170 inline + 87 integration).  
**Config files read:** `frontend/vitest.config.js`, `frontend/package.json`, `rust/Cargo.toml`.  
All paths relative to repo root.

---

## Current baseline facts

- `vitest.config.js` has exactly three lines of config: `environment: 'node'`, one `setupFiles`, one `include` glob. No pool settings, no projects, no reporter, no shard, no cache dir override.
- Default pool in vitest 4.x is `forks` (each test file runs in its own worker fork). With 18 logical CPUs this means ~18 files run in parallel.
- 142 test files on 18 workers = ~8 batches of parallel files. Slow files are the critical path.
- `npm test` is `vitest run` — no flags; always runs the full 142-file suite regardless of what changed.
- `cargo test` runs with the default `[profile.test]` (debug/unoptimized). No `[profile.test]` section exists in `rust/Cargo.toml`.

---

## Finding 1 — No scoped-run command exists (blocks CHARTER "scoped tests at builder stage")

**File:** `frontend/package.json` — scripts section.

The CHARTER (`docs/auto-loop/CHARTER.md` lines 39–41) mandates builders run only tests for touched files; mergers run the full suite. But there is no `npm run test:related` or `npm run test:changed` script. Agents currently either run the full suite or skip tests entirely. The two relevant vitest primitives already work:

- `vitest run --changed HEAD~1` — runs only test files whose transitive imports changed since a commit.
- `vitest related <file1> <file2>` — runs only test files that import the given source files.

**Fix:** add two scripts to `frontend/package.json`:
```json
"test:changed": "vitest run --changed HEAD",
"test:related": "vitest related"
```
`test:related` is the builder-stage hook: `npm run test:related -- src/race.js src/race-hud.js`.  
`test:changed` is the verifier-stage hook (quick sanity after a commit).

Cost: two lines. Ergonomics win: builder agents stop paying for unrelated test files.

---

## Finding 2 — `world-layout-perf.test.js` runs 3 × 1 000 000 hot iterations unconditionally

**File:** `frontend/src/world-layout-perf.test.js` (338 lines).

The micro-benchmark at line 253 runs `1_000_000` bilinear-sampler iterations three times (3 M total loops) to compute a median. The startup benchmark at line 310 runs `buildWorldLayout` three times on a synthetic 512×512 terrain. This is a deliberate timing test, not a correctness test. It runs on every `npm test` invocation.

These tests do not protect against logic regressions — the correctness of `groundH` is covered by `world-layout-groundH.test.js`. The perf test only prevents the function from becoming catastrophically slow (budget: <200 ms for 1 M lookups on modern hardware).

**Options (pick one):**
- **Tag it** — add `@slowBenchmark` in the describe name and a `vitest.config.js` `include` override that excludes `*perf*` files from the default run. Only run perf tests explicitly via `npx vitest run src/world-layout-perf.test.js`.
- **Reduce iteration count** — drop 1 M → 100 K (budget scales linearly; the JIT-warm behavior still shows; the test still catches a 10× regression). Cuts this file's CPU time by ~10×.
- **Skip in CI unless budget exceeded** — wrap with `if (process.env.CI) it.skip(...)`.

Estimated saving: ~50–200 ms of wall time (one full worker slot freed earlier, unblocking a slower batch).

---

## Finding 3 — `autotune-panel.dom.test.js` / `tuning-panel.dom.test.js` / `builtin-tunes-panel.dom.test.js` call `vi.resetModules()` inside every `beforeEach` or `setupRender`

**Files:**
- `frontend/src/autotune-panel.dom.test.js` — 8 describe groups, 5 `beforeEach` blocks, each calls `setupRender()` which calls `vi.resetModules()` + `vi.doMock(×4)` + `await import('./autotune-panel.js')`. Module re-initialised ~8 times.
- `frontend/src/tuning-panel.dom.test.js` — 6 describe groups, 4 `beforeEach` blocks, same pattern (`vi.resetModules()` + 3 `vi.doMock()` + `await import`). Module re-initialised ~6 times.
- `frontend/src/builtin-tunes-panel.dom.test.js` — 2 describe groups, same pattern.

Each `vi.resetModules()` + `await import` forces a full module graph re-parse for the singleton file plus all its transitive mocked deps. These three files together perform ~16 expensive module resets.

The reset is necessary only because the modules are singletons (module-level `panelEl`). The tests within each `describe` block share identical mock/context state — the reset could be moved to once per describe with `beforeAll` + `afterAll` cleanup, or the singleton could be refactored to accept a factory arg (already done in `toggleTuningPanel(getConfig, applyConfig)` — `toggleAutotunePanel` still uses a closure singleton).

**Fix (no refactor needed):** change inner `beforeEach(async () => { vi.resetModules(); ...` to `beforeAll(async () => { vi.resetModules(); ...` for describe groups that share the same config. Add a `afterAll(() => vi.resetModules())` to clean up. Reduces resets from ~16 to ~6 (one per describe group, not per test).

---

## Finding 4 — `flight-actions.test.js` registers 37 top-level `vi.mock()` calls

**File:** `frontend/src/flight-actions.test.js` (462 lines).

37 `vi.mock(...)` calls at module scope — one for every dependency of `flight-actions.js`. This is not wrong (the module has many side-effect deps), but it is the most mock-registration work of any test file. Each `vi.mock` is hoisted and evaluated before tests run. Combined with the `beforeEach` that resets `globalThis.__mockSim` and 5 describe groups, this file pays the highest mock-setup overhead.

**No immediate fix** — the mocks are correct and necessary. This is a data point for the projects split (Finding 6): placing this file in a separate vitest project with `isolate: false` would let it share the same worker process across describe groups instead of re-forking.

---

## Finding 5 — Rust `[profile.test]` missing: validation_metrics runs debug-optimized physics

**File:** `rust/Cargo.toml`.

The `validation_metrics.rs` integration tests (23 `#[test]`) run multi-step physics simulations: `measure_climb_rate` executes 2 500 physics steps at 500 Hz per drone; `find_hover_throttle` runs a binary-search-assisted numerical solve. These run under `cargo test`'s default `[profile.test]` which is debug (opt-level=0). A single physics `step()` is significantly slower at opt-level=0 than at opt-level=1.

Adding a `[profile.test]` section:
```toml
[profile.test]
opt-level = 1
```
gives ~2–5× speedup on numerical Rust code with minimal compile overhead (level 1 = basic optimisations, no inlining). The 23 simulation-heavy tests in `validation_metrics.rs` plus the 87 inline unit tests will all benefit.

This is the single highest-leverage Rust change: no test logic changes, no golden repin, just faster arithmetic.

---

## Finding 6 — No vitest projects split: three.js transform runs in the same pool as pure math files

**Files:** 16 test files import `three` directly (e.g. `renderer-terrain-sun.test.js`, `renderer-link-helpers.test.js`, `cine-cam.test.js`, `debug-view.test.js`, `gate-mesh-factory.test.js`).

Vitest must transform `three` (a large ESM bundle) for each worker that runs one of these files. The remaining 126 files are pure Node/mock tests that never touch three.js. If all 142 files share one pool, some workers transform three.js unnecessarily.

A vitest workspace split into two projects (`pure` and `three`) would let the `three` project cache the transform separately. In practice the gain is moderate (vitest caches transforms in `.vite/deps`), but the split also enables separate `include` patterns, making `test:related` scoping more precise.

**Skeleton** (`frontend/vitest.workspace.js`):
```js
import { defineWorkspace } from 'vitest/config';
export default defineWorkspace([
  { extends: './vitest.config.js',
    test: { name: 'pure', include: ['src/**/*.test.js'],
            exclude: ['src/**/*.dom.test.js', 'src/renderer-terrain-sun.test.js',
                      'src/renderer*.test.js', 'src/cine-cam.test.js',
                      'src/debug-view.test.js', 'src/gate-mesh-factory.test.js',
                      'src/drone-mesh*.test.js', 'src/post-fx.test.js',
                      'src/weather.test.js', 'src/spv-camera-helpers.test.js',
                      'src/fpv-camera-helpers.test.js', 'src/race-course-viz.test.js',
                      'src/builder/**', 'src/edit-core/**'] } },
  { extends: './vitest.config.js',
    test: { name: 'three', include: [/* three.js-importing files */] } },
]);
```
Benefit: allows `npm test -- --project=pure` to skip the three.js transform entirely for pure-logic changes.

---

## Finding 7 — `cargo test --lib` vs `cargo test` semantics underdocumented in gate-check skill

**File:** `.claude/skills/gate-check/SKILL.md` line 31.

The skill says `cargo test --lib` runs "255 tests". In practice `cargo test --lib` runs only the 170 inline `#[cfg(test)]` unit tests from `src/`; the 87 integration tests in `rust/tests/` require `cargo test` (all targets) or `cargo test --test <name>`. The validation_metrics and validation_fingerprint golden tests — the most important regression guards — are integration tests and are silently skipped by `--lib`.

The skill should either change `--lib` to `cargo test` or split: `cargo test --lib` for fast unit tests, `cargo test --test validation_fingerprint` for the golden gate.

**Fix:** update gate-check SKILL.md:
- Builder/verifier stage: `cargo test --lib` (170 fast unit tests, ~1–2 s).
- Merge gate: `cargo test` (all 257 tests including simulation-heavy integration tests).

This matches the "scoped tests at build/verify, full gate only at merge" rule perfectly.

---

## Finding 8 — `reporter` not configured; default verbose output adds I/O cost at scale

**File:** `frontend/vitest.config.js`.

No `reporter` is set. Vitest 4 defaults to `default` reporter, which streams every passed test name to the terminal. At 3 774 tests this is significant string I/O, especially in agent runs where all output is captured. Adding `reporter: 'dot'` in non-TTY contexts keeps the output minimal without losing failure detail.

**Fix:** add to vitest.config.js:
```js
reporters: process.stdout.isTTY ? ['default'] : ['dot'],
```
Low risk, trivial change.

---

## Ranked recommendations

| Rank | Finding | Files | Est. saving | Effort |
|------|---------|-------|-------------|--------|
| 1 | Add `test:related` + `test:changed` scripts (Finding 1) | `frontend/package.json` | builder agents skip ~90% of files on scoped runs | 2 lines |
| 2 | Add `[profile.test] opt-level=1` to Cargo.toml (Finding 5) | `rust/Cargo.toml` | 2–5× faster validation_metrics + unit tests | 2 lines |
| 3 | Fix gate-check SKILL.md: `--lib` for builder, `cargo test` for merge (Finding 7) | `.claude/skills/gate-check/SKILL.md` | stops silently skipping 87 integration tests | 3 lines |
| 4 | Reduce world-layout-perf iterations 1 M → 100 K (Finding 2) | `frontend/src/world-layout-perf.test.js` | ~50–200 ms wall time | 1 line |
| 5 | Move `vi.resetModules()` from `beforeEach` → `beforeAll` in dom.test files (Finding 3) | 3 `*.dom.test.js` files | cuts ~10 module re-parse cycles | ~10 lines |
| 6 | Add `reporters: process.stdout.isTTY ? ['default'] : ['dot']` (Finding 8) | `frontend/vitest.config.js` | reduces I/O in agent runs | 1 line |
| 7 | vitest workspace split pure/three (Finding 6) | new `frontend/vitest.workspace.js` | enables `--project=pure` scoping | ~20 lines |

Findings 1, 2, 3 are the highest leverage and require no test-logic changes. All findings are independent and safe to apply individually.
