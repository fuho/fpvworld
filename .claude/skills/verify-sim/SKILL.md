---
name: verify-sim
description: Browser-verify a feature or flight-feel change in the FPV sim using Playwright against the live app's window.fpv* debug hooks, on an isolated port that won't disturb the owner's :3000 dev server. Use when a change is user-facing or feel-related and you need to see it actually work in the real app — beyond what the e2e smoke test covers. Drives the physics deterministically via window.fpvSim.
---

# Verify a change in the running sim

The owner runs a hot-reloading dev server on **:3000** — never restart it. Launch your own
instance on another port, or test against :3000 read-only.

## Launch an isolated instance
```bash
cd <repo>/frontend
npm run dev -- --port 3001 --strictPort      # fails fast if taken; HMR on
# or production-equivalent: npm run preview -- --port 4000 --strictPort  (after npm run build)
```
Then point Playwright at `http://localhost:3001`.

## Stable debug handles on `window` (HMR-safe — never `import()` inside page.evaluate; Vite
double-stamps modules with `?t=`)
- `window.fpvSim` — physics engine (`WasmSimulation`)
- `window.fpvLoopState` — game-loop state (prediction horizon, overlay toggles)
- `window.fpvRace` / `window.fpvCourseViz` — race tracker + course viz
- `window.fpvActiveDrone()` — current drone config · `window.fpvReplay` — blackbox playback

Key `fpvSim` methods: `list_drones()`, `add_drone(preset)`, `arm_drone(id)`, `reset_drone(id)`,
`set_god_mode(id, on)`, `add_controller()`, `bind_controller(c,d)`,
`set_controller_input(c, throttle, yaw, pitch, roll, armed, aux1, aux2)`, `step(dt)`,
`get_drone_state(id)` → `{ armed, crashed, on_ground, position, linear_velocity, flight_mode, motors[] }`.

## Deterministic flight probe (example)
```js
await page.evaluate(({id, ctrl, steps}) => {
  const s = window.fpvSim; s.arm_drone(id);
  const z0 = s.get_drone_state(id).position.z, DT = 1/1000;
  for (let i=0;i<steps;i++){ s.set_controller_input(ctrl,1,0,0,0,true,1,1); s.step(DT); }
  const st = s.get_drone_state(id);
  return { climb: st.position.z - z0, vz: st.linear_velocity.z, armed: st.armed };
}, {id:0, ctrl:0, steps:2500});
```

## When the e2e smoke test is enough
For boot/regression checks (WASM init, no console errors, drone climbs, panels toggle,
editors load) just run `npm run e2e` (see the `gate-check` skill) — it self-ports and is safe
alongside :3000. Use this skill's manual driving for feel/feature specifics the smoke can't assert.
