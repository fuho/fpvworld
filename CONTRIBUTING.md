# Contributing

Short onramp for developers working on this codebase. For deeper context on each
topic, follow the linked skills and docs.

---

## Branch & commit conventions

- **Branch off `dev`**, not `master`. `dev` is the integration branch; `master`
  tracks stable releases.
- **Commit each logical unit** — one concern per commit, not one giant squash at
  the end. Message format: lead with *why*, not what. `fix gate detection: guard
  nextGate===0 to prevent infinite loop` beats `fix bug`.
- **Never push.** The repo owner controls what goes to `origin`. Finish your work,
  leave it on your local branch, and let the owner push.

Agent branches follow the pattern `auto/<slug>` and live in sibling worktrees
(`../oc_*_wt/<slug>`). See [Worktree/merge safety](#worktreemerge-safety) below.

---

## The green-gate before commit or merge

**Full procedure:** [`.claude/skills/gate-check/SKILL.md`](.claude/skills/gate-check/SKILL.md)
and [`docs/dev/dev-loop-and-testing.md`](docs/dev/dev-loop-and-testing.md).

**Quick reference** (the `scripts/gate.sh` one-liner runs this automatically):

| Step | Command | When required |
|------|---------|---------------|
| Frontend tests | `cd frontend && npm test` | Always |
| Frontend build | `cd frontend && npm run build` | Always |
| e2e smoke | `cd frontend && npm run e2e` | Any user-facing change |
| Rust unit tests | `cd rust && cargo test --lib` | Rust changed |
| Rust all targets | `cd rust && cargo test` | **Merge gate** — do not skip |
| WASM rebuild | `cd rust && wasm-pack build --target web` | Rust changed |

Baselines (2026-06-21): **vitest 4191 · Rust lib 262 · all targets 349**.
A regression is any red or a count drop.

> `vitest + build green` is not proof the app works. The e2e step is mandatory
> for user-facing changes. `cargo test --lib` silently skips integration goldens
> — the merge gate **must** run the full `cargo test`.

---

## WASM staleness rule

The frontend loads physics only through `rust/pkg/`. After any change to
`rust/src/**` or `Cargo.toml`:

```bash
cd rust
wasm-pack build --target web   # regenerates rust/pkg/
```

Then **commit `rust/pkg/*`** alongside the source change. A Rust edit committed
without a matching `pkg/` rebuild ships stale physics — the app silently runs
the old binary.

After rebuilding, re-run the frontend gate (steps 1–2 above) against the new
WASM.

---

## Physics-change discipline

Physics changes are **global feel changes** — they affect every drone, not just
the one you targeted.

**Full procedure:** [`.claude/skills/physics-fingerprint/SKILL.md`](.claude/skills/physics-fingerprint/SKILL.md)
and [`docs/dev/physics-internals.md`](docs/dev/physics-internals.md).

After any edit to `rust/src/physics/**`, motor/ESC model, filters, or PID tuning:

1. Run the fingerprint goldens: `cargo test --test validation_fingerprint -- --nocapture`
2. Run `vibe_trace` on the cinewhoop to confirm no limit-cycle regression.
3. If the diff is **intentional**, re-pin the golden literals and say so in the
   commit message. If it is unexpected, investigate before committing.

Do not merge a feel change without a green fingerprint run.

---

## Worktree/merge safety

**Full procedure:** [`.claude/skills/merge-agent-branch/SKILL.md`](.claude/skills/merge-agent-branch/SKILL.md).

Key rules:

- **Verify the merge-base** before merging an agent branch — `isolation:worktree`
  can branch from the repo's initial commit instead of `dev`.
- **Never `git add -A`** in a worktree. The worktree's `node_modules` is a
  symlink; staging it clobbers root's real install on merge.
- Merges are **serial** — never two concurrent merges into `dev`.
- Re-run the full gate on `dev` *after* the merge (integration can surface
  conflicts that per-branch tests missed).

---

## Where docs live

Project documentation index: [`docs/README.md`](docs/README.md).

| Topic | Location |
|-------|----------|
| Dev loop & testing | `docs/dev/dev-loop-and-testing.md` |
| Physics internals | `docs/dev/physics-internals.md` |
| Drone specs | `docs/research/drones.md` |
| Roadmap | `ROADMAP.md` |
| Changelog | `CHANGELOG.md` |
| Auto-loop run records | `docs/auto-loop/` |
| Sprint history | `docs/history/` |
