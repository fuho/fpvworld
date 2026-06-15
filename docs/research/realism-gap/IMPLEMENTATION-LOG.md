# Implementation Log — Realism Epics (resumable coordinator state)

> The coordinator updates this after **every** state change. It is the source of truth for
> resuming after a context clear: a fresh coordinator reads
> [11-execution-plan.md](11-execution-plan.md) + this file and continues from the first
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
| 3 trans-lift | epic/3-trans-lift | REVIEW-PASS→MERGING | dda58ad | 206 pass | ok | PASS | base df648d8; merging now; Epic6 after |
| 5 estimator | epic/5-estimator | FIX-ITER-1 | 9515d7e | 289 pass | ok | FAIL | specific-force sign bug; fix agent spawned (bg) |
| 6 vrs | epic/6-vrs | PENDING | — | — | — | — | Wave 2; MERGE AFTER 3; launch after Epic3 merged |
| 4 harness | epic/4-harness | REVIEW-PASS | 9cf7e74 | 233 pass | ok | PASS | tests-only; rebase+merge after Epic3 |
| 7 bemt | — | DEFERRED | — | — | — | — | out of scope this run |
| 8 inertia | — | DEFERRED | — | — | — | — | out of scope this run |

## Merge order log (append one line per merge)
<!-- e.g. "2026-06-15T14:02Z  merged epic/1-gyro-noise  integration HEAD=abc1234  gate=GREEN" -->
- merged epic/1-gyro-noise (bd71666)  integration HEAD=37d04ef  gate=GREEN (281 tests, wasm ok, determinism ok)
- merged epic/2-ang-damping (rebased dd201b2)  integration HEAD=df648d8  gate=GREEN (282 tests, wasm ok)

## Decisions (documented defaults chosen autonomously)
<!-- epic, decision, why -->
- Wave0: BASE_SHA pinned to HEAD of dev `8c0d0bd` (doc said `0398238` but a newer commit explicitly re-pinned base to HEAD).
- Epic1: accepted white-floor-AFTER-biquad deviation (reviewer judged it physically superior — flat broadband vs biquad-concentrated); coeff placeholders C1=0.006/BROADBAND=0.5 chosen to not break existing physics tests (documented placeholders). Both reviewer-PASS.
- Epic1/2: validation_fingerprint.rs golden values re-pinned (documented procedure in that test file) — expected response to physics changes, not masking.
- Wave2/3 BASE: Epics 3, 4, 5 base off **integration HEAD df648d8** (contains Epic1+2), NOT original BASE_SHA — Epics 4 & 5 depend on Epic 1's new `Imu::update(motor_rpms)` API + noisy gyro and cannot compile against old base; Epic 3 bases there too to cut rebase churn. base-verify for these = `merge-base --is-ancestor df648d8 HEAD`.
- SendMessage tool unavailable this run → cannot continue a returned agent; rebases/fixes done by spawning a fresh agent pointed at the existing worktree path.

## Blockers / NEEDS-USER
<!-- epic, what, last SHA, failing detail (<=30 lines), where to resume -->

## End-of-run report
<!-- filled when no epic is runnable: merged list + final SHA, blocked list, next session -->
