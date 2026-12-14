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

## Motor reference recordings

The app includes six-second mono excerpts from the Freesound high-quality MP3 previews. Each is licensed [CC0](https://creativecommons.org/publicdomain/zero/1.0/). The files were trimmed, given short endpoint fades and encoded as 48 kHz, 192 kb/s MP3. They are used for comparison in Audio Lab. The simulator synthesises all motor audio in Web Audio.

| Source and file under frontend/public/audio | Start | Synthetic comparison |
|---|---:|---|
| [5deMayo, Quadcopter Flyby (Multiple)](https://freesound.org/people/5deMayo/sounds/524331/) · 524331.mp3 | 15.9 s | Nazgul5 V3, 18,200 RPM |
| [Sadiquecat, Tiny Hawk 2 short flight](https://freesound.org/people/Sadiquecat/sounds/677833/) · 677833.mp3 | 23 s | Micro Whoop, 21,800 RPM |
| [simeonradivoev, Mini Quadcopter Turning on/off](https://freesound.org/people/simeonradivoev/sounds/383904/) · 383904.mp3 | 19.5 s | Nazgul5 V3, ±53% about 14,200 RPM |

The RPMs are proxies. External microphones, different craft and flight paths, Doppler, the surrounding environment and compression all affect these recordings. The synthetic ramp is a stress test. No paired tachometer data is available.

### Reproduce from the repository root

```sh
node tools/e2e/motor-render.mjs
python3 tools/e2e/motor-spectrum.py
node tools/e2e/audio-lab.mjs
```

The Python analysis requires NumPy and FFmpeg. The renderer uses an isolated offline Chromium audio context with a fixed noise seed and 50 Hz telemetry. Analysis uses 4,096-sample Hann windows at 48 kHz, a 1,024-sample hop and an active threshold of 15 dB below the loudest frame RMS. For each frame, measure the largest sum over five adjacent FFT bins (about 59 Hz) divided by 80 Hz–14 kHz power. Take the median across active windows. This estimates tonal concentration. The studio's live bars show instantaneous smoothed band shares and use the browser analyser.

| Strongest band share | Original graph | Natural | Recording |
|---|---:|---:|---:|
| Five-inch | 57.7% | 14.4% | 14.1% |
| Micro | 56.3% | 47.9% | 45.2% |
| Ramp | 60.6% | 22.2% | 25.9% |

One metric cannot validate realism. The ramp still has excess 2–6 kHz energy (35.2% vs 12.7%) and less low-frequency energy (10% vs 22.9%). The next useful evidence would be matched Blackbox telemetry and onboard recordings. The studio's Previous tuning button recalls the earlier parameters on the current graph. The original baseline used the actual earlier engine.

### Auditioning

Open Audio Mixer → Tune motors in Audio Lab. Choose a clip, load it and use the synthetic RPM button to select the proxy craft and speed profile. Switch between the recording and synth with the monitor button. Match RMS adjusts the reference with a peak cap and a maximum gain of 2. Motor edits remain drafts until Apply to sim. Undo apply restores the last mix in that studio session. Wind settings save independently. The MIDI connection is optional.
