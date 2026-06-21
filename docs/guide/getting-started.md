# Getting Started & Controls

Browser-based FPV sim. No install required — open the URL and fly.

---

## Launch the app

Start the dev server (port 3000):

```bash
cd frontend
npm install
npm run dev
```

Then open `http://localhost:3000` in a modern browser. The sim loads directly to the island world; all eight drones spawn at startup on slots 1–8.

For development prerequisites and the full build pipeline see the repo [README](../../README.md).

---

## Arming and first hover

1. **Connect a gamepad** (optional). The sim detects it automatically. If no gamepad is found, keyboard mode is active.
2. **Check throttle is at zero.** On keyboard that means W/S are not pressed (throttle is sticky-ramp — it holds its last value, so verify it is at the bottom after loading).
3. **Press Space** (or your mapped arm button/switch) to arm. The motors spin up at idle.
4. **Raise throttle slowly** (W key or gamepad throttle axis) until the drone lifts.
5. **Press Space again** (or the arm switch) to disarm at any time. The blackbox log for that session is then available for download with L.

If you crash and the drone is inverted, press **U** (turtle mode) to flip it back. Press **R** to reset to the spawn pad.

Press **C** to recharge the LiPo and fit fresh props without moving the drone (stay-put fix). **G** enables god mode — no crashes and battery frozen.

---

## Controls reference

### Gamepad axes

Map axes in the Controller panel (accessible from the top menu bar or a TX button).

| Role | Description |
|---|---|
| `throttle` | Collective throttle |
| `yaw` | Yaw / rudder |
| `pitch` | Pitch / elevator |
| `roll` | Roll / aileron |
| `aux1` (3-pos) | Flight mode — low → Angle, mid → Horizon, high → Acro |
| `aux2` (toggle) | Airmode on/off |
| `cameraAngle` | FPV camera tilt (axis or mapped presets) |

Every discrete action (arm, pause, camera, HUD, filters, panels, drone select, tunes …) is also mappable to a gamepad axis or button via the Controller panel.

Tested hardware: Radiomaster Pocket over USB. Any HID-compliant transmitter in joystick mode works.

### Keyboard flight axes

The throttle ramp is sticky — W/S increment/decrement from the last held value.

| Key | Action |
|---|---|
| W / S | Throttle up / down |
| A / D | Yaw left / right |
| ↑ / ↓ | Pitch forward / back |
| ← / → | Roll left / right |

### Keyboard hotkeys

The full in-app reference is available at any time by pressing **?** (or mapping `help` to a TX button). Keys are rebindable via the Keymap panel (K).

| Key | Action |
|---|---|
| Space | Arm / disarm |
| R | Reset drone to spawn pad |
| C | Fix drone — recharge LiPo + fresh props, stay put |
| 1–9 | Select drone |
| N | Cycle flight mode (Acro / Angle / Horizon) — when aux1 unmapped |
| B | Toggle Airmode — when aux2 unmapped |
| J | Cycle saved tune profiles |
| P | Pause |
| U | Turtle mode (flip over after crash) |
| G | God mode (no crashes, battery frozen) |
| V | Switch camera (FPV → chase → global orbit → cinematic, cycles) |
| Y | Cycle predicted-trajectory horizon (off / 1–20 s) |
| H | Hide HUD (clean-feed mode — camera view + hint line only) |
| X | FPV video-link filter (none / digital / analog) |
| M | Mute / unmute all audio |
| L | Download blackbox log (.bbl) |
| F | Toggle fullscreen |
| K | Keymap / rebind keys panel |
| - | Toggle race-course guide (gate numbers, next-gate highlight, path arrow) |
| = | Toggle optimal racing-line overlay (best line + brake/accel coloring) |
| Z | FPV goggles OSD overlay |
| I | Corner radar / minimap |
| O | Photo mode (pause + free camera + screenshot) |
| , | PNG screenshot |
| . | Start/stop WebM clip recording |
| [ | Record a ghost run |
| ] | Race your ghost |
| \ | Restart the lap timer |
| E | Open race course picker |
| T | Step-response / tracking analysis (telemetry) |
| / | FFT / PSD spectral analysis (telemetry) |
| ' | Cycle cinematic spectator camera presets |
| Q | Render quality / post-FX panel |
| ; | Cycle render preset (Low → Med → High) |
| \` | Session replay scrubber |

All panels are also accessible from the **top menu bar** and can be mapped to TX switches.

---

## Camera & view modes

Press **V** to cycle through four camera modes:

| Mode | Description |
|---|---|
| FPV | On-board camera at the drone's nose angle; the video-link filter (X) applies here |
| Chase (SPV) | Third-person chase camera that follows behind the drone |
| Global orbit | Free orbiting spectator view; drag to rotate, scroll to zoom |
| Cinematic | Automated fly-by / slow-orbit / crane / ground-level beauty cameras; cycle presets with **'** |

In global and cinematic modes orbit controls are active (drag to look, scroll to zoom). The FPV filter (X) only renders in FPV mode.

The camera tilt angle can be adjusted via mapped TX axis roles `cameraAnglePresetUp` / `cameraAnglePresetDown`.

---

## Clean-feed / HUD toggles

| Key | What it hides / shows |
|---|---|
| H | Clean-feed mode — hides all HUD and UI panels, leaving only the camera view and a minimal hint line |
| Z | FPV goggles OSD overlay (battery voltage, flight mode, signal strength) |
| I | Corner minimap / radar |
| - | Race-course guide (gate numbers, next-gate highlight, direction arrow) |
| = | Optimal racing-line overlay through the race gates |
| Y | Predicted-trajectory ribbon (forward-sims the drone under held sticks; cycles off / 1–20 s horizon) |

All of these toggles are also TX-mappable from the Controller panel.

---

## Entry points

The sim has several standalone tools served as separate pages:

| URL | Tool |
|---|---|
| `/` | Main sim (default) |
| `/audiolab` | Audio lab — tune the motor-sound synthesizer against blackbox replays and reference recordings; MIDI controller support |
| `/library` (also `/assets`) | Asset library — orbitable 3D browser for every procedural world-asset generator, with scale grid, size/collider readout, and seed re-roll |
| `/maps/editor` | Map editor — place gates, scatter objects, edit terrain, and send custom courses to the race loop |
| `/filterlab` | Filter lab — interactive tuning of FPV video-link filter parameters |
| `/builder` | 3D object builder |

All tools run locally; no network connection needed after the initial page load.
