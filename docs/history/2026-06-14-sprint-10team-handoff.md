# Parallel Sprint — 2026-06-14 (handoff)

A 10-team autonomous sprint (9 feature epics + 1 integration capstone). All work
landed on **`sprint/integration`**, fully merged and verified. **Nothing has been
pushed or merged to `dev`/`master`** — this branch awaits your review.

## TL;DR — verification (all independently re-run)

| Check | Result |
|-------|--------|
| `cargo test` | **275 passed, 0 failed** (exit 0) |
| `npm test` (vitest) | **781 passed**, 34 files (exit 0) — incl. wave-2 |
| `npm run build` | OK (pre-existing 604 kB bando-chunk size warning only) |
| `wasm-pack build` | OK, rebuilt + committed |
| App boot (Playwright) | **no console errors, no page errors** on integration |
| Branch | 9 merges, 24 commits ahead of `dev`, working tree clean |

## What shipped (9 epics, one branch each, all merged)

1. **ESC physics** (`sprint/esc-physics`) — Track C3 ESC layer: `esc.rs` (clamp →
   deadband → PT1 slew → active braking → final clamp), `EscConfig.braking`,
   throttle-curve wired, all 11 drone JSONs + 3 presets updated, BF alignment doc.
   ⚠️ **Re-pinned tolerances** (propwash 80→600 °/s, flip 20→200, hands-off window
   to 300 °/s) from ESC lag amplifying VRS/limit-cycles — **flight-test these.**
2. **Validation** (`sprint/validation`) — `rust/tests/validation_{metrics,fingerprint}.rs`
   (additive, no `src` edits) + `tools/validation/report.js` spec-vs-sim delta table.
3. **Race loop** (`sprint/race-loop`) — race modes (time-trial / N-laps / gate-rush),
   countdown, leaderboard, finish screen, ghost-vs-PB, course picker.
4. **Audio** (`sprint/audio`) — airspeed wind-rush, Doppler on other drones, weather
   howl, audiolab Bank C.
5. **UX** (`sprint/ux`) — calibration wizard, rebindable keymap view, contextual tips.
6. **World** (`sprint/world`) — two new scenes (Warehouse Bando, Forest Canyon) via
   `?scene=` picker + World menu; 5 new generators in `/library`.
7. **VIS** (`sprint/vis`) — cine-cam DoF/motion-blur/bloom, procedural sky dome,
   render-quality panel, photo mode (FPV path untouched).
8. **Telem** (`sprint/telem`) — step-response/tracking panel, spectral PSD view,
   dependency-free radix-2 FFT engine.
9. **Replay** (`sprint/replay`) — full-session ring-buffer recorder + scrub player
   (slerp interpolation) + JSON export/import.

### Wave 2 (deferred-item polish, merged + verified)

10. **Accessibility** (`sprint/a11y`) — UI scale, colorblind-safe HUD palette,
    grouped settings (+21 tests).
11. **Build/perf** (`sprint/perf`) — scene-layout code-splitting + `vendor-three`
    chunk; the 604 kB build warning is gone, behavior identical.

## Conflicts the capstone resolved

- `main.js` / `input.js` / `flight-actions.js` **union-merged** — every team's
  imports, init calls, per-frame calls, and handlers preserved.
- **Hotkey deconfliction** (teams had collided on K/T/O):

  | Feature | Key |
  |---------|-----|
  | telem — spectral view | `/` (Slash) |
  | replay — panel toggle | `` ` `` (Backquote) |
  | vis — photo mode | `O` (kept; autotune is menu-only) |
  | vis — render quality | `Q` |
  | race — course picker | `E` |

- **Data fixes** (caught by the validation harness):
  - F-03 `mini_freestyle.json` max_thrust 3.5 → **7.848 N/motor** (was sinking).
  - F-04 `helion10.json` idle_current 2.5 → **0.35 A/motor** (flight-time 2.9 → ~30 min).
- **validation fingerprint goldens re-baselined** to post-ESC physics (ESC lag cuts
  peak RPM ~10–20 %); all 23 tolerance-range metrics still pass without widening.

## To review & ship

```sh
git checkout sprint/integration
git log --oneline --merges dev..HEAD     # the 9 merges
# review, then when satisfied:
git checkout dev && git merge --no-ff sprint/integration
# cleanup worktrees afterwards:
git worktree list                        # all under ../oc_sprint_wt/
git worktree remove ../oc_sprint_wt/<name>   # x10
```

## Prioritized follow-up backlog (deferred — need a human/pilot)

1. **Flight-test the ESC re-pins** (epic 1). The big propwash/flip tolerance
   loosenings are the locked "realism over neutrality" tradeoff; verify feel with
   `braking=1.0` chop, `throttle_curve=1.5` hover, 4–6 m/s descents.
2. **`rust/src/presets/mini_freestyle.rs`** still has the old `max_thrust=3.5`
   (×4 motors) while the JSON is fixed to 7.848. The Rust preset is test/legacy-only
   (runtime spawns from JSON), so impact is low — but aligning it is a **physics
   retune**: it breaks `test_mini_freestyle_config`, the hover-throttle expectation
   (realistic.rs:2352, `0.53`), and the preset fingerprint golden. Do it with a
   flight-test + golden re-baseline, not as a blind data edit.
3. **Pre-existing e2e smoke failure** (NOT caused by this sprint — fails identically
   on `dev`): `tools/e2e/smoke.mjs:238` canvas focus-click times out because the
   `debug-info` HUD window (`#window-layer` subtree) intercepts pointer events. App
   itself boots clean. Likely fix: `pointer-events: none` on HUD window
   backgrounds (`win-bg-*`) with `auto` on the titlebar, or click a non-covered
   canvas point in the smoke test.
4. **Physics findings F-01/F-02** (recorded by validation, not addressed):
   F-01 `throttle_curve` now applied (esc epic) — re-verify; F-02 `ControllerInput.armed`
   doesn't arm the Rust engine (WASM-path asymmetry) — real bug worth a look.
5. **Per-epic nice-to-haves** noted in each `docs/sprint/<epic>.md`: doppler on
   motor voices + gust whoosh (audio), jump-to-crash marker (replay), before/after
   filter PSD overlay + CSV export (telem), terrain-aware scene variants (world),
   richer first-run onboarding (ux).

Per-epic changelogs with timestamps live in `docs/sprint/*.md` on this branch.
