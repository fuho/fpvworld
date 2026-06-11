# FPV Drone Simulator

Browser-based FPV drone simulator with realistic physics, built with
Rust/WASM and Three.js.

## Features

- Betaflight-style flight controller at 1 kHz: BF rate curves (Actual +
  classic), rate PIDs in BF-configurator units, feed-forward, I-term
  relax, airmode, simulated gyro (noise/lag), RC link model with
  rc-smoothing
- Flight modes: Acro, Angle, Horizon (3-pos aux switch or keyboard)
- Blackbox recorder with Betaflight `.bbl` export — logs load in
  [Blackbox Explorer](https://blackbox.betaflight.com) (see BLACKBOX.md)
- Motor electrical model (back-EMF, winding resistance, rotor inertia)
  driven by a sagging LiPo pack; flight ends when the pack is empty
- Procedural motor audio synthesized from per-motor RPM and load
- Terrain with hills, slope-aware ground contact, crash detection, gates
- Three presets (65 mm whoop, 3.5" cinewhoop, 5" freestyle), all
  parameters live-editable (tuning panel + drone configurator)
- Gamepad support with per-axis mapping UI (tested with a Radiomaster
  Pocket over USB); keyboard fallback

## Controls

| Input | Action |
|---|---|
| Gamepad axes | Throttle / yaw / pitch / roll (map in the controller panel) |
| aux1 (3-pos) | Flight mode: low Angle, mid Horizon, high Acro |
| aux2 (toggle) | Air Mode on/off |
| WASD / QE | Pitch+roll / yaw (keyboard) |
| Shift / Ctrl | Throttle up / down (keyboard, sticky ramp) |
| Space | Arm / disarm |
| R | Reset drone |
| V | Camera (FPV / chase / global orbit) |
| 1–3 | Select drone |
| F / B | Cycle flight mode / toggle Air Mode (when aux unmapped) |
| T / C | FC tuning panel / drone configurator |
| M | Motor sound on/off |
| L | Download blackbox log (.bbl) |

## Documentation

- [ROADMAP.md](ROADMAP.md) — agreed sequencing, what's done and next
- [CHANGELOG.md](CHANGELOG.md) — per-release notes
- [BETAFLIGHT_ALIGNMENT.md](BETAFLIGHT_ALIGNMENT.md) — what matches real
  BF exactly (formulas, scales, conventions), what's simplified, what's
  planned
- [BLACKBOX.md](BLACKBOX.md) — log contents, .bbl format contract,
  viewer-compatibility findings
- [PHYSICS_IMPROVEMENTS.md](PHYSICS_IMPROVEMENTS.md) — FC-loop design
  notes and the original improvement plan
- [TESTING.md](TESTING.md) — test loop, Playwright verification recipes
  and gotchas

## Development

### Prerequisites

- Rust (with wasm-pack)
- Node.js (v18+)
- Modern web browser

### Setup

```bash
# Build WASM (output is checked in under rust/pkg)
cd rust
wasm-pack build --target web

# Install frontend dependencies and start the dev server (port 3000)
cd ../frontend
npm install
npm run dev
```

Run the physics test suite with `cargo test` in `rust/`.

### Project structure

- `rust/` — physics core (WASM)
  - `physics/realistic.rs` — the engine: FC loop, modes, forces, ground
  - `pid.rs`, `rates.rs`, `mixer.rs`, `imu.rs`, `filters.rs` — FC pieces
  - `motor.rs`, `battery.rs` — power train
  - `blackbox.rs` — recorder + .bbl encoder
  - `world.rs` — terrain, gates
  - `presets/` — the three drones
- `frontend/` — JS + Three.js
  - `main.js` — game loop (1 kHz accumulator), input push, UI orchestration
  - `input.js`, `controller-mapping.js` — keyboard/gamepad, mapping UI
  - `renderer.js`, `ui.js`, `telemetry-chart.js`, `motor-audio.js`
  - `tuning-panel.js`, `configurator-panel.js`

## License

MIT
