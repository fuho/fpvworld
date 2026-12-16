# FPV sim playtest and improvement backlog

14 December 2026 · `codex/fpv-world-and-track-realism` · `576849b`

**First milestone** — A new pilot can take off, earn a legitimate hover medal, fly Shoreline Sprint and restart at its first gate without opening a settings panel. A returning pilot can trust that their chosen controls, times and ghosts will work.

I tested the local Vite build in isolated Chromium at 1366 × 768 with keyboard input. I visited Island, Bando, Canyon and Alder Valley, tried training, race starts, resets and timed freestyle, and inspected the flight and scoring code. The scoring, yaw and ghost checks below used controlled test data. I did not fly a full competitive lap, use a physical radio, audition the audio or independently validate the aerodynamic fit.

## 1. Fix controls and scoring first

These are reproducible problems. Each row includes a regression test worth keeping in the browser suite.

| Priority | What happened | What a passing test should show |
|---|---|---|
| 1 · Throttle after reset | In Canyon, climb at full throttle, release W, press R and re-arm with Space. With no new throttle input the quad reached world Z 14.5 m in about 1.4 seconds. The disarmed display had shown 0% on reset. | Reset clears stored keyboard throttle. Re-arming stays at idle. A connected radio with a raised throttle prompts the pilot to lower it. Test reset, retry and drone switching separately. |
| 2 · Input focus | Space armed the quad behind the welcome dialog. On a US key layout, Shift+/ opened [help, keybindings and spectral analysis together](keys2.jpg). | Opening a dialog gives it keyboard focus. A shortcut triggers one command. Escape closes the active layer and no held input leaks into flight. |
| 3 · Rebinding | In K, assigning Arm to F2 saved `{"F2":"toggleArm"}`. F2 did nothing before or after reload. Assigning J also failed, and Space still armed. | A saved binding works immediately and after reload. Conflicts are explained. The keymap, help and actual input handler all use the same bindings. |
| 4 · Hover Hold | Click Learn to Fly and do nothing. [Gold appeared at 5.0 s while disarmed](idle.jpg). The target spans world Z 0–4 m and includes the launch pad. | Grounded or disarmed time earns zero progress. Measure height above the local surface. Keep the target visibly above the pad and test on both Island and Alder Valley. |
| 5 · Pause | Press P during Hover Hold and the medal still arrives. Trickline also counted down from 120 to 116 while paused and disarmed. | During a ten-second pause, drill progress, time limits, scores, combos, ghosts and lap clocks stay fixed. Resuming adds no elapsed time. Start timed freestyle on first arm or an explicit countdown. |
| 6 · Yaw Spin | I started drill 5 directly and placed the armed quad at its intended centre, Z 2 m. The evaluator reported `inBand: false`. The game loop only calculates the target for `hover_hold`, while `yaw_spin` also requires it. | Show the same target used for scoring. Two full turns inside it pass. Turning outside it does not. Run the entire seven-drill ladder through the live game loop. |
| 7 · Penalties and records | In a scripted three-gate trial with a 3 s Gold target, I skipped the middle gate. [The finish screen showed +5 s and Gold](finish.jpg). The leaderboard stored 1.167 s. It also displayed “Unknown” despite a saved drone name. | Store raw time and penalties separately. Use 6.167 s for the result, medal, career, best time and leaderboard. Check each after reload. Display the saved pilot or drone name. |
| 8 · Restart location | R during Shoreline Sprint placed me at the village bus with the shoreline gate prompt still active. R in Alder Valley moved me roughly 72 m from its original launch spot. Backspace already has a race staging path. | R returns to the current course or venue launch pose, facing the correct way. Restart clears pending inputs and timers. Offer a separate way to leave the race. |
| 9 · Race ghost | With a test Shoreline Sprint ghost saved, clicking Race ghost started playback while my quad was still at the village. The picker calls playback directly. | Stage the selected course, wait for the pilot to cross the start gate, then start the ghost on the same clock. Retry resynchronizes it. |

### Where to start in the code

- **Controls** — [input.js](../../../frontend/src/input.js) stores throttle and dispatches the default key map. [keymap-view.js](../../../frontend/src/keymap-view.js) saves edits separately. [flight-actions.js](../../../frontend/src/flight-actions.js) handles R, and [main.js](../../../frontend/src/main.js) stages races.
- **Training and timing** — Follow `_tickTraining` and `runFrame` in [main.js](../../../frontend/src/main.js) into [training-eval.js](../../../frontend/src/training-eval.js) and [freestyle-mode.js](../../../frontend/src/freestyle-mode.js). Test the handoff from live physics to scoring, including pause and restart.
- **Racing** — [race.js](../../../frontend/src/race.js) assigns the best time before `_tickRace` applies penalties. Finalize the scored result once, before saving or presenting it. Check [finish-screen.js](../../../frontend/src/finish-screen.js), [course-picker.js](../../../frontend/src/course-picker.js) and [ghost.js](../../../frontend/src/ghost.js) against the same result.

## 2. Make the first ten minutes worth repeating

These are design recommendations, in the order I would try them.

1. **Teach takeoff before hover.** [The first lesson](learn.jpg) recommends Angle via AUX1 while the keyboard pilot starts in Acro + Air. Offer a temporary beginner setup with Angle, a lower camera tilt and a gentle keyboard response. Walk through arm, lift, settle at 2 m, hold and land. Show height, climb rate and a single instruction at a time. Preserve existing radio and Acro settings.
2. **Give each mode its own HUD.** Free Flight, Training and [Trickline](bandoup.jpg) all showed the race panel. The lesson list covers the view and tips compete with the menu and clock. Collapse the lesson list after launch, reserve one area for messages and show the race clock only during a race. Check readability against bright sky and dark interiors.
3. **Make the controls teach themselves.** The first-flight tip sends pilots to I for the gate editor, but I toggles the minimap. Another tip says semicolon opens quality settings, but it cycles presets. Generate hints from live bindings and menu paths. Explain that W/S retain throttle. Offer a stick display and small throttle adjustments for keyboard practice.
4. **Make the next flight obvious.** Offer Learn, Free Flight, Race and Freestyle on entry, plus Resume for returning pilots. Show the selected quad, input device and course preview. After a pass, put Next drill beside Retry. Surface the existing Azores campaign and radio calibration here.
5. **Turn race results into practice.** On [Shoreline Sprint](shore.jpg), three prompts compete with the first gate. Show one action at a time, then fade it. Use existing split times and rewind to offer “Practice my slowest sector” with a lead-in, ghost and instant retry. Keep practice runs out of the competitive leaderboard.
6. **Give freestyle a goal at each venue.** Try a Bando roof gap into a power loop and a Canyon bridge dive into a low pass. Show a short demonstration, let the pilot retry from a nearby start and offer a replay of their best clean line. Reconcile the different trick lists and points in Free Flight and Trickline so pilots know which moves will count.

## 3. Improve the sense of flight and place

- **Make speed and clearance easier to judge.** In Bando the camera appeared to see through the roof while the craft stopped against it at about 9 m. Check camera offset and near clipping against ceilings and walls. Add worn floor seams, paint, contact shadows and contrasting edges around gaps. Test a low pass and a roof exit before adding more props.
- **Give each venue a recognizable line.** Use Island’s lighthouse and pier to lead the eye through the shoreline turns. Break up repeated pines and bare slopes in Canyon with distinct rock strata and silhouettes. In Alder Valley use riverbanks, fields and bridge approaches as turn references. Evaluate from the FPV camera at speed.
- **Test the flight model with a radio.** Compare a whoop and a five-inch quad on repeatable hover, braking, roll-stop, descending-turn and recovery maneuvers. Measure input delay and frame-time spikes during actual runs. Keep the recent five-inch calibration as a baseline and verify changes against separate recordings.
- **Judge audio in motion.** Use the new Blackbox decoder and Audio Lab with synchronized onboard audio. Compare idle, punch-out, throttle chop and dive recovery at matched loudness. Listen for changes in prop load, wind masking the motors and a clear difference between indoor and outdoor flight.

**Suggested release check** — Start with a clean profile. Leave Learn to Fly idle, earn a real hover medal, advance to the next lesson, restart Shoreline Sprint, finish a penalized test run, reload and race its ghost. Repeat the input and restart checks on a physical radio before drawing conclusions about flight feel.
