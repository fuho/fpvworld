# FPV Drone Simulator

Browser-based FPV drone simulator with realistic physics, built with Rust/WASM and Three.js.

## Features

- Realistic drone physics (rigid body dynamics, motor model, PID controller)
- Multiple preset drones (micro whoop, cinewhoop, freestyle)
- Full configurability (PID tuning, motor specs, battery, weight distribution)
- Gamepad support (Mode 2)
- FPV and SPV camera views
- Swappable physics engines

## Development

### Prerequisites

- Rust (with wasm-pack)
- Node.js (v18+)
- Modern web browser

### Setup

```bash
# Install Rust dependencies
cd rust
cargo build

# Build WASM
wasm-pack build --target web

# Install frontend dependencies
cd ../frontend
npm install

# Start dev server
npm run dev
```

### Project Structure

- `rust/` - Rust WASM physics core
- `frontend/` - JavaScript + Three.js rendering

## Milestones

1. **Flyable** - Basic physics, drone on screen, gamepad control
2. **PID + Motors** - Realistic motor response, PID stabilization
3. **Battery** - Voltage sag, capacity drain
4. **Aerodynamics** - Air drag, ground effect
5. **Collisions** - Ground, gates, objects
6. **Configuration UI** - Full drone builder, preset selection

## License

MIT
