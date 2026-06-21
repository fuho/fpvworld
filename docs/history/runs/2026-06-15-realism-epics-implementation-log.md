# Implementation Log — Realism Epics (resumable coordinator state)

> The coordinator updates this after **every** state change. It is the source of truth for
> resuming after a context clear: a fresh coordinator reads
> [11-execution-plan.md](../../research/realism-gap/11-execution-plan.md) + this file and continues from the first
> non-terminal epic. Status values: `PENDING` → `IMPLEMENTING` → `IN-REVIEW` → `MERGED`, or
> `BLOCKED` / `NEEDS-USER`.

## Run header
- Run started (UTC): 2026-06-15 (coordinator autonomous run)
- BASE_SHA (after docs commit): `8c0d0bd7398e5a8cac421a4d8caac4f12d29a68a` (HEAD of `dev`; doc's expected `0398238` superseded by commit `8c0d0bd` "pin base to HEAD")
- Integration branch: `feat/realism-epics` (created from BASE_SHA; main checkout stays on it for whole run)
- Build notes (exact commands if they differ from §3): _<fill if discovered>_

### Wave 0 — DONE
- Confirmed on `dev`, `git status docs/research/realism-gap` clean (only untracked `.claude/`, unrelated).
- Pinned BASE_SHA=`8c0d0bd`. Created + switched to `feat/realism-epics`.
- Wave schedule: W1 = Epic 1 + Epic 2 (parallel impl, merge 1→2). W2 = Epic 3 then Epic 6. W3 = Epic 5 (after 1). Epic 4 scaffold after 1 merged.

## Status board

| Epic | Branch | Status | Last SHA | Native tests | WASM | Reviewer | Notes |
|------|--------|--------|----------|--------------|------|----------|-------|
| 1 gyro-noise | epic/1-gyro-noise | MERGED | bd71666 | 281 pass | ok | PASS | merged @ integ 37d04ef; gate GREEN |
| 2 ang-damping | epic/2-ang-damping | MERGED | dd201b2 | 282 pass | ok | PASS | rebased onto 37d04ef; merged @ integ df648d8; gate GREEN |
| 3 trans-lift | epic/3-trans-lift | MERGED | dda58ad | 206 pass | ok | PASS | merged @ integ f09d607; gate GREEN |
| 5 estimator | epic/5-estimator | MERGED | 81b848a | 214 pass | ok | PASS | rebased onto e80ca3f; merged @ integ 431d1c8; gate GREEN |
| 6 vrs | epic/6-vrs | MERGED | c835f03 | 217 pass | ok | PASS | rebased clean onto 431d1c8; merged @ integ ec171b7; gate GREEN |
| 4 harness | epic/4-harness | MERGED | 9cf7e74 | 4 suites pass | ok | PASS | merged @ integ e80ca3f; gate GREEN |
| 7 bemt | — | DEFERRED | — | — | — | — | out of scope this run |
| 8 inertia | — | DEFERRED | — | — | — | — | out of scope this run |

## Merge order log (append one line per merge)
<!-- e.g. "2026-06-15T14:02Z  merged epic/1-gyro-noise  integration HEAD=abc1234  gate=GREEN" -->
- merged epic/1-gyro-noise (bd71666)  integration HEAD=37d04ef  gate=GREEN (281 tests, wasm ok, determinism ok)
- merged epic/2-ang-damping (rebased dd201b2)  integration HEAD=df648d8  gate=GREEN (282 tests, wasm ok)
- merged epic/3-trans-lift (dda58ad)  integration HEAD=f09d607  gate=GREEN (286 tests, wasm ok)
- merged epic/4-harness (9cf7e74)  integration HEAD=e80ca3f  gate=GREEN (all suites, wasm ok; mqtb unused-var warns only)
- merged epic/5-estimator (rebased 81b848a)  integration HEAD=431d1c8  gate=GREEN (214 tests, wasm ok; Epic3 force tests still pass)
- merged epic/6-vrs (rebased clean c835f03)  integration HEAD=ec171b7  gate=GREEN (217 tests, wasm ok; all prior-epic tests still pass)

## Decisions (documented defaults chosen autonomously)
<!-- epic, decision, why -->
- Wave0: BASE_SHA pinned to HEAD of dev `8c0d0bd` (doc said `0398238` but a newer commit explicitly re-pinned base to HEAD).
- Epic1: accepted white-floor-AFTER-biquad deviation (reviewer judged it physically superior — flat broadband vs biquad-concentrated); coeff placeholders C1=0.006/BROADBAND=0.5 chosen to not break existing physics tests (documented placeholders). Both reviewer-PASS.
- Epic1/2: validation_fingerprint.rs golden values re-pinned (documented procedure in that test file) — expected response to physics changes, not masking.
- Wave2/3 BASE: Epics 3, 4, 5 base off **integration HEAD df648d8** (contains Epic1+2), NOT original BASE_SHA — Epics 4 & 5 depend on Epic 1's new `Imu::update(motor_rpms)` API + noisy gyro and cannot compile against old base; Epic 3 bases there too to cut rebase churn. base-verify for these = `merge-base --is-ancestor df648d8 HEAD`.
- SendMessage tool unavailable this run → cannot continue a returned agent; rebases/fixes done by spawning a fresh agent pointed at the existing worktree path.
- Epic5: first review FAILED on the specific-force sign/frame bug (the brief's predicted classic bug). Fix iteration 1 corrected `f_body = R^T·(a_total + g_up)` (a_total = force/mass already includes gravity; g_up=(0,0,+GRAVITY) per the project's `gravity=(0,0,-g·m)` convention), added a realistic-2g trust-window test, tightened the angle-mode re-pin from 350→330 (measured peak 296.57). Re-review PASS.
- End-of-run: all of 1,2,3,4,5,6 MERGED. Epics 7 & 8 NOT started despite "everything else merged" — Epic 8 is gated on a payload/camera-config feature that does not exist (no safe default; starting would invent scope) and Epic 7 needs an architectural offline UIUC-fit pipeline. Lowest-risk choice = defer both to next session (per §8 fallback), not halt. Coefficient placeholders across all epics remain pending blackbox calibration.

## Blockers / NEEDS-USER
<!-- epic, what, last SHA, failing detail (<=30 lines), where to resume -->

## End-of-run report

**Run complete — 2026-06-15. All in-scope epics MERGED; no blockers; nothing pushed.**

### Integration branch
- `feat/realism-epics` in the main checkout. **Final integration HEAD = `ec171b7c96557fb6a4c3ec463d8c5067ac99caa8`.**
- BASE_SHA this run = `8c0d0bd` (HEAD of `dev` at start).

### MERGED (6 of 6 in scope) — merge order & integration SHAs
| Epic | Final epic SHA | Merged-at integ HEAD | Gate |
|------|----------------|----------------------|------|
| 1 gyro-noise (RPM-keyed structured vibration, magic-circle oscillators + 180 Hz frame resonance biquad + white floor + Nyquist fold-back; `Imu::update(motor_rpms)`) | bd71666 | 37d04ef | GREEN |
| 2 ang-damping (RPM/airspeed-scaled angular damping `ω*=exp(-(k0+k1·Ω̄)·dt)`) | dd201b2 (rebased) | df648d8 | GREEN |
| 3 trans-lift (hub-force pitch-back + translational-lift thrust boost in `calculate_forces`) | dda58ad | f09d607 | GREEN |
| 4 harness (headless throttle-sweep .bbl/.csv export, filter-bite assertion, UIUC C_T/C_P polynomial fit, MQTB steady-state cross-check — tests/ only) | 9cf7e74 | e80ca3f | GREEN |
| 5 estimator (Betaflight-parity Mahony AHRS on Epic-1 noisy gyro; estimated quat feeds Angle/Horizon) | 81b848a (rebased; fixed sign bug) | 431d1c8 | GREEN |
| 6 vrs (Wayne Johnson momentum-theory mean inflow correction layered over the existing stochastic propwash burble) | c835f03 (rebased clean) | ec171b7 | GREEN |

### Combined test status at final HEAD `ec171b7`
- Native: **217 lib unit tests + all integration suites GREEN, 0 failures** (battery_sag 16, fingerprint 10, validation_metrics 23, world_collision 14, rates_curves 15, filter_bite 4, throttle_sweep 1, uiuc 1, mqtb 1, drone_json 2).
- WASM (`wasm32-unknown-unknown --release`): **builds clean.**
- Determinism: preserved for identical inputs across all epics (Epic 1's RPM-dependent noise semantics handled by feeding identical RPM history in `test_imu_deterministic`; Epic 5 estimator deterministic with fixed bias seed).
- Clippy: 7 PRE-EXISTING errors in blackbox.rs/colliders.rs/esc.rs/lib.rs (not introduced by these epics); minor unused-var warnings in the new MQTB test. Non-blocking.

### BLOCKED / NEEDS-USER
- None. Epic 5 required one fix iteration (specific-force sign/frame) — resolved and re-reviewed PASS.

### DEFERRED to next session
- **Epic 7 (BEMT surrogate):** needs the offline UIUC prop-fit pipeline (the Epic-4 scaffold now produces the C_T(J)/C_P(J) polynomial shape it can build on) → architectural; start as a fresh worktree.
- **Epic 8 (non-diagonal inertia):** gated on a payload/camera-config feature that does not yet exist — build that feature first, then the inertia tensor work.
- **Blackbox calibration of ALL placeholder coefficients** — every epic shipped its tunables as documented PLACEHOLDER consts (Epic1 C1/C2/C3 + broadband density; Epic2 k0/k1; Epic3 C_H/k_TL/hub-height; Epic5 Kp/bias/noise; Epic6 Johnson poly coeffs). These need a real quad blackbox log + the spectrogram-match TODO (out of scope AFK — needs real flight data). Respect the UIUC-Reynolds caveat (shape not absolute coeffs) when calibrating Epics 3/7.

### Notes for the user
- **Nothing was pushed. `master`/`dev` untouched.** All work is on `feat/realism-epics` (final HEAD `ec171b7`) in the main checkout. Review it and merge upward yourself.
- The ledger received several `chore(ledger)` commits on the integration branch (to survive `reset --hard` safety during merges) interleaved with the 6 `merge(epicN)` commits — squash/ignore as you prefer.
- Recommended verification before merging upward: run the app and fly Angle mode (bounce-back on punch-out), forward flight (nose-up pitch-back + lower altitude-hold throttle at speed), and a steep descent (VRS thrust loss + propwash shake). Empirical feel-check per [[fpv-sim-feel-feedback]] — the dramatic figures (15–25° punch-out, etc.) are NOT asserted in tests and depend on the placeholder coefficients.
