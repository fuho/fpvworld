# Audio Reference Datasets

Vetted sources for tuning the procedural motor-audio synth against real
recordings (researched 2026-06-11). Use with the `/audiolab` reference
deck (`frontend/audiolab.html`): load a recording, A/B against the synth
([`frontend/src/motor-audio.js`](../../frontend/src/motor-audio.js)), match
the spectra.

**Licensing summary:** the three CC0 freesound items (677833, 524331,
383852/383904) are the only assets we could legally ship as samples;
everything YouTube is listening-reference only; DREGON is
personal/academic use; DroneAudioSet is MIT.

## Tier 1 — best references (get these first)

### 1. DREGON dataset (INRIA) — audio + per-rotor RPM ground truth — 5/5
- **URL:** https://dregon.inria.fr/datasets/dregon/ (paper: https://ieeexplore.ieee.org/document/8593581/)
- **Drone:** MikroKopter quadrotor (larger than a 5" freestyle quad, but physics scale)
- **Content:** 8-channel WAV @ 44.1 kHz recorded from an array mounted ON
  the UAV; in-flight noise-only recordings, clean static recordings, and
  **isolated per-motor noise samples**. Annotations include **motor speed
  logs (timestamps, measured + commanded rotor speeds for all 4 rotors)**,
  IMU data, audio sync to ±0.1 s.
- **Position:** Onboard (mic array on the airframe — the ego-noise perspective)
- **License:** Free for personal/educational/academic use; cite Strauss et al. IROS 2018.
- **Why #1:** Audio paired with RPM telemetry — harmonic stack amplitude
  vs. RPM can be fitted directly instead of guessed.

### 2. Freesound: "Tiny Hawk 2 short flight.wav" by Sadiquecat — 5/5 (whoop class)
- **URL:** https://freesound.org/people/Sadiquecat/sounds/677833/
- **Drone:** EMAX TinyHawk 2 (75 mm brushless 1S whoop)
- **Content:** 45.2 s indoor hover/flight in front of a Zoom H5 X/Y stereo
  mic at waist level. **96 kHz / 16-bit stereo WAV**, clean room, no music/talking.
- **Position:** Ground/bystander mic, close range
- **License:** **CC0**. 465 downloads.
- **Why:** Only high-sample-rate, CC0, true whoop-class flight recording
  found on freesound — ideal for the whoop's high blade-pass "angry bee" spread.

### 3. Mr Steele — "RAW Onboard Mr Steele Drone | GridLife Drift | FPV" — 4.5/5 (5-inch)
- **URL:** https://www.youtube.com/watch?v=GBUeaca2aiM
- Companion: "RAW CLIPS Drone/Drift & AUDIO (Road Atlanta) GRIDLIFE | FPV FREESTYLE" — https://www.youtube.com/watch?v=pd3AFxj3weA
- **Drone:** 5" Ethix freestyle quad, ~70+ mph proximity flying
- **Content:** Uncut runs with onboard GoPro audio — throttle modulation,
  punch-outs, dives, prop load changes. Some car noise underneath, but
  the quad dominates. No music on the RAW uploads.
- **Position:** Onboard (GoPro mic — the canonical "FPV video sound")
- **License:** Standard YouTube — reference/listening only, don't redistribute.

### 4. VIK FPV — "The UNCUT RAW Sound of Motors! | DRONE FREESTYLE" — 4/5
- **URL:** https://www.youtube.com/watch?v=T9LSYOJ5cOA
- **Drone:** 5" freestyle quad (2017-era)
- **Content:** Explicitly published as uncut runs with pure motor sound,
  no music. Flips, rolls, punch-outs, descents with prop wash.
- **Position:** Onboard HD cam mic
- **License:** Standard YouTube — reference only.

## Tier 2 — strong supporting references

### 5. Chris Rosser — "65mm TinyWhoop Prop Testing: Featuring the Wandering Whoop!" — 4/5
- **URL:** https://www.youtube.com/watch?v=gFKVN9CQPSM (channel: https://www.youtube.com/@ChrisRosser/videos)
- **Content:** Controlled prop comparisons by an aerothermal engineer —
  isolated prop/motor tone differences at known throttle points. His
  motor tests (e.g. EMAX RSIII https://www.youtube.com/watch?v=aVDaW10LYF8)
  are similarly useful for steady-state 5" tones. Prime data for the
  prop-geometry→param mapping layer.
- **Position:** Bench/ground, close mic
- **License:** Standard YouTube — reference only.

### 6. DroneAudioSet (NUS AHLab) — 4/5 (bulk annotated data)
- **URL:** https://huggingface.co/datasets/ahlab-drone-project/DroneAudioSet/
  (paper: https://arxiv.org/abs/2510.15383, code: https://github.com/augmented-human-lab/DroneAudioSet-code)
- **Content:** 23.5 h of WAV, **annotated by throttle level**, multiple
  mic configs, drone-only subset available. 42.6 GB.
- **License:** **MIT** — friendliest license of all the datasets.
- **Why:** Throttle-stratified steady recordings fit the throttle→spectrum
  curve, though not FPV-style flown maneuvers.

### 7. Freesound: "Quadcopter Flyby (Multiple)" by 5deMayo — 3.5/5 (5-inch flybys)
- **URL:** https://freesound.org/people/5deMayo/sounds/524331/
- **Content:** 22 s of multiple 5" flybys on a Tascam DR-40 — great
  Doppler/distance reference. MP3 128 kbps, weak above ~15 kHz.
- **License:** **CC0**.

### 8. Ethix / Mr Steele — "Why use Drone Audio? Prop Noise? huh?" — 3.5/5
- **URL:** https://www.youtube.com/watch?v=eXvkGcqgKLI
- **Content:** Discussion + demos of real onboard prop audio; explains
  which cues pilots listen for (prop wash, RPM pitch).

## Tier 3 — usable, with caveats

### 9. Freesound: "Mini Quadcopter Flying Loop" by simeonradivoev — 3/5
- **URL:** https://freesound.org/people/simeonradivoev/sounds/383852/
  (companion throttle ramps: https://freesound.org/people/simeonradivoev/sounds/383904/)
- **Content:** 3 s loopable toy-quad hover WAV; companion has raw
  spin-up/spin-down ramps. **CC0**.

### 10. Heart of America FPV — "800mw Tiny Whoop with Smart Audio!!!" — 3/5 (unvetted)
- **URL:** https://www.youtube.com/watch?v=voWyHNM7eSg
- **Content:** Whoop with onboard mic over analog VTX — rare onboard whoop
  perspective, expect VTX noise.

### 11. Zapsplat — "Micro drone, UAV, motor whir, movements 1" — 3/5
- **URL:** https://www.zapsplat.com/music/micro-drone-uav-motor-whir-movements-1/
  (category: https://www.zapsplat.com/sound-effect-category/drone/)
- **License:** Free with account, Zapsplat Standard License.

### 12. Sonniss — "PPSFX011: Quadcopter Drone CX10" + free GDC bundles — 3/5
- **URL:** https://sonniss.com/sound-effects/ppsfx011-quadcopter-drone-cx10/
  and free archive: https://sonniss.com/gameaudiogdc/ (royalty-free, commercial OK)
- **Drone:** Cheerson CX-10 nano (whoop-adjacent scale); maneuvers, steady
  loops, collisions, landings.

### 13. Pixabay sound effects — 2.5/5 (unvetted, easy licensing)
- **URLs:** https://pixabay.com/sound-effects/search/fpv%20drone/ ,
  https://pixabay.com/sound-effects/search/tiny-whoop/
- **License:** Pixabay Content License (free, commercial OK).
- **Caveat:** Many entries are cinematic whooshes, not real recordings — audition first.

### 14. Sara Al-Emadi DroneAudioDataset — 2/5
- **URL:** https://github.com/saraalemadi/DroneAudioDataset
- **Caveat:** ML-detection dataset, artificially noise-augmented — only the
  clean source clips are useful.

## Blackbox/audio tooling notes

- **bbl2wav** — https://github.com/vmzhivetyev/bbl2wav — renders Betaflight
  .bbl gyro traces as WAV (needs ≥2 kHz logging). Good sanity check: real
  blackbox spectra vs. our synth output.
- **IntoFPV thread (Cyberess, Jan 2025)** —
  https://intofpv.com/t-mobula8-fpv-footage-create-audio-from-blackbox-logs-bbl-files
  — Mobula8 blackbox-to-audio worked example; community contact point for
  paired .bbl + video samples.
- **FPVSound** — https://www.fpvsound.com/ — commercial flight-log→audio
  synth; their demos show what log-driven synthesis can achieve.
- **NordicFPVgeek** — https://www.youtube.com/watch?v=2Sc2XxqxKQk — another
  worked blackbox→sound example.

## Practical summary

- **RPM→spectrum mapping:** DREGON (measured rotor speeds + onboard audio),
  DroneAudioSet (throttle-stratified, MIT).
- **5-inch character (punch-outs, flips, prop wash):** Mr Steele RAW +
  VIK FPV; CC0 ground-perspective Doppler from freesound 524331.
- **Tiny-whoop character:** freesound 677833 (CC0, 96 kHz TinyHawk 2);
  Chris Rosser's 65 mm prop tests for controlled tone comparisons.

## Cross-links

- Audio lab UI: [`frontend/audiolab.html`](../../frontend/audiolab.html)
- Motor audio synth: [`frontend/src/motor-audio.js`](../../frontend/src/motor-audio.js)
