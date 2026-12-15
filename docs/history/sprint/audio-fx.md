# Audio FX Sprint — audio-fx branch

Branch: `sprint/audio-fx`  
Base: `dev` @ `1cdcfc8`  
Date: 2026-06-16

## Features shipped

### #1 — Doppler pitch shift on motor audio
- **What:** Per-drone Doppler factor (already computed in `doppler.js`) is now threaded into motor oscillator frequencies each frame.
- **How:** `MotorVoice.update()` accepts a new `dopplerFactor = 1.0` parameter (backward-compatible). The factor is multiplied into `bpf` (blade-passing frequency) and `eHz` (ESC electrical frequency), so all five tonal harmonics, the noise bandpass filter, the AM chop oscillator, and the ESC whine shift coherently — no layer sounds "wrong" relative to the others.
- `updateMotorAudio(state, config)` extended to `updateMotorAudio(state, config, dopplerFactor = 1.0)`.
- Call site in `main.js`: `updateMotorAudio(activeState, activeConfig, getDopplerFactor(activeDroneId))`.
- **Tests:** `doppler-motor.test.js` — 10 new tests (5 integration, 5 arithmetic).

### #3 — Crash / impact sound effect
- **What:** A one-shot synthesized thud fires on every crash-landing event, velocity-scaled so light contacts are barely audible and hard hits punch through.
- **How:** New module `collision-audio.js`. On each crash, a 150 ms white-noise buffer is played through two parallel filter branches — a 300 Hz lowpass for thud body and a 2 kHz high-shelf for transient crunch — with exponential gain decay and square-law velocity scaling (0–20 m/s → 0–1 gain, clamped). Lazy `AudioContext` (single shared instance, guarded for Node/test environments). Hooks into the master-mute bus via `setCollisionMasterMuted` registered in `audio-master.js`.
- **Tests:** `collision-audio.test.js` — 15 new tests.

## Files changed
- `frontend/src/motor-audio.js` — dopplerFactor param on MotorVoice.update() + updateMotorAudio()
- `frontend/src/main.js` — pass getDopplerFactor to updateMotorAudio; call triggerImpact on crash
- `frontend/src/audio-master.js` — import + call setCollisionMasterMuted in apply()
- `frontend/src/collision-audio.js` — new module
- `frontend/src/doppler-motor.test.js` — new tests
- `frontend/src/collision-audio.test.js` — new tests
- `docs/sprint/audio-fx.md` — this file

## Commits
- `ba072ec` feat(audio): wire doppler factor into motor-audio pitch shift
- `091129a` feat(audio): crash impact sound via collision-audio.js
- `1cdcfc8` feat(audio): M is now master mute/unmute; persist every audio mute across reload (base, from dev)

## Test results
38 test files passed (38), 814 tests passed (814), 0 failures.  
Duration: ~480 ms.

## Flags / follow-ups
- **Doppler tuning:** The factor range [0.5, 2.0] from doppler.js is quite aggressive (an octave up/down). Needs a pilot's ear to decide whether to tighten the clamp or add a user-tunable mix knob. Currently applied 1:1 with no damping.
- **Crash sound character:** The two-branch filter (lowpass + high shelf) is a starting point. Real crash audio would benefit from a short reverb tail and a second "crunch" layer for prop strikes. Velocity scaling is linear-squared — may feel too subtle on medium-speed hits; tunable.
- **Collision-audio not wired to mixer UI:** The new engine has master-mute support but no fader in the mixer panel yet. Add a "SFX" channel to audio-mixer.js in a follow-up.
