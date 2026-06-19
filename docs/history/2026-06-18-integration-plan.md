---
name: integration-plan
description: "How to merge the 6-wave `integration` branch into dev/master — pre-merge gates, merge, post-merge, rollback"
metadata: 
  node_type: memory
  type: project
  originSessionId: ca6c339d-a22f-4352-bdc4-6a796d2aff37
---

The 6-wave autonomous sprint (see [[sprint-loop-ledger]]) left **36 features on the `integration`
branch**, FF-mergeable into `dev` (dev is a strict ancestor). NOT merged, NOT pushed. Verified green:
cargo 325/0, vitest 1129/0, build clean, e2e ALL PASS, wasm rebuilt.

**Canonical plan docs live on the `integration` branch root** (committed):
- `SPRINT_HANDOFF.md` — all 36 features by wave + per-epic `docs/sprint/*.md` pointers + pilot-only feel follow-ups.
- `INTEGRATION_PLAN.md` — full pre-merge / merge / post-merge / rollback checklist.

**Pre-merge essentials:** re-run cargo+vitest+build+e2e locally; review epic-by-epic
(`git log --merges dev..integration` = 18 epics); FLY IT to tune the deliberately-left feel constants
(Doppler clamp, crash VFX/SFX, training params, medal times, lake/river look, auto-quality thresholds);
verify localStorage migrations (per-course ghost v1→v2) + hotkeys; **if any further rust/src change,
rebuild wasm** (`wasm-pack build --target web`, commit rust/pkg — vitest/build don't exercise real wasm).

**Merge:** `git switch dev && git merge --ff-only integration`; user pushes (loop never pushes).

**Post-merge:** smoke e2e on dev; consolidate `docs/sprint/*.md` → root CHANGELOG + version bump;
delete the 15 `sprint/*` branches; file pilot tuning tickets; optional next work = deferred backlog
(auto-quality boot-sync, replay crash-marker, **challenge campaign/playlist = queued deep epic**,
river phase-2, capture gallery). Physics-coeff calibration stays BLOCKED until a real flight-log corpus exists.

**Rollback:** pre-merge = do nothing; post-merge pre-push = `git reset --hard 1cdcfc8` (dev's pre-merge HEAD).
