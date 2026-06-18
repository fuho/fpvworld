# Cinewhoop hover vibration — root cause and fix

**Status:** fixed on `feat/race-physics`.
**Symptom (owner #1 pain):** small ducted cinewhoops vibrate violently at stock
PIDs even at hover, draw absurd current, and barely respond to throttle. Worst
was `cinelog35_v2`; `cinelog35` and `toothpick_3in` also buzzed. Bigger craft
(`nazgul5_v3`) flew fine.

All numbers below come from the native harness
`rust/examples/vibe_trace.rs` (god-mode airborne hover → throttle steps → roll
step; reports per-axis gyro AC-RMS at hover, motor saturation %, mean current,
and roll-step rise/overshoot). Runs are deterministic.

## Root cause

It is **not** an axis bug, a mixer/inertia asymmetry, or the electrical model.
Inertia is symmetric (`Ixx==Iyy`), the mixer columns are equal magnitude, and at
true hover the velocity-dependent torques (hub-force pitch-back, propwash/VRS,
drag) are all zero. The motor model is physically sound; the 40–75 A "crazy
current" was a *symptom* — motors railing 0↔1 in the limit cycle, not an
electrical-model fault.

The real cause is a **phase-margin** problem in the gyro→PID loop:

1. **Primary — gyro transport delay too long.** The simulated IMU applied a
   **2-sample (2 ms) transport delay** before the rate PIDs. At the 30–100 Hz
   where small, low-inertia, high-authority cinewhoops close their rate loop,
   that extra millisecond is ~25–40° of phase lag — enough to push the loop past
   its stability margin into a sustained limit cycle that rails the motors.
   Larger, slower-plant craft (`nazgul5_v3`) have margin to spare and were
   unaffected. A real 8 kHz-gyro / 1–2 kHz-PID FC has ~0.5–1 ms of
   sample→filter→actuation latency, so **1 sample (1 ms) is also the more
   realistic value.** Cutting the delay 2→1 fixes the hover limit cycle on every
   affected craft and leaves the well-behaved ones unchanged.

2. **Secondary — `cinelog35_v2` had an asymmetric pitch tune.** Commit `6073493`
   ("revert PIDs to stock") left `cinelog35_v2` with `pitch` gains ~1.5× the
   `roll` gains (`pitch P59 I160 D46` vs `roll P38 I102 D29`) on a geometrically
   symmetric airframe — an incomplete revert. With the long delay this hot pitch
   axis was the first to tip into the limit cycle. Bringing `pitch := roll`
   removes the leftover asymmetry. A follow-up incremental commit symmetrised
   `pitch`'s P/I/FF and bumped `roll` D 29→38 but **left `pitch` D at 29**; this
   change finishes that by setting `pitch` D = 38 so both axes are identical.

### Which axis cycled was a red herring

Under the long delay the craft is *marginally* stable; the coupled roll/pitch
mode settles onto whichever axis is hotter, and swapping the per-axis gains moves
the blow-up with the gains. This is why "symmetrise pitch and it still blows up"
appeared true in some runs — at delay=2 a symmetric tune simply moved the limit
cycle to roll. The fix had to address the loop margin (the delay), not the axis.

### Why the rejected fixes failed

- A **global BF-style ~100 Hz gyro PT1** *adds* lag — the opposite of what the
  margin-starved loop needs — so it made `cinelog35_v2` worse. Do not re-add it.
- **Raising D too far** (`D≥44`) re-introduces a high-frequency limit cycle: D
  differentiates the gyro noise floor. There is a stable D window (~29–40).

## Evidence (hover, `vibe_trace`)

Baseline = committed delay-2 build, stock configs.
After = delay-1 + `cinelog35_v2` pitch/roll fully symmetric (38/102/38/101).

| drone         | gyro RMS R/P/Y (deg/s) before | motorSat / current before | gyro RMS R/P/Y after | sat / current after |
|---------------|-------------------------------|---------------------------|----------------------|---------------------|
| cinelog35_v2  | 0.61 / **120.4** / 0.48       | 31 % / **75 A**           | 0.65 / 0.99 / 0.48   | 0 % / 4.0 A         |
| cinelog35     | 6.31 / 4.19 / **135.7**       | 11 % / 39 A               | 0.36 / 0.41 / 0.49   | 0 % / 3.9 A         |
| toothpick_3in | 0.52 / 0.59 / **142.3**       | 29 % / 28 A               | 0.36 / 0.40 / 0.39   | 0 % / 2.1 A         |
| air65         | 0.76 / 0.91 / 0.59 (clean)    | 0 % / 4.2 A               | 0.62 / 0.83 / 0.68   | 0 % / 4.2 A         |
| nazgul5_v3    | 0.34 / 0.39 / 0.47 (clean)    | 0 % / 12.6 A              | 0.33 / 0.35 / 0.39   | 0 % / 12.6 A        |

Roll-step (crispness preserved):

| drone        | rise | overshoot |
|--------------|------|-----------|
| cinelog35_v2 | 10 ms | 23.4 % |
| nazgul5_v3   | 17 ms | 8.2 %  |

`nazgul5_v3` is essentially unchanged (hover and roll-step within noise). All
eight already-clean drones are unaffected by the delay change.

## Residual / known-remaining

- **`cinelog35_v2` throttle-transient buzz.** At a 0.45→0.75 throttle *step* a
  brief ~50–60 deg/s buzz remains on one axis (the marginal mode resurfaces at
  high RPM where authority rises). It is far milder than the baseline hover limit
  cycle, settles, and is gain-insensitive — a candidate for flight-test. This
  config also carries `total_mass_g: 512` for a craft whose real AUW is ~340 g;
  trimming mass toward reality would lower hover RPM and widen the margin.
- **`cinelog35` / `air65` roll-STEP overshoot** (~280 % / ~385 %) is a *separate*
  issue from the hover buzz: their stock tunes pair very high FF (247 / 214) with
  near-zero D (4 / 3), so a stick step feed-forwards hard with nothing to damp
  it. Hover is now clean on both. Fixing the step needs an FF-down / D-up retune
  and is left for owner flight-test, not bundled here.
- **`toothpick_3in` yaw** (142 deg/s baseline) is fully fixed by delay-1 alone
  (hover yaw 0.39, 2.1 A) — no config change needed.

## What the owner should flight-test

1. `cinelog35_v2`, `cinelog35`: confirm hover is now smooth and current sane
   (~4 A on the bench / sim).
2. `cinelog35_v2`: punch the throttle hard and watch for the residual
   transient buzz; report whether it's noticeable in the air.
3. The big-FF craft (`cinelog35`, `air65`): roll/pitch flicks may still feel
   overshooty — flag if so and we'll retune FF/D.

## Fix summary

- `rust/src/imu.rs`: gyro transport delay `delay_samples` 2 → 1 (committed
  `8c967ab`).
- `frontend/drones/cinelog35_v2.json`: `pitch` PID := `roll` (fully symmetric,
  `P38 I102 D38 FF101`).
- Harness: `rust/examples/vibe_trace.rs` (committed `3052747`).
