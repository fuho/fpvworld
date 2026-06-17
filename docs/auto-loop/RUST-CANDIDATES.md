# JS → Rust Migration Candidates (DECISION DOC — owner decides each move)

> The loop populates this; the **owner** approves every migration. Bulk/large-swath ports are
> NEVER kicked off autonomously (see `/AUTONOMOUS_LOOP_PROMPT.md` §6a). Scoped Rust *fixes* are
> fine under the normal gate — this file is only for moving functionality across the boundary.
>
> Add a one-line pointer under the LEDGER's "Flags for human" whenever a row is added.

## How to read the columns
- **Benefit**: perf / single-source-of-truth / correctness gain expected.
- **Cost & risk**: effort, blast radius, and what breaks.
- **Boundary impact**: JS↔WASM marshalling/serialization cost, build time, debuggability,
  and loss of JS hot-reload (the owner's dev workflow). State honestly; do not undersell.
- **Verdict**: pending / recommended / not-worth-it — with the one-line reason.

| Rank | Module (`path:line`) | What it does | Why it fits Rust | Benefit | Cost & risk | Boundary impact | Verdict |
|------|----------------------|--------------|------------------|---------|-------------|-----------------|---------|
| _ | _(first discovery pass to populate)_ | | | | | | pending |

## Notes
- Strong a-priori candidates to investigate first (pure, deterministic, geometry/numeric,
  adjacent to the existing Rust sim which already owns colliders): procedural generation in
  `world-layout.js` / `frontend/src/assets/*`, and any physics/math/collision helpers in JS.
- Poor candidates: UI/DOM/three.js glue, rapidly-changing code, anything crossing the boundary
  with large/frequent per-frame payloads (serialization can erase the win).
