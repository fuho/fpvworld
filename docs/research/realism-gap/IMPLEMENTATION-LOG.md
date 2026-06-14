# Implementation Log — Realism Epics (resumable coordinator state)

> The coordinator updates this after **every** state change. It is the source of truth for
> resuming after a context clear: a fresh coordinator reads
> [11-execution-plan.md](11-execution-plan.md) + this file and continues from the first
> non-terminal epic. Status values: `PENDING` → `IMPLEMENTING` → `IN-REVIEW` → `MERGED`, or
> `BLOCKED` / `NEEDS-USER`.

## Run header
- Run started (UTC): _<fill at Wave 0>_
- BASE_SHA (after docs commit): _<fill at Wave 0>_
- Integration branch: `feat/realism-epics`
- Build notes (exact commands if they differ from §3): _<fill if discovered>_

## Status board

| Epic | Branch | Status | Last SHA | Native tests | WASM | Reviewer | Notes |
|------|--------|--------|----------|--------------|------|----------|-------|
| 1 gyro-noise | epic/1-gyro-noise | PENDING | — | — | — | — | Wave 1; read doc 10 |
| 2 ang-damping | epic/2-ang-damping | PENDING | — | — | — | — | Wave 1; merge after 1 |
| 3 trans-lift | epic/3-trans-lift | PENDING | — | — | — | — | Wave 2 |
| 5 estimator | epic/5-estimator | PENDING | — | — | — | — | Wave 3; MERGE AFTER 1 |
| 6 vrs | epic/6-vrs | PENDING | — | — | — | — | Wave 2; MERGE AFTER 3 |
| 4 harness | epic/4-harness | PENDING | — | — | — | — | after 1 is merged |
| 7 bemt | — | DEFERRED | — | — | — | — | out of scope this run |
| 8 inertia | — | DEFERRED | — | — | — | — | out of scope this run |

## Merge order log (append one line per merge)
<!-- e.g. "2026-06-15T14:02Z  merged epic/1-gyro-noise  integration HEAD=abc1234  gate=GREEN" -->

## Decisions (documented defaults chosen autonomously)
<!-- epic, decision, why -->

## Blockers / NEEDS-USER
<!-- epic, what, last SHA, failing detail (<=30 lines), where to resume -->

## End-of-run report
<!-- filled when no epic is runnable: merged list + final SHA, blocked list, next session -->
