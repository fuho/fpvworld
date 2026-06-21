# Input Pipeline: Gamepad/Keyboard, Role Mapping, and Actions

Covers the full path from raw HID/keyboard events to physics commands and
discrete UI actions. The subsystem spans four modules:

| File | Responsibility |
|---|---|
| `frontend/src/input.js` | Poll timer, keyboard state, `readInput()`, `consumeJustPressed()` |
| `frontend/src/controller-mapping.js` | `ControllerMapping` class, role vocabularies, deadzone, liveness |
| `frontend/src/flight-actions.js` | `handleActions()` dispatch hub |
| `frontend/src/calibration-wizard.js` | Guided axis-detection wizard |
| `frontend/src/keymap-view.js` | Keyboard rebinding panel |

---

## Input flow overview

```
setInterval (INPUT_POLL_MS = 4 ms, ~250 Hz)
  │
  ├─ sampleRcTimestamp()          — measure actual gamepad HID report rate (rcHz)
  │
  ├─ readInput()                  — merge gamepad + keyboard → {throttle,yaw,pitch,roll,aux1,aux2}
  │     ├─ inputOverride()        — if set, returns that fn's output verbatim (autotune active test)
  │     ├─ ControllerMapping.getMappedInput(gamepad)   — axes → flight channels
  │     ├─ keyboard WASD/arrows   — overlaid on top (throttle: max of gamepad/keyboard)
  │     └─ aux1/aux2 fallback     — keyboard defaults when no axis is mapped to those roles
  │
  └─ sim.set_controller_input(controllerId, throttle, yaw, pitch, roll, armed, aux1, aux2)
        └─ Rust physics latches at its configured RC link rate

rAF (render frame)
  │
  └─ _tickInput()  (main.js, per rendered frame)
        ├─ gamepad ? controllerMapping.getButtonActions(gamepad) : {}
        ├─ consumeJustPressed()   — drains keyboard edge-fires + pendingActions (menu injections)
        ├─ merge (keyboard wins on overlap)
        └─ handleActions(mergedActions, ctx)
```

Two separate timers operate concurrently:

- **The poll interval** (`INPUT_POLL_MS = 4 ms`, `main.js:127`) pushes analog
  axes to the Rust sim at ~250 Hz, independent of monitor refresh. The Rust side
  resamples at its own RC link rate; the fast poll is so the JS side never
  misses a frame worth of stick movement.
- **The render loop (rAF)** handles discrete actions once per rendered frame. It
  reads button/key edge-fires via `consumeJustPressed()` and then dispatches
  through `handleActions()`.

The `armed` flag fed to `set_controller_input` is JS state (`drone-state.js`
`isArmed()`), not read from the gamepad. Arming is a discrete action handled by
`handleActions`.

---

## `controller-mapping.js`

### Role vocabularies

**`ROLE_ACTIONS`** (`controller-mapping.js:15–103`) maps a role string to the
action string it sets in the merged actions object. Every discrete action
reachable from the keyboard (`KEY_MAP` in `input.js`) also appears here, so any
button or axis can be mapped to it on a TX. Examples:

- `'arm'` → `'toggleArm'`
- `'flightMode'` → `'cycleFlightMode'`
- `'selectDrone1'`…`'selectDrone9'` → `'selectDrone0'`…`'selectDrone8'` (0-indexed actions)

**`AXIS_ROLES`** (`controller-mapping.js:107`) = `['none', 'throttle', 'yaw',
'pitch', 'roll', 'aux1', 'aux2', 'cameraAngle', ...Object.keys(ROLE_ACTIONS)]`.
All `ROLE_ACTIONS` keys appear here too: a 2- or 3-position switch on an axis
can fire a discrete action on edge transitions (see `getButtonActions` below).

**`BUTTON_ROLES`** (`controller-mapping.js:108`) = `['none', ...Object.keys(ROLE_ACTIONS)]`.

### `ControllerMapping` class

Constructed per connected gamepad (`input.js:bindGamepad`). Persisted to and
loaded from `localStorage` under the key `controller_mapping_<controllerId>`.
Saved fields: `axes[].{role, inverted}`, `buttons[].{role}`, `cameraAngle`.

#### Deadzone

`applyDeadzone(v)` (`controller-mapping.js:122–126`) applies a dead band of
`STICK_DEADZONE = 0.05` with linear rescale so output still spans `[-1, 1]`
past the dead band. Applied to `yaw`, `pitch`, `roll` axes. **Never applied to
throttle** (intentional — throttle uses the raw gamepad range remapped to
`[0, 1]` via `(val + 1) / 2`).

#### `axisLive` — the AFK reload stale-zero quirk

After a page reload, Chrome's Gamepad API reports `0` for any axis the pilot
has not physically moved since the page loaded (the browser only refreshes axes
that report HID changes). A mode switch resting in the Acro position reads as
`0`, which normally maps to Horizon.

Each axis has a corresponding `axisLive[i]` flag (default `false`) in
`ControllerMapping`. The flag is set `true` the first time `getMappedInput`
sees `Math.abs(val) > AXIS_LIVE_EPS` (`AXIS_LIVE_EPS = 1e-4`,
`controller-mapping.js:116`). Until then the axis is considered unknown.

#### `aux1`/`aux2` hold-default-until-primed

`getMappedInput` (`controller-mapping.js:262–315`) treats unmoved aux axes
specially:

```js
case 'aux1':
  input.aux1 = this.axisLive[i] ? val : 1.0;   // hold Acro until known
  break;
case 'aux2':
  input.aux2 = this.axisLive[i] ? val : 1.0;   // hold airmode-on until known
  break;
```

`aux1 = 1.0` maps to Acro (the unmapped default). `aux2 = 1.0` keeps airmode
on. A stale `0` can never silently force Horizon or disable airmode. The arm
handler (`flight-actions.js:162`) calls `mapping.auxNeedsSync()` after a
successful arm and shows a banner telling the pilot to flip the mode switch once
if any mapped aux axis is still unknown.

`auxNeedsSync()` returns `true` when any axis mapped to `aux1` or `aux2` has
`axisLive[i] === false` (`controller-mapping.js:204–210`).

#### `axisButtonsPrimed`

`getButtonActions` (`controller-mapping.js:343–384`) detects edge transitions on
both physical buttons (rising edge of `.pressed`) and on axes assigned a
`ROLE_ACTIONS` role (discretized to `-1 / 0 / +1` against `AXIS_BUTTON_THRESHOLD
= 0.5`).

The **first call** to `getButtonActions` only records the current switch
positions into `previousAxisButtons` without firing any actions (`axisButtonsPrimed`
starts `false`, becomes `true` after the first call). This prevents a pause
switch left high on the TX from freezing the sim the moment the radio connects.
Returning to center (`current === 0`) is never treated as an edge fire.

#### `cameraAngle`

Stored on the instance and persisted to `localStorage`. Presets cycle through
`[-10, 0, 10, 20, 30, 40, 50]` degrees. When an axis is assigned the
`cameraAngle` role, `getMappedInput` drives `this.cameraAngle` directly from
the pot value via `Math.round(-10 + ((val + 1) / 2) * 60)` — covering the
full −10°…+50° range from min to max stick.

---

## `input.js`

### `KEY_MAP`

Exported map of `KeyboardEvent.code` → action string (`input.js:16–65`). These
action strings are the same strings `ROLE_ACTIONS` maps to, so keyboard and TX
share a single dispatch path.

Flight axes (`WASD` + arrows) are **not** in `KEY_MAP`. They are continuous,
read directly from `keyboardState` in `readInput`, and never flow through
`consumeJustPressed`.

Panel-opening actions (Tuning, Configurator, Autotune, etc.) were deliberately
removed from the keyboard; they remain reachable via TX roles and the menu bar.
All in-flight discrete toggles and drone-select slots stay on keys.

### Keyboard throttle — sticky time-based ramp

`keyboardThrottle` is a module-level float. It is **not** reset when the stick
is released; it persists between calls. `W` ramps it up, `S` ramps it down, at
`KEYBOARD_THROTTLE_RAMP = 1.2` units/second (`input.js:97`). The rate is
time-based (delta from `performance.now()`, capped at `0.1 s` per call) so it
doesn't scale with the 250 Hz poll rate. `keyboardThrottle` is deliberately
excluded from `clearKeyboardState()` (focus-loss handler) because a pilot who
tab-switches mid-hover expects to resume from the same throttle position.

The final throttle sent to the sim is `Math.max(input.throttle, keyboardThrottle)`:
the gamepad stick wins when both are in use only if it reads higher.

### `INPUT_POLL_MS` / RC-rate telemetry

`INPUT_POLL_MS = 4` ms sets the poll interval (~250 Hz). This is deliberately
faster than typical HID report rates (125–500 Hz) so the JS side never falls
behind the controller.

`sampleRcTimestamp()` counts how often `Gamepad.timestamp` actually advances
within a 1-second window, computing `rcHz`. The rate is not used to gate input
— it is diagnostic, readable via `getRcUpdateHz()`.

### `inputOverride` hook

`setInputOverride(fn)` replaces the entire `readInput` output with the return
value of `fn`. Used by the autotune active-test runner to script deterministic
stick steps without touching the real gamepad or keyboard. Set to `null` when
the test ends. (`input.js:227–228`)

### Focus loss / stuck keys

`clearKeyboardState()` (`input.js:167–170`) zeroes all entries in `keyboardState`
and clears `keyJustPressed`. Called on `window 'blur'` and `document
'visibilitychange'` (hidden). This prevents a key held at the moment of focus
loss from staying "down" indefinitely (the browser stops delivering `keyup`
while backgrounded). `keyboardThrottle` is intentionally left untouched.

### `triggerAction` / `pendingActions`

UI code (menu bar, buttons) can inject discrete actions via `triggerAction(action)`
(`input.js:90`). These accumulate in `pendingActions` and are drained by
`consumeJustPressed()` alongside keyboard edge-fires. They flow through
`handleActions` with full context, so no separate wiring per action is needed.

---

## `flight-actions.js`

### `loopState` pattern

`handleActions(mergedActions, ctx)` receives a `ctx` object containing:
- `renderer` — Three.js renderer wrapper
- `mapping` — active `ControllerMapping` instance (or `null`)
- `loopState` — mutable `{ paused, predict, predictionLeadMs, predictionDurationMs, racingLine, _racingLineDirty }` owned by the rAF loop in `main.js`
- `ghost` — ghost-run controller
- `race` — lap-timing engine

`loopState` is the mechanism for actions that need to influence render behavior
without owning the render loop. For example `togglePause` sets
`loopState.paused`; `cyclePrediction` flips `loopState.predict`. The loop reads
these flags each frame.

### Dispatch order and drone-selection ordering

**Drone selection is processed first** (`flight-actions.js:93–98`) before any
other action in the same input batch. This means pressing "select drone 2 +
arm" in the same frame arms the newly selected drone, not the previous one.
Drone IDs are sparse (removals leave gaps); the slots are determined by sorting
`list_drones()` output to keep slot indices stable regardless of HashMap
iteration order.

### Arm sequencing

The arm handler (`flight-actions.js:102–177`) enforces strict ordering to avoid
JS↔Rust desync:

1. Call `sim.arm_drone(activeDroneId)` first.
2. Only on success: set `setArmed(true)`, enable audio engines, promote race
   start phase.
3. If the Rust call throws, `armedOk` stays `false` and JS state is not
   changed; the error is swallowed so other actions in the same frame can still
   run.

Disarm uses the same ordering: `sim.disarm_drone()` first, then
`setArmed(false)`.

**Race start arm-lock**: `getActiveRaceStart().canArm()` gates re-arming during
DQ. The *first* arm press while in Staging is the "ARM NOW" command — it is
allowed even though `canArm()` returns `false` during Staging. After a
successful arm in Staging, `raceStart.armNow(performance.now())` promotes to
the Armed phase (random hold + start tone). The throttle is already capped by
the poll loop until the tone clears.

### How race context flows through

`race` and `ghost` are passed in `ctx` and guarded before use
(`flight-actions.js:473–504`). Actions like `raceReset`, `toggleGhostRecord`,
`toggleGhostPlay`, `rewindToGate`, and `quickRestartRace` delegate to
`ctx.race`, `ctx.ghost`, or to stable `window.fpv*` hooks wired in `main.js`
after all subsystems are initialized. `handleActions` itself never imports
`main.js` — it is pure dispatch.

### `emitUiRefresh`

At the end of `handleActions`, if any action fired (`Object.values(mergedActions).some(Boolean)`),
`emitUiRefresh()` is called once. This nudges open panels to re-read state
(audio on/off, god mode, flight mode, etc.) without the panels polling every frame.

---

## Calibration wizard (`calibration-wizard.js`)

A stepped DOM overlay launched from the Controller panel's "Calibration
wizard…" button. The wizard receives a `ControllerMapping` instance and a
`getGamepad()` callback (never calls `navigator.getGamepads()` directly —
decoupled for testability).

### Steps

`WIZARD_STEPS = ['throttle', 'yaw', 'pitch', 'roll', 'arm_button']`
(`calibration-wizard.js:22`).

Steps 1–4 (axis steps): the wizard collects axis snapshots in a `requestAnimationFrame`
loop for `DETECTION_WINDOW_MS = 2000 ms`. At the end of the window,
`detectPeakAxis(samples)` finds the axis with the highest variance across the
recorded snapshots. An axis must exceed `MIN_VARIANCE = 0.01` to be selected;
below that threshold it is treated as resting jitter. If no axis clears the
threshold the window resets and listening restarts.

Step 5 (button): the loop polls for a rising edge (`cur && !prev`) across all
buttons. The first button pressed is assigned the `arm` role.

Each detection calls `mapping.setAxisRole(peak, step)` or
`mapping.setButtonRole(i, 'arm')`, which persists to `localStorage` immediately.

`detectedOk` must be `true` before the Next button is enabled. Skip bypasses
the step without assigning any role.

#### `detectPeakAxis` (pure, exported)

```js
export function detectPeakAxis(samples)
```

Takes `samples: Array<{ axisValues: number[] }>`, returns the index of the
axis with the highest variance, or `-1` if none exceeds `MIN_VARIANCE`.
Testable without a DOM (`calibration-wizard.js:39–50`).

---

## Keyboard rebinding (`keymap-view.js`)

### Storage

Custom bindings are persisted as a plain `{code: action}` JSON object under
`localStorage` key `'fpvsim.keybindings'` (`keymap-view.js:26`). Only
overrides are stored; unmodified bindings continue to come from `KEY_MAP`.

`loadCustomBindings()` and `saveCustomBindings()` accept an optional `storage`
argument so they can be unit-tested without a browser. `mergeBindings()` and
`getActionForCode()` are pure functions that take only map arguments and have
no storage dependency.

`getEffectiveKeyMap()` returns `mergeBindings(KEY_MAP, customBindings)` — the
active key map including any user overrides. Available for callers that need the
merged map; `main.js` itself calls only `initKeymapView` and does not call
`getEffectiveKeyMap`.

### Conflict detection

When a user binds a code that is already in use:

1. The existing custom binding for that code is deleted (`delete customBindings[code]`).
2. Any existing custom binding for the *target action* is also deleted so the
   action moves cleanly rather than accumulating two codes.
3. The new binding replaces both.

Default bindings remain intact in `KEY_MAP`; conflicts are silently resolved at
the custom-bindings level. There is no warning UI — the old custom binding is
simply replaced.

### Rebinding flow

Clicking a key chip in the panel calls `startListening(action)`. A capturing
`keydown` listener (`{ capture: true }`) is added to `window`. The next key
pressed (other than `Escape`) triggers the conflict-resolution logic above and
saves. `Escape` cancels without saving. Only one action can be in listening
mode at a time; starting a new one calls `stopListening()` on the previous.

### Panel toggle shortcuts

`initKeymapView` wires `'?'` (Shift+Slash, `event.key === '?'`) and
`'/'` (`event.key === '/' && event.code === 'Slash'`) as global shortcuts to
`toggleKeymapView()`. `Escape` closes the panel when it is visible.
`shouldToggleKeymap` and `shouldCloseKeymap` are exported pure predicates for
these checks (`keymap-view.js:313–324`).

### TX role column

The panel calls `buildHelpRows(ROLE_ACTIONS, keyMapDefault, mapping)` from
`help-overlay.js` to build rows, then filters out the four flight-axis entries
(`throttle`, `yaw`, `pitch`, `roll`) which have no rebindable discrete code.
Each row shows the human-readable label, the bound key chip (blue if custom),
and the TX role name from `ROLE_ACTIONS`.
