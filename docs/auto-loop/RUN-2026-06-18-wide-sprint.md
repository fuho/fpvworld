# Wide autonomous-loop sprint — 2026-06-18/19

A director-orchestrated, heavily-parallel run (~30 agents in isolated git worktrees off
`dev @865c4ce`). Root checkout never touched, `:3000` never restarted, **nothing pushed**.
Two deliverable branches, both local and green.

## Branch: `auto/integration` (off `dev`) — code-health + bug fixes
HEAD `2a0aa7b`. **26 units merged · 3351 tests · 128 files · 0 failures · build ok.**

**19 real bugs fixed** (Opus red-team, each with a red→green reproduction test):
- flight-actions.js — arm/disarm JS↔sim desync aborts the frame on a throw
- renderer.js — ghost use-after-dispose (shared geometry freed under live ghost)
- renderer.js — shadow-map GPU leak when disabling shadows
- debug-view.js — GPU leak on mesh rebuild; `Math.max(1,NaN)` guard hole → NaN transforms
- weather.js — out-of-range persisted `presetIndex` crashes the panel
- gate-editor.js — array-shaped course blob → lost saves / index-named courses
- motor-audio.js — non-finite gain crashes WebAudio param; `Math.max(NaN,0.1)` poisons maxRpm
- finish-screen.js — `{once:true}` kills keyboard-dismiss after a modifier tap; tie mis-coloured green
- input.js — held keys stay stuck after focus loss (keyup lost on alt-tab)
- spectral-view.js / step-response-view.js — context clobbering on arg-less toggle; unguarded
  `#right-stack` deref; throwing `getFrames` crashes render
- post-fx.js — NaN into DoF/motion-blur uniforms; depth-texture GPU leak on resize
- fpv-filter.js — divide-by-zero viewport aspect → Infinity into RT/uniform; `clamp(NaN)` passthrough

**Systemic theme (highest-leverage follow-up):** the dominant bug class is **non-finite
values slipping through guards that look correct but aren't** — `Math.max(1, NaN) === NaN`,
`clamp(NaN) === NaN`, `w/0 → Infinity`, unbounded persisted indices. Recurred in 6+ files.
A single shared `finite(x, fallback)` / NaN-rejecting clamp at the renderer→uniform and
localStorage→param boundaries would prevent most of this class.

Also: pure extractions (world-layout, world-assets, training, tutorial god-files),
DRY/dead-code + window-guard hardening (controller-mapping, menu-bar, window-chrome), a
per-frame alloc win in main.js, and coverage across signal/replay/store/UI pure modules.

## Branch: `feature/tuning-suite` (off `dev`) — the tuning epic
HEAD `3bad8cb`. **2763 tests · 0 failures · build ok · cargo --lib 255/0.**

- FC Tuning rate-curve graph + Autotune-panel rate-curve graph (new `rate-curve.js`).
- Current rates/PIDs shown on Autotune open; rates-dropdown clarification caption.
- Reset-to-stock button + current-vs-stock PID/rate diff (`tuning-diff.js`).
- Per-class real-world rate targets applied (7 drones).
- **Headless Rust auto-tuner** (`analysis.rs`/`tuner.rs`/`bin/autotune.rs`) — native,
  deterministic, Nelder-Mead over the real plant; CALIBRATED after a first pass produced
  garbage on raw gyro. Three fixes: PT1 gyro LPF @80Hz, deadband-gated ring-peak
  oscillation counter, per-axis isolated flights. Sanity gate passes (Nazgul5 roll stock
  601%/8osc/never-settle → re-tuned 9%/0osc/158ms). 33 profiles in `rust/tuning-output/`.
- **Calibrated BALANCED PIDs applied to all 11 drones** (`1fcdb81`). Yaw P collapses from
  non-physical values (nazgul5 241→144, mini_freestyle 290→145, helion 280→103); roll/pitch
  into the damped basin (nazgul5 P36→17 D5→51).

**⚠ FEEL MUST BE FLIGHT-TESTED.** These tunes are self-consistent with the sim's
placeholder-coefficient plant (`imu.rs`), not ground-truth. Roll/pitch trustworthy on most
craft; 5"/3" yaw and small-whoop pitch sit at a real toy-scale limit-cycle floor (documented
per-drone in `rust/tuning-output/REPORT.md`). Revert: `git checkout <stock> -- frontend/drones`.

## Operational gotchas (see also memory `autoloop-wide-run-gotchas`)
- Perf tests (`world-layout-perf/-groundH`, `renderer-sun-alloc`, map-doc `localStorage`)
  are FLAKY under high parallelism — they fail on a known-green tip under load and pass
  clean once the fleet drains. Don't trust a red gate while many agents run.
- Agents occasionally `git add` the worktree's `node_modules` symlink — strip on merge.
- Cross-worktree uncommitted-state bleed was observed once (post-fx ↔ spectral-view); the
  committed branch contents were clean (verified by diff).

## Not done / next
- Push + owner review of both branches (owner pushes).
- Flight-test the applied PIDs; iterate or revert per feel.
- Optional: the shared `finite()` guard helper; ground-truth `imu.rs` calibration from real
  blackbox logs (would make the tuner authoritative, not just self-consistent).
- Worktree teardown (`git worktree remove` across `../oc_auto_wt/*`, `../oc_tuning_*`).
