# Dev Loop, Testing & Tooling

One canonical reference for the full FPV-sim dev workflow — from the tight
inner loop through the merge gate, pre-commit guards, browser-level
verification, and optional quality dashboards.

---

## Inner loop: `watch.sh` (scoped Rust + vitest)

Keep feedback fast while coding. Run once and leave it open:

```bash
scripts/watch.sh          # both: Rust unit tests (cargo-watch) + vitest watch
scripts/watch.sh rust     # only Rust unit tests on every save
scripts/watch.sh front    # only vitest in watch mode
```

The Rust side uses `cargo watch -x 'test --lib'` — fast because it only runs
lib-scoped unit tests (the `[profile.test] opt-level = 1` config in
`rust/Cargo.toml` also cuts the build time 2–5×). The integration goldens and
the full `cargo test` happen only at the gate.

The frontend side runs `npx vitest` (watch mode by default — no `--run`).
vitest uses the dot reporter in non-TTY environments (CI), the default reporter
in TTYs.

**Prerequisite:** `cargo-watch` must be installed once: `cargo install
cargo-watch`. Without it, `watch.sh` prints a warning and skips the Rust side.

Also available as npm scripts from `frontend/`:
- `npm run watch` — delegates to `scripts/watch.sh`
- `npm run test:watch` — vitest watch only
- `npm run test:related <files>` — `vitest related --run` (scoped to changed)
- `npm run test:changed` — `vitest run --changed HEAD`

The `watch.sh` inner loop is not a gate. Run `gate.sh` before every commit
and every merge.

---

## The green-gate: `gate.sh` contract

One command for the complete gate:

```bash
scripts/gate.sh             # auto: detect if Rust changed; run the full gate
scripts/gate.sh --full      # force Rust steps + WASM rebuild even if undetected
scripts/gate.sh --no-rust   # frontend-only (vitest + build + e2e)
scripts/gate.sh --no-e2e    # skip e2e smoke — NOT for user-facing changes
scripts/gate.sh --quick     # vitest + build only — fast sanity, NOT a merge gate
```

Also exposed as `npm run gate`, `npm run gate:quick` from `frontend/`.

### What the gate runs (in order)

**1. Rust (when `rust/src` or `Cargo.toml` is changed vs `origin/dev`):**
- `cargo test` — **all targets**, including integration goldens and the
  `validation_fingerprint` golden tests. `cargo test --lib` alone skips the
  integration goldens; always run the full `cargo test` at the gate.
- `wasm-pack build --target web` — rebuilds `rust/pkg/`. On success the gate
  reminds you to `git add rust/pkg/*`.

**2. Frontend:**
- `vitest run` (currently 4191 tests; regression = fewer or any red)
- `vite build`

**3. E2E smoke** (`npm run e2e`): headless Chromium boots the real app and
asserts the sim is alive (see [E2E smoke test](#e2e-smoke-test-playwright) below).

**4. Scope sanity:** blocks if `node_modules` is staged (the worktree symlink
trap).

### Gate economics

The gate auto-detects Rust scope by comparing `rust/src` and `rust/Cargo.toml`
against `origin/dev` (falls back to HEAD). Use `--full` to force Rust steps
on a machine without remote tracking.

`--quick` exits after vitest + build with an explicit "NOT a merge gate" banner.
It is safe for a rapid mid-session sanity check but must not replace the full
gate before a commit or PR.

### Why the physics tests are the contract

The Rust tests pin flight behavior by design. If
`test_all_presets_track_commanded_rates` or the angle-mode tests fail after a
change, the change altered flight behavior — not the test. For physics/feel
changes also run the `physics-fingerprint` skill (the goldens are global and
easy to regress silently).

---

## Pre-commit WASM-staleness guard + `install-hooks.sh`

Install once after cloning:

```bash
scripts/install-hooks.sh   # idempotent; leaves Git LFS hooks (post-commit etc.) untouched
```

This installs `scripts/check-wasm-fresh.sh` as the `pre-commit` hook. It
blocks committing Rust **production** code without a rebuilt `rust/pkg/`, because
the frontend loads physics exclusively through `rust/pkg/` (the wasm-pack
output). A stale `pkg/` silently ships old physics — this exact mistake caused
a full rebuild wave in this repo.

**Test-only edits are auto-allowed.** The guard treats changes as test-only
when every staged added/removed line falls at or after the first `#[cfg(test)]`
marker in the file (the repo convention: tests live in one `cfg(test)` module
at the bottom). `Cargo.toml` changes are always treated as production.

**Bypass when you mean it:**

```bash
SKIP_WASM_GUARD=1 git commit …    # env-var bypass
git commit --no-verify             # hook bypass
```

Fix: `cd rust && wasm-pack build --target web && git add pkg`, or run
`scripts/gate.sh --full`.

---

## E2E smoke test (Playwright)

`tools/e2e/smoke.mjs` is a self-contained end-to-end smoke test. It boots its
own headless Chromium and its own Vite preview server on a free port — it never
touches the shared MCP browser and won't collide with a dev server on `:3000`.

### What it asserts

1. The app loads and **WASM initializes** — `window.fpvSim` and
   `window.fpvRenderer` appear and the loading splash hides.
2. **No console errors** and no uncaught page errors during boot, and none after
   exercising the UI.
3. **Space arms a drone** through the real UI input path (not via
   `arm_drone()`) — proving the keyboard → flight-actions → sim flow.
4. Arming drone 0 and feeding full throttle via `set_controller_input` + direct
   `step()` calls makes the drone **gain altitude** (`position.z` climbs — up is
   `+Z` because gravity is `(0, 0, -g)` in the Rust sim).
5. **The sim loop is alive** — the physics engine keeps advancing on `step()`.
6. Captures a **screenshot artifact** at `tools/e2e/artifacts/smoke.png`.
7. **Panel toggles work** — `T` (step-response view) and `K` (keymap view)
   flip panel visibility and are restored; the console stays clean throughout.

Exit codes: `0` all passed, `1` a check failed, `2` Playwright/Chromium missing.

### Prerequisites

Playwright is intentionally not in `package.json` (heavy dep). Install once:

```bash
cd frontend
npm install                         # vite/vitest
npm i -D playwright                 # not committed to package.json
npx playwright install chromium     # downloads the browser binary
```

`playwright-core` also works as the smaller alternative, but you must point it
at a Chromium binary yourself.

### Run

```bash
cd frontend
npm run e2e
```

Builds the frontend, starts `vite preview` on a free port, runs headless, then
tears everything down.

### Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `E2E_BASE_URL` | (unset) | Test an already-running server; skip build/preview. e.g. `http://localhost:3000` |
| `E2E_HEADED=1` | off | Launch a visible browser window. |
| `E2E_SKIP_BUILD=1` | off | Reuse an existing `dist/` (skip `vite build`). |
| `E2E_FLIGHT_MS` | 2500 | How long to feed throttle before asserting climb. |
| `E2E_BOOT_TIMEOUT_MS` | 30000 | Max wait for WASM init. |

```bash
E2E_BASE_URL=http://localhost:3000 npm run e2e   # target a running dev server
E2E_HEADED=1 npm run e2e                         # watch it fly
```

### Why `step()` directly instead of `requestAnimationFrame`

Headless Chromium throttles rAF to a few Hz, which would nearly freeze the
rAF-driven physics loop. Driving the same WASM engine via
`set_controller_input` + `step()` is deterministic, fast, and CI-stable while
still exercising the real controller → PID → motors → rigid-body path.

### CI

```bash
cd frontend
npm ci
npm i -D playwright && npx playwright install --with-deps chromium
npm run e2e
```

Upload `tools/e2e/artifacts/smoke.png` as a CI artifact on failure.

---

## Browser verification recipes (`window.fpvSim` debug API)

`window.fpvSim` is the debug handle to `WasmSimulation`. It is HMR-safe —
never `import()` modules in `browser_evaluate` because Vite HMR gives a
duplicate instance with `?t=` stamps.

### Driving a flight from `browser_evaluate`

- Dispatch `KeyboardEvent`s on `window` (the input guard skips events targeting
  form fields). Keys: `WASD`/`QE` sticks, `Shift`/`Ctrl` throttle.
- **Keyboard throttle is sticky** module state — it persists across flights and
  resets. Hold `Ctrl` ~1.5 s to drain it before a new flight.
- **Arm with `fpvSim.arm_drone(0)` / `disarm_drone(0)`, not Space.** Crashes
  auto-disarm the engine and desync `main.js`'s `armed` toggle; a scripted
  Space press may re-arm instead of disarm, and re-arming **wipes the previous
  blackbox session**.
- Full-deflection keyboard flicks at 670 deg/s rates near the ground crash the
  whoop reliably. For a survivable scripted flight: throttle ~0.55 s, gentle
  250 ms flicks, ≥20 m altitude for anything aggressive.
- **State checks:** `fpvSim.get_drone_state(0)` → `{ armed, crashed,
  on_ground, position, flight_mode, airmode, … }`.

### Getting binary data out of the page

Stash base64 on `window` (`window.__x = btoa(...)`), then call
`browser_evaluate` with a `filename` under `.playwright-mcp/` (the only
writable root), and decode with Python.

### Blackbox compatibility checks

See `blackbox-format.md` for the format contract. To re-verify in the official viewer:
record a flight, export, then load the file at
<https://blackbox.betaflight.com> via the `input.file-open` element
(`document.querySelector('input.file-open').click()` then
`browser_file_upload`). A correct file shows motor/gyro traces, the stick
overlay, and a footer line like:

```
Micro Whoop 65mm : Betaflight 4.3.0 (FPVSIM) SIM | 1S (4.20V) | 1000µS (1kHz/1kHz)
```

A black canvas with an empty legend means the analyser/grapher died — check the
browser console for `getStats`/`resize` errors and read `blackbox-format.md` before
touching the encoder. The Rust test `blackbox::tests::test_export_decodes_back_exactly`
decodes the full I/P stream with a viewer-equivalent parser and asserts exact
equality — extend it whenever a field is added.

### The `verify-sim` skill

For deeper, guided browser verification of a feature or feel change, use the
`verify-sim` skill (see `.claude/skills/verify-sim/SKILL.md`). It drives the
physics deterministically via `window.fpvSim` on an isolated port that won't
disturb the `:3000` dev server.

---

## In-app perf: the debug bar

The on-screen debug bar shows render FPS, sim steps/s, sim load % (≈0.1 % at
1 kHz × 3 drones — lots of headroom), and `RC upd` (measured gamepad update
rate; idles at the browser poll rate, shows the true HID rate while a stick
moves).

---

## Filtersheet contact-sheet tool

`tools/filtersheet/sheet.mjs` bakes an N×N grid of the `/filterlab` feed,
sweeping two filter parameters, with an identical pinned pose + shader clock +
seed in every cell — so only the two swept params change. Use it to pick a
tuning by eye, then paste the winner back via the lab's **Copy as code**.

Self-contained (mirrors `tools/e2e/smoke.mjs`): builds `dist/`, boots its own
`vite preview`, and drives its own headless Chromium. Safe to run alongside a
dev server.

### Setup

Same prerequisites as the E2E smoke test (Playwright + Chromium). Install once:

```sh
cd frontend && npm i -D playwright && npx playwright install chromium
```

`sharp` is optional — if installed, you also get a single stitched `sheet.png`;
otherwise you get labeled cell PNGs + an `index.html` montage.

### Run

```sh
cd frontend
npm run filtersheet -- --mode analog --axisA snow 0 1 --axisB signalManual 0 1 --n 5
npm run filtersheet -- --mode digital --axisA cliff 0.1 0.6 --axisB signalManual 0 1 --n 5
```

| Flag | Meaning | Default |
|---|---|---|
| `--mode` | `digital` \| `analog` | `digital` |
| `--axisA <id> <min> <max>` | rows (param id + range) | required |
| `--axisB <id> <min> <max>` | columns | required |
| `--n` | grid size per axis (2–9) | `5` |
| `--signal` | fixed manual signal 0..1 (unless an axis sweeps it) | `0.9` |
| `--craft` | craft preset name | first preset |
| `--seed` / `--time` | pinned shader noise seed / clock seconds | `1` / `1000` |
| `--out` | output directory | `tools/filtersheet/artifacts` |

`signalManual` is a pseudo-param for the manual link-signal slider, so you can
sweep the whole degradation arc against any other knob (e.g. `--axisA chroma
0 6 --axisB signalManual 0 1`).

Param ids are the `id` fields of `FILTER_PARAMS` entries in
`frontend/src/fpv-filter.js`. Shared params include `distortion`, `chromaEdge`,
`vignette`, `rollingShutter`, `agcStrength`, `bloomStrength`. Analog-scope
params include `chroma`, `smear`, `scanline`, `snow`, `lineJitter`, `comet`.
Digital-scope params include `sharpen`, `bandHi`, `cliff`, `cliffWidth`,
`macro`, `blockPx`.

### Output

`tools/filtersheet/artifacts/`:
- `cells/rI_cJ.png` — one screenshot per grid cell
- `index.html` — labeled montage (open in a browser)
- `sheet.png` — single labeled grid image (only if `sharp` is installed)

### Environment variables

| Variable | Meaning |
|---|---|
| `SHEET_BASE_URL=http://localhost:3001` | Sheet an already-running server (appends `/filterlab.html`), skips build+preview. |
| `SHEET_SKIP_BUILD=1` | Reuse the existing `dist/`. |

---

## Optional quality gates & audit dashboards

These are not wired by default. Install and run them selectively before
refactor sprints or to gate a PR check. All install/run commands run from
`frontend/` unless noted.

### JS cyclomatic complexity — ESLint

ESLint is already configured (`eslint.config.js`). Add to the main rules block
to surface god-functions:

```js
'complexity': ['warn', { max: 15 }],
'max-lines-per-function': ['warn', { max: 80, skipBlankLines: true, skipComments: true }],
```

Then `npm run lint`. Known hotspots: `renderer.js` (~1 532 lines) and
`main.js` (~1 929 lines).

For a one-off HTML report before a big refactor:

```
npx plato -r -d reports/plato frontend/src/**/*.js
open reports/plato/index.html
```

### JS dead code / unused exports — `knip`

```
npm i -D knip
npx knip
```

Suggested `knip.json` in `frontend/`:

```json
{
  "entry": ["index.html", "audiolab.html", "filterlab.html", "assets.html",
            "maps/editor.html", "builder.html", "src/test-setup.js"],
  "project": ["src/**/*.js"],
  "ignoreDependencies": ["three"]
}
```

Exit code 1 on findings — usable as a hard PR gate.

### JS module dependency graph — `dependency-cruiser`

```
npm i -D dependency-cruiser
npx depcruise --include-only "^src" --output-type dot src | dot -T svg > reports/dep-graph.svg
npx depcruise --include-only "^src" --output-type err src   # CI: exits non-zero on cycles
```

With 320+ JS files and multiple Vite entry points (main, audiolab, filterlab,
mapsEditor, builder), cycle detection is worth running before large refactors.
The cruiser understands ES modules, dynamic imports, and Vite aliases.

### JS coverage — `@vitest/coverage-v8`

```
npm i -D @vitest/coverage-v8
```

Add to `vitest.config.js`:

```js
coverage: {
  provider: 'v8',
  reporter: ['text', 'html', 'lcov'],
  reportsDirectory: '../reports/coverage',
  thresholds: { lines: 70, branches: 60, functions: 70, statements: 70 },
},
```

Run: `npx vitest run --coverage`. Thresholds cause a non-zero exit on
regression, making this a hard CI gate. The `reports/coverage/` HTML shows
which files need attention. Use `lcov.info` for IDE integration.

### Bundle / asset size — `rollup-plugin-visualizer`

```
npm i -D rollup-plugin-visualizer
```

Add to `vite.config.js` plugins:

```js
import { visualizer } from 'rollup-plugin-visualizer';
visualizer({ filename: '../reports/bundle-vis.html', open: false, gzipSize: true }),
```

The three.js vendor chunk is ~163 kB gzip (documented in `vite.config.js` with
a `chunkSizeWarningLimit: 700`). CI size gate: `find dist -name "*.js" -size
+500k` fails if any chunk exceeds that threshold.

### Rust lints — `clippy`

Already available, just not enforced:

```bash
cd rust
cargo clippy --all-targets -- -D clippy::correctness -W clippy::perf
```

Suggested deny-list in `rust/src/lib.rs`:

```rust
#![deny(clippy::correctness)]
#![warn(clippy::perf, clippy::style)]
```

### Rust coverage — `cargo-llvm-cov`

(`cargo-tarpaulin` is macOS-unsupported; `cargo-llvm-cov` works on macOS.)

```bash
cargo install cargo-llvm-cov       # one-time
cd rust
cargo llvm-cov --lib --lcov --output-path ../reports/rust-coverage.lcov
cargo llvm-cov report --html --output-dir ../reports/rust-coverage/
```

### WASM size breakdown — `cargo-bloat`

`opt-level = "s"` and `lto = true` are already set in the release profile.
`cargo-bloat` shows whether any function is punching above its weight:

```bash
cargo install cargo-bloat
cd rust
cargo bloat --release --target wasm32-unknown-unknown --crates
```

### Git churn (no new dep)

Files that change most frequently are highest-ROI refactor targets:

```sh
git log --name-only --format='' --since='6 months ago' dev -- 'frontend/src/*.js' \
  | grep '\.js$' | sort | uniq -c | sort -rn | head -20
```

Cross this list with the plato complexity table to find "hot and complex" files.

For a visual survival-curve audit: `pip install git-of-theseus && git-of-theseus-analyze .`.

### Aggregated `quality` command

Once tools are installed, wire them in `frontend/package.json`:

```json
"quality": "npm run lint && npx knip --reporter compact && npx vitest run --coverage && npx depcruise --include-only '^src' --output-type err src",
"quality:report": "npm run quality && npx plato -r -d ../reports/plato src/**/*.js"
```

Priority order for adoption:

| # | Tool | Value |
|---|---|---|
| 1 | `@vitest/coverage-v8` + thresholds | Hard CI gate; zero new prod deps |
| 2 | ESLint `complexity` rule | Free; surfaces god-functions immediately |
| 3 | `knip` | Finds dead exports; small install, high signal |
| 4 | `dependency-cruiser` | Cycle detection + architecture graph |
| 5 | `cargo clippy --deny correctness` | Free; prevents Rust correctness bugs in WASM |
| 6 | `cargo-llvm-cov` | Rust coverage; complements JS side |
| 7 | `rollup-plugin-visualizer` | Bundle size; add when chunk growth is a concern |
| 8 | Git churn script | Architecture intelligence; free; run before refactor sprints |

---

## Relationship to `.claude/skills`

Three skills wrap the testing and verification workflows. Reference them rather
than duplicating their step lists:

- **`gate-check`** (`.claude/skills/gate-check/SKILL.md`) — runs the full
  green-gate (`vitest` + `build` + `e2e smoke` + `cargo` + WASM rebuild) and
  reports results. Use before committing or merging any change. "vitest + build
  green" is **not** proof the app works — the e2e step is mandatory for
  user-facing changes.

- **`verify-sim`** (`.claude/skills/verify-sim/SKILL.md`) — browser-verifies a
  feature or feel change using Playwright against the live app's `window.fpvSim`
  debug hooks on an isolated port. Use when a change is user-facing or
  feel-related and the e2e smoke test alone is not enough.

- **`physics-fingerprint`** (`.claude/skills/physics-fingerprint/SKILL.md`) —
  checks that a Rust physics or tuning change didn't unintentionally alter
  flight behavior across the drone fleet, using the `vibe_trace` diagnostic and
  the `validation_fingerprint` golden tests. Use after any change to
  `rust/src/` physics, motor/ESC model, filters, or PID/tuning. Explains how to
  re-pin goldens when a change is intentional.
