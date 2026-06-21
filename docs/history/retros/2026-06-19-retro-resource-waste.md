# Retro: Resource Waste — 2026-06-19b run

> Analyst lens: RESOURCE WASTE. Evidence base: LEDGER.md (feature-waves-2026-06-19b),
> CHARTER.md, AUTOPILOT.md, PRODUCT-BACKLOG.md, DECISION LOG entry 2026-06-19 15:38,
> prior run records (RUN-2026-06-18-wide-sprint.md, RUN-2026-06-19-race-overhaul.md).
> Written 2026-06-19 end-of-day.

---

## What happened (factual)

The 2026-06-19b run had a 57-minute window (14:53–15:50 CEST). The CEO/CTO launched
multiple directors in overlapping batches (board said "bolder/more" at 15:06, scaling
to 4 parallel waves). At 15:38 the board intervened:

- 31 Playwright tabs + orphaned dev servers left alive after verify-sim calls (21 sim
  tabs observed mid-run, more accrued; total cleanup = 31).
- Full 3774-test suite run at THREE stages per feature: builder, verifier, and merge.
  With ~4 features in flight that is ~12 full suite runs across those agents.
- 13 worktrees created; 12 pruned at forced-cleanup (plus the surviving auto/* branches).
- Director double-planned P10: two branches were produced (auto/p10-azores-campaign +
  auto/p10-azores-career-campaign), wasting one team's entire build slot.

The board stopped in-flight directors, cleaned all resources manually, and encoded
BUILD/VERIFY/GATE ECONOMICS in CHARTER.md. Three features shipped (P7, P2, P6). The
remainder of the batch was abandoned with unverified branches left on disk.

---

## Root cause analysis

### RC-1: No teardown contract for verify-sim (PRIMARY — caused 31 orphans)

Root cause: there was no enforced teardown discipline. Each verify-sim agent booted a
vite server on a unique port and opened a Playwright browser context. Neither the agent
prompt nor the verify-sim skill mandated a `finally`/trap block. When the director
moved on or was killed, the server and tab lived indefinitely. This compounded across
all parallel verify runs: 4 features × multiple verify rounds = rapid accumulation.

Contributing: the verify-sim skill design pre-dated the parallel-batch model. It was
written for single sequential verification, not for a fleet of concurrent agents.

Sufficiency of CHARTER fix: the CHARTER now says "MANDATORY TEARDOWN — every verify-sim
runs HEADLESS, on a unique --strictPort, and tears down in a finally/trap: kill the dev
server + close the browser context. Leaving a tab open is a bug." This is the right
rule. It is NOT yet encoded in the verify-sim skill itself — the skill's execution
instructions still need a mandatory teardown block. The CHARTER rule is necessary but
insufficient until the skill enforces it.

### RC-2: Full suite at every stage, not just merge (COSTLY — ~12x instead of ~4x)

Root cause: the builder and verifier agents both ran `npm test` with no path filter.
The CHARTER had no economics rule at run launch; this was the default behavior from
every prior run. With 4 parallel features and a builder+verifier+merge pipeline each
running the full 3774-test suite, the approximate cost was:

  4 features × (builder + verifier + merge) × 3774 tests ≈ 45,288 test-executions

vs the correct model:

  4 features × (builder: scoped) + (verifier: scoped) + (merge once: full 3774) ≈ much less

The gate-check skill has no built-in "scoped" mode — it runs the full suite. Builders
and verifiers invoked it without constraint.

Sufficiency of CHARTER fix: the BUILD/VERIFY/GATE ECONOMICS section now specifies
`vitest related <files>` at builder and verifier, full gate only at merge. Correct rule.
Gap: the gate-check and verify-sim skills still don't enforce this — they run the full
suite by default. Without skill-level enforcement, the next director must explicitly
instruct agents to use scoped tests, and that instruction can be silently dropped in a
complex workflow prompt. The rule needs to be in the skill, not just the CHARTER.

### RC-3: No janitor step encoded before this run (CAUSED cleanup debt)

Root cause: the per-batch cleanup responsibility was undefined. The CHARTER had no
"janitor" clause. Each director wave left worktrees and processes behind, expecting
some later cleanup that was never scheduled. After several batches the accumulation
reached 13 worktrees and 31 browser tabs.

Sufficiency of CHARTER fix: the JANITOR clause is now in the CHARTER: "each director
ends its batch by: killing stray servers/browsers and `git worktree remove`-ing its
teams' worktrees (KEEP the branches)." This is the right fix. Gap: it depends on the
director receiving and executing the janitor prompt at batch end. If the director is
killed mid-batch (as happened here when the board stopped it), janitor never fires.
A CEO-level cleanup pass after a director finishes (or fails) would be more robust.

### RC-4: P10 double-plan (WASTED one full team slot)

Root cause: the director's planning agent was not given an explicit de-dup check against
the backlog + in-flight branch state. P10 had a single entry in the backlog but the
planning agent produced two branch names covering the same feature: auto/p10-azores-campaign
and auto/p10-azores-career-campaign. Both teams ran. One team's entire build slot (worktree
creation, feature implementation, possibly verify) was waste.

Sufficiency of CHARTER fix: "DE-DUP — the director's plan must emit ONE team per backlog
id (a double-plan of P10 happened)." The CHARTER now states this. Gap: it is a documentation
rule with no mechanical enforcement. The planning agent prompt for the director needs an
explicit step: "list the backlog ids you are about to assign; verify no id appears twice;
abort and re-plan if a dup exists." Without that step in the director workflow prompt,
the rule is advisory.

### RC-5: Batch scale exceeded time budget awareness (STRUCTURAL)

Root cause: when the board said "bolder/more" at 15:06, the CEO scaled to 4 parallel
features with ~44 minutes left in the window. A 4-feature batch with build+verify+merge
per feature — even at ideal efficiency — cannot complete in 44 minutes. The CEO should
have calculated: "time remaining / full pipeline per feature = maximum safe batch size."
It did not. The batch overran, was killed, and the cleanup itself cost time.

This is a planning failure distinct from the resource waste it caused. The CHARTER's
PACING section exists but does not include a formula: "batch size = floor((time_remaining
- merge_buffer) / estimated_pipeline_time_per_feature)." Without that guidance, the
CEO is left to guess — and guessed wrong under board pressure to go faster.

### RC-6: Unverified branches stranded on disk after killed directors

Root cause: when directors were stopped mid-run, their worktrees were removed in
cleanup but branches were kept (intentionally — branches are cheap). However, 8 surviving
branches (P1/P4/P5/P8/P9/P10-dup/P11) are unverified: built but never gate-checked.
The next CEO must reconcile each one, and some (P5 translational lift) are hold-worthy
feel changes. The cost is not zero: the recovery agent for the next window must evaluate
8 branches.

This is partially correct behavior (keeping branches is cheap and recoverable), but it
increases the next run's reconcile burden. A branch that was built but not verified is
different from a branch that was designed (planned), not built. The LEDGER now has this
documented under "SURVIVING UNVERIFIED branches," which is the right mitigation.

---

## What went RIGHT (keep doing)

**1. Disjoint-file selection discipline.** All four in-flight features (P2, P6, P7, P3)
were chosen to touch disjoint files, enabling clean serial merges. Zero merge conflicts
on the three that shipped. This is a high-value constraint and was applied correctly.

**2. Board steer absorbed and encoded immediately.** When the board flagged resource waste
at 15:38, the CEO encoded the fix in CHARTER.md in the same turn, documented the incident
in the DECISION LOG, and shut down cleanly rather than continuing to drain resources.
The loop did not fight the feedback — it adopted it and stopped. Good behavior.

**3. Hold discipline for feel changes.** P3 (gyro noise) and P5 (translational lift) were
correctly flagged as feel changes and held for owner review, not auto-merged. The existing
cinewhoop fix caveat was noted. No new unvalidated feel changes landed on dev.

**4. Serial-merge discipline held.** Despite the chaos, no two branches were merged
simultaneously. Each green branch (P7, P2, P6) was merged sequentially with merge-base
verification. No cross-branch corruption occurred.

**5. :3000 left untouched.** The owner's dev server was never restarted or disturbed
across the entire run, including during the 31-tab cleanup. The standing constraint held.

**6. DECISION LOG integrity.** The intent record (WHY decisions were made) was maintained
in the LEDGER and survived the mid-run reorg. The next CEO can read the tail and understand
the context without re-reading the full run. The decision to encode ECONOMICS is explained
with causation, not just the fact.

**7. Surviving branch inventory.** The LEDGER explicitly lists unverified surviving branches
with their status and a note for the recovery agent. This is correct behavior: don't discard
work speculatively, but also don't claim it as done. The recovery agent has a clear mandate.

---

## Concrete improvements

### I1: Enforce teardown in the verify-sim skill itself [HIGH PRIORITY]
The CHARTER rule "leaving a tab open is a bug" is advisory. The verify-sim skill needs a
mandatory teardown block at the end of its execution flow: kill the vite process by PID,
close the Playwright browser context, and confirm the port is free. This must be a
`finally`-equivalent — it runs even if the verify fails. Without this, the next run with
parallel verifiers will re-create the orphan problem.

### I2: Add a scoped-test mode to the gate-check skill [HIGH PRIORITY]
gate-check currently runs `npm test` (full suite) unconditionally. Add an optional
`--scope <files>` flag that invokes `npx vitest related <files>` instead. The builder
and verifier stages should call `gate-check --scope <touched-files>` by default; the
merge-gate calls `gate-check` with no scope (full suite). Without this, the CHARTER's
3x-waste rule depends on every director prompt being correctly worded.

### I3: Batch-size formula in CHARTER PACING section [MEDIUM]
Add to the PACING section: "Before launching a director batch, compute: available time =
window_resets_at - now - 10m buffer. Estimated pipeline time per feature = 12–15 minutes
(scoped build + scoped verify + merge with full gate). Maximum safe batch = floor(available /
15). Do not exceed this even if the board says 'go bolder' — finish the batch or don't start."
The 10-minute buffer covers the CEO's own merge-and-ledger work. This gives the CEO a
concrete number rather than a judgment call under pressure.

### I4: CEO-level cleanup pass after each director (not just inside the director) [MEDIUM]
Add to the PER-WAVE LOOP: after a director returns (success or failure), the CEO runs a
10-second cleanup: `pkill -f 'vite.*--strictPort'` for non-:3000 servers, `pkill -f
ms-playwright` for stray browsers, and `git worktree list` to spot any uncleaned worktrees.
This makes cleanup resilient to director failure — the janitor fires in the CEO's own turn,
not inside a workflow that might be killed.

### I5: De-dup enforcement in the director planning prompt [MEDIUM]
Add an explicit de-dup step to the director's planning agent template: "Step 0: list the
backlog ids you plan to assign. If any id appears more than once, stop and re-plan until
each id appears exactly once. Output the verified list before spinning up teams." This is
mechanical — one line of prompt — but it makes the P10-style double-plan a planning
failure the agent catches itself rather than a waste that runs undetected.

### I6: Add a "built but unverified" state to the backlog [LOW]
Currently backlog states are `[ ]` / `[~]` / `[x]` / `[?]`. A branch that was built but
killed before verify is currently in limbo: the backlog item is `[~]` (claimed) but the
work is incomplete. Add a `[!]` state meaning "branch exists, unverified, reconcile on
next resume." The recovery agent can filter on `[!]` to get exactly the list it needs,
rather than reading a prose LEDGER notes section. Low cost, high clarity.

### I7: Target architecture: shared preview server [LONG-TERM, worth tracking]
The CHARTER already names this: "a single persistent headless preview server that all
verifiers drive via window.fpvSim, instead of each agent booting its own vite + browser."
This eliminates the per-feature server startup/teardown cost entirely (saves 30–60s per
verify plus the orphan risk). Worth building when the next multi-feature batch is planned.
The verify-sim skill already uses window.fpvSim hooks — the plumbing exists; only the
shared-server lifecycle needs design.

---

## Sufficiency verdict on today's CHARTER fixes

The BUILD/VERIFY/GATE ECONOMICS rules added today are NECESSARY and CORRECT. They will
materially reduce waste when followed. They are NOT SUFFICIENT on their own because:

- The verify-sim and gate-check skills still run in their old modes by default (I1, I2).
- The batch-size formula is missing, so the CEO can still be pressured into an oversize
  batch (I3).
- The janitor is inside the director, not in the CEO, so a killed director leaves cleanup
  undone (I4).
- The de-dup check is advisory, not mechanical (I5).

Priority order for next run prep: I1 (teardown in skill) > I2 (scoped gate-check) > I3
(batch-size formula) > I4 (CEO cleanup pass) > I5 (de-dup prompt step) > I6 (backlog
state) > I7 (shared server, long-term).
