# Continue the FPV simulator (handoff to Astra 6.3)

Work locally in `/Users/fuho/Repos/oc_html_fpv_sim` on `codex/fpv-world-and-track-realism`. First inspect `git status -sb` and `git log --oneline -8`. Preserve all existing changes. Use your own isolated Playwright Chromium only. Never open Vivaldi. Do not publish or push. Read `docs/dev/roads-and-motor-sound.md` and `docs/dev/world-assets-and-editors.md`.

## Already done

Local clean checkpoint `acadc83` (building on `5ee2f90` and road commits `76edd90`, `700cbab`, `30ceff4`). The full frontend gate passed in 69 seconds with 4,321 tests (164 files), production build and Chromium flight/builder/editor smoke. No Rust changes. Road grades (`road-grades.mjs`), land-use editor (`land-use.mjs`) and Audio Lab (`audio-lab.mjs`) browser regressions passed and screenshots under `tools/e2e/artifacts` were visually inspected.

Sequential ANGLE Metal (Apple M5 Max, 1280x694) FPS benchmarks:
- Island (`node tools/e2e/fps.mjs`): launch **60.0 fps** (median 16.6 ms, p95 **17.6 ms**), flyover **60.01 fps** (median 16.7 ms, p95 **17.8 ms**).
- Alder Valley (`node tools/e2e/fps.mjs alder`): launch **60.0 fps** (median 16.7 ms, p95 **17.4 ms**), flyover **60.0 fps** (median 16.7 ms, p95 **17.6 ms**).

### Earthworks, lane selection, junctions & bridge seats (`acadc83`)
- **Shared `selectVillageLane()` in `frontend/src/road-network.js`**: compares candidate lane headings and lengths against grade-capped cut/fill depth, cross-slope bench depth, water clearance and buildable dry house plots on both Island (all 16 villages inhabited, 0 overlaps, `Island Ridge` guide clear) and Alder Valley (7 roads, 1 bridge preserved; cut 1,098 → 1,089 m³, fill 1,192 → 1,180 m³).
- **Western shelf alignment (`frontend/src/world-layout.js`)**: moved western lagoon village (`H3000`) off the flooded `(-170, 30)` cliff wall onto the adjacent flat shelf (`(-162, 50)`, 2 houses) and guided road 10 along dry low contour waypoints.
  - Island total earthwork volume: **21,440 m³ → 14,431 m³ (−32.7%)** (`7,564` cut + `6,867` fill).
  - Island max cut: **10.30 m** (near `(-194, 38)`) → **4.70 m** (at `(-164, -114)`, **−54.4%**).
  - Island max fill: **4.45 m → 3.51 m (−21.1%)**.
- **Bench-priority junction blending (`frontend/src/road-grade.js`)**: intersecting pavement beds level smoothly into a shared junction table without outer cut/fill batters pulling adjacent road benches out of level.
  - Island through-road crossfall `> 10%`: **790 → 2** of 1,712 samples (down from 5 at `5ee2f90`), p95 **41.78% → 1.64%**.
  - Alder Valley roads & lanes crossfall `> 10%`: **102 → 0** of 565 samples, p95 **35.26% → 0.53%**.
  - Two remaining Island outliers: H800 junction at `(-129.8, 75.7)` (`10.68%`) and a preserved riverbank water cell 3.1 m SE of road 7 bridge entry at `(-123.1, 101.7)` (`15.57%`).
- **Grid-supported bridge seats (`splitRoadAtWater(..., { gridSpacing })`)**: steps bridge `entry`/`exit` back by 1–2 samples when any corner of the enclosing terrain cell is a preserved water cell, without altering any water cell.
  - All 4 Island bridge deck seats now sit within **<= 0.093 m** of sampled ground (`road=2 br=0 exit` gap dropped from **0.592 m** to **−0.002 m**), locked in by strict deck-seat and crossfall assertions in `frontend/src/flight-replay.test.js` plus unit tests in `frontend/src/road-network.test.js`.
- **Motor sound check**: verified `motor-render.mjs` + `motor-spectrum.py` unchanged from `5ee2f90` (five-inch strongest 59 Hz band 14.4% vs 14.1% recorded; micro 47.9% vs 45.2%; ramp 22.2% vs 25.9%, with ramp 2–6 kHz still 35.2% vs 12.7%). Left untouched pending paired onboard audio + Blackbox logs.

## Next priorities

1. **Motor ramp & wind audition**: refine the motor ramp once paired onboard audio and Blackbox logs are available (external mics and synthetic RPM are limited evidence; ramp 2–6 kHz is 35.2% vs 12.7%, 80–500 Hz is 10.0% vs 22.9%). Consider real wind audition for Audio Lab bank C (currently saved separately).
2. **Optional roadside & steep-cut polish**: remaining island cuts peak at 3.5–4.7 m along coastal/mountain contours (e.g. `(-164, -114)` at 4.70 m). Add subtle terraced rock/retaining faces only where geometry, physical support and drainage are verified, or investigate tightening the two remaining >10% crossfall spots (`(-129.8, 75.7)` and `(-123.1, 101.7)`) without regressing bridge seats or flight clearance.
3. **Verification workflow**: run `bash scripts/gate.sh --no-rust` for frontend edits (or `--full` for Rust), then `node tools/e2e/road-grades.mjs`, `node tools/e2e/land-use.mjs` and `node tools/e2e/audio-lab.mjs` after building, inspect `tools/e2e/artifacts`, and measure FPS sequentially with `node tools/e2e/fps.mjs` and `node tools/e2e/fps.mjs alder`. Commit locally in coherent checkpoints.
