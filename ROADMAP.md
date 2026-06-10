# Roadmap

Agreed sequencing (2026-06-10). Each track ends in a flyable, committed state.

## Track 1 — Flight feel (done 2026-06-10)
- [x] Per-preset aerodynamic drag (A9): ½·ρ·Cd·A·v² from preset values; retire
      global `LINEAR_DRAG_COEFF`/`QUADRATIC_DRAG_COEFF` placeholders
- [x] Per-preset FC tunes: PID gains derived from each craft's torque/inertia
      ratio; per-preset rates (whoop nimble, cinewhoop smooth, 5" fast)
- [x] Reduce passive angular damping in the realistic engine (PID does the work)
- [x] Stick deadzone in controller mapping (B2)
- [x] Live tuning panel (T key): edit rates/PID of the active drone mid-flight

## Track 2 — World & crashes
- [ ] Ground friction + resting pose in physics, not just the renderer (A7)
- [ ] Crash detection on hard impacts (disarm + visual cue)
- [ ] Gate collision
- [ ] Orbitable/zoomable global camera

## Track 3 — Physics depth
- [x] Motor electrical model: back-EMF, winding resistance, rotor inertia
      (PHYSICS_IMPROVEMENTS.md phase 5) → honest current draw (2026-06-11)
- [x] Battery model (A6): voltage-vs-charge curve, sag under load, flight ends
      when empty; C-rating sets internal resistance (2026-06-11). Live V/I/P
      chart panel in the right-stack UI.
- [ ] Propwash / turbulence on descent into own wake
- [ ] Damped light, TPA, anti-gravity
- [ ] Ground effect (re-wire `GROUND_EFFECT_*` constants or delete them, C4)

## Cross-cutting / soon
- [x] Motor audio synthesized from per-motor RPM + load, adapted from
      `cowork/fpv_aeroacoustics_synth.html` (2026-06-11; M to toggle, auto-on
      at first arm; maxRPM = voltage×kv so sag drops pitch)
- [x] Perf readout: render FPS, sim steps/s, sim load % in the debug bar
      (2026-06-11; sim load ~0.1% at 1 kHz — plenty of headroom)
- [ ] Frontend bugs: camera-angle axis mapping end-to-end (B1), WASM init
      promise cache (B5), gamepad index tracking (B6), geometry disposal
- [ ] Housekeeping: Cargo.toml version sync (C1), CineLog35 mass/TWR numbers
      (C3), CHANGELOG updates
