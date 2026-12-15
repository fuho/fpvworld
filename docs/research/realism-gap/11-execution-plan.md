# Execution Plan — Realism Epics, Coordinator Playbook

> **Audience: a fresh coordinator instance.** This file + [IMPLEMENTATION-LOG.md](../../history/runs/2026-06-15-realism-epics-implementation-log.md)
> are the ONLY two files you (the coordinator) read in full. You do **not** read the research
> reports (02/05/07), the source files, or the team diffs yourself — delegate all of that to
> subagents and keep only their conclusions. This protects your context for a multi-hour run.
> Epic detail specs live below; Epic 1's deep spec is in
> [10-plan-epic1-gyro-noise.md](10-plan-epic1-gyro-noise.md) (the implementer reads it, not you).
> Roadmap rationale: [09-roadmap.md](09-roadmap.md). Authored 2026-06-15.

---

## 0. Your job in one paragraph

You are the **coordinator**, not an implementer. You spawn one **implementer team** per epic
(in an isolated git worktree), gate its output through a **reviewer agent** and an automated
**build+test gate**, and merge it into a single integration branch — strictly one merge at a
time. You keep the ledger current after every step so the run survives a context clear. You run
autonomously (the user is AFK): make documented default decisions, never block on questions,
never push, never touch `master`. When everything mergeable is merged, write the end-of-run
report into the ledger.

---

## 1. Operating rules (context protection + autonomy)

1. **Never read source files or research reports yourself.** Delegate. The only files you Read
   are this plan and the ledger. If you need a fact about the code, ask a subagent for it.
2. **Subagents return conclusions, not dumps.** Every team/reviewer returns a structured summary
   (schema in §5). Do not ask them to paste files or full logs.
3. **One merge at a time.** Implementation may run in parallel across worktrees, but you merge
   sequentially, rebasing each branch onto the latest integration HEAD before merge, and
   re-running the gate after each merge.
4. **Autonomy (AFK).** Do **not** use AskUserQuestion. Resolve ambiguity with the documented
   default in the epic brief; if none exists, pick the lowest-risk reversible option and log the
   decision in the ledger under `Decisions`. Only a hard blocker (§9) stops an epic — and even
   then you move on to the next independent epic, never halting the whole run.
5. **Keep the ledger live.** After every state change (team spawned, returned, gate result,
   merge, blocker), append/update [IMPLEMENTATION-LOG.md](../../history/runs/2026-06-15-realism-epics-implementation-log.md). Treat it as the
   source of truth for resume — if your context is cleared, a fresh you reads the ledger and
   continues from the last incomplete step.
6. **Never push, never touch `master`/`dev` directly.** All work lands on the integration branch
   only. The user merges upward later.

---

## 2. Git & worktree architecture

The repo has two known worktree hazards (from prior sprints):
- `isolation: "worktree"` sometimes branches from an **old commit**, not current HEAD.
- worktree git ops can **leak into the main checkout**.

Mitigations are mandatory:

**Setup (Wave 0, do once):**
1. The planning docs **and** the calibration datasets are **already committed on `dev`**
   (commits `126f150` roadmap/plan/ledger, `0398238` datasets). Do NOT re-commit them. Confirm
   you're on `dev` and that `git status docs/research/realism-gap` is clean — if it's dirty, stop
   and investigate before proceeding. The 87 MB `UIUC-propDB.zip` is intentionally gitignored
   (reproduce via [datasets/DATASETS.md](datasets/DATASETS.md) if a team needs the full set; the
   tracked 3–5" subset is enough for Epic 4).
2. Capture the pinned base from current HEAD: `BASE_SHA=$(git rev-parse HEAD)` (should be
   `0398238…` unless newer commits landed). Record it in the ledger header.
3. Create and switch the main checkout to the integration branch:
   `git switch -c feat/realism-epics`. **Stay on this branch in the main checkout for the entire
   run** — do not switch the main checkout to any epic branch (prevents leak). Epic branches base
   off `BASE_SHA`.

**Per epic (the implementer runs in its own worktree via `isolation: "worktree"`):**
- Instruct the implementer to branch `epic/<N>-<slug>` and, as its FIRST action, verify its base:
  `git merge-base --is-ancestor <BASE_SHA> HEAD` must succeed. If it fails, the worktree branched
  wrong — it must `git rebase --onto <BASE_SHA>` (or recreate the branch off `<BASE_SHA>`) before
  writing any code. The implementer reports its branch name + final commit SHA.

**Merge protocol (you, in the main checkout, on `feat/realism-epics`):**
1. Fetch the epic branch SHA from the ledger. Verify base:
   `git merge-base --is-ancestor <BASE_SHA> <epic_sha>` — if false, reject and send back to rebase.
2. Rebase the epic branch onto current integration HEAD (resolve trivial conflicts; if a real
   semantic conflict, send back to the implementer with the conflicting hunks).
3. `git merge --no-ff <epic_branch>` into `feat/realism-epics`.
4. Run the **post-merge gate** (§6) in the main checkout. If red, `git reset --hard` the merge
   and re-open the epic as BLOCKED with the failure.
5. Update integration HEAD as the new rebase target for later epics. Log.

**Worktree cleanup:** after a successful merge, the worktree is disposable; leave removal to the
harness (it auto-cleans unchanged worktrees). Do not `git worktree remove` from the main checkout
mid-run unless disk pressure demands it.

---

## 3. Build & test commands (the gate uses these)

Run from repo root unless noted. Teams discover exact invocation; these are the expected ones:
- Native tests (incl. determinism): `cargo test --manifest-path rust/Cargo.toml`
- WASM build (the real target): `cargo build --manifest-path rust/Cargo.toml --target wasm32-unknown-unknown --release`
- Lint (non-blocking but logged): `cargo clippy --manifest-path rust/Cargo.toml -- -D warnings`
If a command differs (build script, justfile), the team reports the correct one and you record it
in the ledger `Build notes` so later gates use it.

---

## 4. Dependency graph & wave schedule

```
Epic 1 gyro-noise  ─┬─────────────► Epic 5 estimator   (5 needs 1's noisy gyro + bias)
Epic 2 ang-damping ─┘  (1 & 2 disjoint files: parallel impl, merge 1→2)
Epic 3 trans-lift  ───► Epic 6 VRS  (both touch calculate_forces: serialize 3→6)
Epic 4 harness-scaffold  (low-conflict: tests/ only; merge anytime after 1)
Epic 7 BEMT / Epic 8 inertia: DEFERRED — out of scope this run (see §8)
```

**Wave 1 (parallel implement, merge order 1 → 2):** Epic 1, Epic 2.
**Wave 2 (after Wave 1 merged):** Epic 3, then Epic 6 (serialize; both edit `calculate_forces`).
**Wave 3 (after Epic 1 merged; can overlap Wave 2 impl):** Epic 5.
**Anytime after Epic 1 merged:** Epic 4 scaffold.
**Recommended concurrency:** at most 3 implementer teams in flight. You still merge serially.

Rationale: Epics 1, 2, 3, 5, 6 all live in `physics/realistic.rs` but in **different functions**,
so parallel editing is fine; the conflict risk is at merge, handled by serial rebase-merge.
Epic 1 and Epic 5 both edit `imu.rs` + the FC control region → **5 must merge after 1**.
Epic 3 and Epic 6 both edit `calculate_forces` → **serialize 3 before 6**.

---

## 5. Team model & return schema

**Agent type / model:** spawn implementers and reviewers as `general-purpose` agents with
`model: "sonnet"` (capable for Rust + cheap enough for a fleet). Escalate a struggling epic to
`opus` on its second iteration. You (coordinator) stay on opus.

**Implementer prompt must include:** the epic brief from §7 verbatim, the `BASE_SHA`, the branch
name `epic/<N>-<slug>`, the base-verify instruction (§2), the build/test commands (§3), the
done-criteria, and the return schema below. Tell it to read only the files its brief names (plus
[10-plan-epic1-gyro-noise.md](10-plan-epic1-gyro-noise.md) for Epic 1) — not the whole tree.

**Implementer returns (structured, ≤200 words + fields):**
- `branch`, `final_sha`, `base_verified` (bool)
- `files_touched` (list)
- `tests`: native pass/fail counts; wasm build ok/fail; clippy ok/warn (summaries, not logs)
- `deviations`: any departure from the brief + why
- `decisions`: defaults chosen for ambiguous points
- `blockers`: anything unresolved (empty if clean)
- `summary`: ≤150 words of what changed

**Reviewer prompt must include:** the epic brief's *gotchas* + *done-criteria*, and instruction to
review the diff `git diff <BASE_SHA>..<epic_sha>` (the reviewer reads the diff; you don't).
**Reviewer returns:** `verdict` (PASS / FAIL), `blocking` (list), `nonblocking` (list), ≤100-word
rationale. Reviewer checks correctness, the named gotchas, determinism impact, and test adequacy —
not style nits.

**Gate loop:** implementer → reviewer. If FAIL, `SendMessage` the SAME implementer with the
blocking list; it fixes; re-review. Max **2** fix iterations, then BLOCKED (§9).

---

## 6. Quality gate (must pass before a merge counts)

Per epic, in order:
1. **Implementer self-report green:** native tests pass, wasm build ok.
2. **Base verified:** `BASE_SHA` is ancestor of the epic branch.
3. **Reviewer verdict PASS** (after ≤2 iterations).
4. **Post-merge gate (you run in main checkout after merging):** `cargo test` green **and** wasm
   build green. Clippy warnings logged, non-blocking.
5. **Determinism preserved:** the determinism tests pass. Epic 1 legitimately changes determinism
   *semantics* (RPM-dependent noise) — its team must update `test_imu_deterministic` to feed
   identical RPM history; that's an allowed change, but determinism for identical inputs MUST still
   hold. Any *other* epic breaking determinism is a FAIL.

Only when 1–5 hold do you mark the epic `MERGED` in the ledger.

---

## 7. Epic briefs (hand each verbatim to its implementer)

> Common to all: work in `rust/`. Match surrounding code style (f64/`DVec3`/`DQuat`, comment
> density). Add tests in the same file's `#[cfg(test)]` module. Keep all new tunables as named
> consts or config fields with the documented defaults — **defaults are placeholders pending
> blackbox calibration; do not hardcode them as final**. Do not edit other epics' functions.

### Epic 1 — Structured gyro noise (`epic/1-gyro-noise`)
**Read:** [10-plan-epic1-gyro-noise.md](10-plan-epic1-gyro-noise.md) (full spec), `rust/src/imu.rs`,
`rust/src/filters.rs`, `rust/src/physics/realistic.rs` (only the gyro-read region ~line 522 and the
determinism comment ~lines 64–66).
**Do:** Implement Phase A exactly as doc 10 specifies — RPM-keyed harmonic generator (magic-circle
oscillator, NOT the raw 2cos form), per-axis quad-X projection, frame-resonance biquad over the
summed signal, white floor, Nyquist fold-back. Change `Imu::update` to take `motor_rpms: [f64;4]`;
wire RPMs from `self.motors_elec[i].rpm()` at the call site. Add a `Biquad` to `filters.rs`.
**Gotchas:** seed oscillator state nonzero (else it outputs 0 forever); use the amplitude-stable
coupled form; resonance over harmonic+white (not white alone); update the determinism invariant
comment; keep the existing 150 Hz gyro PT1 + 2-sample delay.
**Done:** doc 10's four tests pass (determinism w/ identical RPM history, rpm-scaling, amplitude
stability under RPM sweep, zero-rpm→floor-only); wasm builds. **Do NOT** build Phase B (RPM notch).

### Epic 2 — RPM/airspeed angular damping (`epic/2-ang-damping`)
**Read:** `rust/src/physics/realistic.rs` — the constant `AERO_ANGULAR_DAMPING_TAU` (line 128), the
integrator block (lines ~1062–1073: `angular_velocity += angular_acceleration*dt;` then
`*= (-dt/TAU).exp();` then quaternion integrate), and how per-motor RPM/omega is available
(`motors_elec[i].rpm()`).
**Do:** Replace the constant-τ exponential decay with damping whose rate scales with prop RPM and
body rate. Derive cleanly (do **not** copy Gemini's Faessler/Scaramuzza matrix — it's translational
rotor drag, not angular damping). Suggested form: a damping torque `τ_d = -(k0 + k1·Ω̄)·ω` (Ω̄ =
mean motor speed), applied as angular acceleration before integration, so damping tightens at high
throttle and relaxes near idle. Expose `k0`,`k1` as named consts (or per-drone config) with
defaults chosen so that at hover RPM the effective time constant ≈ the current 0.6 s (continuity),
and noticeably shorter near full throttle.
**Gotchas:** keep it stable at dt=1 ms (don't let `(k0+k1Ω̄)·dt` exceed ~1 → clamp or use the
exp-of-rate form `ω *= exp(-(k0+k1Ω̄)·dt)` which is unconditionally stable). Preserve units
(ω in rad/s here). Don't regress existing rate-tracking tests (they assert convergence/decay).
**Done:** a new test shows damping rate at high mean-RPM > damping rate at idle for the same ω;
existing tracking/decay tests still pass; wasm builds.

### Epic 3 — Translational lift + hub-force pitch-back (`epic/3-trans-lift`)
**Read:** `rust/src/physics/realistic.rs` `calculate_forces` (from line ~779): how per-motor thrust
is computed and applied at arm positions, the axial-inflow unloading, the body/world rotation
(`self.state.orientation`), and `v_air_world`/`v_body` (~820).
**Do:** (a) Resolve the airspeed into each rotor disc's in-plane component `v_xy`. (b) Apply a
lumped hub force `H = -C_H · v_xy · Ω` (opposing in-plane motion) at each rotor hub position so the
rigid-body solver produces the speed-dependent nose-up pitch-back torque naturally. (c) Add an
effective-translational-lift thrust boost ∝ horizontal-speed² (small coefficient `k_TL`), so
altitude-hold throttle drops with forward speed. Expose `C_H`, `k_TL` as named consts/config.
**Gotchas:** apply H at the hub *position* (it's the moment arm that creates pitch-back) — a pure
central force gives no pitch-back. Don't double-count with existing per-axis drag (H is the rotor
in-plane hub force, distinct from frame drag). Keep forces finite at zero speed. Verify frame/sign
conventions against the existing thrust application (nose-up positive).
**Done:** a test in forward flight shows a nose-up pitch moment that grows with forward speed and is
zero at hover; altitude-hold throttle at speed < hover throttle; existing force tests pass; wasm
builds.

### Epic 5 — Mahony attitude estimator (`epic/5-estimator`) — MERGE AFTER EPIC 1
**Read:** `rust/src/imu.rs` (post-Epic-1), `rust/src/physics/realistic.rs` the Angle/Horizon level
loop (`level_rate_targets` call ~509, true-orientation reads ~413/805), and `DQuat` usage in the
integrator (~1067–1073).
**Do:** Add a Mahony complementary filter (in `imu.rs` or a new `attitude.rs`) matching Betaflight
`imuMahonyAHRSupdate`: Kp=0.25, ki=0, accel trust window 0.9–1.1 g (squared [0.81,1.21]). Feed it
(i) the Epic-1 **noisy** gyro and a small injected gyro bias, and (ii) a synthetic body-frame
specific force `f = R·g − a_linear` + accel white noise, where `a_linear` is the true linear
acceleration the solver already computes. Feed the **estimated** quaternion (not true orientation)
into the Angle/Horizon level loop.
**Gotchas:** sign/frame convention on `f = R·g − a_linear` and the DCM gravity row is the classic
bug — derive against our Z convention, verify with a hover test (must sit level). Without injected
gyro bias/noise the bounce-back won't appear (that's expected). Acro mode must be unaffected (it
doesn't use attitude). The dramatic 15–25° punch-out figure is NOT guaranteed — validate
qualitatively (some bounce-back / non-instant recovery), don't assert a hard angle.
**Done:** hover-level test in Angle mode using the estimated quaternion; a punch-and-release test
shows non-instant return to level (bounce-back present, magnitude not asserted); Acro tests
unchanged; wasm builds.

### Epic 6 — VRS / Johnson inflow (`epic/6-vrs`) — MERGE AFTER EPIC 3
**Read:** `rust/src/physics/realistic.rs` `calculate_forces` thrust + the propwash machinery
(consts ~175–197, state ~64–74, the descent-onset logic).
**Do:** Add the Wayne Johnson momentum-theory polynomial for the **mean** induced velocity /
thrust loss in the descent window (normalized descent −2 < v_z/v_h < 0), replacing the current
empirical mean thrust behavior in that regime. **Keep the existing stochastic propwash burble on
top** (it supplies the asymmetric oscillation pilots fight — Johnson only gives the mean; do NOT
delete it). Compute hover induced velocity `v_h` from disc loading (the 5" reference const already
exists). Expose the polynomial coefficients as named consts.
**Gotchas:** Johnson is the *mean* correction, the burble is the *oscillation* — layer, don't
replace (per [03-review.md](03-review.md)). Blend smoothly at the window edges (no discontinuity at
onset). Keep thrust finite/non-negative. Don't touch Epic 3's hub-force code.
**Done:** a steep-descent test shows reduced mean thrust in the VRS window vs momentum-theory
extrapolation, smooth at the boundary, with the burble oscillation still present; existing propwash
tests pass; wasm builds.

### Epic 4 — Validation harness scaffold (`epic/4-harness`) — SCOPE-LIMITED THIS RUN
**Read:** `rust/src/blackbox.rs`, `rust/tests/validation_*.rs`, and the headless-build setup
([[headless-physics-harness]] context: native cdylib+rlib already build).
**Do (scaffold):** Add a headless test/example that (a) pins a drone, sweeps throttle 0→100%
over ~10 s, and exports a `.bbl` (or CSV) of `bb_gyro`; and (b) a filter-bite assertion: D-term (or
motor-duty) RMS with gyro/D-term LPFs disabled ≫ with them enabled, once Epic 1 noise is present.
**Do (calibration — data is now staged locally, see [datasets/DATASETS.md](datasets/DATASETS.md)):**
(c) Parse the UIUC advance-ratio sweeps in `datasets/uiuc-propeller/quad-props-3in-5in/` (`J CT CP eta`
columns) and fit a `C_T(J)` / `C_P(J)` polynomial — this is the surrogate shape Epics 3/7 need.
**Respect the Reynolds caveat in DATASETS.md:** UIUC props are tested at 1.5–7k RPM, our quads at
20–30k — use the *shape*, not absolute coefficients. (d) Parse the MQTB tables in `datasets/mqtb/`
(`<td class="thrust|amps|volts|rpms">` cells, throttle points 100/75/50/25/idle) and add a
steady-state cross-check of the electrical motor model (thrust/current/RPM near the bench points at
matched voltage/throttle). **Out of scope:** motor inertia `J` from transients (MQTB has no
spin-up series) and any real-blackbox spectrogram match (needs a real quad log) — leave both as
documented TODOs, do not fabricate.
**Gotchas:** this epic only becomes meaningful after Epic 1 is merged; sequence it last among the
ready epics. Keep it a test/example, not a change to flight code.
**Done:** the sweep export runs headless and produces a file; the filter-bite assertion passes with
Epic 1 present; wasm build unaffected.

---

## 8. Deferred — do NOT implement this run
- **Epic 7 (BEMT surrogate):** needs offline UIUC prop fitting + a data pipeline; architectural.
- **Epic 8 (non-diagonal inertia):** gated on a payload/camera-config feature that doesn't exist.
Only touch these if **all** of 1,2,3,4,5,6 are MERGED and substantial time remains — and even then,
write a checkpoint in the ledger and start only Epic 8 (cheaper), as a fresh worktree, with the
same gate. Otherwise list them as the recommended next session in the end-of-run report.

---

## 9. Failure handling & escalation
- **Implementer can't reach green / reviewer FAIL after 2 iterations:** mark the epic `BLOCKED` in
  the ledger with: branch, last SHA, the failing tests/issues verbatim (≤30 lines), and the
  reviewer's blocking list. Move to the next independent epic. Do not let one epic stall the run.
- **Post-merge gate red:** `git reset --hard` the merge commit (you're on the integration branch in
  the main checkout — safe), reopen the epic as BLOCKED, continue.
- **Worktree base wrong and rebase fails:** reject, send back to recreate the branch off `BASE_SHA`.
- **Anything destructive or irreversible, or a genuine ambiguity with no safe default:** do NOT
  guess — log `NEEDS-USER` in the ledger with the question and continue with other epics.
- **Never** push, force-push, touch `master`/`dev`, or delete the planning docs / research dir
  (`.playwright-mcp` and the research folders are not disposable).

---

## 10. End-of-run report (write into the ledger when no epic is runnable)
Summarize: epics MERGED (with final integration SHA), epics BLOCKED (with one-line cause + where to
resume), any `NEEDS-USER` items, the integration branch name, the combined test status, and the
recommended next session (Epics 7/8 + blackbox calibration of all placeholder coefficients). Remind
the user: nothing was pushed; review `feat/realism-epics` and merge upward yourself. Then stop.
