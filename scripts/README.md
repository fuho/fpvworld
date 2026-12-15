# scripts/ — dev-loop helpers

One-command wrappers around the FPV-sim dev loop. All are plain Bash (macOS
Bash 3.2 compatible) and safe to run from anywhere in the repo.

| Script | What it does |
|---|---|
| `gate.sh` | The full green-gate as one command — vitest, build, e2e, and (auto-detected) Rust `cargo test` + WASM rebuild. The canonical pre-commit / pre-merge check. |
| `watch.sh` | Tight inner-loop feedback: re-runs scoped tests on every save (Rust unit tests via cargo-watch + vitest watch). Keep the heavy `gate.sh` for the final check. |
| `check-wasm-fresh.sh` | Pre-commit guard: blocks committing Rust **production** code without a rebuilt `rust/pkg/` (test-only edits are auto-allowed). Installed as the `pre-commit` hook. |
| `install-hooks.sh` | Installs the git hooks (the WASM guard). Run once after cloning. Leaves the Git LFS hooks untouched. |

## Quick start (after clone)

```bash
scripts/install-hooks.sh        # one-time: install the WASM-staleness pre-commit guard
```

## Everyday use

```bash
scripts/watch.sh                # while coding: scoped tests re-run on save
scripts/gate.sh                 # before commit: auto-scoped full gate
scripts/gate.sh --quick         # fast vitest+build sanity (NOT a merge gate)
scripts/gate.sh --full          # force Rust steps + WASM rebuild even if undetected
```

Also exposed as npm scripts from `frontend/`: `npm run gate`, `npm run gate:quick`,
`npm run watch`, `npm run test:watch`.

## The WASM-staleness guard

The frontend sees the Rust physics core **only** through `rust/pkg/` (the wasm-pack
output). Committing a Rust production change without rebuilding `pkg/` silently
ships the old physics — a mistake that has cost a full rebuilt work-wave here. The
`pre-commit` guard blocks exactly that, while letting test-only Rust edits through
(it treats changes confined to a file's bottom `#[cfg(test)]` module as test-only).

Bypass when you really mean it: `SKIP_WASM_GUARD=1 git commit …` or `git commit --no-verify`.
