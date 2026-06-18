# JS→Rust Migration Candidates

> Maintained by the autonomous code-health loop. Human decision required before any port.
> See §6a in `AUTONOMOUS_LOOP_PROMPT.md` for the gate + cost framing.
> Last updated: 2026-06-18 (broadened-wave 2 — groundH-sampler SHIPPED).

## Ranked candidates (highest value/risk ratio first)

| Rank | Slug | Module | Path:line | Why Rust fits | Expected benefit | Cost/risk | WASM-boundary impact | Decision |
|------|------|--------|-----------|---------------|-----------------|-----------|----------------------|----------|
| 1 | `groundH-sampler` | world-layout | `frontend/src/world-layout.js:61–69` | Pure bilinear interpolation on Float32Array heightmap. Called O(n_assets×5) at layout build. Deterministic, zero three.js coupling. Already benchmarked (perf-world-layout-groundH unit, wave-5). | 2–5× faster layout build (~18 ms → ~4–9 ms median). No JS GC pressure (pure arithmetic). Aligns with existing Rust terrain data. | Low. ~15 Rust lines. Terrain grid already held in Rust sim (`heights`, `spacing_m`, `cols`, `width_m`). Adds `sample_height(x: f32, y: f32) -> f32` method on `FpvSim` struct via wasm-bindgen. | Minimal — single f32 args, f32 return. No array transfer. JS drops `groundH()` closure and calls `sim.sample_height(x, y)`. | ✅ **SHIPPED** broadened-wave 2 (`42acd96`) — cargo test 14/14, adversarial SURVIVE, WASM rebuilt |
| 2 | `resample` | world-layout-helpers | `frontend/src/world-layout-helpers.js` (extracted from world-layout.js wave-4) | Piecewise arc-length integration (subdivision walking). Pure float arithmetic, O(n_road_segments) at layout build. No three.js dependency. | Minor wall-clock win (already fast in JS). Primary benefit: consolidates procedural geometry math into Rust for eventual headless layout generation (native bake step). | Medium. Boundary needs array args (`[[x,y]]` spline points) — requires typed-array transfer or JSON serialization. Serialization cost may erase speed win. | Non-trivial: needs Float32Array (pairs) → Rust `Vec<[f32;2]>` → output Vec. Allocates on both sides of the boundary. | ⏳ Deferred — low urgency |
| 3 | `footprintOf` | world-layout-helpers | `frontend/src/world-layout-helpers.js` | Computes AABB from collider list. Pure float min/max, called at layout build. | Negligible runtime win (trivially fast in JS). Benefit only if entire collider pipeline moves to Rust. | Low–medium individually. Coupling risk: would only matter if the full collider JSON round-trip (`set_world_colliders`) is eliminated. | Same as resample — array of collider objects needs serialization. | ⏳ Deferred — bundle with collider pipeline if that ships |
| 4 | `placeColliders` | assets/_kit | `frontend/src/assets/_kit.js:1–101` | 2D rigid-body transform (cos/sin per collider) applied to each placed asset (~200–500 calls per layout). Pure, no three.js coupling. | Negligible wall-clock (current layout: 18 ms, not a bottleneck). Removes one JSON serialization hop if colliders are registered directly in Rust during layout build. | Medium–high. Collider schema (`{type, cx, cy, rx, ry, rz, yaw}`) would need Rust struct owners. All 15 asset generators would need Rust factories or JSON intermediary stays. Broader refactor than a single function. | High: would require Rust to own the full placed-object registry, not just receive final JSON. Destabilizing if done mid-loop. | ⏳ Deferred — revisit when layout pipeline is a measured bottleneck |

## Pre-work done autonomously (safe, no port)
- `frontend/src/world-layout-helpers.js` — `resample()` + `footprintOf()` extracted from world-layout.js into a clean seam (wave-4). Already testable in isolation. Reduces port cost from "extract + port" to just "port."
- `perf-world-layout-groundH` benchmark tests (wave-5) — established 18 ms baseline + regression guard. Gives a before/after number for any port.
- **groundH-sampler SHIPPED (wave 2)** — `WasmSimulation::sample_height` added to `rust/src/lib.rs`; `world-layout.js` delegates to it via `simRef.sample_height(x,y)` when a sim reference is available. The JS bilinear fallback is retained for filterlab/standalone paths.

## Cost notes (applicable to all candidates)
- **WASM rebuild:** every Rust change requires `wasm-pack build` in `rust/` to regenerate `rust/pkg/`. Build takes ~30–90 s. Frontend devs lose JS hot-reload for any code that moves to Rust.
- **Debug ergonomics:** Rust panics surface as opaque WASM traps in the browser. `console_error_panic_hook` helps but it's not as ergonomic as JS stack traces.
- **Serialization tax:** any candidate that crosses the WASM boundary with arrays pays a per-call JSON or typed-array copy. For `groundH` (single f32×2 → f32), this is zero cost. For `resample` (array of points), this is a real cost that must be measured before claiming a win.

## Owner decision prompt
> Candidate #1 (`groundH-sampler`) is the only one where cost is near-zero and the implementation is ~15 Rust lines. If layout build time matters (e.g. for a level-streaming / map-bake workflow), this is the first to green-light. All others require a measured bottleneck before they're worth the boundary complexity.
