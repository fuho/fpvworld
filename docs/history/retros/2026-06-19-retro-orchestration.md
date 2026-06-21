# Orchestration Retrospective — 2026-06-19 runs

> Analyst lens: orchestration economics, model sizing, parallelism vs thrash,
> serial-merge bottleneck, context discipline.
> Evidence base: LEDGER.md, CHARTER.md, AUTOPILOT.md, PRODUCT-AGENT.md,
> RUN-2026-06-19-race-overhaul.md, RUN-2026-06-18-wide-sprint.md, PRODUCT-BACKLOG.md.

---

## What actually ran today (two runs)

**Run A — race overhaul (morning, multi-wave, token-window reset mid-run)**
Architecture: flat. One CEO orchestrated individual feature agents directly.
No CPO layer, no Engineering Director layer. CEO read diffs, read files, ran gates itself.
Six feature waves shipped (physics fix, gateviz, racingline, racestart, tinyrace, gateshapes,
tracks, LED polish, adversarial bug-hunt). Total: 8+ waves, 33 commits, ~46 worktrees at peak.
Ended with a node_modules symlink incident and a manual token-window-reset recovery.

**Run B — feature-waves-2026-06-19b (afternoon, 57-min window)**
Architecture: revised mid-run. Two-layer structure (CEO → CPO + Eng Director) added to
CHARTER.md during the run after the board called out resource waste.
Four parallel teams launched (P2, P3, P6, P7). Three features shipped (P7, P2, P6).
Ended with cleanup of 31 Playwright tabs, leaked Vite servers, 12 worktrees, and 9
unverified surviving branches.

---

## Finding 1: The CEO self-executed too often, violating its own charter

**Evidence (Run A):** The CEO read gate output directly, chose hotkeys for features,
detected the hotkey collision between gateviz and racingline, moved the key at merge, ran
`git worktree remove`, ran `npm ci` after the node_modules incident, and wrote the adversarial
bug fixes itself. CHARTER says "Tempted to read a file, edit code, or scan test output yourself?
That's a smell — delegate it. Your hands stay clean." None of that happened in Run A.

**Why it matters:** Every file the CEO reads and every test log it scans is context consumed.
The CEO's window is the most expensive window in the chain (it's opus). A CEO that implements
costs the same as a director but does half the orchestration. In Run A the CEO spent enough
context on implementation details that it had to stop mid-run when the window reset —
the context wasn't available to finish the wave.

**Fix:** Hard-wire a CEO checkpoint: before any `Read`, `Edit`, `Bash`, or direct gate
invocation, the CEO must ask "could a haiku scout tell me this in one line?" If yes, delegate.
The only Bash calls a clean CEO makes are: `date`, LEDGER reads/writes, and lease management.

---

## Finding 2: Opus everywhere — the most concrete waste

**Evidence (Run B):** The board steer log explicitly says "full 3774-test suite at
build+verify+merge = 3x waste." But the deeper waste was model selection. Looking at what
the runs actually needed:
- Recovery state-check (is this branch green or partial?): haiku sufficient. Got opus.
- CPO product research: sonnet sufficient for most passes; opus only for final synthesis
  and adversarial challenger. Got opus throughout.
- Feature builder (normal JS wiring like P2 missed-gate or P7 OSD bar): sonnet sufficient.
  Got opus by default because the charter said "opus for design."
- Verifier (independent adversarial check): opus justified. Correct.
- Gate runner (run vitest related, report pass/fail): haiku sufficient. Got sonnet/opus.

**Rough cost ratio on a 57-min window:** opus ≈ 5x haiku. If 4 of 8 sub-agents could have
been haiku, the effective throughput doubles for the same token budget.

**Fix:** Make the model policy a decision tree, not a policy statement:
```
haiku:  discovery, mechanical search, file diffs, test-runner verdicts, state checks
sonnet: normal feature implementation (>80% of builders), CPO research passes
opus:   design with real tradeoffs, adversarial verifier, hard logic (physics/math),
        CEO/CTO itself
```
The current charter says this but leaves "opus for design" broad enough that every
engineering director defaults to it. Narrow the definition: opus for design means
"ambiguous architecture with real tradeoffs," not "I'm writing a new JS module."

---

## Finding 3: Parallelism scaled past the single-laptop ceiling

**Evidence:** Run B launched 4 parallel teams simultaneously on a single MacBook.
Each team ran: a builder (vite dev server on unique port), then a verifier (Playwright +
another vite dev server + headless Chromium), then optionally a physics-fingerprint run.
At peak that is: 4 Vite processes + 4 Playwright/Chromium instances + root :3000.
Result: 31 orphaned Playwright tabs and leaked Vite servers at teardown; the board observed
the machine was thrashing before the mid-run reorg.

**The structural problem:** The CHARTER's "more teams = more throughput; that's the lever
the board wants pulled" is correct for a cloud fleet but wrong for a single laptop.
On a 4-core / 16–32 GB MacBook the marginal return on a 5th parallel agent is negative —
it slows all other agents and increases the probability of flaky tests (the perf tests are
documented as flaky under parallelism in the RUN-2026-06-18 record).

**The right number:** Empirically, 2–3 parallel feature teams with disjoint files is the
single-laptop optimum. The third team keeps the CPU busy during build/install waits on
the first two. The fourth team competes for the same cores.

**Fix:** CHARTER cap: "no more than 3 parallel feature teams per batch on a single laptop."
The director should plan 3 disjoint features, not N. If the backlog has more, they queue
for the next batch.

---

## Finding 4: The serial-merge bottleneck is correctly identified but incompletely solved

**Evidence:** The CHARTER correctly names serial merges as necessary (one merge at a time,
merge-base check, no concurrent dev-tree touches). Run B executed this correctly: P7 merged
first, then P2, then P6. No conflicts. That is the RIGHT design.

**What was missed:** The bottleneck is not just merge order; it is the full-gate cost at
merge time. The gate runs 3774 tests. With 3 features queued, the CEO waits through
3 × (3774-test run + build + e2e) = ~15 minutes of sequential gating. In a 57-minute
window that is ~26% of the budget on gates alone, before accounting for the workers' own
scoped tests.

**The fix is already in the CHARTER** (full gate only at merge, scoped tests at build/verify
time). Run B added this mid-run. What needs to happen is enforcement at the director level:
the director MUST NOT run the full suite; it must return the scoped-test result only, and the
CEO runs the full gate exactly once per merge. The surviving unverified branches (P1, P4,
P5, P8–P11) all lack a full gate — they are not CEO-mergeable as-is, which is correct; they
need the full gate on current dev before the CEO can merge them.

**One additional improvement:** Parallelize the 3 merges structurally. After P7 passes full
gate, start P2's full gate in the background while the CEO writes the LEDGER entry for P7.
The gate is read-only on dev; the CPU is free. The actual merge commit is still serial (10
seconds), but the ~5-minute gate run can overlap. This is a 30–40% reduction in merge-phase
wall-clock time.

---

## Finding 5: The two-layer CEO → CPO + Engineering Director structure is correct and should be kept

**Evidence:** Run A (flat CEO) accumulated 46 worktrees and required manual cleanup.
Run B (two-layer, introduced mid-run) shipped 3 features, cleaned itself up, and left
structured notes for recovery. The difference is real even though Run B only partially
adopted the new structure.

**What worked:** The CPO producing the backlog file as the CEO's only product-input channel
is excellent context discipline. The CEO never saw research or competitor analysis — it read
a 6-line structured proposal and made a decision. This is the right design. The backlog now
has 15 well-specified proposals, which is 3–4 windows of work.

**What didn't fully work:** The Engineering Director layer was added mid-run and only one
batch ran before the window closed. The director double-planned P10 (two branches for the
same feature), proving the de-dup rule in the CHARTER is necessary and not yet internalized.
The director also left 9 unverified branches when stopped, meaning the next CEO must run
recovery before proceeding — which is expected behavior (CHARTER RECOVERY handles this),
but it adds ~1 wave of overhead to the next window.

**Fix:** The director must emit ONE team per backlog ID. Enforce this by having the director
write its plan to a scratch file the CEO can diff against the backlog before approving launch.
Two-line plan review is cheap; re-running a duplicate wave is not.

---

## Finding 6: Cleanup was reactive, not systematic — cost the run ~15 minutes

**Evidence:** The board steered mid-run at 15:06 to scale up, then at 15:38 stopped the
run early specifically to clean up resource leaks. Cleanup consumed roughly 12 of the last
57 minutes: killing 31 Playwright tabs, stray Vite servers, removing 12 worktrees.
In Run A the cleanup happened at run-close and took longer (46 worktrees).

**Root cause:** The JANITOR role was added to the CHARTER mid-run B, which means it was
absent for Run A and the first half of Run B. Without a janitor each team's verifier
terminated but left its headless server running (verify-sim's Playwright session does not
auto-teardown on agent timeout). The next team launched its own, compounding.

**The fix is already written** (mandatory teardown + per-batch janitor + CEO run-close
cleanup in the CHARTER). It needs to be: (a) non-negotiable in the director's prompt —
the batch is NOT done until the janitor reports clean; (b) mechanically verified by the
CEO: after the director returns, the CEO runs `pgrep -f "vite.*--port [^3]000"` and
`lsof -i :4000-9999` as a 5-second sanity check before claiming the batch is closed.

---

## Finding 7: Context discipline held in the CEO but failed in sub-agents

**Evidence (Run A):** The CEO wrote adversarial bug fixes itself (wave 7) — that's 4 real
bugs implemented and regression-tested by the CEO directly. That is maximally context-heavy.
The correct path: CEO spawns a haiku triage agent ("here are the 4 bug descriptions, which
need opus vs sonnet?"), then spawns 4 small workers, then a verifier. The CEO sees only
"4 bugs fixed, branch fix/race-logic, vitest 3749 green."

**Evidence (Run B):** The CPO added P12–P15 directly to the backlog — correct behavior,
good context discipline. The Engineering Director returned structured rows, not diffs. This
is the improvement the charter was trying to produce, and it worked.

**Asymmetry:** The CEO's context discipline is getting better (Run B is cleaner than Run A).
The sub-agents' context discipline is not yet enforced. A builder that writes its own test
suite beyond the scoped requirement, or a verifier that runs all 3774 tests, consumes tokens
that the system pays for but the CEO never sees. The scoped-test rule needs to be in the
worker prompt, not just the director's prompt.

---

## Finding 8: The overnight-resume gap is real and was the primary reason Run A required manual restart

**Evidence:** RUN-2026-06-19-race-overhaul.md explicitly states: "The autonomous loop paused
~02:48 and did NOT auto-resume after the token-window reset (see memory auto-loop-resume-gap
— ScheduleWakeup maxes at 1h, can't bridge a multi-hour reset). Owner resumed manually."
The AUTOPILOT.md acknowledges this gap ("If the cron platform is unavailable in a given
session, fall back to re-arming a ScheduleWakeup each turn — but that will stall at the
next multi-hour reset"). The 88e3b492 cron in Run B was noted as session-only (durable flag
ignored), meaning it also would not survive a true overnight reset.

**Severity:** Medium-high. For daytime 57-min windows this is fine. For overnight runs
(the use case the heartbeat was designed for) the loop is broken without a real cloud cron
that survives session termination. AUTOPILOT.md has a first-launch verification checklist
for exactly this; it has not been run end-to-end in production.

**Fix:** Before the next overnight run, verify both assumptions listed in AUTOPILOT.md:
(1) cron keeps its schedule through consecutive failed fires; (2) post-refill fire can
spawn an opus agent. Until verified, frame autonomous runs as "daytime windows only" and
have the owner re-trigger manually at the start of each session. Don't promise overnight
reliability the infrastructure hasn't proven.

---

## What went RIGHT — keep doing these

**Keep: CPO as a separate Workflow with backlog-only output.** The 15-entry backlog with
consistent value/size/risk/accept structure is a genuine productivity multiplier. The CEO
can make a feature decision in seconds. Do not collapse the CPO back into the CEO.

**Keep: disjoint-file batching.** P2/P6/P7 touched entirely separate modules (race,
gate-types/editor, osd/audio). Zero merge conflicts. The director verifying disjointness
before launching teams is the right gate.

**Keep: adversarial independent verifier.** In the race overhaul run the adversarial
bug-hunt (wave 7) found 4 real gameplay bugs the builder and self-test missed. M1 (a race
that stalled forever on a double-gate crossing) would have shipped. The cost of a
second-opinion opus verifier is worth it for any feature with stateful logic.

**Keep: the LEDGER as SSOT with decision-log.** The decision log carried intent across
the relay chain correctly. The successor CEO in Run B correctly inherited "P3 is held
pending flight-test" and "P1 needs a fuller window" without re-researching either. This
is the mechanism working as designed.

**Keep: mandatory scoped-test rule at build/verify, full gate only at merge.** This was
added mid-run and immediately improved the economics. The first three merges of Run B each
ran the full gate exactly once, not three times. Enforce it in all future worker prompts.

**Keep: worktree-per-feature isolation.** No cross-feature contamination. The one incident
(node_modules symlink) was a `git add -A` violation, not a structural problem. The
isolation model is sound.

---

## Concrete improvements summary

| # | Problem | Fix | Where to encode |
|---|---------|-----|-----------------|
| 1 | CEO self-executed (reads/edits/gates) | CEO checkpoint rule: delegate anything a haiku can answer in one line | CHARTER, under CONTEXT DISCIPLINE |
| 2 | Opus for all sub-agents | Decision tree: haiku=mechanical, sonnet=impl, opus=hard+adversarial | CHARTER model policy, director prompt |
| 3 | >3 parallel teams on laptop | Hard cap: 3 parallel teams max per batch | CHARTER org structure |
| 4 | Merge-gate wall-clock | Parallelize full-gate runs across merge queue (read-only on dev) | CHARTER per-wave loop step 3 |
| 5 | Director double-planned P10 | Director writes plan to scratch file; CEO diffs vs backlog before launch | CHARTER engineering director section |
| 6 | Cleanup reactive | Batch NOT done until janitor reports clean; CEO does 5-second port sanity check | CHARTER janitor section |
| 7 | Worker scoped-test rule not in worker prompt | Scoped-test rule in the worker template, not just director | Director prompt template |
| 8 | Overnight resume unproven | Frame runs as daytime-only until AUTOPILOT assumptions verified end-to-end | AUTOPILOT.md notes |

---

*Written 2026-06-19 by process analyst. Evidence base: 2 full run records + live LEDGER.*
