# Audio Engines: Motor Synth, Wind, Doppler, and the Master Gate

Procedural audio for the FPV sim is split across five independent source modules.
Four own a persistent AudioContext, gain graph, and `localStorage` persistence.
`battery-callout.js` is the fifth module — it creates ephemeral short-lived contexts
per beep rather than a persistent one.
No audio graph is shared between engines.

---

## Engine architecture

### Four AudioContexts

| Engine | File | Context purpose |
|---|---|---|
| Motor | `motor-audio.js` | Per-motor harmonic synth for the active drone |
| Wind / environment | `wind-audio.js` | Airflow rush + weather howl |
| Ambient | `ambient-audio.js` | Island soundscape: breeze, surf, birds |
| Collision | `collision-audio.js` | One-shot impact bursts (fourth context, built lazily) |

`audio-mixer.js` is a pure control surface — it reads and writes the existing knobs on each engine but creates no audio nodes of its own.

### Master mute gate (`audio-master.js`)

`audio-master.js` is the overlay kill switch, bound to the M key.
It calls `setXMasterMuted(true/false)` on every engine simultaneously.
Each engine stores the flag in its own `masterMuted` local and funnels it through
`applyContextState()`, which gates the `AudioContext.suspend()/resume()` decision.

The master gate does **not** touch each engine's `enabled` or `userMuted` flags.
Unmuting restores each bus to exactly the state it had before.
State persists to `localStorage` under `fpvsim.audioMuted` so the sim boots muted
if that was the last saved state.

The five consumers that `audio-master.js` drives:
- `setMotorMasterMuted` (motor-audio)
- `setAmbientMasterMuted` (ambient-audio)
- `setWindMasterMuted` (wind-audio)
- `setCollisionMasterMuted` (collision-audio)
- `setBatteryCalloutMasterMuted` (battery-callout)

### Per-engine suspend conditions

Every continuous engine (motor, wind, ambient) uses the same pattern:

```
shouldRun = enabled && !paused && !masterMuted && !document.hidden
```

Ambient omits the `paused` term — the island soundscape deliberately continues
while the sim is paused.
`applyContextState()` in each module is the single place that calls
`ctx.suspend()` / `ctx.resume()`, so the flags can never drift apart.

### Per-bus mute intent (`userMuted`)

Each engine has a `userMuted` boolean that records the pilot's deliberate choice
to silence a bus.  `enableXAudio()` — called on every arm keypress — checks
`userMuted` and no-ops if it is set, so arming does not undo an explicit mute.
The mute state persists across reloads:

| Engine | storage key |
|---|---|
| Motor | `fpvsim.motorMuted` |
| Wind | `fpvsim.windMuted` |
| Ambient | `fpvsim.ambientMuted` |

### Mixer fader taper (`audio-mixer.js`)

The mixer panel applies a power-law taper when converting fader position (0–1) to
amplitude gain:

```
gain = pos ^ 2.5   (FADER_TAPER_EXP = 2.5)
pos  = gain ^ (1/2.5)   (inverse, used for display)
```

`EXP = 1` is linear; `EXP = 2.5` is a middle ground between linear (dead top)
and a full 60 dB log taper (hypersensitive bottom).  Position 1 → unity gain,
position 0 → silence.  The mixer reads and writes the master volume on each engine
directly; it does not insert a gain node of its own.

---

## Motor synth (`motor-audio.js`)

### Context and graph

Built lazily on the first `enableMotorAudio()` call (which requires a prior user
gesture).  The graph:

```
voices[0..3] ─┐
voices[...]  ─┤
voices[...]  ─┤→ masterGain → waveShaper ─┬→ dryGain ──────┐
voices[3]    ─┘                            └→ delayNode      ├→ limiter → monitorGain → destination
                                               → delayMixGain ─┘
```

- **masterGain**: overall level; `P.volume` param.
- **waveShaper**: soft overdrive via a Chebyshev-like distortion curve; `P.drive`
  controls amount (`drive=0` bypasses: `makeDistortionCurve` returns `null`, not a
  silence curve — line 92–98). Oversample: `4x`.
- **delayNode + delayMixGain / dryGain**: comb filter simulating frame and ground
  reflections.  Delay time = `P.combMs / 1000` s; mix = `P.comb * 0.8`; dry = `1 - P.comb * 0.5`.
- **limiter**: `DynamicsCompressor` at −3 dB threshold, 12:1 ratio, 3 ms attack, 120 ms release.
- **monitorGain**: sits between limiter and destination; `setSynthMonitorGain(g)` can
  set it to 0 for the audiolab A/B switch without affecting the analyser tap (which
  connects before monitorGain).

### Per-motor voices

Four `MotorVoice` instances, one per physical motor.  Per-motor frequency offsets:
`[1.0, 0.985, 1.012, 0.997]` (line 56) create a slight beat between the voices.

Each voice has three parallel signal paths all summing into `voiceGain`:

**1. Tonal harmonic stack**

Five oscillators at harmonics 1–5 of the blade-passing frequency.
Harmonic `i` gets gain `1 / i^P.rolloff`.
All five sum into `tonalGain` (level = `P.tonal`).

**2. Broadband turbulence with blade-chop AM**

Two-second looped white noise buffer → bandpass filter (centre =
`max(P.noiseLo, bpf * P.bpRatio)` Hz, Q = `(0.5 + norm) * P.reso`) →
`amGain` → `noiseLevel` (level = `P.noise`).

The chop modulator: `amOsc` at the blade-passing frequency drives `amDepth`
(gain = `P.chop`) which sums into `amGain.gain`.  `amGain.gain` intrinsic value
(the floor) = `max(1 - P.chop, P.amFloor)`.  This avoids the previous bug where
the floor was stuck at 1.0 because `amBase` injected no signal (line 147–148).

**3. ESC / motor electrical whine**

Sawtooth oscillator at eRPM → highpass at `P.whineHz` Hz → `whineGain`.

Whine gain formula (line 210):
```
effort = clamp((reqRpm - rpm) / (0.125 * maxRpm), 0, 1)
whineLevel = P.whine * (0.05 + 0.12 * norm + 0.18 * effort)
```

`effort` is how hard the ESC pushes beyond actual RPM; 12.5% of `maxRpm` = full effort.
The whine swells audibly when the ESC is working hard (aggressive throttle punch,
rapid direction change).

### RPM → audio mapping

Called from `updateMotorAudio(state, config, dopplerFactor)` each frame:

```
maxRpm = state.battery_voltage * config.motors[0].kv   // terminal voltage * kv
```

Battery sag lowers `maxRpm`, which narrows the `norm` ratio and drops the whine
effort ceiling — sag audibly drops perceived pitch ceiling.

- `rpm < 200`: voice faded to 0 (motor effectively stopped).
- `rotHz = effRpm / 60`; `effRpm` includes per-motor jitter (±`P.jitter * 1.5%`)
  and a static detune offset (`(offset - 1) * P.detune / 0.015`).
- `bpf = rotHz * blades * dopplerFactor`  — blade-passing frequency, Doppler-shifted.
- All derived frequencies (harmonics, noise BP, AM chop, whine) are computed from
  `bpf`, so the Doppler shift is coherent across the whole voice.
- Pole pairs: `< 0.06 m` prop diameter → 6 pairs (9N12P whoop); otherwise 7 pairs
  (12N14P). `eHz = rotHz * polePairs * dopplerFactor`.

### AUDIO_PARAMS registry

All 16 tunables live in `AUDIO_PARAMS` (lines 18–37), split into two banks of 8
to match an MPK Mini knob layout.  Bank 0 (A): volume, jitter, chop, whine, drive,
comb, tonal, noise.  Bank 1 (B): rolloff, reso, whineHz, detune, combMs, noiseLo,
bpRatio, amFloor.

Values persist to `localStorage` under `fpvsim.audioParams`.  A 300 ms debounced
write fires after any `setAudioParam()` call.  Only four params require immediate
graph-node pokes (`applyGraphParam`): `volume`, `drive`, `comb`, `combMs`.
All per-frame params (jitter, rolloff, whine, etc.) are read directly from `P`
inside `MotorVoice.update()`.

`setAudioParams(values)` bulk-sets from a snapshot (used by preset recall).
`getAudioParamValues()` returns a shallow copy of `P`.

### Debug console handle

`window.fpvMotorAudio` exposes: `getState`, `toggle`, `setParam`, `getParams`, `reset`.
`getMotorAudioState()` returns enabled flag, context state, all param values, each
voice's fundamental Hz, and each voice's current gain.

---

## Wind layers (`wind-audio.js`)

Separate `AudioContext`: `masterGain → destination`.
Two voices sharing one 2-second looped noise buffer:

### RUSH — airflow

Noise → bandpass → `rushLevelGain` → masterGain.

Level mapping (exported for vitest, line 47–52):
```
t = clamp(airspeedMs / rushSpeed, 0, 1)
rushGain = t³    // cubic ease-in
```
Sub-10 m/s flight is nearly silent; rush becomes prominent near `rushSpeed` (default
22 m/s).

Bandpass centre (line 56–59):
```
rushFilterHz = rushLo + (rushHi - rushLo) * t
```
Faster air → higher-pitched hiss; interpolates from 900 Hz to 3400 Hz (defaults).

Per-frame update uses `setTargetAtTime` with τ = 0.08 s for level, 0.1 s for filter,
0.05 s for Q.

### HOWL — weather wind

Noise → lowpass 300 Hz, Q 0.5 → `howlLevelGain` → masterGain.

Level mapping (line 63–67):
```
howlGain = clamp(weatherWindMs / howlRef, 0, 1)   // linear ramp
```
Driven by the weather panel's **steady wind speed** (not airspeed).
A 0.07 Hz gust LFO (`gustDepth.gain = 0.2`) breathes ±20% around the set level
(line 133–137).

Level update τ = 0.3 s (slower than rush — weather doesn't gust that fast).

### WIND_PARAMS registry

8 params in bank 2: wVolume, rushLevel, rushLo, rushHi, rushQ, rushSpeed, howlLevel, howlRef.
Persist to `fpvsim.windParams`.  Only `wVolume` has a graph-node poke; all others
are read inside `updateWindAudio`.

### Sim-pause handling

`setWindAudioPaused(true)` suspends the context so frozen-frame airspeed does not
hold the last-frame rush tone.  Idempotent — safe to call each frame.

---

## Doppler (`doppler.js`)

Pure math module — no `AudioContext` created here, no browser dependency.
All functions are importable in vitest.

### `dopplerFactor(listenerPos, sourcePos, sourceVel, listenerVel?, exaggeration?)`

Computes the pitch ratio using the classic formula:
```
f' / f = c / (c + vr)      c = 343 m/s
```
`vr` is the radial component of `(sourceVel − listenerVel)` along the
listener→source unit vector (positive = gap opening = receding = pitch down).

Both listener and source velocities are fed in so a chase at matched speed produces
~no shift.  Clamped to `[0.5, 2.0]` to prevent audio distortion at extreme closing
speeds.

Optional `exaggeration` (default 1, physically exact) scales `vr` to make flybys
read more dramatically; at realistic FPV speeds the true shift is only ~4–5%.

### `computeDopplerFactors(activeDroneState, otherDroneStates)`

Convenience wrapper for main.js: takes the active-drone state as listener and an
array of `{id, state}` for other drones; returns `Map<id, factor>`.

### Voice registry

`dopplerRegistry: Map<droneId, factor>` stores the last computed factor per drone.
`setDopplerFactor(droneId, factor)` clamps to `[0.5, 2.0]` and stores.
`getDopplerFactor(droneId)` returns the stored value, defaulting to 1 if absent.

The factor is passed to `updateMotorAudio(state, config, dopplerFactor)` which
multiplies it into `bpf` before computing all voice frequencies, applying the shift
coherently across harmonics, noise BP, AM chop, and ESC whine.

`window.fpvDoppler` exposes all five functions for console debugging.

---

## One-shot SFX

### Collision impact synth (`collision-audio.js`)

Own `AudioContext`, built lazily on the first `triggerImpact()` call.
Each impact creates fresh `BufferSourceNode` / `OscillatorNode` instances that
self-destruct after 0.38 s — the correct Web Audio pattern for one-shots.

Signal chain per impact:
```
sineBody (150→55 Hz sweep)  → bodyGain (0.9)  ─┐
                                                 ├→ envGain → ctx.destination
noiseTransient → lowpass 220 Hz → transGain (0.5) ─┘
```

**Velocity → gain** (exported for unit tests):
```
t = clamp(velocityMagnitude / 20, 0, 1)
impactGain = t²    // square for perceptual scaling; 20 m/s = full gain
```

**Body oscillator**: sine, starts at `150 + 40 * gain` Hz (harder hit = higher
start), exponential ramp to 55 Hz over 0.18 s.  This low downward sweep is what
makes the sound read as a falling drone mass rather than a hi-hat.

**Noise transient**: 60 ms white noise burst through lowpass at 220 Hz, Q 0.7.
Kept in the body frequency region deliberately — an earlier version added a +12 dB
shelf at 2 kHz which sounded like a hi-hat; that is gone (line 118).

**Envelope**: exponential decay from peak to `max(peak * 0.001, 0.0001)` over 0.38 s.
Peak = 0 when master-muted (checked at trigger time, not graph-node, because the
context may have been resumed mid-burst to play the sound at all — line 92–93).

`triggerImpact()` resumes a suspended context before scheduling nodes so a
master-mute cycle followed by an impact still fires.

### Ambient island soundscape (`ambient-audio.js`)

Three always-on voices, no asset files:

**WIND voice**: broadband noise → bandpass (centre 380–680 Hz, Q 0.6) → `windLevelGain` → masterGain.
- A 0.13 Hz gust LFO wobbles the cutoff ±220 Hz around whatever the frame sets.
- Level = `windLevel(altitudeM)` = `clamp(0.12 + altitudeGain * 0.5, 0.12, 1)`.
  Airspeed-**independent** by design — the rush is wind-audio's job; doubling it
  here would make fast flight too loud.
- Filter centre rises linearly from 380 Hz to 680 Hz as altitude reaches 60 m.

**SEA / SURF voice**: same noise buffer → lowpass 420 Hz, Q 0.4 → `seaLevelGain` → masterGain.
- Level = `seaLevel(airspeedMs)` = `clamp(0.5 + clamp(speed/22, 0, 1) * 0.2, 0, 0.8)`.
  Steady base of 0.5; small airspeed bonus (max +0.2) so a fast water pass feels
  alive; capped at 0.8 so wind dominates in flight.
- A 0.09 Hz surf swell LFO (depth 0.25) modulates `seaLevelGain.gain` on top of
  the frame-set value — breakers come and go without ever fully muting.

**BIRDS voice**: `birdsBus` gain node (0.18) → masterGain.
Each chirp is a 1–3 call sequence of sine oscillators with a rise-fall frequency
sweep (`base → base*1.5 → base*0.85` over 0.1 s) and a snappy linear-in /
exponential-out amplitude envelope (peak at 15 ms, tail to 0.001 at 120 ms).
Base frequency is random in 2200–3800 Hz (songbird register).
Each call chain self-reschedules with a 6–16 s random gap (`scheduleNextBird`).

**Bird scheduling invariant**: if the context is suspended when a bird fires,
`playBird()` re-arms the timer but plays nothing.  This keeps the schedule alive
across tab-hide cycles — the loop never dies permanently (line 214–218).

**No sim-pause gate**: ambient deliberately continues while the sim is paused.
`applyContextState` checks only `enabled`, `masterMuted`, and `document.hidden`.

`window.fpvAmbientAudio` exposes: `getState`, `toggle`, `setVolume`, `getVolume`.

---

## Storage keys summary

| Key | Owner | Contents |
|---|---|---|
| `fpvsim.audioMuted` | audio-master | master mute bool |
| `fpvsim.audioParams` | motor-audio | all 16 AUDIO_PARAMS values |
| `fpvsim.motorMuted` | motor-audio | per-bus userMuted bool |
| `fpvsim.windParams` | wind-audio | all 8 WIND_PARAMS values |
| `fpvsim.windMuted` | wind-audio | per-bus userMuted bool |
| `fpvsim.ambientVolume` | ambient-audio | master volume float |
| `fpvsim.ambientMuted` | ambient-audio | per-bus userMuted bool |
