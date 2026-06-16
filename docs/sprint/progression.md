# Sprint: Progression — Medals, New Evaluators, New Stages

## What shipped

### Medal system (`training.js`)
- `medalFor(value, tiers)` — pure helper; returns `'gold'|'silver'|'bronze'|null` by comparing value against inclusive upper-bound thresholds. Lower value wins higher medal (time-based).
- `nextTierDelta(value, tiers)` — returns `{ nextMedal, delta }` showing how far the pilot is from the next tier, or `null` if already gold.
- Both are exported and fully headless-testable (no DOM dependencies).

### New evaluators (`training.js`)
- `evaluateGatePass(state, params, progress, dtMs)` — counts `state.gatesPassedThisFrame` each frame; passes when `gatesPassed >= requiredGates`; fails on crash or time limit.
- `evaluateSpeedBurst(state, params, progress, dtMs)` — accumulates `holdMs` while `state.airspeedMs >= minSpeedMs`; passes when `holdMs >= holdDurationMs`; fails on crash or time limit.
- Both exported and dispatched from `evaluateDrillObjective`.

### New `EvalType` constants
- `GATE_PASS = 'gate_pass'`
- `SPEED_BURST = 'speed_burst'`

### New drill stages (`DRILL_STAGES`)
| id | type | key params | tiers (gold/silver/bronze ms) |
|---|---|---|---|
| `hover_hold_1` | HOVER_HOLD | ±0.5 m, 5 s hold | 8000 / 15000 / 30000 |
| `hover_hold_2` | HOVER_HOLD | ±0.25 m, 8 s hold | 12000 / 25000 / 50000 |
| `gate_pass_1`  | GATE_PASS  | 5 gates, 30 s limit | 10000 / 18000 / 28000 |
| `speed_burst_1`| SPEED_BURST | 8 m/s for 3 s, 30 s limit | 5000 / 10000 / 20000 |

### Result overlay (`_showResult` in `training.js`)
- Earned medal displayed with emoji + colour (`#ffd700` gold, `#c0c0c0` silver, `#cd7f32` bronze).
- Next-tier delta shown in italic beneath the medal (or standalone when no medal earned).
- CSS classes: `.tr-medal`, `.tr-medal-gold/silver/bronze`, `.tr-next-tier`.

### Finish screen (`finish-screen.js`)
- Imports `medalFor` and `nextTierDelta` from `training.js`.
- Accepts optional `result.tiers` field; computes and renders medal + next-tier delta between the delta row and the leaderboard.

## Test counts
- Before: 920 passing across 43 files
- After: 948 passing across 43 files (+28 new tests)

## Constraints respected
- No top-level `window`/`document` access in `training.js`.
- All new evaluators are pure functions (no DOM, no side effects).
- `main.js` was not touched.
