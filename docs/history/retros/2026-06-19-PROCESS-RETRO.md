# PROCESS RETRO — Autonomous Run 2026-06-19

> Chief-of-staff synthesis of four analyst lens reports (resource-waste, orchestration,
> value-quality, resilience) covering today's two autonomous runs:
> **Run A** — race-overhaul (morning, multi-wave, flat CEO, token-window-reset mid-run, manual resume).
> **Run B** — feature-waves-2026-06-19b (afternoon, 57-min window, two-layer CEO→CPO+EngDirector
> structure added mid-run). Shipped P7/P2/P6; board stopped it at 15:38 over resource waste.
> Source reports: `retro-resource-waste.md`, `retro-orchestration.md`, `retro-value-quality.md`,
> `retro-resilience.md`. Written 2026-06-19.

---

## 1. TL;DR — Top 5 Lessons

1. **The CHARTER economics fixes are NECESSARY but NOT SUFFICIENT.** Today's mid-run amendments
   (scoped tests, teardown, janitor, de-dup) are correct, but every analyst independently reached
   the same verdict: they live in the CHARTER as *advice*, while the skills (verify-sim, gate-check,
   merge-agent-branch) and worker prompts still run their OLD defaults. A rule the CEO must remember
   to inject into every prompt WILL be dropped under pressure. **Enforcement must move into the skills
   and templates.** This is the single biggest theme across all four reports.

2. **The system scaled past the single-laptop ceiling and burned the run on cleanup.** Under board
   pressure to "go bolder," the CEO launched 4 parallel teams (then a 2nd P8–P11 batch) with ~30–44
   min left — a batch that physically could not finish. Result: 31 orphaned Playwright tabs, leaked
   vite servers, 13 worktrees, ~45k redundant test executions, and ~12–15 min spent on reactive
   cleanup. The empirical single-laptop optimum is **2–3 parallel teams**, sized to remaining time.

3. **The backlog lagged the repo, and nobody checked before building.** P3 (gyro noise) was ALREADY
   shipped on base — the Product Agent rated it "open/M" without grepping `imu.rs`, and a full opus
   physics-fingerprint verify slot was burned on a byte-for-byte no-op. A one-line existence check
   before spinning up a team would have caught it. The backlog is not ground truth; the repo is.

4. **Overnight resume is still unproven — frame runs as daytime-only until verified.** Run A proved
   the gap empirically: the loop paused ~02:48 and did NOT auto-resume because ScheduleWakeup maxes
   at 1h and the `durable` cron flag was silently ignored. The owner resumed manually. The heartbeat
   has never survived a real multi-hour window reset in production. Do not promise reliability the
   infrastructure hasn't earned.

5. **What WENT RIGHT is genuinely load-bearing and must be protected.** The living-CHARTER pattern
   (board steered mid-run, CEO encoded the fix in the same turn, then stopped cleanly instead of
   draining resources), the LEDGER-as-SSOT with a DECISION LOG that carried intent across 3 session
   boundaries, disjoint-file batching (zero merge conflicts on 3 ships), serial-merge discipline,
   the adversarial bug-hunt (4 real bugs caught), and the physics-fingerprint gate (silent feel
   regression prevented) ALL worked. The two-layer CPO/Director structure is a real improvement over
   the flat CEO. The redesign below must keep these, not replace them.

---

## 2. WHAT WENT WRONG — root causes, grouped

### Resource waste
- **No teardown contract for verify-sim (PRIMARY).** Each verifier booted a vite server + Playwright
  context with no `finally`/trap. When an agent moved on or was killed, server + tab lived forever.
  4 features × multiple verify rounds → 31 orphans. The skill predates the parallel-batch model.
- **Full 3774-test suite at all three stages (builder/verifier/merge).** No scoping rule existed at
  launch. ~4 features × 3 stages × 3774 ≈ 45k executions vs ~4k if scoped. gate-check has no scoped
  mode; it runs the full suite unconditionally.
- **No janitor was scheduled before the run.** Cleanup responsibility was undefined; each wave left
  worktrees/processes expecting a later sweep that never came. Accumulated to 13 worktrees + 31 tabs.
- **P10 double-plan wasted a full team slot.** Planning agent emitted two branch names for one backlog
  id (`auto/p10-azores-campaign` + `auto/p10-azores-career-campaign`). No de-dup check.

### Orchestration
- **CEO self-executed (Run A).** It read gate output, chose hotkeys, removed worktrees, ran `npm ci`,
  and wrote the 4 adversarial bug fixes itself — the most context-heavy possible path, in the most
  expensive (opus) window. It then ran out of context to finish the wave at the reset.
- **Opus everywhere.** Recovery state-checks, gate-runners, and normal JS builders all got opus when
  haiku/sonnet would suffice. "Opus for design" was read so broadly every director defaulted to it.
  ~4 of 8 sub-agents could have been cheaper → roughly 2x effective throughput left on the table.
- **>3 parallel teams on one laptop.** Marginal return on the 4th+ team is negative: it starves cores,
  slows everyone, and makes the (already flaky-under-parallelism) perf tests flakier.
- **Merge-gate wall-clock not overlapped.** 3 serial full gates ≈ 26% of a 57-min window, even though
  the gate is read-only on dev and could overlap the LEDGER write of the prior merge.

### Value / quality
- **No existence-check before building → P3 no-op.** Product Agent never grepped the impl files;
  director never ran a discovery pass. A full team + opus verify slot wasted on already-shipped code.
- **P2 shipped with ZERO tests for genuinely new rule logic** (RaceRuleset / penalty accrual — exactly
  the edge-case-prone "if rule X → Y" logic the PRIME DIRECTIVE intends tests for) plus a dead
  `advanceToFinish()` helper. "Tests ONLY for new logic" was misread as license to skip; the verifier
  checklist didn't require confirming coverage of new rule logic.
- **Bold bets (P8–P11) started but none finished.** A 2nd batch of L-size features launched ~30 min
  into a 57-min window with no calendar-time estimate. All stopped mid-flight → zero value, more leaks.

### Resilience
- **Session-only heartbeat (CRITICAL).** `durable` flag silently ignored → cron dies with the session
  at reset. No failure signal: the LEDGER shows a cron id that is actually dead. Proven broken in Run A.
- **9 surviving unverified branches → growing recovery debt.** Recovery scope grows with every
  interrupted run; the next CEO must triage merge-vs-finish-vs-discard across 9 branches, including a
  P10 dup it must pick between blind. No structured per-branch handoff record exists.
- **Lease-expiry/reset boundary race.** `lease_expires_at` == `window_resets_at`; a post-reset
  heartbeat with clock noise could read the lease as still-live and skip the re-spawn.
- **node_modules symlink corruption (Run A).** A `git add -A` in a worktree committed the symlink,
  merged to dev, clobbered the root install. An overnight run would have misread this as a feature
  failure and silently moved on while every agent's `npm test` broke.

---

## 3. WHAT WORKED — keep doing

- **Living CHARTER + mid-run board steer.** Charter is a repo file, not a system prompt, so the board
  fixed the operating rules in-flight and the next CEO inherits the correction. The CEO encoded the
  economics fix and STOPPED cleanly rather than burning more resources. Keep this.
- **LEDGER as SSOT with a DECISION LOG.** Carried intent (not just status) across 3 session boundaries
  and a manual resume. Successors inherited "P3 held pending flight-test" / "P1 needs a fuller window"
  without re-researching. The "next actions on resume" section makes resume O(read).
- **Disjoint-file batching + upfront hotkey assignment.** P2/P6/P7 touched separate modules → zero
  merge conflicts on serial merge. The hotkey-collision lesson from Run A was applied in Run B.
- **Serial-merge discipline with merge-base verification.** No concurrent dev-tree touches, no
  cross-branch corruption, despite the mid-run chaos.
- **Two-layer CPO + Engineering Director structure.** CPO emits a backlog FILE as the CEO's only
  product-input channel — excellent context discipline; CEO decides in seconds from a 6-line proposal.
  Directors returned compact `{feature,branch,status,gate,risks}` rows, never diffs. Keep both.
- **Adversarial independent verifier / bug-hunt wave.** A read-only opus agent hunting bugs found 4
  real gameplay bugs (infinite-stall double-gate, unreachable DQ path, uncleared singleton, pause-clock
  desync) the builders' own tests missed. Standing step for any stateful/event-coordination feature.
- **Physics-fingerprint gate for Rust feel changes.** vibe_trace + golden fingerprints caught the
  cinewhoop change profile (75A/31% → 4A/0%, fingerprints 10/10) before merge. Build-diagnostic-then-
  golden-pin is the right pattern for feel changes.
- **Hold discipline for feel changes + clean shutdown.** P3/P5 feel changes held for owner flight-test,
  not auto-merged. :3000 never touched in either run. Cleanup explicitly logged in the LEDGER.

---

## 4. CONCRETE IMPROVEMENTS — prioritized

Status legend: **[CAPTURED]** = already in the new CHARTER economics; **[OPEN]** = not yet encoded
anywhere enforceable. Note the recurring pattern: most CHARTER rules are CAPTURED *as advice* but
**OPEN as enforcement** — the fix is to push them into skills/templates.

### P0 — blocks safe/economical operation (do before next multi-feature or overnight run)

1. **Enforce teardown inside the verify-sim skill.** *(CHARTER rule CAPTURED; skill enforcement OPEN)*
   Add a mandatory `finally`/trap teardown to the skill's execution flow: `trap 'kill $SERVER_PID' EXIT`,
   close the Playwright context, confirm the port is free — runs even on failure. **Why:** the CHARTER's
   "leaving a tab open is a bug" is advisory; without skill-level enforcement, parallel verifiers
   re-create all 31 orphans. Unanimous across all four reports.

2. **Add a `--scope <files>` mode to the gate-check skill; inject the scoped-test instruction into
   every worker/verifier prompt.** *(CHARTER rule CAPTURED; skill + template enforcement OPEN)*
   `--scope` runs `vitest related <files> --reporter=dot`; no-scope runs the full suite (merge only).
   Director template injects verbatim: "Run ONLY `vitest related <touched-files>` + `npm run build`;
   do NOT run the full suite — that runs once at merge." Treat a worker running bare `npm test` as a
   protocol violation. **Why:** turns the 3x-waste rule from CEO-must-remember into operational default.

3. **Durable heartbeat + first-launch verification before any overnight run.** *(OPEN; AUTOPILOT
   mentions it but it was not done)* Create the heartbeat via `/schedule` (cloud cron, durable by
   construction), not bare `CronCreate`. Verify with `CronList` it persists past a session boundary;
   record `heartbeat_verified: true|false|unverified` in the LEDGER state block. On every
   heartbeat-spawned CEO, `CronList` first and re-arm if the cron is gone. Until verified end-to-end,
   **frame runs as daytime-windows-only** and have the owner re-trigger each session. **Why:** Run A
   proved the overnight gap; promising overnight reliability the infra hasn't earned is the worst
   silent failure mode.

4. **Existence-check gate before any team is spun up.** *(OPEN)* Two parts: (a) PRODUCT-AGENT.md HARD
   RULE — "before rating any proposal open, grep the relevant impl files; if shipped, close it with a
   note, do NOT rate it open"; (b) CHARTER PER-WAVE step 2 — a haiku discovery agent returns one line
   `exists: yes|no, evidence: <file:line>` before the director spins up a team; on `yes`, close the
   backlog item and pick the next. **Why:** direct fix for the wasted P3 slot; the backlog is not
   ground truth, the repo is.

### P1 — high-value, prevents the recurring waste/quality failures

5. **Hard cap of 3 parallel teams per batch + a time-budget formula.** *(OPEN)* CHARTER ORG STRUCTURE:
   "≤3 parallel feature teams per batch on a single laptop; surplus backlog queues to the next batch."
   CHARTER PACING: `batch_size = floor((window_resets_at - now - 10m buffer) / pipeline_per_feature)`
   where S≈10m, M≈20m, L≈35m. "Do not exceed this even if the board says go bolder — finish the batch
   or don't start it." **Why:** fixes both the laptop-thrash (4th-team negative return) and the P8–P11
   unfinishable-batch waste in one rule; gives the CEO a number instead of a guess under pressure.

6. **CEO-level pre-wave AND post-director resource health check (janitor in the CEO, not only the
   director).** *(CHARTER janitor CAPTURED inside the director; CEO-level enforcement OPEN)* Before
   each wave and after each director returns, the CEO runs a ~5s sweep: `pgrep -f "vite.*--port" | grep
   -v 3000`, `pgrep -f ms-playwright`, `git worktree list`; kill orphans and log "janitor killed N".
   The batch is NOT done until this reports clean. **Why:** makes cleanup resilient to a killed director
   (the exact case that left 31 tabs today) — the janitor fires in the CEO's own turn.

7. **Builder + verifier checklist: new rule/state/scoring logic requires at least one test.** *(OPEN)*
   CHARTER build expectations: "if the feature adds a rule engine, state machine, or scoring path, the
   builder MUST write ≥1 regression test for the core path; the independent verifier MUST confirm it
   exists and is non-trivial." **Why:** closes the P2 zero-test gap without conflicting with the
   no-coverage-padding mandate — it scopes the test requirement to exactly the edge-case-prone logic.

8. **Structured de-dup + branch-handoff records.** *(CHARTER DE-DUP CAPTURED as advice; mechanism OPEN)*
   The director plan is a data structure `[{backlog_id, branch, team_id}]` validated for unique
   `backlog_id` before ANY worker starts, cross-checked against the LEDGER active-worktrees list (so
   parallel directors can't both claim P10). On stop, each surviving branch gets a LEDGER record
   `{branch, backlog_id, build_status, gate_status, last_commit, recommend}`. Cap surviving branches at
   3; discard the weakest rather than orphaning. **Why:** kills the P10 double-plan mechanically and
   makes recovery O(read) instead of O(investigate) over 9 mystery branches.

### P2 — sizing, model policy, hardening

9. **Model-policy decision tree (not a policy statement).** *(CHARTER mentions sizing; the broad
   "opus for design" loophole is OPEN)* `haiku`: discovery/grep/diffs/test-verdicts/state-checks;
   `sonnet`: normal feature impl (>80% of builders) + CPO research passes; `opus`: ambiguous
   architecture with real tradeoffs, adversarial verifier, hard physics/math logic, CEO itself.
   Narrow "opus for design" to "real tradeoffs," not "writing a new JS module." **Why:** ~2x throughput
   on the same token budget.

10. **CEO context-discipline checkpoint.** *(CHARTER says "delegate"; the trigger is OPEN)* Before any
    `Read`/`Edit`/`Bash`/direct gate, the CEO asks "could a haiku scout tell me this in one line?"
    The only Bash a clean CEO runs: `date`, LEDGER read/write, lease management. **Why:** Run A's CEO
    ran out of context implementing fixes itself; protect the most expensive window.

11. **node_modules guard in the merge-agent-branch skill.** *(.gitignore CAPTURED; skill guard OPEN)*
    Add `git ls-tree -r HEAD -- node_modules`; abort the merge with an explicit error on any output.
    **Why:** machine-enforceable one-liner that prevents the exact corruption class from Run A, which
    an overnight run would have silently misread as a feature failure.

12. **Explicit lease clear at TIME CHECKPOINT.** *(CHARTER says "release the lease"; the equality-race
    fix is OPEN)* At checkpoint write `lease_holder: -` AND `lease_expires_at: -` (not just
    `loop_status: IDLE`). **Why:** an empty holder is unambiguous; eliminates the clock-equality
    no-op-respawn race at the reset boundary.

13. **Overlap merge-phase gates.** *(OPEN)* After P7 passes its full gate, start P2's full gate in the
    background (read-only on dev) while the CEO writes P7's LEDGER entry; the merge commit stays serial.
    **Why:** ~30–40% reduction in merge-phase wall-clock (gates were ~26% of the window).

14. **Add a `[!]` "built-but-unverified" backlog state.** *(OPEN, low cost)* Distinguishes a built-but-
    ungated branch from a claimed-but-unbuilt `[~]`; the recovery agent filters on `[!]`. **Why:** clean
    recovery signal instead of parsing prose LEDGER notes.

---

## 5. THE BIGGER REDESIGN — "there must be a better way"

The owner's instinct is right: today's loop spends most of its energy on **per-agent process churn**
(boot a vite server, boot a browser, run 3774 tests, tear nothing down, repeat × stages × features),
not on shipping. The lean loop inverts that — pay the heavy costs ONCE, and make every gate cheap,
scoped, and self-cleaning.

### Sketch of the ideal lean loop

**(a) Persistent verify service (the biggest win).** One long-lived headless preview server, booted
once at run start on a fixed non-:3000 port, that all verifiers drive via `window.fpvSim`. The CHARTER
already names this as the target architecture and the plumbing exists (verify-sim uses the hooks).
Verifiers `navigate` + `evaluate` against it deterministically and never boot or tear down a server.
This eliminates per-feature server startup/teardown (30–60s × every verify) AND the entire orphan
class — there is nothing per-agent to leak. A small supervisor owns its lifecycle; the run-close
janitor kills exactly one PID.

**(b) Scoped gates by default; full gate as a build artifact, not a per-agent action.** Workers and
verifiers run only `vitest related <touched> --reporter=dot`. The full suite + e2e + cargo/wasm/
fingerprint runs EXACTLY ONCE per merge, owned by the CEO's merge step, and merge gates **overlap**
(read-only on dev) so the queue drains in ~max(gate) rather than ~sum(gate). gate-check grows a
`--scope` mode so "scoped" is the cheap default and "full" is the deliberate exception.

**(c) Existence-check + dedup BEFORE any expensive resource is allocated.** A single cheap haiku
"planning gate" runs once per batch: greps impl files for each candidate (`exists?`), validates the
plan is one team per backlog_id, confirms file-disjointness and hotkey-disjointness, and confirms
`batch_size ≤ min(3, time_budget)`. Nothing — no worktree, no server, no opus verifier — is allocated
until this gate is green. This is where P3 (no-op), P10 (dup), and the P8–P11 (overrun) failures all
get caught for the price of one haiku.

**(d) Self-cleaning by construction (teardown + janitor as invariants).** Every transient resource is
created under a trap; the per-batch janitor and the CEO's pre-wave/post-director health check assert
zero orphans (non-:3000 vite, ms-playwright, stray worktrees) and the batch is not "done" until clean.
With the persistent verify service in place, there is almost nothing left to clean — the health check
becomes a cheap assertion rather than a cleanup chore.

**(e) Overnight-safe resume (durable by construction, verified before trusted).** Heartbeat via
`/schedule` (cloud cron), verified to survive a session boundary via `CronList` before the run is
trusted overnight, with `heartbeat_verified` recorded in the LEDGER. Lease is the sole liveness
mechanism; at TIME CHECKPOINT both `lease_holder` and `lease_expires_at` are cleared so the post-reset
fire re-spawns unambiguously. Each surviving branch carries a structured handoff record so recovery is
O(read). The merge skill's node_modules guard means infra corruption surfaces as an explicit abort,
never a silent "feature failed."

### The shape of it
A run becomes: **boot one verify service → (cheap planning gate → ≤3 disjoint teams, scoped build +
scoped verify against the shared service → CEO serial-merges greens with overlapped full gates →
assert clean) × waves → checkpoint, release lease, durable heartbeat carries the baton.** The expensive
things (full suite, browser, server, opus) are paid once where they earn their cost; everything per-
agent is cheap, scoped, and self-cleaning. Keep every "what worked" item — living CHARTER, LEDGER+
DECISION LOG, disjoint batching, adversarial verifier, physics-fingerprint gate — they are the spine
this lean loop hangs on, not what's being replaced.

---

*Synthesis reconciliation note:* all four analysts independently converged on the same root pattern
(rules captured as advice, not enforced in skills/templates) and the same top fixes (teardown,
scoped gates, existence-check, durable heartbeat). No material disagreements; differences were only
in emphasis (resource-waste led on teardown/janitor, orchestration on model-sizing/parallelism,
value-quality on existence-check/test-coverage, resilience on heartbeat/recovery debt). This retro
merges them by severity, not by lens.
