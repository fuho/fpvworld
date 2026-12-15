# E2E smoke test

`smoke.mjs` is a self-contained end-to-end smoke test for the FPV simulator. It
boots its **own** headless Chromium (via Playwright) and its **own** Vite preview
server on a free port — it does not touch the shared MCP browser and won't
collide with a dev server on `:3000`.

## What it checks

1. The app loads and **wasm initializes** (`window.fpvSim` / `window.fpvRenderer`
   appear and the loading splash hides).
2. **No console errors** and no uncaught page errors during boot, and none after
   exercising the UI.
3. Arming drone 0 (`Space`) and applying throttle (hold `Shift`) makes the drone
   **gain altitude** — `position.z` climbs (gravity is `(0,0,-g)` in the Rust
   sim, so up == +Z).
4. The **sim loop is running** — the drone's position keeps changing frame to
   frame.
5. Captures a **screenshot artifact** at `tools/e2e/artifacts/smoke.png`.
6. **Panel toggles** work — `C` (config) and `T` (tuning) flip the panel's
   visibility, then are restored.

Exit code: `0` all passed, `1` a check failed, `2` Playwright/Chromium missing.

## Prerequisites

Playwright is intentionally **not** in `package.json` (it's a heavy dep). Install
it once, plus the Chromium browser binary:

```bash
cd frontend
npm install                          # vite/vitest (build + preview)
npm i -D playwright                  # not committed to package.json on purpose
npx playwright install chromium      # downloads the browser binary
```

> If you prefer the smaller core package, `npm i -D playwright-core` also works —
> the script falls back to it — but you must point it at a Chromium binary
> yourself. `playwright` + `npx playwright install chromium` is the easy path.

## Run

```bash
cd frontend
npm run e2e
```

This builds the frontend, starts `vite preview` on a free port, runs the smoke
flow headless, then tears everything down.

### Options (env vars)

| Var                    | Default | Meaning                                           |
| ---------------------- | ------- | ------------------------------------------------- |
| `E2E_BASE_URL`         | (unset) | Test an already-running server; skip build/preview. e.g. `http://localhost:3000` |
| `E2E_HEADED=1`         | off     | Launch a visible browser window to watch it.      |
| `E2E_SKIP_BUILD=1`     | off     | Reuse an existing `dist/` (skip `vite build`).     |
| `E2E_FLIGHT_MS`        | 2500    | How long to hold throttle before asserting climb. |
| `E2E_BOOT_TIMEOUT_MS`  | 30000   | Max wait for wasm init.                            |

Examples:

```bash
# point at the dev server you already have running
E2E_BASE_URL=http://localhost:3000 npm run e2e

# watch it fly in a real window
E2E_HEADED=1 npm run e2e
```

## CI

```bash
cd frontend
npm ci
npm i -D playwright && npx playwright install --with-deps chromium
npm run e2e
```

The screenshot at `tools/e2e/artifacts/smoke.png` is a useful CI artifact to
upload on failure.

## Island FPS benchmark

Install Playwright and the full Chromium binary as above. From the repository root run
`npm --prefix frontend run build` followed by `node tools/e2e/fps.mjs`.
The benchmark starts its own loopback preview and fresh Chromium profile. On macOS
it requests Metal. Check the reported WebGL renderer and drawing buffer before
comparing results.

Each view gets four seconds to warm up and ten seconds of sampling. The first
uses the launch view. The second moves the camera on an 85 m orbit at 32 m
altitude while the simulation continues. FPS counts intervals between completed
JavaScript render calls. Median and p95 values are milliseconds. This measures
the application's render cadence and includes browser scheduling. It cannot
establish uncapped GPU throughput or physical display presentation time.
