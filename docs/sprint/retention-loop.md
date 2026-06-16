# Sprint: Race / Ghost Retention Loop

Wave 6 — branch `sprint/retention-loop`

## Features shipped

### #3 — Per-course ghost keying (bug fix)
**Root cause:** `GhostController.loadRuns/saveRuns` used the single global key
`ghost_runs_v1`, so the "best run" ghost on Course B was actually the best run
recorded on any course.

**Fix:** Migrated to per-course keys: `ghost_runs_v2:<courseName>`.
- `loadRuns(courseName, storage)` / `saveRuns(courseName, runs, storage)` now
  both require a course name as the first argument.
- `GhostController` gains `setCourseName(name)` — called whenever a course is
  armed (via `_armRace()` in main.js). Switching course immediately reloads the
  correct ghost and stops any wrong-course playback.
- One-time migration: on first `loadRuns('default', …)` the v1 blob is copied
  to `ghost_runs_v2:default` and the v1 key is deleted. No saved ghost is lost.

Files: `ghost.js`, `ghost.test.js`

### #2 — Finish-screen Retry / Next-course loop
**Problem:** The finish overlay only had "Continue" → free flight. To race
again, the pilot had to manually reopen the picker — the retention loop was
broken.

**Fix:**
- `finish-screen.js`: Two new buttons appear above "Continue" when `courseCtx`
  is present in the result (omitted on DNF since the run was invalidated):
  - **"Retry this course"** — calls `window.fpvArmRace(ctx)` to re-arm the
    exact same course + mode immediately (no picker modal).
  - **"Next course…"** — calls `window.fpvOpenCoursePicker()` to let the pilot
    choose something new.
- `main.js`: Extracted `_armRace(courseName, gates, modeConfig, tiers)` helper
  shared by the picker callback and exposed as `window.fpvArmRace`. The shared
  path ensures ghost.setCourseName() is always called on arm, so #3 is wired
  into the retry path too. A `finishCourseCtx` snapshot is built at finish time
  and passed into `showFinishScreen`.

Files: `finish-screen.js`, `main.js`

### #5 — "Race the gold-medal ghost" (leaderboard ghost playback)
**Problem:** `leaderboard.js` reserved a `ghost` field on entries but nothing
wrote to it or read from it.

**Fix:**
- `main.js`: On a new PB (`event.isBest`), `ghost.bestRun()` is decimated to
  ≤600 samples (`LEADERBOARD_GHOST_MAX_SAMPLES`) via `decimateRun()` and
  included as the `ghost` field in the leaderboard entry before
  `addLeaderboardEntry`. The existing `sanitizeEntry` in `leaderboard.js`
  already round-trips the `ghost` array transparently.
- `ghost.js`: Add `decimateRun(samples, maxSamples)` — uniform-stride
  decimation that always preserves first + last sample. Also add
  `GhostController.loadGhost(samples)` — direct external-sample playback
  reusing existing `addGhostDrone` / `updateGhostPose` machinery.
- `course-picker.js`: Import `loadLeaderboard` + `getPersonalBest`. Add two
  helpers (`_boardHasGhostForCourse`, `_getBestGhostSamples`) that scan all
  drone-keyed entries for a (course × mode) pair to find the fastest ghost.
  - **Challenges tab**: "Race ghost" button appears next to Start for any
    challenge that has a ghost entry in the leaderboard.
  - **My Courses tab**: "Race ghost" button shows/hides dynamically as the
    course + mode selection changes.
  Both buttons call `window.fpvGhost.loadGhost(samples)` and close the picker.

**Storage budget:** 600 samples × ~160 bytes serialized ≈ 96 KB per ghost
entry. At 10 entries per (course × mode × drone) key this is still well within
the ~5 MB localStorage limit on modern browsers. Decimation is idempotent and
does not modify existing entries.

Files: `ghost.js`, `main.js`, `course-picker.js`

## Quality gates
- `npm test`: **1069 / 1069 passed** (46 test files)
- `npm run build`: clean, 0 errors, 0 warnings

## Commits
- `0674fbb` fix(ghost): key ghost storage per-course to stop cross-course PB bleed (#3)
- `7a0833d` feat(finish-screen): add Retry and Next-course buttons to close the retention loop (#2)
- `28f4aa2` feat(ghost): persist PB ghost in leaderboard + Race-this-ghost affordance (#5)

## Flags / notes
- `window.fpvArmRace` is set on `window` at init time; finish-screen reads it
  defensively (`typeof window !== 'undefined' && window.fpvArmRace`). No
  circular import needed.
- `window.fpvGhost` is already set in main.js; course-picker and finish-screen
  both read it without importing ghost.js directly, keeping the module graph
  clean.
- The "Race ghost" button in My Courses is hidden until a course + mode combo
  with ghost data is selected — first visit will always show it hidden.
- DNF finish screens intentionally skip Retry/Next; the pilot is in free-flight
  and can re-arm from the menu or with the same key that opened the picker.
