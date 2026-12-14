# Road grading and motor sound

## Earthworks

The plan is routed on the original terrain. The road builder grades a copy of the heightfield before meshing. Profiles share junction elevations, favour existing settlement lots, respect deck levels and target a 16% maximum longitudinal slope. The last figure governs the profile, with local deviations possible after terrain sampling and constraints. The island also limits fill under the Island Ridge guide. Asphalt, markings and inner shoulders follow the same centre elevations with a 1.5% crown, flat at the deck. Outer shoulders meet the cut or fill.

Editor previews start from the original north-first sculpt. Test Fly and custom race use the same derived surface. The exporter marks graded worlds with `roadBed` so old course saves can be upgraded on load without repeated grading. Water cells are preserved. The simulator still uses its heightfield for ground contact and separate physical bridge colliders.

| Terrain under the final routes | Samples | Over 10% before → after | 95th percentile before → after |
|---|---:|---:|---:|
| Island through roads | 1,712 | 790 → 2 | 41.78% → 1.64% |
| Alder Valley roads and lanes | 565 | 102 → 0 | 35.26% → 0.53% |

Crossfall here is the absolute difference in ground elevation at the two pavement edges divided by width, sampled perpendicular to every dry-run point. These figures compare identical routes. The original island alignment had 866 of 1,752 samples over 10%. The northeast village moved off the high ridge, the southwest road follows the lower contour, the western lagoon village moved onto the adjacent shelf, and `selectVillageLane` rotates and sizes village lanes against terrain cut/fill, cross-slope and buildable house plots across all 16 inhabited villages.

Bench-priority junction blending levels intersecting pavement beds without outer cut/fill batters pulling adjacent decks out of level, and `splitRoadAtWater` steps bridge seats onto fully dry enclosing heightfield cells so all four island bridge deck seats stay within 0.093 m of sampled ground without altering water cells (down from 0.592 m at the western river crossing exit). Total island earthwork volume fell from 21,440 m³ to 14,431 m³ (−32.7%), with the maximum cut reduced from 10.30 m near (-194, 38) to 4.70 m and maximum fill from 4.45 m to 3.51 m. The two remaining island >10% crossfall samples sit beside a constrained T-junction and a preserved riverbank water cell. Inspect with `node tools/e2e/road-grades.mjs` and `node tools/e2e/land-use.mjs` after a frontend build.

## Motor & wind reference recordings

The app includes six-second mono excerpts from Freesound high-quality MP3 previews. Each is licensed [CC0](https://creativecommons.org/publicdomain/zero/1.0/). The files were trimmed around active signal, given short endpoint fades and encoded as 48 kHz, 192 kb/s MP3. They are used for A/B comparison in Audio Lab's WAM/VST-style plugin rack (`com.fpvsim.motor-synth` and `com.fpvsim.wind-synth`). The simulator synthesises all motor and wind audio procedurally in Web Audio.

| Source and file under frontend/public/audio | Kind | Synthetic comparison |
|---|---|---|
| [5deMayo, Quadcopter Flyby (Multiple)](https://freesound.org/people/5deMayo/sounds/524331/) · 524331.mp3 | Motor | Nazgul5 V3, 18,200 RPM |
| [Sadiquecat, Tiny Hawk 2 short flight](https://freesound.org/people/Sadiquecat/sounds/677833/) · 677833.mp3 | Motor | Micro Whoop, 21,800 RPM |
| [simeonradivoev, Mini Quadcopter Turning on/off](https://freesound.org/people/simeonradivoev/sounds/383904/) · 383904.mp3 | Motor | Nazgul5 V3, ±53% about 14,200 RPM |
| [qubodup, FPV Drone Flight 3](https://freesound.org/people/qubodup/sounds/854466/) · 854466.mp3 | Motor | Nazgul5 V3, 14,800 RPM |
| [felix.blume, Wind in dry grass (Arizona)](https://freesound.org/people/felix.blume/sounds/665641/) · 665641.mp3 | Wind | Wind Synth: 4 m/s airspeed, 7.5 m/s ambient |
| [T_Archer, Wind blowing / mic buffeting](https://freesound.org/people/T_Archer/sounds/653425/) · 653425.mp3 | Wind | Wind Synth: 12 m/s airspeed, 11 m/s ambient, 50% propwash |
| [FunWithSound, Wind 2 (airflow rush)](https://freesound.org/people/FunWithSound/sounds/390740/) · 390740.mp3 | Wind | Wind Synth: 22 m/s airspeed, 3 m/s ambient |

Audio Lab also decodes real Betaflight 4.x `.bfl`/`.bbl` binary blackbox logs (verified against UZH-RPG NeuroBEM Betaflight 4.2 `.BFL` logs) via the header-driven decoder in `rust/src/blackbox.rs`.

### Reproduce from the repository root

```sh
node tools/e2e/motor-render.mjs
python3 tools/e2e/motor-spectrum.py
node tools/e2e/wind-render.mjs
python3 tools/e2e/wind-spectrum.py
node tools/e2e/audio-lab.mjs
```

The Python analysis requires NumPy and FFmpeg. Both renderers use an isolated offline Chromium audio context with fixed noise seeds and 50 Hz telemetry. Analysis uses 4,096-sample Hann windows at 48 kHz, a 1,024-sample hop and an active threshold of 15 dB below the loudest frame RMS.

| Motor synth (80–500 / 500–2k / 2–6k / 6–14k / tone %) | Synth v2 | Recording |
|---|---|---|
| Five-inch (`five.f32` vs `524331.mp3`) | 12.8 / 26.8 / 26.2 / 32.3 / 18.2% | 3.1 / 24.9 / 29.1 / 35.0 / 14.1% |
| Micro (`micro.f32` vs `677833.mp3`) | 0.9 / 52.3 / 26.0 / 20.8 / 47.5% | 1.1 / 58.5 / 23.6 / 16.8 / 45.2% |
| Ramp (`ramp.f32` vs `383904.mp3`) | 17.2 / 28.4 / 20.8 / 22.3 / 27.8% | 22.9 / 33.1 / 12.7 / 29.8 / 25.9% |

Adding the low-mid propwash/air-displacement voice (`85–460 Hz`), size-scaled tip-vortex air shelf and 3.2 kHz harshness scoop reduced ramp 2–6 kHz energy from 35.2% to 20.8% and raised 80–500 Hz body from 10.0% to 17.2%.

| Wind synth (20–80 / 80–500 / 500–2k / slope / dyn) | Synth v2 | Recording |
|---|---|---|
| Desert gust (`wind_gust.f32` vs `665641.mp3`) | 16.6% / 78.7 / 21.2 / −11.6 dB/o / 11.5 dB | 6.9% / 88.9 / 7.0 / −5.9 dB/o / 14.3 dB |
| Mic buffeting (`wind_buffet.f32` vs `653425.mp3`) | 17.2% / 74.5 / 25.1 / −10.6 dB/o / 7.7 dB | 34.5% / 99.6 / 0.4 / −11.4 dB/o / 6.2 dB |
| Fast rush (`wind_rush.f32` vs `390740.mp3`) | 2.5% / 16.1 / 72.5 / −5.1 dB/o / 5.2 dB | 1.8% / 22.2 / 76.1 / −7.5 dB/o / 6.4 dB |

### Auditioning

Open Audio Mixer → Tune motors in Audio Lab (`/audiolab`). Switch between **Motor Synth** (Banks A/B) and **Wind Synth** (Bank C) in the top WAM/VST plugin rack bar. Both engines support rotary knob controls with formatted physical units, double-click reset, live output VU metering, CC0 recording A/B with RMS matching, draft/apply/undo across tabs, MIDI learn, versioned VST patch JSON import/export (`fpvsim.vst-patch.v1`), and drag-and-drop of real Betaflight `.bfl`/`.bbl` flight logs.
