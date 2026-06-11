# Testing & verification notes

## The loop

```bash
cd rust && cargo test            # 87 unit/integration tests, <1 s
wasm-pack build --target web     # output is checked in under rust/pkg
cd ../frontend && npm run dev    # vite on port 3000
```

Run `cargo test` after every Rust change; the physics tests are the
contract (preset rate tracking, flip recovery, ground contact, battery,
flight modes, blackbox round-trip). The preset tunes and conventions are
pinned by tests on purpose — if `test_all_presets_track_commanded_rates`
or the angle-mode tests fail after a change, the change altered flight
behavior, not the test.

## Browser verification via Playwright

`window.fpvSim` is the debug handle to `WasmSimulation` (HMR-safe; never
`import()` modules in evaluate — Vite HMR gives you a duplicate instance
with `?t=` stamps).

Driving a flight from `browser_evaluate`:

- Dispatch `KeyboardEvent`s on `window` (the input guard skips events
  targeting form fields). Keys: WASD/QE sticks, Shift/Ctrl throttle.
- **Keyboard throttle is sticky** module state — it persists across
  flights and resets. Hold Ctrl ~1.5 s to drain it before a new flight.
- **Arm with `fpvSim.arm_drone(0)` / `disarm_drone(0)`, not Space.**
  Crashes auto-disarm the engine and desync `main.js`'s `armed` toggle,
  so a scripted Space press may re-arm instead of disarm — and re-arming
  **wipes the previous blackbox session**.
- Full-deflection keyboard flicks at the new 670 deg/s rates near the
  ground crash the whoop reliably. For a survivable scripted flight:
  throttle ~0.55 s, gentle 250 ms flicks, ≥20 m altitude for anything
  aggressive.
- State checks: `fpvSim.get_drone_state(0)` →
  `{armed, crashed, on_ground, position, flight_mode, airmode, …}`.

Getting binary data out of the page: stash base64 on `window`
(`window.__x = btoa(...)`), then `browser_evaluate` with a `filename`
under `.playwright-mcp/` (the only writable root) and decode with python.

## Blackbox compatibility checks

See BLACKBOX.md for the format contract. To re-verify in the official
viewer: record a flight, export, then load the file at
https://blackbox.betaflight.com via the `input.file-open` element
(`document.querySelector('input.file-open').click()` then
`browser_file_upload`). A correct file shows motor/gyro traces, the stick
overlay, and a footer line like
`Micro Whoop 65mm : Betaflight 4.3.0 (FPVSIM) SIM | 1S (4.20V) | 1000µS (1kHz/1kHz)`.
A black canvas with an empty legend means the analyser/grapher died —
check the browser console for the `getStats`/`resize` errors and read
BLACKBOX.md before touching the encoder.

The Rust test `blackbox::tests::test_export_decodes_back_exactly`
decodes the full I/P stream with a viewer-equivalent parser and asserts
exact equality — extend it whenever a field is added.

## Perf

The debug bar shows render FPS, sim steps/s, sim load % (≈0.1 % at 1 kHz
× 3 drones — lots of headroom), and `RC upd` (measured gamepad update
rate; idles at the browser poll rate, shows the true HID rate while a
stick moves).
