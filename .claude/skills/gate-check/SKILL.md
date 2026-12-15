---
name: gate-check
description: Run the full green-gate before committing or merging any change in the FPV sim repo — vitest, build, e2e smoke, and (if Rust touched) cargo + WASM rebuild. Use whenever you've finished a change and need to prove it works before committing, or before merging a branch into dev. "vitest + build green" is NOT proof the app works — the e2e step is mandatory for user-facing changes.
---

# Gate check — prove a change before committing

> **Shortcut:** `scripts/gate.sh` runs this whole checklist as one command
> (auto-detects whether Rust changed → adds `cargo test` + WASM rebuild). Use
> `--full` to force Rust steps, `--quick` for a fast vitest+build-only sanity
> (not a merge gate). The manual steps below are the contract it implements —
> read them to understand *why* each step exists. In a worktree, prefer running
> the steps explicitly so paths stay inside the worktree's own tree.

Baselines as of 2026-06-21 (regression = fewer tests or any red): **frontend
vitest 4191**, **Rust 262 lib / 349 all targets**.
All commands use absolute working dirs; never `cd` away from a worktree's own tree.

## 1. Frontend tests + build (always)
```bash
cd <repo>/frontend
npm test          # vitest run — must stay green, count must not drop
npm run build     # vite build — must succeed
```

## 2. Runtime e2e smoke (REQUIRED for any user-facing change)
```bash
cd <repo>/frontend
npm run e2e       # boots own headless Chromium + vite preview on a free port; exit 0 = pass
```
Why mandatory: barrel-export breaks, dead gestures, and NaN HUDs have all passed vitest+build
while the real app was broken. The smoke test arms a drone via real input, flies it, checks
WASM init, zero console errors, panel toggles, and that `/builder` + `/maps/editor` load.
First run on a fresh machine needs: `npm i -D playwright && npx playwright install chromium`.

## 3. If Rust was touched (`rust/src/**` or `Cargo.toml`)
```bash
cd <repo>/rust
cargo test --lib                  # build/verify: ~262 inline unit tests, green
cargo test                        # MERGE GATE: all targets — also runs the 87 integration
                                  #   tests incl. validation_fingerprint. `--lib` SILENTLY
                                  #   SKIPS these — the merge gate MUST run the full `cargo test`.
wasm-pack build --target web      # rebuilds rust/pkg/ — frontend sees Rust ONLY through this
```
Then **commit `rust/pkg/*`** with the change and **re-run steps 1–2** (the built frontend must
load the new WASM). A Rust change without a committed `pkg/` rebuild is invisible to the app.
For physics/flight-feel changes also run the `physics-fingerprint` skill.

## 4. Scope sanity
```bash
git diff --stat dev
git status --short        # MUST NOT show node_modules — see the symlink trap below
```
Surprise churn in unrelated files = stop and investigate.

## node_modules symlink trap (known incident)
A worktree's `node_modules` is a **symlink** to root's install. `git add -A` commits the symlink,
which on merge clobbers root's real install with a self-symlink. **Never `git add -A`** — stage
explicit paths by name. If it slips in: `git rm --cached node_modules`, then `npm ci` to restore.
