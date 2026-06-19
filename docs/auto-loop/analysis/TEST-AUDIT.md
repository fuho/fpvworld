# TEST-AUDIT — Decision Report

_QA-lead synthesis of five lens reports (inventory, chuck, keep, speed, gaps). Generated 2026-06-19._
_Source reports: `docs/auto-loop/analysis/test-audit-{inventory,chuck,keep,speed,gaps}.md`._
_All paths relative to repo root._

---

## 1. TL;DR

- **Suite size:** ~4,116 tests total — **142 vitest files / ~3,774 frontend tests**, **~170 Rust inline unit tests + 87 Rust integration tests** (10 integration files). Frontend tests are nearly all green and fast in aggregate.
- **Wall time:** vitest is **~1.5 s warm / ~13–15 s cold** (cold dominated by ~4 s Vite transform + ~5 s import of THREE/world-layout/renderer). Rust is **~67 s, and ~80 s of that single block is `tuner::tests`** — the whole rest of the Rust suite runs in under 3 s. **The Rust tuner block is the real bottleneck of the entire repo.**
- **CHUCK call:** ~10 actions, mostly merges + a few clean deletes, removing ~70 low-value test cases / ~700 lines (~10% of the suite) with **zero meaningful coverage loss**. Only 2 are outright deletes; the rest are merges/guts.
- **SPEED call:** The two highest-leverage wins need no test-logic change — **`[profile.test] opt-level=1` in Cargo.toml (2–5× on simulation-heavy Rust)** and **scoped-run scripts (`test:related` / `test:changed`) wired to the loop's build/verify stage**. Plus a real correctness bug to fix: the gate-check skill's `cargo test --lib` **silently skips all 87 integration tests, including the golden flight-fingerprint gate.**
- **GAPS call:** The entire **`+5s` missed-gate penalty feature is untested end-to-end** (race.js skip logic, race-start ruleset, finish-screen/race-hud penalty display) and the **cinewhoop `delay_samples` feel-fix has no dynamic hover-stability guard** — a revert to the old value would pass all current tests. These are the few worth adding.

---

## 2. CHUCK — delete / merge candidates

### Quick first pass — clearly safe (do these together, LOW risk, no coverage loss)

| # | Action | File / block | Net effect |
|---|--------|--------------|------------|
| 1 | **DELETE** | `frontend/src/renderer-alloc.test.js` (130 lines) | Tests THREE.js library semantics (`Color.setRGB` vs `new Color()`) + a stale 2-sprint-old refactor-proof. Tests the library, not app logic. |
| 2 | **DELETE** | `frontend/src/signal-vfx.test.js` (51 lines, 10 tests) | Every test is `not.toThrow()` against a module that no-ops in Node (guards on `window`/`document`). Asserts no behavior. |
| 3 | **MERGE** | `course-store-edge-cases.test.js` → `course-store.test.js` | Same module, same `saveBestLap` fn; split has no organizational reason. Keep all cases, one file. |
| 4 | **MERGE** | `tune-store-edge-cases.test.js` + `tune-store-roundtrip.test.js` → `tune-store.test.js` | 3 files testing one module. **Caveat:** `tune-store-roundtrip.test.js` is a KEEP backbone (serialization fidelity) — preserve every case verbatim during the merge; this is a relocation, not a trim. |
| 5 | **GUT** | `battery-callout.test.js` lines 65–98 | Delete the `not.toThrow()` block + the `expect(true).toBe(true)` placeholder. **Keep** the threshold-value and mute-toggle blocks. |
| 6 | **GUT** | `maps-editor/terrain-mesh.test.js` `describe('grid index math')` (lines 56–78) | 5 tests of `row*cols+col` integer arithmetic — testing JS `*` and `+`. |

### Second pass — low/medium risk (slightly more judgment, do after the quick pass lands green)

| # | Action | File / block | Risk | Note |
|---|--------|--------------|------|------|
| 7 | **MERGE then DELETE** | `renderer-sun-alloc.test.js` (137 lines) → `renderer-terrain-sun.test.js` | LOW | Sun-color correctness (midday/horizon/night) already lives in `renderer-terrain-sun.test.js` §5–6. Delete the alloc-count refactor-proof block; relocate the struct-check / palette-hex cases. **It is also the #5 slowest file (~175 ms)** — see SPEED; removing the per-test `await import('./renderer.js')` here is a double win. |
| 8 | **DELETE** | `course-picker-double-listener.test.js` (123 lines) | LOW-MED | Source-grep test (`readFileSync` + string-match on function body) — brittle, false confidence, and lines 109–122 duplicate lines 71–96. **But:** the chuck lens lists "behavioral DOM mock tests" as a keeper here — verify whether those live in this file or its sibling `course-picker-error-order.test.js` before deleting the whole file. If behavioral cases exist in-file, gut only the `readFileSync` portion. |
| 9 | **GUT** | `course-picker-error-order.test.js` source-grep portion | LOW | Delete the `readFileSync`/source-position assertions; **keep** the behavioral DOM-mock tests (append-before-listener works). |
| 10 | **HALVE** | `physics-overrides.test.js` (15 tests) | LOW-MED | Collapse the 5 separate null/undefined/non-object guard tests into 1–2 parametric cases. **Reconciliation note:** the KEEP lens lists this file as a backbone (debug-hook contract for verify-sim/headless). Both can be true — keep the file, keep the falsy-0/false-not-null cases, only de-duplicate the redundant guard variants. Do not delete the file. |

**Total CHUCK impact:** ~70 test cases / ~700 lines removed (~10% of suite). 2 file deletes (#1, #2), 1 merge-then-delete (#7), 1 conditional delete (#8), 3 merges/relocations (#3, #4), 3 guts (#5, #6, #9), 1 halve (#10).

### Reconciliation with KEEP lens (do NOT chuck despite looking trim-able)
- `physics-overrides.test.js`, `tune-store-roundtrip.test.js` — both appear in CHUCK actions **and** in KEEP. Resolution above: these are merges/de-dupes that **preserve every meaningful case**, never deletions.
- `spectral-view.test.js`, `motor-audio-nonfinite.test.js`, `ui-bus.test.js`, `audio-master.test.js`, `calibration-wizard.test.js` — chuck lens explicitly verified these are fine. Keep.

---

## 3. KEEP — do-not-touch backbone

These pin real behavior / physics math at tight tolerances. A failure here = a real regression, not a flaky test. **Never auto-trim, never re-pin a golden without a deliberate decision.**

### Rust (all of `rust/tests/` is backbone)
1. **`rust/tests/validation_fingerprint.rs`** — HIGHEST. Per-drone golden RPM/current/vz across 9 drones after a 1 s full-throttle burst; ±5% tol. The only thing that catches global flight-feel regressions across the fleet. Re-pin requires a human decision.
2. **`rust/tests/rates_curves.rs`** — rate-curve formula parity with Betaflight (Actual/BF/KISS/QuickRates).
3. **`rust/tests/battery_sag.rs`** — LiPo OCV curve monotonicity + sag model.
4. **`rust/tests/test_filter_bite.rs`** — PT1 gyro/D-term LPF attenuation (Epic 1 filter chain).
5. **`rust/tests/world_collision.rs`** — `set_world_colliders` install/replace/clear + torus gate.
6. **`rust/tests/drone_json_schema.rs`** — all 11 drone JSON files parse + validate.
7. **`rust/tests/validation_metrics.rs`**, **`test_mqtb_calibration.rs`**, **`test_uiuc_calibration.rs`**, **`test_throttle_sweep.rs`** — calibration/sweep regression guards.

### Frontend
1. **`frontend/src/race.test.js`** (545 lines) — HIGHEST JS. Full RaceTracker: gate geometry, sequencing, lap timing, splits, best-lap persistence, multi-gate-per-tick lag fix, DNF, turn-marker side logic.
2. **`frontend/src/gate-banked.test.js`** — banked-gate normal-vector sign contract (header marks it CRITICAL-RISK; one sign flip inverts valid-pass direction).
3. **`frontend/src/gate-types.test.js`** — gate vocabulary + `normalizeGate` (no-mutate contract).
4. **`frontend/src/race-modes.test.js`** — CountdownTimer, finish/DNF conditions, sector math.
5. **`frontend/src/rate-curve.test.js`** (376 lines) — JS rate math, mirror of `rates_curves.rs`; catches JS↔Rust drift.
6. **`frontend/src/feel-overrides.test.js`** — `dramaticRates` wiring + exact deg/s values.
7. **`frontend/src/autotune.test.js`** (447 lines) — full PID-analysis pipeline + gain-suggestion direction.
8. **`frontend/src/fpv-filter.test.js`** + **`fpv-filter-guard.test.js`** — FILTER_PARAMS invariants + no-localStorage constructor regression guard.
9. **`frontend/src/course-store.test.js`** — best-lap course×drone key isolation.
10. **`frontend/src/tune-store-roundtrip.test.js`** — tune export/import fidelity + deep-clone isolation (preserve through the §2-#4 merge).
11. **`frontend/src/drone-json-schema.test.js`** — JS-side fleet integrity (must stay in sync with the Rust schema test).
12. **`frontend/src/maps-editor/map-doc.test.js`** — MapDoc persistence model.
13. **`frontend/src/fft.test.js`** — FFT/PSD correctness for spectral/filter-lab displays.
14. **`frontend/src/blackbox-decimate.test.js`** — telemetry chart min/max envelope (spike-preservation).

---

## 4. SPEED — ranked, integrated with loop economics

The loop's rule is **scoped tests at build/verify, full gate only at merge** (CHARTER §39–41). Several findings below directly close gaps in that rule. Findings are independent and safe to land one at a time.

| Rank | Change | File | Est. saving | Effort | Loop stage |
|------|--------|------|-------------|--------|------------|
| 1 | **`[profile.test] opt-level = 1`** | `rust/Cargo.toml` | 2–5× on simulation-heavy Rust (validation_metrics, tuner, inline physics) — biggest absolute repo win | 2 lines | all stages |
| 2 | **Add `test:related` + `test:changed` npm scripts** (`vitest related` / `vitest run --changed HEAD`) | `frontend/package.json` | builder agents skip ~90% of files on scoped runs | 2 lines | **build/verify** — the missing scoped-run hook the CHARTER assumes exists |
| 3 | **Fix gate-check `cargo test --lib` → split** | `.claude/skills/gate-check/SKILL.md` | correctness, not speed: `--lib` runs only ~170 inline tests and **silently skips all 87 integration tests incl. validation_fingerprint** | 3 lines | `cargo test --lib` (build/verify) + `cargo test` all-targets (merge gate) |
| 4 | **Gate the Rust tuner block** — mark `smoke_tuning` + `calibration_gate_tuned_preset` `#[ignore]`, run via `--include-ignored` at merge only | `rust/src/tuner.rs` (or test cfg) | dev Rust loop ~80 s → ~5 s | ~4 lines | full only at merge gate |
| 5 | **Hoist `await import` out of `beforeEach`** (→ `beforeAll` per describe, with `afterAll` cleanup) | `tuning-panel.dom`, `finish-screen`, `autotune-panel.dom`, `builtin-tunes-panel.dom`, `renderer-sun-alloc` | ~800–1000 ms cold vitest | ~10 lines/file | all stages |
| 6 | **Consolidate `world-layout-groundH.test.js`'s 6 dynamic imports → 1** per describe | `frontend/src/world-layout-groundH.test.js` | ~700 ms (the single slowest file, ~1000 ms) | small | all stages |
| 7 | **Gate / shrink `world-layout-perf.test.js`** — reduce 1M→100K iterations OR move behind `SLOW=1` / `vitest.bench` | `frontend/src/world-layout-perf.test.js` | ~50–380 ms; frees a worker slot early | 1 line | benchmark, not per-commit |
| 8 | **Replace real THREE in `assets/props.test.js`** with the inline fake used by `bando-layout.test.js` | `frontend/src/assets/props.test.js` | ~40–60 ms | small | all stages |
| 9 | **`reporters: process.stdout.isTTY ? ['default'] : ['dot']`** | `frontend/vitest.config.js` | reduces captured-output I/O in agent runs | 1 line | all stages |
| 10 | **vitest workspace split (pure / three)** | new `frontend/vitest.workspace.js` | moderate; enables `--project=pure` precise scoping | ~20 lines | enables tighter build/verify scoping |

**Reconciliation note (tuner gating, #4 vs inventory rec #6):** the inventory lens also suggests *reducing* `smoke_tuning` Nelder-Mead `max_iters` 25→8. Prefer **`#[ignore]` + merge-only run (#4)** over permanently weakening the iteration count — gating keeps the full convergence assertion intact for the merge gate while removing it from the dev loop. Only fall back to the iter reduction if the merge-gate Rust run itself becomes a bottleneck.

**Numbers discrepancy reconciled:** inventory measured 255 Rust unit-lib + 87 integration; speed cites "257." Use inventory's live-measured figures. The discrepancy itself underlines Finding #3 — people are unclear on what `--lib` vs all-targets actually runs.

---

## 5. GAPS — high-value untested behavior worth a test

Ranked by risk. All are narrow, additive, and target shipped-but-unguarded logic.

1. **`RaceTracker.update()` `+5s` ruleset skip path + `advanceToFinish()`** — `race.js:226–235, 321`. ZERO tests. Add `describe('RaceTracker +5s ruleset')`: 5-gate course, cross gate 0 then finish skipping 1–3; assert `event.missedGates === 3`, `event.lapCompleted === true`, and `advanceToFinish()` return. **Highest-value gap** — wrong penalty arithmetic scores races incorrectly in production.
2. **`RaceStart` `ruleset: PLUS_5S` constructor + `snapshot().ruleset`** — `race-start.js:86,260`. The multi-GP mode identity is untested; if stored wrong, `main.js` never activates missed-gate processing. Add a constructor test asserting `snapshot().ruleset === '+5s'`.
3. **`RaceStart.pauseShift(dtMs)`** — `race-start.js:161–167`. ZERO tests; non-trivial (only shifts in ARMED/TONE, ignores ≤0). Arm at t=0, shift +500 ms, assert tone delayed 500 ms.
4. **Cinewhoop `delay_samples` hover-stability guard (Rust)** — `imu.rs:237`. The 2→1 feel-fix is flagged UNVALIDATED in memory; **current goldens are full-throttle and would pass a revert to 2.** Add a dynamic test in `validation_metrics.rs`: hold cinelog35 at hover throttle ~3 s, assert per-motor RPM variance < 10% of mean. The only guard that would fail on a silent revert.
5. **`finish-screen.js` penalty-line display** — `finish-screen.js:265–269,475`. Add one case with `timePenaltyMs: 10000`; assert penalty div text contains `"+10s"`.
6. **`race-hud.js` time-penalty row** — `race-hud.js:185–191`. Add one `updateRaceHud` call with `timePenaltyMs: 5000`; assert `hudRowPenalty` contains `"PEN"` and `"+5s"`.

Gaps 1–4 are the keepers; 5–6 are cheap pilot-facing display guards to add alongside them. Together they fully close the `+5s` penalty feature, which is currently shipped with no end-to-end test coverage at any layer.

---

## 6. NEXT STEPS — ordered, low-risk execution plan

Designed so a future wave can land each step behind a green gate independently. Steps escalate from zero-risk config to test additions.

**Wave A — config-only speed/correctness (no test logic touched, highest ROI):**
1. Add `[profile.test] opt-level = 1` to `rust/Cargo.toml`. Gate: `cargo test` all-targets green. (SPEED #1)
2. Fix `.claude/skills/gate-check/SKILL.md`: build/verify = `cargo test --lib`; merge = `cargo test` (all targets). (SPEED #3) — **do before relying on any scoped Rust run.**
3. Add `test:related` + `test:changed` scripts to `frontend/package.json`. (SPEED #2)
4. Add the `dot`-in-non-TTY reporter to `frontend/vitest.config.js`. (SPEED #9)

**Wave B — quick-pass CHUCK (clearly safe, green after each):**
5. Delete `renderer-alloc.test.js`, `signal-vfx.test.js`. (CHUCK #1, #2)
6. Merge `course-store-edge-cases` → `course-store`; merge `tune-store-edge-cases` + `tune-store-roundtrip` → `tune-store` (preserve every roundtrip case). (CHUCK #3, #4)
7. Gut the three trivial blocks: `battery-callout` lines 65–98, `maps-editor/terrain-mesh` grid-index, and de-dupe `physics-overrides` guard cases. (CHUCK #5, #6, #10)

**Wave C — speed restructuring (verify timings before/after):**
8. Hoist `await import` to `beforeAll` in the 4 `*.dom.test.js` files + collapse `world-layout-groundH` imports. (SPEED #5, #6)
9. Gate/shrink `world-layout-perf.test.js`; swap `assets/props.test.js` to the THREE fake. (SPEED #7, #8)
10. Gate the Rust tuner block (`#[ignore]` + merge-only `--include-ignored`). (SPEED #4)

**Wave D — second-pass CHUCK + GAPS (most judgment):**
11. Merge-then-delete `renderer-sun-alloc` → `renderer-terrain-sun`; resolve `course-picker-double-listener` / `course-picker-error-order` (delete source-grep, keep behavioral). (CHUCK #7, #8, #9)
12. Add the `+5s` penalty tests: `race.test.js` skip path, `race-start` ruleset + `pauseShift`, `finish-screen` + `race-hud` penalty display. (GAPS #1, #2, #3, #5, #6)
13. Add the cinewhoop hover-stability test in `validation_metrics.rs`. (GAPS #4) — run `physics-fingerprint` after; this guard protects a flagged-unvalidated change.

**Gate discipline throughout:** each step is committed as one logical unit (never pushed — owner pushes), scoped tests at build/verify, full green-gate (vitest + build + e2e smoke + cargo all-targets, WASM rebuild if Rust touched) before any merge to dev. Wave A step 2 must land first so later waves' Rust runs actually exercise the integration goldens.
