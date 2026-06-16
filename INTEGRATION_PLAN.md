# Integration Plan — merging `integration` → `dev` (→ `master`)

**Context:** 6 autonomous sprint waves shipped 36 features onto `integration`
(HEAD `7dd9a45` at writing, 75 commits ahead of `dev`). `dev` is a strict ancestor →
fast-forward-mergeable. Companion doc: `SPRINT_HANDOFF.md` (feature list + per-epic changelogs).
Current verified status: cargo 325/0, vitest 1129/0, `npm run build` clean, `npm run e2e` ALL PASS,
`rust/pkg` wasm rebuilt. **Nothing merged to dev, nothing pushed.**

---

## A. PRE-MERGE (do before `integration` → `dev`)

1. **Re-verify on your machine** (don't trust the agent's word):
   - `cd rust && cargo test`  → expect 325/0
   - `cd frontend && npm test` → expect 1129/0
   - `cd frontend && npm run build` → clean
   - `cd frontend && npm run e2e` → ALL CHECKS PASSED (needs `npx playwright install chromium` once)
2. **Code-review epic-by-epic** — review by merge boundary, not as one 8.5k-line diff:
   - `git log --merges --oneline dev..integration` → 18 epic merge commits
   - each epic has a `docs/sprint/<epic>.md` changelog explaining what + why
   - orchestrator "wire(integration)" commits connect cross-team seams in main.js — review those too
3. **Empirical pilot verification** (this project's culture — can't be automated). Fly the build and
   judge the deliberately-left tuning constants (all listed in `SPRINT_HANDOFF.md` "Pilot-only follow-ups"):
   Doppler clamp [0.5–2.0]; crash SFX/VFX intensity; signal/video-degradation thresholds; training
   hover params (2 m ±0.5 m, 5 s) + medal tier times; lake/river placement & levels; waterfall look;
   auto-quality FPS thresholds (drop <45 / raise >55). Adjust to taste — these are intended knobs.
4. **Hotkey sanity in-app**: confirm no collisions among newly-bound keys (`;` cycle-render-preset,
   Train-menu drill items, profile/render panels). Research found none; verify by playing.
5. **localStorage migrations**: load a profile with EXISTING data and confirm the per-course ghost
   v1→v2 migration runs cleanly; confirm settings/keybindings/player-profile round-trip through
   export/import/reset.
6. **WASM freshness invariant**: `rust/pkg/*` is committed and the runtime reads physics/terrain from
   it. It was rebuilt at integration HEAD. **If you make ANY further `rust/src` change before merging,
   rebuild:** `cd rust && wasm-pack build --target web` and commit `rust/pkg`. (vitest/build do NOT
   exercise the real wasm, so a stale pkg silently disables Rust changes at runtime.)
7. **Decide presentation items** (optional, can defer to post-merge):
   - fold the 11 `docs/sprint/*.md` into root `CHANGELOG.md`
   - version bump (currently 0.7.0)
   - auto-quality checkbox boot-sync (minor: toggle works but doesn't reflect persisted state on
     reload — `syncAutoQualityCheckbox()` not called at boot)

## B. MERGE

- Confirm on `dev`, clean tree, and `git merge-base --is-ancestor dev integration` = true.
- `git switch dev && git merge --ff-only integration`  (FF keeps the 18 epic commits linear)
  - or `--no-ff` for a single "merge sprint" commit if you prefer one rollback point.
- **Push is the user's call** (the autonomous loop never pushes): `git push origin dev` when ready.
- Optionally promote to release: `git switch master && git merge --ff-only dev` per your release flow.

## C. POST-MERGE

1. **Smoke-check on dev**: re-run `npm run e2e` + boot the app; confirm 0 console errors.
2. **Build/deploy**: ensure `rust/pkg` built, `npm run build`, deploy `frontend/dist` per your pipeline.
3. **CHANGELOG + version**: consolidate the per-epic sprint docs into root `CHANGELOG.md`, bump version,
   tag if releasing.
4. **Branch cleanup**: the 15 `sprint/*` branches are redundant once merged — `git branch -D` them.
   Keep or delete `integration` (it equals dev post-FF). Remove `SPRINT_HANDOFF.md`/`INTEGRATION_PLAN.md`
   if you don't want them in history (or keep as record).
5. **File pilot follow-ups as tuning tickets** — the feel constants in §A.3 are the real "polish" backlog.
6. **Deferred/low-leverage backlog** (optional next work): auto-quality boot-sync; replay scrubber
   crash-marker/jump; **challenge campaign/playlist progression** (the queued deep epic — highest-value
   remaining, ties together challenges+medals+drill-ladder+profile+finish-retry); river phase-2
   (multi-river/branching/flow); in-app capture gallery.
7. **Physics realism (still blocked)**: absolute calibration of hub-force C_H, translational-lift K_TL,
   gyro noise, propwash, VRS, Mahony gains needs a real blackbox/flight-log corpus. Capturing that
   corpus is the single biggest remaining realism lever — until then these stay documented-with-bounds,
   not fabricated.
8. **The autonomous loop**: cron `c9bcba4e` is a review-aware heartbeat (holds, won't add features).
   Retire it (`CronDelete`) when done, or say "resume" to run the next epic (one deep epic recommended
   over breadth, per Wave-7 research).

## D. ROLLBACK

- **Pre-merge:** nothing to undo — just don't merge; `integration` is isolated.
- **Post-merge, pre-push:** `git switch dev && git reset --hard 1cdcfc8` (dev's pre-merge HEAD).
- **Post-push:** revert the merge commit, or revert individual epics (the per-epic merge structure makes
  single-feature rollback clean).
