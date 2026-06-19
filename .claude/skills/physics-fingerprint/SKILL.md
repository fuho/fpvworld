---
name: physics-fingerprint
description: Check that a Rust physics or tuning change didn't unintentionally alter flight behavior across the drone fleet, using the vibe_trace diagnostic and the validation_fingerprint golden tests. Use after any change to rust/src physics, motor/ESC model, filters, or PID/tuning — especially "feel" changes, which are global and easy to regress silently. Explains how to re-pin goldens when a change is intentional.
---

# Physics fingerprint / vibe-trace regression check

All commands run from `<repo>/rust`. A physics change is a **global feel change** — verify the
whole fleet, not just the drone you targeted.

## 1. Fingerprint goldens (fleet regression gate)
```bash
cd <repo>/rust
cargo test --test validation_fingerprint -- --nocapture
```
For each of the 11 drones it runs a 1 s full-throttle burst from z=50 m and asserts mean RPM,
battery current (A), and vertical velocity (m/s) over the last 0.5 s are within ±5% of golden
values. A diff here = the change moved flight behavior. If that was **intentional**, re-pin:
the `--nocapture` output prints the actual values per drone; copy them into the golden literals
in `tests/validation_fingerprint.rs`, and note in your commit message why the baseline moved.

## 2. vibe_trace (limit-cycle / vibration diagnostic)
```bash
cargo run --example vibe_trace -- ../frontend/drones/cinelog35_v2.json
```
Spawns the drone in god-mode and runs a deterministic program (hover → throttle steps → roll
step) at 1 kHz, dumping gyro RMS, dominant frequency, D-term magnitude, motor saturation %,
mean current, and roll-step rise/overshoot. This is the harness that root-caused the cinewhoop
vibration (gyro transport delay → limit cycle); use it to confirm small ducted drones aren't
buzzing (cinelog35_v2 should be ~4 A / 0% saturation / clean, not 75 A / 31%).

## 3. Don't forget the WASM rebuild
Physics lives in Rust; the frontend only sees it through `rust/pkg`. After the change passes:
```bash
wasm-pack build --target web    # then commit rust/pkg/*
```
and re-run the frontend gate (`gate-check` skill). See also memory [[cinewhoop-vibration-fix]]
and [[tuning-analysis-doc]] for the standing tuning context.
