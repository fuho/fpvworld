# Tooling Recommendations: Code-Quality Measurement

> Scope: Rust sim core (`rust/`) + vanilla-JS / three.js frontend (`frontend/src/`) + vitest.
> ESLint, Prettier, and vitest are already wired. All install/run commands run from `frontend/`.

---

## 1. JS Complexity / Maintainability Hotspots

### `eslint` — `complexity` rule (zero new deps)

What it measures: cyclomatic complexity per function. Functions above the threshold are
flagged at lint time, so the gate is automatic.

Why it fits: ESLint is already configured (`eslint.config.js`). `renderer.js` (1 243 lines)
and `main.js` (1 181 lines) are the known god-files. A threshold of 15 will surface the worst
offenders without drowning in noise.

Add to `eslint.config.js` inside the main rules block:

```js
'complexity': ['warn', { max: 15 }],
'max-lines-per-function': ['warn', { max: 80, skipBlankLines: true, skipComments: true }],
```

Then run: `npm run lint -- --rule 'complexity: [warn, 15]'` (or just `npm run lint` once wired).

Output: inline lint warnings with file + line; pipe to `eslint --format json > reports/complexity.json` for CI.

### `plato` — visual complexity dashboard (optional, for one-off audits)

What it measures: cyclomatic complexity, maintainability index, LOC trends — per file and
per function — rendered as an HTML report.

Why it fits: One-shot audit before a big refactor. Gives a ranked table of worst files so you
know which to split first.

Install + run (from repo root):

```
npx plato -r -d reports/plato frontend/src/**/*.js
open reports/plato/index.html
```

Output: `reports/plato/` (HTML dashboard). Not wired to CI — run ad hoc before sprints.

---

## 2. JS Module Dependency Graphs / Cycles

### `dependency-cruiser`

What it measures: import/require graph, detects cycles, orphaned modules, rule violations.
Outputs SVG graph or JSON.

Why it fits: With 260 JS files and multi-entry-point Vite config (main, audiolab, filterlab,
mapsEditor, builder), cycles are a real risk. `dependency-cruiser` understands ES modules,
dynamic imports, and Vite aliases — it can resolve `@wasm` to `../rust/pkg`.

Install: `npm i -D dependency-cruiser` (inside `frontend/`)

Generate graph:
```
npx depcruise --include-only "^src" --output-type dot src | dot -T svg > reports/dep-graph.svg
```

Cycle check (CI gate):
```
npx depcruise --include-only "^src" --output-type err src
```

Config file `.dependency-cruiser.cjs` in `frontend/` can encode project-specific rules
(e.g., "maps-editor must not import from audiolab").

Output: SVG graph at `reports/dep-graph.svg`; `err` format exits non-zero on violations.

---

## 3. JS Dead Code / Unused Exports

### `knip`

What it measures: unused exports, unused files, unused dependencies, unresolved imports —
across the whole project graph, not just within a single file.

Why it fits: This is exactly what the auto-loop was hunting manually (removing dead exports
and unused constants). `knip` understands Vite multi-entry configs and ES modules. It reads
`vite.config.js` entries as roots and traces what is reachable.

Install: `npm i -D knip` (inside `frontend/`)

Run: `npx knip`

Config (`knip.json` in `frontend/`):

```json
{
  "entry": ["index.html", "audiolab.html", "filterlab.html", "assets.html",
            "maps/editor.html", "builder.html", "src/test-setup.js"],
  "project": ["src/**/*.js"],
  "ignoreDependencies": ["three"]
}
```

Output: table of dead exports/files to stdout; `--reporter json > reports/knip.json` for CI.
Exit code 1 on findings, so it can gate a PR check.

---

## 4. Bundle / Asset Size

### `rollup-plugin-visualizer` (vite-compatible)

What it measures: per-chunk and per-module byte sizes after tree-shaking and minification,
rendered as a sunburst / treemap HTML report.

Why it fits: Vite already uses Rollup internally. The three.js vendor chunk is 163 kB gzip
(documented in `vite.config.js`). This plugin lets you verify that budget isn't growing and
pinpoints which modules inside a chunk are heaviest. WASM output from `rust/pkg` will also
show up once imported.

Install: `npm i -D rollup-plugin-visualizer` (inside `frontend/`)

Add to `vite.config.js`:

```js
import { visualizer } from 'rollup-plugin-visualizer';

plugins: [
  // ... existing middleware plugins ...
  visualizer({ filename: '../reports/bundle-vis.html', open: false, gzipSize: true }),
],
```

Run: `npm run build` — report appears at `reports/bundle-vis.html`.

CI size gate: add a `build:size-check` script that fails if the `dist/` output of any chunk
exceeds a threshold using `find dist -name "*.js" -size +500k`.

---

## 5. Coverage Trend (vitest)

### `@vitest/coverage-v8`

What it measures: line/branch/function coverage per source file; enforces thresholds.

Why it fits: vitest is already the test runner. The v8 provider needs zero Babel/Istanbul
instrumentation — it uses V8's native coverage, which is fast and accurate for pure-JS.
The threshold config makes CI fail when coverage regresses.

Install: `npm i -D @vitest/coverage-v8` (inside `frontend/`)

Add to `vitest.config.js`:

```js
test: {
  // ... existing config ...
  coverage: {
    provider: 'v8',
    reporter: ['text', 'html', 'lcov'],
    reportsDirectory: '../reports/coverage',
    thresholds: {
      lines: 70,
      branches: 60,
      functions: 70,
      statements: 70,
    },
  },
},
```

Run: `npx vitest run --coverage`

Output: `reports/coverage/` (HTML report + `lcov.info` for IDE integration).

The threshold block causes `vitest` to exit non-zero if coverage drops below the floor,
making it a hard CI gate. Start at 70/60 and ratchet up as coverage grows.

---

## 6. Rust Quality

### `clippy` (lints) — already available, just not enforced

What it measures: 700+ Rust lints including correctness, performance, and style. Key lint
groups: `clippy::pedantic` (API clarity), `clippy::perf` (avoidable allocations).

Why it fits: The Rust core (`rust/src/`) is a cdylib + rlib — clippy works on both targets.
There is no existing `#![deny(clippy::...)]` guard.

Run (from `rust/`): `cargo clippy --all-targets -- -D clippy::correctness -W clippy::perf`

Suggested deny-list to add to `rust/src/lib.rs`:

```rust
#![deny(clippy::correctness)]
#![warn(clippy::perf, clippy::style)]
```

### `cargo-llvm-cov` (Rust coverage)

What it measures: LLVM-instrumented line/region/branch coverage for the Rust library
(the `rlib` target running native tests in `rust/tests/`).

Why it fits: `cargo-tarpaulin` is macOS-unsupported; `cargo-llvm-cov` works on macOS
and generates LCOV output consumable by the same coverage viewer as the JS side.

Install: `cargo install cargo-llvm-cov` (one-time; binary goes in `~/.cargo/bin/`)

Run (from `rust/`):
```
cargo llvm-cov --lib --lcov --output-path ../reports/rust-coverage.lcov
cargo llvm-cov report --html --output-dir ../reports/rust-coverage/
```

### `cargo-bloat` (WASM size breakdown)

What it measures: which functions / crates contribute most to the `.wasm` binary size.

Why it fits: The WASM blob in `rust/pkg/` directly affects load time. `opt-level = "s"` and
`lto = true` are already set — `cargo-bloat` shows whether any function is punching above
its weight after optimization.

Install: `cargo install cargo-bloat`

Run (from `rust/`):
```
cargo bloat --release --target wasm32-unknown-unknown --crates
```

Output: table of crate-level size contributions to stdout.

---

## 7. Cross-Cutting Code Health Over Time (Churn Analysis)

### Git churn script (no new dep)

What it measures: files that change most frequently across commits — the intersection of
"high churn + large size" predicts where bugs cluster and where refactors pay off most.

Why it fits: The codebase has a rich git history. A simple `git log` + `sort` pipeline gives
the same signal as `code-maat` without a Java runtime dependency.

Add to `package.json` scripts (root or `frontend/`):

```json
"churn": "git log --name-only --format='' dev | sort | uniq -c | sort -rn | head -30"
```

Run: `npm run churn` (from repo root, adjust path filter if wanted):

```sh
git log --name-only --format='' --since='6 months ago' dev -- 'frontend/src/*.js' \
  | grep '\.js$' | sort | uniq -c | sort -rn | head -20
```

Cross this list with the plato complexity table to find "hot and complex" files — those
are the highest-ROI refactor targets.

### `git-of-theseus` (optional, for visual trend)

What it measures: how much of each file or module survives over time (survival curves),
revealing organic growth vs. complete rewrites.

Why it fits: useful as a one-off audit every few months to see if refactors actually reduced
technical debt or just shuffled code around.

Install: `pip install git-of-theseus`

Run: `git-of-theseus-analyze . --outdir reports/theseus && git-of-theseus-stack-plot reports/theseus/*.json`

---

## 8. Aggregated `npm run quality` Command

Wire all non-build checks into one command in `frontend/package.json`:

```json
"quality": "npm run lint && npx knip --reporter compact && npx vitest run --coverage && npx depcruise --include-only '^src' --output-type err src",
"quality:report": "npm run quality && npx plato -r -d ../reports/plato src/**/*.js"
```

And in `rust/` (via a shell script or Makefile target):

```sh
cargo clippy --all-targets -- -D clippy::correctness -W clippy::perf \
  && cargo llvm-cov --lib --html --output-dir ../reports/rust-coverage/ \
  && cargo bloat --release --target wasm32-unknown-unknown --crates
```

A top-level `package.json` (repo root) can then expose:

```json
"quality": "cd frontend && npm run quality && cd ../rust && cargo clippy --all-targets -- -D clippy::correctness"
```

CI gate: `npm run quality` exits non-zero on lint errors, knip findings, coverage regression,
or dependency cycles. `quality:report` generates all HTML dashboards for local review.

---

## Priority Order (adopt top-to-bottom)

| # | Tool | Value delivered |
|---|------|----------------|
| 1 | `@vitest/coverage-v8` + thresholds | Hard CI gate; trend tracking with zero new prod deps |
| 2 | `eslint complexity` rule | Free (already have ESLint); immediately surfaces god-functions in renderer.js/main.js |
| 3 | `knip` | Finds dead exports the loop hunted manually; small install, high signal |
| 4 | `dependency-cruiser` | Cycle detection + import-rule enforcement; SVG graph for architecture reviews |
| 5 | `cargo clippy --deny correctness` | Free; prevents Rust correctness bugs reaching WASM |
| 6 | `cargo-llvm-cov` | Rust coverage; complements JS coverage for the full stack view |
| 7 | `rollup-plugin-visualizer` | Bundle size visibility; add when WASM/three chunk growth becomes a concern |
| 8 | Git churn script | Architecture intelligence; free; run before each refactor sprint |

**If you adopt one thing first:** add `@vitest/coverage-v8` with thresholds — it gates
regressions automatically, needs no new mental model, and the `reports/coverage/` HTML
shows which files need test attention, driving the rest of the quality work organically.
