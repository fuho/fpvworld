# Control-loop & mAh/battery correctness audit — 2026-06-17

**Scope:** physical *correctness* of the control loop and battery model — NOT flight feel.
The pilot tunes feel himself; this audit only asks "is the math right?" and cross-checks
every stage against Betaflight source and the in-repo real datasets (UIUC propeller DB,
MiniQuadTestBench motor pages).

## Bottom line

**Clean. Zero unit errors, zero sign errors, zero constants wrong enough to be a bug.**
No code was changed as a result of this audit. Every stage of the loop is confirmed
correct. Four constants are *calibration* values that change feel — they are listed below
for your judgement and were deliberately left untouched (they need a real flight-log / MQTB
fit, not an agent's guess).

## Confirmed correct (checked against a reference)

| Stage | Location | Finding | Checked against |
|---|---|---|---|
| RC → rates | `rust/src/rates.rs:113-173` | 5 Betaflight curves map stick→deg/s; sign map correct | verbatim BF `rc.c`; unit test Actual670 == BF 666.67 |
| PID | `rust/src/pid.rs:32-194` | P/I/D/FF scales, D-on-gyro, I-relax (15 Hz / 40 dps), FF on raw stick | matches BF `pid.c` |
| Mixer + airmode | `rust/src/mixer.rs:8-46` | geometry mix + shift/clamp saturation | == BF `applyMixerAdjustment` |
| Motor / ESC | `rust/src/motor.rs:110-143` | `I=(duty·V − ω/kv)/R`, `T∝ω²`, `I_batt=duty·I`, `ω≤kv_rad·V` | `kt=1/kv_rad` SI identity; buck power balance; UIUC DB; MQTB |
| Coulomb counting | `rust/src/physics/realistic.rs:945-947` | `drained_mah = I·dt·1000/3600` | exact mAh; sanity: 50 A → 1300 mAh in 93.6 s |
| Sag / OCV / refill | `rust/src/battery.rs` + `realistic.rs` | closed-form `V = OCV − IR·I`; LiPo OCV curve; arm-refill freeze keeps sag model intact | 0.9 V/cell at rated C by construction |

## Pilot-review only — calibration constants that change *feel* (left untouched)

These are not bugs. They are tunable values where "correct" depends on a real reference we
don't have a fitted dataset for yet. Changing any of them shifts how the craft *feels*, so
they are yours to decide — ideally against a blackbox log or an MQTB fit, not by eye.

1. **I-term clamp ±0.3 mixer units** — `rust/src/pid.rs:93`. Betaflight's `itermLimit` is
   ~0.40 (looser). Tightening/loosening changes how hard acro holds under sustained demand.
2. **`LOADED_SPEED_FRACTION = 0.85`** (RPM at WOT under load) — `rust/src/motor.rs:7`. Real
   props sit ~0.80–0.88; best resolved by fitting the MQTB thrust/RPM curves. Shifts punch.
3. **`SAG_VOLTS_AT_MAX_C = 0.9 V/cell`** — `rust/src/battery.rs:5`. Implies ~6.9 mΩ/cell at a
   heavy 130 A draw. Plausible but no vendor dataset yet; affects sag feel under load.
4. **OCV 1%→0% cutoff cliff** — `rust/src/battery.rs:10-24`. The discharge curve drops
   sharply at the very bottom; confirm that matches the cutout behavior you want.

Plus one that genuinely **cannot be verified without a real flight log**:

- **RC-smoothing PT1 cutoff** — `rust/src/physics/realistic.rs:700-703`. Structurally matches
  Betaflight; the exact cutoff frequency needs a blackbox capture to validate.

## Method note

Audit leveraged the existing physics/validation docs (`BETAFLIGHT_ALIGNMENT.md`,
`docs/research/velocidrone-physics/`, `docs/research/realism-gap/`) and the vendored real
datasets rather than re-deriving solved work. Coefficient calibration against a real
flight-log corpus remains the standing blocker for the four items above — consistent with
the realism-gap roadmap.
