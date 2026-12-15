# Reference Docs Index

## Physics & Sensors (Rust)

| Doc | Subsystem |
|-----|-----------|
| [Flight-Controller Loop: PID → Mixer → ESC → Motor](fc-loop-mixer-esc.md) | Inner control/actuation chain |
| [Sensor & Filter Chain: IMU, Gyro Noise, LPFs, Attitude Estimator](imu-filter-noise-chain.md) | Sensor model + filter primitives |
| [Aerodynamics and Ground Contact Resolution](aerodynamics-and-contact.md) | Aero forces + collision impulse solver |

## WASM Bridge (Rust + Frontend)

| Doc | Subsystem |
|-----|-----------|
| [The WASM ↔ JS Boundary](wasm-js-bridge.md) | lib.rs API surface + JS bridge |

## Input & Rendering (Frontend)

| Doc | Subsystem |
|-----|-----------|
| [Input Pipeline: Gamepad/Keyboard, Role Mapping, and Actions](input-and-controller-mapping.md) | Input acquisition + action dispatch |
| [Renderer, Cameras, Shadows, and Post-FX](renderer-and-camera.md) | Three.js render pipeline |
| [FPV Video-Link Simulation: Signal, Filters, and Glitch VFX](fpv-video-link.md) | Video-link realism |

## Race & World (Frontend + Rust)

| Doc | Subsystem |
|-----|-----------|
| [Race, Gates, Splits, Countdown, and Ghosts](race-and-gate-system.md) | Race/lap engine + gate vocabulary |
| [Map Editor and the MapDoc Format](map-editor-mapdoc.md) | Map editor pipeline |

## Audio (Frontend)

| Doc | Subsystem |
|-----|-----------|
| [Audio Engines: Motor Synth, Wind, Doppler, and the Master Gate](audio-engine.md) | Procedural audio |

## Drone Builder & Tuning (Frontend + Rust)

| Doc | Subsystem |
|-----|-----------|
| [Drone Builder: Parts, Assembly, and Compile-to-Config](drone-builder.md) | Parametric drone builder |
| [Tuning Tools: JS Autotune Analyzer and the Rust Headless Tuner](autotune-and-tuner.md) | PID/rate tuning analysis |
| [Flight Recording: Replay, Blackbox Export, and Spectral Analysis](replay-blackbox-spectral.md) | Recording & post-flight analysis |
