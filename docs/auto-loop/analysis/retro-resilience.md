# Resilience & Process Retro — 2026-06-19

> Analyst lens: RESILIENCE & PROCESS. Grounded in what actually happened today (run
> "feature-waves-2026-06-19b" + yesterday's race-overhaul run). Not hypothetical —
> specific failure modes observed, specific things that held.

---

## What Actually Happened (ground truth)

Two runs completed today. The first (race-overhaul) shipped 8 features across 7 waves,
identified 4 gameplay bugs, hit a real incident (node_modules symlink clobbered root
install), and auto-paused at ~02:48 with NO overnight resume because ScheduleWakeup
maxes at 1h. The owner resumed manually.

The second run (feature-waves-2026-06-19b, 57-min window) started at 14:53, ran 4
parallel teams, and exposed new failure modes: the test suite was run 3x per feature
(builder + verifier + merge = ~11,000 redundant test executions), verify-sim leaked 21
browser tabs and orphaned vite servers, and a director double-planned feature P10. The
board caught this mid-run, encoded new CHARTER economics, and shut it down cleanly.
Three features shipped; 9 surviving-but-unverified branches were left for the next window.

---

## Failure Modes That Remain

### F1 — SESSION-ONLY HEARTBEAT (the overnight gap; critical)
**What happened:** The heartbeat cron `88e3b492` was created with CronCreate but the
`durable` flag was silently ignored, making it session-only. The LEDGER itself documents
this in the state block comment: "session CronCreate (durable flag ignored)." For the
57-min window this was acceptable because the session stayed alive. For overnight runs
or any multi-hour window, this is a silent single point of failure: the session dies at
reset, the cron dies with it, and nothing re-spawns the CEO. Yesterday's run proved this
— no overnight resume happened.

**What makes it dangerous:** There is no failure signal. The cron appears to exist in
the LEDGER (`heartbeat_cron_id: 88e3b492`), but it is not actually durable. A CEO
resuming from the LEDGER has no way to know the cron is dead unless it explicitly
verifies the cron still exists via CronList.

**Fix needed:** At LAUNCH step 2 (AUTOPILOT.md), create the heartbeat via `/schedule`
(cloud cron, durable by construction) not bare CronCreate. Add a FIRST-LAUNCH
VERIFICATION step that checks the cron survives a session boundary before trusting it
overnight (AUTOPILOT.md already mentions this but it was not done today). Also: on every
CEO spawn-via-heartbeat, immediately CronList to confirm the heartbeat itself is still
registered — if it is gone, re-arm it before doing anything else.

---

### F2 — SURVIVING UNVERIFIED BRANCHES (recovery complexity debt)
**What happened:** When the second run shut down near reset, 9 branches were left in a
partial/unverified state (auto/p1, p4, p5, p8, p9, p10-two-variants, p11). The LEDGER
records them with the note "built by stopped directors, NOT gate-verified." The next CEO
must reconcile all of these before continuing.

**What makes it dangerous:** Recovery scope grows with every interrupted run. A
recovering CEO must distinguish between (a) gated-green branches that just need merging,
(b) partially-built branches worth finishing, and (c) abandoned-but-committed branches
that should be discarded. With 9 open branches across 6 features, this reconciliation
cost is non-trivial even when delegated. Two P10 variants exist simultaneously (a
director de-dup failure) — the next CEO has to pick one and discard the other without
knowing which is more complete.

**Fix needed:** The director must write a per-branch GATE STATUS to the LEDGER (or a
sidecar file) before stopping, even if it only writes "unverified — partial build at
step N." The recovery haiku agent currently has to reconstruct this from git history.
A richer handoff record makes recovery O(read) rather than O(investigate). Also:
introduce a MAX_SURVIVING_BRANCHES limit (suggest 3); if a batch would exceed it,
discard the weakest branches rather than orphaning them.

---

### F3 — TEST SUITE OVER-EXECUTION (economic waste; observed today)
**What happened:** The CHARTER's BUILD/VERIFY/GATE ECONOMICS section was written TODAY
in response to observing the waste in the second run: the full 3,774-test suite was run
at build stage, verify stage, and merge stage for every feature. For a 4-feature batch
this is ~45,000 test executions where scoped testing would cost ~4,000.

**What makes it dangerous:** Beyond direct cost, over-testing introduces false
confidence (a slow test for an unrelated module passing says nothing about the changed
feature) and encourages skipping the only useful full-suite gate (merge on integrated
dev) because agents are exhausted.

**Fix needed:** The economics are now encoded in CHARTER. The gap is enforcement: each
director template must inject the scoped-test instructions into every worker and verifier
prompt, not rely on them reading the CHARTER. A concrete rule: if a worker runs
`npm test` without `--reporter=dot` and a path filter, that is a protocol violation.

---

### F4 — VERIFY-SIM TEARDOWN NOT ENFORCED (resource leak)
**What happened:** 21 orphaned browser tabs + leaked vite servers were found at run
close. The CHARTER now mandates MANDATORY TEARDOWN (headless, unique port, finally/trap
teardown). This was not operating today.

**What makes it dangerous:** Port exhaustion will silently break later verify-sim runs
(EADDRINUSE is non-obvious when you are the 22nd server). Browser memory grows until
the OS kills the process, which kills the running CEO. The run today was cleaned up
manually by the board ("killed 31 playwright tabs + leaked vite servers"), but an
overnight unattended run has no such manual rescue.

**Fix needed:** Every verify-sim call must wrap the server start in a Bash trap:
`trap 'kill $SERVER_PID' EXIT`. The Janitor step (end of each director batch) must
confirm the port count before reporting done. Add a pre-wave health check in the CEO:
count non-:3000 vite processes; if > 0, kill them before starting the next wave.

---

### F5 — DUPLICATE BACKLOG ITEM EXECUTION (director de-dup failure)
**What happened:** Feature P10 was double-planned by a director: two branches
(auto/p10-azores-campaign + auto/p10-azores-career-campaign) exist in the repo. The
LEDGER notes this as "DUP — pick one, discard other."

**What makes it dangerous:** In a serial-merge model, the second branch is always
discarded, meaning that team's work was entirely wasted. In the worst case, if both are
gated-green, the recovering CEO may merge both (if the branch names look distinct enough)
and produce a conflicting feature.

**Fix needed:** The director planning step must emit a DISJOINTNESS assertion before
dispatching workers: for each backlog ID, exactly one team is spawned. The plan is a
data structure (list of {backlog_id, branch, team_id}), not prose, and is validated for
uniqueness on backlog_id before any team starts. This is now in CHARTER ("DE-DUP") but
the mechanism is "the director checks it" — a structured pre-launch validation would
catch it earlier.

---

### F6 — LEASE EXPIRY AT RESET BOUNDARY (liveness gap under late-window work)
**What happened:** The second run's state block shows `lease_expires_at: 2026-06-19 15:50
CEST` which equals `window_resets_at`. This means the lease expires exactly when the
window resets. If the post-reset heartbeat fires and reads the LEDGER before a freshly
set clock (clock drift, slow start), it could see `lease_expires_at >= now` and
incorrectly conclude a live CEO exists, skipping the re-spawn.

**What makes it dangerous:** The heartbeat makes a binary decision (re-spawn or not)
based on lease_expires_at vs now. If the two timestamps are equal or within noise, the
heartbeat may silently no-op, leaving the loop dead for another 15 minutes (or
indefinitely if the cron is also session-only per F1).

**Fix needed:** Set `lease_expires_at = now+30m` as a normal renewal, but before
intentional checkpoint (TIME CHECKPOINT near reset), explicitly CLEAR `lease_holder` in
addition to setting `loop_status: IDLE`. This guarantees the heartbeat finds an empty
holder and re-spawns. CHARTER says "release the lease" at TIME CHECKPOINT but does not
make it explicit to also clear `lease_expires_at` to avoid the equality race.

---

### F7 — NODE_MODULES SYMLINK INCIDENT (data corruption; occurred in race-overhaul run)
**What happened:** A `git add -A` in the racefix worktree committed the node_modules
symlink, which was merged to dev, clobbered the root's real install with a self-symlink.
Recovery required `npm ci`. This is documented in the LEDGER and memory.

**What makes it dangerous:** This is not a theoretical risk — it happened. An agent with
elevated trust can corrupt the only shared npm install, breaking every subsequent agent
that tries to run tests. An overnight unattended run with no owner present would stall
completely and silently: agents would fail with npm errors, the CEO would see "gate
failed," and the loop would treat it as a feature failure and move to the next feature,
not as infrastructure corruption.

**Fix needed (already partially done):** CHARTER already says "NEVER git add -A in a
worktree." The .gitignore now also ignores slash-less `node_modules`. Remaining gap: the
merge-agent-branch skill should verify the branch being merged does NOT contain a
`node_modules` symlink entry in its tree (one `git ls-tree -r HEAD | grep node_modules`
check). This is a machine-enforceable guard, not a human reminder.

---

## What Went RIGHT (keep doing)

### R1 — LEDGER AS SSOT (works well)
Every CEO resumed from the LEDGER cleanly. The DECISION LOG carried intent across
session resets and the manual resume. The "next actions on resume" sections at the end
of each run record gave the next CEO a concrete to-do list without requiring it to
reconstruct history. This pattern worked across 3 session boundaries today.

### R2 — DISJOINT-FILE FEATURE PLANNING (eliminated merge conflicts)
The LEDGER explicitly notes "all four touch DISJOINT files → P2/P7/P6 merge cleanly in
series." Planning disjointness upfront and encoding it in the director's assignment
matrix is why the 4-team parallel wave had zero merge conflicts. The lesson from the
race-overhaul run (gateviz/racingline hotkey collision) was applied: a race on hotkeys
is a disjointness violation. File-level disjointness plus explicit hotkey assignment in
the planning phase is the right pattern.

### R3 — ADVERSARIAL BUG-HUNT WAVE (found 4 real bugs)
Running a read-only opus agent specifically looking for bugs (wave 7 of race-overhaul)
found 4 critical gameplay bugs that the builders' own tests missed: an infinite-stall
crossing-two-gates-in-one-tick bug, a structurally-unreachable DQ path, a
singleton-never-cleared race condition, and a pause-clock desync. This adversarial
verify pattern — separate from the build verifier — is high-leverage and should be a
standing step for any feature that involves state machines or event coordination.

### R4 — BOARD STEER MID-RUN (caught waste early)
The board intervened at 15:38 to encode the BUILD/VERIFY/GATE ECONOMICS rules after
observing the waste pattern. This mid-run correction — writing new CHARTER rules then
stopping rather than continuing to burn resources under the old regime — was the right
call. The fact that the CHARTER is a file in the repo (not a system prompt) means the
board can update it in-flight and the next CEO will inherit the correction. This
living-charter pattern is a genuine architectural strength.

### R5 — CLEAN SHUTDOWN + JANITOR AT RUN CLOSE
Both runs cleaned up resources explicitly: 46 worktrees removed (race-overhaul), 12
worktrees pruned + 31 playwright tabs killed + stray vite servers killed
(feature-waves-2026-06-19b). :3000 owner server was verified intact at close of both
runs. The act of explicitly logging the cleanup in the LEDGER ("CLEANED UP") creates an
audit trail and forces the closing CEO to actually do it rather than defer. Keep this.

### R6 — COMPACT VERDICTS FROM DIRECTORS (CEO context stayed clean)
The director → CEO communication was consistently compact: "{feature, branch, status,
gate, risks}" rows, not diffs or logs. The LEDGER shows the CEO handling 4 parallel
teams and recording only their outcomes. Context discipline (the CEO never read diffs)
held throughout the second run despite the board reorg happening mid-flight.

### R7 — PHYSICS FINGERPRINT GATE (prevented silent feel regression)
The cinewhoop vibration fix (imu.rs delay_samples 2→1) ran through the vibe_trace
harness and validation_fingerprint golden tests before merge. The LEDGER records the
specific numbers: cinelog35_v2 75A/31% → 4A/0%/clean, nazgul unchanged, fingerprints
10/10. Without this gate, a fleet-wide feel change would have landed silently. The
pattern (build a diagnostic before the change, run it after, golden-pin it) is the right
one for Rust feel changes.

---

## Concrete Improvements for Overnight Safety

### I1 — DURABLE HEARTBEAT VERIFICATION (blocks overnight use)
Before any run intended to survive overnight: (a) create heartbeat via `/schedule` (not
CronCreate); (b) confirm with CronList it persists after 1 minute; (c) record the cron
id in the LEDGER and confirm it matches CronList output. If it does not persist, do NOT
start the overnight run — fall back to manual trigger or a shorter window. Write the
verification result to the LEDGER state block: `heartbeat_verified: true | false |
unverified`.

### I2 — EXPLICIT LEASE CLEAR AT TIME CHECKPOINT
Change the TIME CHECKPOINT procedure (CHARTER PACING section): before ending the turn,
write `lease_holder: -` AND `lease_expires_at: -` to the LEDGER (not just
`loop_status: IDLE`). This makes the re-spawn condition unambiguous: an empty
`lease_holder` is always a clear signal, eliminating the clock-equality edge case (F6).

### I3 — BRANCH HANDOFF RECORD IN LEDGER
When a director stops with unverified surviving branches, it must write to the LEDGER
a structured record per branch: `{branch, backlog_id, build_status, gate_status,
last_commit, recommend}`. The recovery haiku agent currently reconstructs this from
git. With a pre-written record, recovery is O(read). Cap surviving branches at 3; if
more would be created, discard the lowest-value ones before stopping.

### I4 — NODE_MODULES GUARD IN MERGE SKILL
Add one `git ls-tree -r HEAD -- node_modules` check to the merge-agent-branch skill. If
this returns any output, abort the merge with an explicit error. Machine-enforceable,
one-liner, prevents the class of corruption that happened in the race-overhaul run.

### I5 — PRE-WAVE RESOURCE HEALTH CHECK IN CEO
At the start of each wave, before launching the director: count non-:3000 vite processes
(`pgrep -f "vite.*--port" | grep -v 3000`) and orphaned playwright processes
(`pgrep -f "playwright"`). If non-zero, kill them and log "pre-wave janitor killed N
processes." This prevents resource exhaustion from leaking across waves and surfaces
teardown failures early rather than at run-close.

### I6 — SCOPED-TEST INJECTION INTO EVERY WORKER PROMPT
The CHARTER encodes the economics rule, but workers must actually receive it. The
director template should inject the following into every worker and verifier prompt
verbatim: "Run ONLY `vitest related <files-you-touched>` + `npm run build`. Do NOT run
the full test suite. The full suite runs once at merge." This makes the rule operational
rather than advisory.

---

## Summary Table

| ID | Severity | Type | Status | One-liner fix |
|----|----------|------|--------|---------------|
| F1 | Critical | Heartbeat durability | Open | Use /schedule; verify with CronList |
| F2 | High | Recovery complexity | Open | Write branch handoff record before stopping |
| F3 | High | Economic waste | Partially fixed (CHARTER) | Inject scoped-test rule into every worker |
| F4 | High | Resource leak | Partially fixed (CHARTER) | Pre-wave health check kills orphans |
| F5 | Medium | Director de-dup | Partially fixed (CHARTER) | Structured plan validated before dispatch |
| F6 | Medium | Lease boundary race | Open | Clear lease_holder at TIME CHECKPOINT |
| F7 | High | Data corruption | Partially fixed (.gitignore) | Guard in merge-agent-branch skill |
| R1 | — | KEEP | — | LEDGER as SSOT with next-actions |
| R2 | — | KEEP | — | Disjoint-file + hotkey planning upfront |
| R3 | — | KEEP | — | Adversarial read-only bug-hunt wave |
| R4 | — | KEEP | — | Living CHARTER, mid-run board steer |
| R5 | — | KEEP | — | Explicit cleanup + audit log at run close |
| R6 | — | KEEP | — | Compact director verdicts, CEO never reads diffs |
| R7 | — | KEEP | — | Physics fingerprint gate for Rust feel changes |

---

*Written 2026-06-19. Analyst: claude-sonnet-4-6 (subagent, resilience lens).*
