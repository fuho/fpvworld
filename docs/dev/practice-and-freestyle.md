# Practice and freestyle playtest

Use a fresh browser profile for these checks. All scores, quads and practice data stay local.
The simulator uses stepped physics time, so pausing or reading a dialog should never cost
a pilot a split, a battery pack or a combo.

## Choosing a course

- From Fly, select a quad outside the default three, such as the Nazgul. From Race, open the
  picker, switch to Canyon, inspect Rim Dive in plan and height views, and start. The
  selected quad and the rest of the roster should arrive together. Repeat via World.
- Compare 320 × 550, 390 × 844, 844 × 390 and desktop sizes while the picker is open.
  Course selection, gate rules, standings and launch should remain accessible.
- A class filter chooses which standings and ghosts to view. Fly a different class and
  check that its leaderboard entry records the quad actually flown.

## Turning a lap into practice

The [GetFPV racing practice guide](https://www.getfpv.com/learn/fpv-essentials/drone-racing-practice-guide/)
and [session review guide](https://www.getfpv.com/learn/fpv-essentials/fpv-practice-session/)
informed the focus on one difficult interval before another full lap.

1. Complete Shoreline Sprint without penalties. Choose a pair of gates in the results.
   The first clean run suggests the longest sector. A later run highlights the biggest
   positive difference from the previous best clean lap, measured gate to gate.
2. Arm at idle. Mid-air starts hold the quad in place until the indicated throttle.
   A separate simulation estimates launch power from the current tune. The first
   keyboard W press stops at that setting. Radio input remains direct.
3. Cross the first gate to start the clock and ghost. Cross the second for the result.
   A faster clean attempt supplies the next local ghost. Try Retry, Next sector and
   Restart full race. The default R retries the pair and Backspace restarts the race.
4. Confirm no change to medal, campaign, lap PB or leaderboard from these attempts.
   A cut lap, a multi-lap heat and an assisted lap do not supply a practice plan.

## Timing regressions

| Check | Before | Verified behavior |
| --- | --- | --- |
| 11 m at 23 m/s, sampled at 20–144 Hz | 478–500 ms | 479 ms at each rate, with absolute crossings rounded to the physics millisecond |
| One frame crosses two gates in reverse order | Both credited | Only the forward sequence counts |
| Same stick tape at multiple display rates | Allowed a 60 ms difference | Slow and fast Shoreline runs agree within 1 ms |
| Two 500 ms laps with a 4.4 s return to start | Ghost lasted 5.4 s | 1 s recording with an instantaneous return |
| First second of an air start at 30% throttle | CineLog35 V2 fell 3.33 m and Nazgul rose 1.00 m | All 11 stock tunes stay within 35 cm in still air using the estimated launch setting |

## Reproducing the checks

From the repository root, build the frontend and run the matching pilot groups.

```sh
cd frontend
npm run build
npm test -- race-trace race-results sector-practice air-start venue.test flight-replay freestyle-lines flight-handling
cd ..
node tools/e2e/pilot.mjs fleet courses timing scoring ghosts sectors heats campaign lines
```

## Freestyle venue lines & visual cues

Each flying site now includes a signature freestyle line accessible from the Flight Menu (`Venue line`) and the `Race` menu bar:

- **Bando — Roof Gap to Power Loop**: drop through the marked 8 × 8 m roof opening and pull a clean Power Loop inside the warehouse hall.
- **Canyon — Bridge Dive to Low Pass**: plunge past the overpass bridge (`Dive Drop`) framed by new stepped sandstone strata formations into a low-altitude `Proximity Skim`.
- **Island — Cove Pier Power Loop**: sweep over the boathouse and fishing pier along the new channel-buoy line toward the lighthouse headland and pull a clean Power Loop.
- **Alder Valley — River Crossing Dive & Skim**: dive over the river bridge flanked by whitewashed approach posts into a low riverbank skim past the marked farm fields.

Each line opens with a short demonstration (switchable between Chase and FPV views), stages a tuned air-start (`R` retries immediately), evaluates tricks through the shared seven-trick recognizer (`Tricks` panel), and saves your best clean unassisted line locally for replay.

Pilot runs use isolated Chromium profiles and save screenshots under
`tools/e2e/artifacts/pilot/`. The scoring checks control positions at gates to test
specific events with real game clocks and storage. The separate flight replay and
handling tests (`flight-replay.test.js`, `flight-handling.test.js`) drive the WASM
simulation with stick inputs against solid frames and venue colliders.
Neither substitutes for handling checks with a physical radio or onboard audio audition.
