# Retrospective: Value & Quality — run feature-waves-2026-06-19b

Run period: 2026-06-19 14:53–15:38 CEST (57-minute window).
Base SHA: 25d3503. Shipped to dev: P7 (1225823), P2 (d411c5b), P6 (5035d8d).

---

## What actually happened (grounded in LEDGER + RUN docs)

The CEO launched four parallel feature teams (P2/P3/P6/P7) plus two additional bold-bet batches
(P8–P11). Of the six backlog items started:

- P7 (battery OSD bar + voice): SHIPPED. Small, disjoint, no feel risk.
- P2 (missed-gate +5s penalty ruleset): SHIPPED. But with **zero unit tests** for genuinely
  new logic (RaceRuleset/penalty accrual). A dead helper `advanceToFinish()` was also left in
  race.js.
- P6 (banked/tilted gates): SHIPPED. Green, dual adversarial verify.
- P3 (structured gyro noise): CLOSED as a no-op. The code was already on base 25d3503; the
  auto/p3-gyro-noise branch contained only 2 Goertzel spectral tests, no user-visible change.
  The Product Agent marked it OPEN with M-size, and the wave director allocated a full opus
  physics-fingerprint verify slot to it — all wasted.
- P8 (ghost battles): worktree was empty / base only. No work done.
- P9/P10/P11 (elimination, Azores campaign, freestyle trickline): branches built by stopped
  directors, none gate-verified, worktrees removed at cleanup. Zero user value shipped.

Resource burn: the run leaked 21 browser tabs + vite dev servers (observed and cleaned at
shutdown). The full 3774-test suite ran at THREE stages per feature (builder/verifier/merge)
rather than once at merge. A P10 double-plan consumed two teams on the same feature.

---

## What went WRONG

### Finding 1: P3 "verify before build" gap — the Product Agent didn't check the repo

The Product Agent proposed P3 ("structured gyro noise") as an M-size open feature. Its own
backlog entry correctly notes "complete implementation spec exists." What it failed to do was
run a quick grep/diff to check whether imu.rs already contained that code. The LEDGER shows
the wave director ran `cargo test --lib`, applied the physics-fingerprint skill, and produced a
green result — all against code that was byte-identical to base. The wave director found nothing
to build because there was nothing to build, but it didn't detect this before allocating a full
team. The entire P3 slot (team build + opus verify + fingerprint harness) was wasted on a
no-op.

**Root cause:** The Product Agent's HARD RULES say "Don't re-propose what already exists. Check
the repo." It did check the backlog for duplicates but did NOT grep the actual implementation
files before rating the proposal M-size and marking it open. A single `grep delay_samples
rust/src/imu.rs` would have revealed the fix was already in. The Product Agent and the wave
director both need a mandatory "does this already exist?" gate before any team is spun up.

### Finding 2: P2 shipped with zero tests for new logic

P2 introduced a new RaceRuleset abstraction and penalty-accrual path. The LEDGER explicitly
notes "builder added ZERO unit tests for genuinely new logic." The CHARTER's PRIME DIRECTIVE
says "Write tests ONLY for genuinely new logic." This is the exact case where a test IS
warranted: penalty accrual is a rule-engine behavior with edge cases (same gate twice, penalty
cap, penalty display) that silent regressions in race.js could break invisibly. The dead
`advanceToFinish()` helper being left in place is a secondary symptom — the builder didn't do
a final cleanup pass.

**Root cause:** The CHARTER says to write tests for genuinely new logic, but gives the builder
no concrete checklist item to confirm they did. "Tests ONLY for genuinely new logic" is being
read as license to skip tests; the builder skipped. The independent verifier's checklist also
didn't include "confirm test coverage for new rule logic."

### Finding 3: Bold bets (P8–P11) started but none finished — poor pacing against the window

The CEO launched a second director batch for P8–P11 (L/M features: ghost battles, elimination,
campaign, freestyle scoring) in a 57-minute window that had already consumed ~30 minutes on
the first batch. L-size features each require design + impl + verify. The directors were stopped
mid-flight and the surviving branches were unverified shells. This consumed tokens, leaked
resources (vite servers, browser tabs), and produced nothing shippable. The CHARTER's PACING
rule says "pace waves to checkpoint BEFORE the reset; don't start a wave you can't finish."

**Root cause:** The PACING check was applied to individual S/M features in batch 1 but not to
the decision to launch a second batch of L features near the 30-minute mark. The CEO's context
did not visibly model "how much calendar time does this batch need?" before committing. The
decision log says the board prompted bolder bets at 15:06; the CEO complied without re-checking
remaining window time.

### Finding 4: Full test suite ran at every stage, tripling test costs

The CHARTER's BUILD/VERIFY/GATE ECONOMICS section was written DURING this run (as a corrective),
which means the run that triggered it did not have the rule. But the corrective is now in the
charter, so the next run will have it. The key observation is that the run burned 3x the
necessary test cost (3774 tests × 3 stages × 4 features) because there was no scoping rule.
At build time only touched-file tests are needed. At verify only feature-specific tests are
needed. The full suite belongs only at merge.

**Root cause:** No prior rule existed. The corrective was applied in-run and is now encoded.
This finding is partially resolved but belongs here so the next CEO knows WHY the rule exists
and what the measured cost was (21 leaked sim instances, 3x suite burn).

### Finding 5: P10 double-plan — director didn't enforce de-dup

Two director agents were each handed the full backlog and both independently selected P10
(Azores campaign). They both started worktrees for it. The de-dup rule was also written as a
corrective mid-run. The underlying cause: the director's planning prompt did not include
"check the LEDGER's active worktrees list before claiming a backlog item."

**Root cause:** The director's mandate was "pick N disjoint-file features from the backlog,"
which correctly enforces file-level disjointness but not identity-level de-dup across parallel
directors. When two directors run in parallel, each can claim the same backlog item because
neither sees the other's in-flight claim until after the fact.

---

## What went RIGHT (keep doing)

### R1: Disjoint-file selection made parallel merges clean

P2/P7/P6 touched non-overlapping file sets (course-picker/finish-screen vs osd/audio vs
gate-types/editor/scorer). All three merged to dev in series with zero conflicts. This is the
core throughput lever of the parallel architecture and it worked exactly as designed.

### R2: Dual adversarial verifier on P6

P6 (banked gates) used two independent opus verifiers on the crossing-plane math — a
deliberate high-stakes call because the normal-vector sign flip was flagged as the main risk.
Both passed; the merge was clean. The pattern of scaling verification intensity to the risk
profile is sound and should be the default for any Rust/physics/scoring logic.

### R3: In-run corrective via CHARTER amendment

When the board identified the test-suite waste and the leaked resources at 15:38, the CEO
encoded corrective rules (BUILD/VERIFY/GATE ECONOMICS) into the CHARTER immediately, then shut
down cleanly rather than continuing with bad economics. The loop didn't keep burning. The
ability to improve its own operating rules within a run is a genuine strength.

### R4: Clean shutdown and resource recovery

31 Playwright tabs, 12 orphaned worktrees, and non-:3000 vite servers were all cleaned up
before the run closed. The owner's :3000 dev server was never touched. This is the baseline
expectation but it's worth noting because the cleanup took deliberate effort and the LEDGER
gave the next CEO a clean starting state.

### R5: LEDGER-driven DECISION LOG carried intent forward

The decision log correctly recorded WHY P1 (racing-line coach) was deferred in favor of P2
(smaller, window-safe), and WHY the board-prompted bolder bets triggered a second batch. A
future CEO reading the LEDGER tail can reconstruct the reasoning without re-running the
research. This is the mechanism working as intended.

---

## Concrete improvements

### I1: Product Agent must grep implementation files before rating a proposal

Add to PRODUCT-AGENT.md HARD RULES: "Before writing any proposal, verify the proposed feature
is NOT already implemented. For Rust features, grep the relevant .rs files. For JS features,
grep the relevant src/ modules. If the code already exists and is shipped, close the proposal
with a note — do NOT rate it open." This is the direct fix for P3.

### I2: Wave director must run an existence-check before spinning up a team

Add to CHARTER PER-WAVE LOOP step 2: "Before the director spins up a team for any feature,
a discovery agent (haiku) runs a targeted grep/read of the relevant files and returns one line:
'exists: yes|no, evidence: <file:line>'. If 'yes', the director closes the backlog item as
already shipped and picks the next open one. No team is spun up for a no-op."

### I3: Builder checklist: new rule logic requires at least one test

Add to CHARTER build expectations: "If the feature introduces a new rule engine, state machine,
or scoring path (anything with 'if it follows rule X → Y'), the builder MUST write at least
one regression test for the core logic path before the wave can be marked done. The independent
verifier's checklist must explicitly confirm this test exists and is non-trivial." This closes
the P2 gap without conflicting with the "no coverage padding" mandate.

### I4: Time-budget check before launching a new director batch

Add to CHARTER PER-WAVE LOOP step 1: "Before launching a director batch, estimate the calendar
time needed: S features = ~10m each, M = ~20m each, L = ~35m each. Sum the batch. If
`now + sum > window_resets_at - 15m`, reduce the batch to what fits or defer to the next window.
Never launch a batch you cannot finish and gate." This is the direct fix for the P8–P11 waste.

### I5: Director planning must cross-check LEDGER active worktrees for de-dup

Add to CHARTER ORG STRUCTURE under ENGINEERING DIRECTOR: "The director's planning step must
read the LEDGER 'Active worktrees' list before claiming any backlog item. A feature already
claimed (marked [~] or listed with an active worktree) may not be claimed by a second team.
Return a de-dup error if a collision is detected, then pick the next open item." This closes
the P10 double-plan gap.

### I6: Hold policy for unvalidated feel changes must be enforced by the verifier, not just noted

P5 (translational lift) has a HOLD flag because it is a feel change. The current CHARTER notes
this in a comment but does not give the verifier an explicit instruction to enforce it. Add to
CHARTER: "Any feature that modifies Rust physics (imu.rs, motor.rs, wind.rs, pid.rs, esc.rs)
is a FEEL CHANGE. The wave director must flag it in the compact result row with 'feel-risk:
yes'. The CEO may NOT merge it to dev without first logging it in the LEDGER as an open owner
flight-test item and writing the revert instruction. Gated-green is necessary but not sufficient
for feel changes." The P3 cinewhoop caveat from the prior run already demonstrates the cost of
unvalidated feel changes compounding.

---

## Summary table

| Finding | Severity | Status | Fix |
|---------|----------|--------|-----|
| F1: Product Agent didn't verify feature existence | High | Open | I1 + I2 |
| F2: P2 shipped with no tests for new rule logic | High | Open | I3 |
| F3: Bold bets started that couldn't finish in window | Medium | Open | I4 |
| F4: Full test suite at every stage (3x cost) | Medium | Resolved in-run | CHARTER already updated |
| F5: P10 double-plan across parallel directors | Low | Resolved in-run | CHARTER already updated, I5 reinforces |

Top systemic fix: enforce an existence-check before any team is spun up (I1+I2) — this prevents
the class of wasted waves where the backlog lags the repo state.
