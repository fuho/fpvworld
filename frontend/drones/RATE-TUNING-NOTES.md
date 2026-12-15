# Rate Curve Tuning Notes (Team 3)

Branch: `feat/rate-targets`. Edits confined to `fc.rates` blocks only; `fc.pid` untouched.

All presets use the Betaflight **Actual** curve. For that curve the max commanded
rate at full stick is exactly `super_rate * 10` (deg/s), center sensitivity is
`rc_rate * 10` (deg/s per unit stick), and `rc_expo` softens the center. Verified
against `rust/src/rates.rs::target_rate_deg_s` (Actual branch).

Per-class MAX-RATE (roll/pitch) targets used: whoop 500-650, 3"/5" freestyle
700-850, 5" race 850-1000, 5" cine/LR 600-750 (smoother), 3.5" cinewhoop 350-450
(high expo), 6" hybrid 600-750, 7" LR 450-550 (smooth), 10" heavy 250-400 (very
smooth). Yaw kept a notch below roll/pitch.

## Changed drones

| Drone | Class | Axis | rc_rate (max=×10) before→after | rc_expo before→after | super_rate (max÷10) before→after | Rationale |
|---|---|---|---|---|---|---|
| air65 | whoop 65 | roll/pitch | 7→7 | 30→30 | 67→62 | 670 was just over band; centered to 620. Yaw 560 left as-is. |
| micro_whoop | micro 65 | roll/pitch | 7→7 | 30→30 | 67→62 | Same as air65; trimmed to 620. Yaw 560 left. |
| ft5_mkii | 5" cine/LR | roll/pitch | 8→7 | 30→35 | 80→72 | 800 too hot + not smooth for a cine/LR; 720 + more expo + softer center (70). |
| | | yaw | 7→6 | 25→30 | 50→60 | Yaw raised to 600 so it isn't disproportionately sluggish vs new roll/pitch. |
| nazgul5_v3 | 5" race | roll/pitch | 8→8 | 30→30 | 80→90 | Race class wants 850-1000; 800 was below band. Up to 900. |
| | | yaw | 7→7 | 25→25 | 50→70 | Race yaw bumped to 700 to match the more aggressive roll/pitch. |
| evoque_f6 | 6" hybrid | roll/pitch | 8→8 | 30→30 | 78→72 | 780 slightly over the 600-750 hybrid band; trimmed to 720. Yaw 480 left. |
| cinelog35_v2 | 3.5" cinewhoop | roll/pitch | 5→5 | 0→45 | 62→42 | Way off-class: 620 max with zero expo. Brought to 420 + high expo to match the cinewhoop smooth-center feel (mirrors well-tuned cinelog35 v1). |
| | | yaw | 5→4 | 0→40 | 62→32 | Yaw to 320, high expo, in line with v1 sibling. |
| helion10 | 10" heavy | roll/pitch | 6→4 | 20→25 | 50→35 | 500 over the 250-400 heavy band and twitchy center; 350 max, center 40, more expo for a smoother, calmer big-quad feel. |
| | | yaw | 5→3 | 20→25 | 35→28 | Yaw to 280, gentler center. |

## Left as-is (already on-class)

| Drone | Class | Max roll/pitch | Why unchanged |
|---|---|---|---|
| toothpick_3in | 3" freestyle | 850 | Top of 700-850 band, expo 30 — appropriate freestyle feel. |
| mini_freestyle | 5" freestyle | 800 | Squarely in 700-850 band. |
| cinelog35 | 3.5" cinewhoop | 420 | Exemplary for class: 420 max, expo 45, low yaw — used as reference for v2 fix. |
| chimera7_pro | 7" long range | 500 | In 450-550 band, expo 30, smooth — already correct. |
