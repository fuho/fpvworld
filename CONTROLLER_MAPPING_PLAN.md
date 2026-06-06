# Controller Mapping System - Implementation Plan

## Project Overview

FPV drone simulator with Rust/WASM physics core and Three.js frontend. Goal is realistic physics that feels like flying a real FPV drone. Full configurability: PID, motor specs, battery, weight distribution, aero, etc.

## Current State (as of 2026-06-06)

- **Branch**: `dev`, version 0.1.1
- **Git history**: 3 commits on dev (initial commit + 2 fixes)
- **Working**: 3D scene, drone rendering, FPV/SPV camera toggle (V key), stick display movement, arm/disarm via Space key
- **Broken**: Drone doesn't respond to controller input (axis mapping hardcoded to wrong indices for Radiomaster Pocket), stick display axes are swapped/flipped
- **Controller**: Radiomaster Pocket connected in HID mode
- **Tests**: 18 passing Rust unit tests

## Technology Stack

- **Physics Core**: Rust → WASM via wasm-pack
- **Rendering**: Three.js (WebGL)
- **Frontend**: Vanilla JavaScript (ES modules)
- **Build**: Vite + wasm-pack
- **Math**: `glam` crate (DVec3, DQuat for f64 precision)

## Project Structure

```
fpv-sim/
├── .gitignore
├── CHANGELOG.md
├── README.md
├── PLAN.md                          # Original project plan
├── CONTROLLER_MAPPING_PLAN.md       # This file
├── rust/
│   ├── Cargo.toml
│   ├── src/
│   │   ├── lib.rs                   # WASM exports (WasmSimulation)
│   │   ├── config.rs                # Centralized physics constants
│   │   ├── simulation.rs            # Multi-drone/controller simulation
│   │   ├── drone.rs                 # DroneConfig, DroneState, DroneStateRepr
│   │   ├── controller.rs            # ControllerInput struct
│   │   ├── physics/
│   │   │   ├── mod.rs               # PhysicsEngine trait + EngineType enum
│   │   │   └── simple.rs            # SimplePhysics (gravity, thrust, drag, ground)
│   │   └── presets/
│   │       ├── mod.rs               # get_preset(), list_presets()
│   │       ├── micro_whoop.rs       # 65mm, 28g, 1S, 19000KV
│   │       ├── cinelog35.rs         # 3.5", 264g, 6S, 2650KV
│   │       └── mini_freestyle.rs    # 5", 650g, 4S, 2450KV
│   ├── pkg/                         # wasm-pack output (committed)
│   └── tests/
├── frontend/
│   ├── package.json                 # version 0.1.1, deps: three, vite
│   ├── vite.config.js               # @wasm alias, fs.allow for ../rust/pkg
│   ├── index.html                   # UI overlay, sticks, telemetry, status
│   └── src/
│       ├── main.js                  # Game loop, physics accumulator
│       ├── wasm-bridge.js           # WASM init + WasmSimulation wrapper
│       ├── renderer.js              # Three.js scene, cameras, drone meshes
│       ├── input.js                 # Gamepad + keyboard input (HARDCODED - needs fix)
│       └── ui.js                    # Stick overlay, telemetry, status display
```

## Preset Drones

### 1. Micro Whoop (65mm) - ~28g
- Based on BetaFPV Meteor65 / Mobula6
- 65mm wheelbase, 0802 19000KV motors, 31mm ducted props
- 1S 200mAh 30C LiPo
- Indoor, slow, stable, lightweight

### 2. GEPRC CineLog35 V2 (3.5") - ~264g
- 142mm wheelbase, SPEEDX2 2105.5-2650KV motors, 90mm props
- 6S 1100mAh 120C LiPo
- Cinematic, ducted, mid-weight

### 3. Mini Freestyle (5") - ~650g
- Based on GEPRC Mark4 / Apex 5"
- 220mm wheelbase, 2207 2450KV motors, 5" tri-blade props
- 4S 1300mAh 100C LiPo
- Outdoor, fast, powerful, agile

## Physics Constants (rust/src/config.rs)

```
PHYSICS_TICK_HZ: 1000.0
RIGID_BODY_TICK_HZ: 200.0
RENDER_FPS: 60.0
GRAVITY: 9.81
AIR_DENSITY: 1.225
GROUND_EFFECT_DISTANCE: 0.15
GROUND_EFFECT_FACTOR: 1.25
LINEAR_DRAG_COEFF: 0.1
QUADRATIC_DRAG_COEFF: 0.01
MOTOR_RESPONSE_TIME: 0.02
BATTERY_NOMINAL_VOLTAGE_PER_CELL: 3.7
BATTERY_FULL_VOLTAGE_PER_CELL: 4.2
BATTERY_EMPTY_VOLTAGE_PER_CELL: 3.3
BATTERY_INTERNAL_RESISTANCE_PER_CELL: 0.015
```

## WASM API (rust/src/lib.rs - WasmSimulation)

```
new() → WasmSimulation
add_drone(preset_name) → DroneId
add_drone_from_json(json) → DroneId
remove_drone(id) → bool
drone_count() → usize
list_drones() → Vec<DroneId>
add_controller() → u32
remove_controller(id) → bool
bind_controller(controller_id, drone_id) → bool
unbind_controller(controller_id)
set_controller_input(id, throttle, yaw, pitch, roll, armed, aux1, aux2)
step(dt)
get_drone_state(id) → JsValue (DroneStateRepr with x/y/z/w fields)
get_drone_config(id) → JsValue (DroneConfig)
set_drone_config(id, json)
reset_drone(id)
arm_drone(id)
disarm_drone(id)
list_presets() → Vec<JsValue>
```

## DroneStateRepr (serialized to JS)

```
{
  position: { x, y, z },
  orientation: { x, y, z, w },
  linear_velocity: { x, y, z },
  angular_velocity: { x, y, z },
  motors: [{ current_rpm, target_rpm, thrust, current_draw_a }],
  battery_voltage,
  battery_remaining_mah,
  armed,
  on_ground
}
```

## Current Keyboard Controls

- WASD: Pitch/Roll
- QE: Yaw
- Shift/Ctrl: Throttle up/down
- Space: Toggle arm/disarm
- R: Reset drone
- V: Switch camera (FPV/SPV)
- 1/2/3: Select drone preset

## Current Gamepad Mapping (BROKEN - hardcoded)

```javascript
// input.js - these are wrong for Radiomaster Pocket
input.throttle = (gamepad.axes[3] + 1) / 2;
input.yaw = gamepad.axes[2];
input.pitch = -gamepad.axes[1];
input.roll = gamepad.axes[0];
```

## What Needs to Be Built: Controller Mapping System

### Problem
1. Axis indices are hardcoded and wrong for the Radiomaster Pocket
2. Stick display axes are swapped/flipped
3. No way for users to configure their controller
4. Gamepad arm button doesn't toggle armed state properly

### Solution: Controller Mapping Panel

Always visible panel in bottom-left showing all detected axes and buttons with live values, invert checkboxes, and role dropdowns. Changes reflect immediately in stick display and drone behavior.

### Axis Roles (dropdown options)

- **Throttle** - special handling: maps [-1,1] → [0,1]
- **Yaw** - centering stick, -1 to 1
- **Pitch** - centering stick, -1 to 1
- **Roll** - centering stick, -1 to 1
- **Aux1** - auxiliary channel
- **Aux2** - auxiliary channel
- **Camera Angle** - continuous control (for knobs/sliders)
- **None** - ignored

### Button Roles (dropdown options)

- **Arm/Disarm** - toggle on press (edge-triggered)
- **Reset** - reset drone on press
- **Switch Camera** - toggle FPV/SPV on press
- **Select Drone 1** - switch to drone 0
- **Select Drone 2** - switch to drone 1
- **Select Drone 3** - switch to drone 2
- **Camera Angle Preset Up** - cycle to next preset angle
- **Camera Angle Preset Down** - cycle to previous preset angle
- **None** - ignored

### Camera Angle System

- **Continuous mode**: Assign an axis (knob/slider) for real-time camera tilt
- **Preset mode**: Buttons cycle through fixed angles
- **Preset angles**: -10°, 0°, 10°, 20°, 30°, 40°, 50°
- **Default**: 30° (typical freestyle setup)
- Camera angle affects FPV camera pitch (tilt down = optimized for faster forward flight)
- Angle persisted with mapping in localStorage

### Panel UI Layout

```
┌─ Controller: Radiomaster Pocket ──────────┐
│ AXES                                       │
│ Axis 0 [████████░░] +0.65 [□] [Roll ▼]   │
│ Axis 1 [████░░░░░] -0.32 [□] [Pitch ▼]   │
│ Axis 2 [██████████] +1.00 [□] [Yaw ▼]    │
│ Axis 3 [░░░░░░░░░░] -1.00 [□] [Throttle ▼]│
│ ...                                        │
│                                            │
│ BUTTONS                                    │
│ Btn 0 [●] [Arm ▼]                         │
│ Btn 1 [○] [None ▼]                        │
│ ...                                        │
│                                            │
│ Camera Angle: [30° ▼]                      │
└────────────────────────────────────────────┘
```

Each axis row:
- Label ("Axis N")
- Live value bar (CSS width, -1 to 1, colored)
- Numeric value
- Invert checkbox
- Role dropdown

Each button row:
- Label ("Btn N")
- Pressed indicator (● pressed / ○ not pressed)
- Role dropdown

Camera angle:
- Current angle display
- Dropdown with preset angles

### Persistence

- localStorage key: `controller_mapping_<controllerId>`
- Format:
```json
{
  "axes": [
    { "role": "roll", "inverted": false },
    { "role": "pitch", "inverted": false },
    { "role": "yaw", "inverted": false },
    { "role": "throttle", "inverted": true }
  ],
  "buttons": [
    { "role": "arm" },
    { "role": "none" }
  ],
  "cameraAngle": 30
}
```
- Load on gamepad connect, save on any change
- No default mapping (user must configure)

### Stick Display Mapping

Left stick (bottom-left square):
- X axis: whatever role is "yaw"
- Y axis: whatever role is "throttle" (mapped to -1 to 1 for display)

Right stick (bottom-right square):
- X axis: whatever role is "roll"
- Y axis: whatever role is "pitch"

### Data Flow (per frame)

1. `navigator.getGamepads()[0]` → raw gamepad
2. Panel displays raw axes/buttons (live feedback)
3. `mapping.getMappedInput(gamepad)` → `{ throttle, yaw, pitch, roll, armed, aux1, aux2 }`
4. `mapping.getStickPositions(gamepad)` → `{ left: {x,y}, right: {x,y} }`
5. Stick display dots move immediately
6. Input goes to WASM → drone responds immediately
7. Button edge detection → handle arm/reset/camera/etc.
8. Camera angle → renderer.setCameraAngle()
9. Any panel change → mapping.update() → save to localStorage → next frame reflects it

### Button Edge Detection

Buttons must trigger on press, not hold. Track previous button state:
```javascript
// In ControllerMapping
wasButtonPressed(index) {
  const current = gamepad.buttons[index].pressed;
  const previous = this.previousButtons[index];
  this.previousButtons[index] = current;
  return current && !previous; // true only on press, not hold
}
```

### Files to Create

**`frontend/src/controller-mapping.js`** - Core mapping logic + panel rendering:
- `AXIS_ROLES` constant array
- `BUTTON_ROLES` constant array
- `CAMERA_ANGLE_PRESETS` constant array
- `ControllerMapping` class with all methods
- `createControllerPanel()` - builds DOM
- `updateControllerPanel(gamepad, mapping)` - updates live values
- Panel always visible, `pointer-events: auto`

### Files to Modify

**`frontend/src/input.js`**:
- Remove hardcoded axis mapping
- Import and use ControllerMapping
- `readInput()` delegates to `mapping.getMappedInput(gamepad)`
- `getStickPositions()` delegates to `mapping.getStickPositions(gamepad)`
- Export `getControllerMapping()` for UI panel access
- Keyboard input remains as fallback (not affected by mapping)

**`frontend/src/main.js`**:
- Import `getControllerMapping`
- In game loop: call `updateControllerPanel(gamepad, mapping)` each frame
- Handle button roles from mapping (arm toggle, reset, camera switch, drone select, camera angle presets)
- Use edge-triggered button detection
- Pass camera angle to renderer
- Remove hardcoded gamepad button reading

**`frontend/src/renderer.js`**:
- Add `setCameraAngle(degrees)` method
- Apply angle to FPV camera pitch
- Smooth interpolation when angle changes

**`frontend/src/ui.js`**:
- Add camera angle to telemetry display
- Stick display uses mapping-aware positions

**`frontend/index.html`**:
- Add `#controller-panel` container div (bottom-left)
- Add CSS styles for panel
- Panel has `pointer-events: auto` (override overlay's `pointer-events: none`)
- Update controls-help text

### Implementation Order

1. Create `controller-mapping.js` with ControllerMapping class + panel rendering
2. Modify `input.js` to delegate to mapping
3. Modify `main.js` to handle button roles and camera angle
4. Modify `renderer.js` to support camera angle
5. Modify `ui.js` to update stick display from mapping
6. Modify `index.html` to add panel container + styles
7. Test with Radiomaster Pocket

### Testing Checklist

- [ ] Connect Radiomaster Pocket
- [ ] Panel shows all axes and buttons with live values
- [ ] Change axis role → stick display updates immediately
- [ ] Change axis role → drone behavior changes immediately
- [ ] Invert axis → stick display reverses direction
- [ ] Assign arm button → toggle arm/disarm works
- [ ] Assign reset button → reset works
- [ ] Assign camera angle axis → camera tilts in real-time
- [ ] Assign camera angle preset buttons → cycle through angles
- [ ] Change camera angle dropdown → camera tilts
- [ ] Refresh page → mapping persists
- [ ] Disconnect/reconnect controller → mapping persists
- [ ] `cargo test` still passes (18 tests)

### Edge Cases

- Controller disconnect/reconnect: re-apply saved mapping
- Controller with 0 axes or 0 buttons: show "No controller detected"
- Multiple controllers: each gets own mapping (keyed by controller ID + index)
- Throttle inversion: when inverted, -1 = full throttle, +1 = zero throttle
- Button edge detection: only trigger on press, not hold
- Camera angle persistence: save with mapping
- Panel always visible: ensure pointer-events work correctly

## Future Milestones (after controller mapping)

### Milestone 2: PID + Motors
- Realistic motor response, PID stabilization
- Betaflight-style PID: P/I/D, rates, iTerm Relax, anti-gravity
- PID tuning panel

### Milestone 3: Battery
- Voltage sag, C-rating, capacity drain
- Low battery warnings

### Milestone 4: Aerodynamics
- Air drag (linear + quadratic)
- Ground effect

### Milestone 5: Collisions
- Ground, gates, objects
- Bounce/restitution

### Milestone 6: Configuration UI
- Full drone builder
- Preset selection
- PID tuning
- Save/load configs

## Git Workflow

- **master**: stable releases
- **dev**: active development
- Feature branches for larger changes
- Commit often with clear messages
- Semantic versioning
- Update CHANGELOG.md with each commit
- Current version: 0.1.1, next will be 0.2.0 (controller mapping feature)
