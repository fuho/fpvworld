# World Studio v2 · vertical slice

Use **World Studio** in the classic map editor header, or open `/maps/editor?v2` on a running build. The classic editor link opens v2 separately so a classic document stays intact. The reverse link navigates away. Download a recipe before leaving v2. Edits live in memory until saved.

## Five-minute tour

1. Start with valley seed 42. Aerial shows the drainage network. Valley frames a bridge. Street chooses a long occupied road. Grove moves down among trees. Drag to orbit, right drag to pan and scroll to zoom.
2. Select Water and inspect Flow. Adjust rainfall and erosion passes. A gray height preview updates after batches of at most four passes. Return to Landscape to see the wet surface. Terrain exposes the frame, relief and expert weathering controls.
3. In Towns, view Suitability, select Add, then click a bench. Move uses the next click. Select a numbered pin to change its kind, population, local rate, style, radius or preference for reusing roads. Lock protects the location against move and remove. Suggest retains locks and fills remaining automatic slots. Growth is global. At zero, development disappears.
4. In Paint, choose gravel or meadow, then drag. Surface paint changes the shader immediately. Erase removes surface paint. Raise, lower, uplift, erosion, forest, moisture and no-build are upstream edits applied at release. Undo removes a whole stroke. Save recipe and Open round-trip the sparse controls and strokes.
5. Test Fly starts the existing Cinelog35 simulation on a street with a first-person camera and a ground-following throttle assist. W/S adjusts desired clearance, A/D turns and arrows pitch and roll. Escape restores the editor. The assist samples terrain beneath the craft. It does not anticipate buildings, water or elevated bridge decks. Climb manually before crossing those.

## Build and verification

Run from the repository root with the project's frontend dependencies, wasm-pack and Playwright Chromium installed. Both browser tests use Vite preview on loopback with port 0 and close their own server and browser.

```sh
(cd rust && cargo test)
(cd rust && cargo test --lib benchmark_default_genesis -- --nocapture)
wasm-pack build --target web rust
(cd frontend && npm test && npm run build)
node tools/e2e/world-studio.mjs
node tools/e2e/world-studio.mjs --profile
node tools/e2e/land-use.mjs
```

- Rust passed 369 tests, including 11 in world_gen. Checks cover repeatability across batch sizes, a synthetic level lake and outlet, nonascending receiver chains on flats, steepest descent on open slopes, mass at outlets, resistance, wind conservation, grade, bridge endpoints, deck elevations and water clearance, exclusion masks, zero growth, island tunnel proposals, extreme recipes and mesh-aligned contacts.
- The standalone native test-profile timing was 83.0 ms for genesis and 10.9 ms for the plan. The default produced 4 sites, 10 roads, 5 bridges, 55 houses and 4,066 trees. Timings are observations, with no machine-specific pass threshold.
- wasm-pack completed with its local tool fallback. The generated web package includes the existing physics module and the new generator. Vite reported 547 kB uncompressed WASM. Vitest passed 4,569 tests across 183 files. Production bundling, scoped ESLint and formatting checks passed.
- Playwright exercised the production route, actual keyboard flight, paint undo/redo, site placement, movement, locking, style, growth, save/load, re-suggestion, a no-build mask, sculpting, an island rebuild and navigation to the classic editor. The separate classic land-use suite passed its preview, apply, undo, redo, save, reopen, Test Fly and custom race checks.

## Measurements

The [main run](screens/metrics.json) used Chromium 149.0.7827.55, ANGLE Metal on an Apple M5 Max, a 1280 × 800 viewport and DPR 1. The editor uses part of that viewport. Flight uses the whole canvas. Warm samples measure requestAnimationFrame intervals, including work on the page. Three's counters describe the visible pass, excluding one-time shadow rendering. Measurements do not establish GPU execution time or guarantee a minimum on integrated graphics.

|View|Intervals|Mean fps|Median ms|p95 ms|Worst ms|Draws|Triangles|
|---|---:|---:|---:|---:|---:|---:|---:|
|Aerial|120|60.01|16.7|17.3|17.6|52|321,930|
|FPV|150|60.00|16.7|17.3|17.7|44|424,614|
|FPV with Chrome 4× CPU slowdown|300|60.01|16.7|17.5|17.7|44|424,614|

The normal flight moved 6.83 m horizontally, starting at 1.16 m above terrain and ending at 0.97 m without crashing. The [separate profile](screens/profile.json) covered approximately 19 m and ended at 1.05 m. CPU throttling leaves the same GPU in place. A first change to Valley originally produced a 33 ms frame. A one-pixel scissored warmup now submits nearby foliage during aerial bakes. In the final profile, 90 intervals spanning each of the four view switches averaged 59.96–60.00 fps, with a worst interval of 17.8 ms. The HUD uses a short rolling window and can dip during baking and screenshot capture. A sustained run on an ordinary laptop remains an acceptance test.

|Operation|Worker ms|Request to scene replacement ms|
|---|---:|---:|
|Valley, first request, eight erosion passes|115|220|
|Add fifth site|13|77|
|Move fifth site|14|83|
|Switch edited world to island|71|111|

Worker timing starts after WASM initialization. Scene replacement includes queueing, transfer and Three object construction, before presentation. Ten gravel pointer moves took 15.2–19.8 ms to the next animation callback. Both painting and surface undo/redo left the worker revision unchanged. The five-site recipe with a stroke was 950 bytes. No serialized mesh, heightfield or simulator snapshot was needed.

## Visual review

I inspected all seven final captures. Problems found in earlier captures included indistinct road paint, similar façades, oversized hillside streams and a bridge detached from its approach. Keeping the winning graph edge fixed the last issue. A signed zero in the previous direction reconstruction could turn an axial crossing into a diagonal one.

|Capture|Findings|
|---|---|
|[Aerial](screens/aerial.jpg)|The valley, upper lake, connected villages and gradient from conifer ridges to broadleaf banks read at once. The square limits of the world are visible.|
|[Valley](screens/valley.jpg)|The main deck now joins both graded approaches. Piers, guardrails and the small tributary crossing are legible. D8 banks and some bends reveal the grid.|
|[Street](screens/street.jpg)|Foundations extend into the hill. Sills, doorways, shutters, steps and fences give useful scale. Tall bases and steep stair runs on sloping lots need better terracing.|
|[Grove](screens/grove.jpg)|Lean, uneven crown clusters, near grass and pigment variation work. The crowns still read as faceted masses and individual leaves are absent.|
|[FPV](screens/fpv.jpg)|The HUD reads 1.0 m AGL and the asphalt, shoulders, porch posts and roadside fences are visible. Markings soften at shallow angles.|
|[Suitability](screens/sites.jpg)|Five pins stay legible on the high-contrast field. A locked fifth site retains its settings through save/load.|
|[Island](screens/island.jpg)|The shore and elevated lake are distinct. Carrying manually fixed valley centers into mountainous terrain left just one house and conspicuous cuts. Use Suggest after reframing.|

## Implementation boundaries and next milestones

1. **Validate the frame budget on a second GPU.** The current square is 1,024 m per side at 4 m spacing. Trees use 256 m tiles and two instanced geometry levels at 335 m with hysteresis. Grass fades by 108 m. Introduce distance-morphed terrain tiles, smaller vegetation cells, dithering and octahedral impostors before increasing the domain. Test several minutes of rapid turns, dense forests and edits on integrated graphics, recording GPU timings and memory.
2. **Make streets vehicle-ready.** This slice uses relative geological ticks, a static full-spill drainage solution, normalized rainfall and a suitability-weighted frontage budget. It does not simulate calendar time, seasonal lake storage, channel migration, branching bars, an economy or cadastral lots. The Dijkstra graph prices wet spans and grades. It has two road widths, one pier-supported deck family and a surface route around expensive ridges. Extend it with curvature, uphill feasibility, independent bridge approaches and a constrained earthwork budget. The default centerline grade regression allows 16.1% including tolerance. Incompatible close deck anchors can exceed that on other recipes. Validate wheel paths and the underside of each span.
3. **Prove bore physics before routing vehicles through tunnels.** Island seed 1 exercises costed ridge proposals. Only the count is exposed in the editor. There is no cutout or flyable bore. Follow the portal and z-aware contact design in [the architecture](02-architecture.md) and add both roof-landing and bore-passage tests.
4. **Increase near detail.** Add a bank refinement strip and explicit flow textures. Replace simple rectangular house modules with subdivided wings, terraced yards and a trim atlas. Current collisions cover trunks, foundation and wall boxes, approximate pitched roofs, bridge decks, beams and piers. Fences, porch details, chimneys and leaves are decorative. Surface paint changes appearance. It does not relocate trees or add physical friction.
5. **Carry recipes into races.** Test Fly uses the same scene, the existing physics simulation, matched ground and water triangles and generated colliders. V2 has no gate-authoring or Send to Race action. Classic courses still use their original export flow. Version the runtime recipe and reconstruct the v2 scene in the race loader before offering export. Add a parity test for both graphics and contacts.
6. **Refine invalidation.** The worker caches completed hydrology. A site or habitat change reruns ecology through layout and replaces the batches. Sculpting currently replays the upstream terrain too. Cache pre-sculpt cover, reuse unchanged instance buffers and limit paint uploads to affected regions. The main thread still constructs assets synchronously at bake time.

See [research and decisions](01-research.md) and [the recipe and runtime design](02-architecture.md) for the intended extensions.


---

## Pass 2 — Smooth Rivers, Tunnels, Crisp Roads, Branching Foliage & Main-Sim Parity

Completed and verified across Rust (`cargo test`: 286 unit + integration suites), Vitest (184 files / 4,572 tests), `wasm-pack`, `vite build`, `tools/e2e/world-studio.mjs`, and `tools/e2e/pilot.mjs` (`gamemode`, `menu`, `courses`).

### What Changed
- **Smooth spline rivers, water shader & horizon framing**: Traced contiguous river reaches with smooth discharge-scaled ribbons and flow-animated water; added distant misty alpine horizon framing for valley maps and seamless surrounding ocean for islands; switching `Setting` preserves locked town pins and re-suggests unlocked ones.
- **End-to-end flyable & drivable tunnels** (`Island tunnel preset` / seed 1): Costed ridge tunnels carve clean shader portal cutouts with stone portals, wing walls, rib-vaulted interior liners, and warm ceiling/wall guide lights. Z-aware Rust contact queries distinguish interior bore flight from mountain-roof landings (proven by Rust roof+bore landing tests and a full Playwright bore flythrough with `crashed: false`).
- **Crisp road ribbons & multi-wing architecture**: Terrain-conforming road ribbons with sharp asphalt markings, village sidewalks, streetlamps, bridge abutment extensions, and corrected `solidBox` height/depth collider conversion (`course.test.js` regression pinned).
- **Branching trees & eye-level understory**: Replaced faceted crowns with branching trunks, flared roots, airy leaf-card canopies, denser meadow grass, riverside reeds, and road-excluded ground rocks.
- **Full main-sim integration (`06 / Race`)**: Added gate authoring + **Auto-route scenic course**, plus **Fly in Main Sim** and **Send to Race** launching directly into the main simulator (`index.html`) with verified cross-tab geometry/collider/gate parity and Game Mode HUD.

### Updated Measured Performance (`screens/metrics.json`)

| View / Operation | FPS | p95 ms | >20 ms frames | Draw calls | Triangles |
|---|---:|---:|---:|---:|---:|
| Aerial (valley seed 42) | 60.0 | 17.7 | 0 / 120 | 13 | 327,637 |
| Valley (river + bridge) | 60.0 | 17.6 | 0 / 75 | 48 | 508,437 |
| Street (village road) | 59.95 | 17.6 | 0 / 75 | 45 | 475,989 |
| Grove (branching trees) | 60.0 | 17.7 | 0 / 75 | 46 | 513,813 |
| Editor FPV flight | 60.0 | 17.6 | 0 / 150 | 52 | 501,261 |
| Tunnel bore flythrough | 60.0 | 17.2 | 0 / 90 | 41 | 382,836 |
| Island overview | 60.0 | 17.4 | 0 / 75 | 12 | 276,951 |
| Main Sim handoff (valley, 15 gates) | 60.0 | 17.3 | — | 211 | 940,267 |
| Main Sim race (island tunnel, 15 gates) | 60.0 | 17.6 | — | 224 | 685,794 |

- **Edit latency**: Initial valley bake `117 ms` worker / `257 ms` total; add settlement `17 ms` / `70 ms`; move settlement `14 ms` / `74 ms`; sculpt `31 ms` / `69 ms`; switch to island `78 ms` / `104 ms`; saved recipe size `960 bytes`.
- **New screenshots**: [aerial.jpg](screens/aerial.jpg), [valley.jpg](screens/valley.jpg), [street.jpg](screens/street.jpg), [grove.jpg](screens/grove.jpg), [fpv.jpg](screens/fpv.jpg), [island.jpg](screens/island.jpg), [portal.jpg](screens/portal.jpg), [interior.jpg](screens/interior.jpg), [course.jpg](screens/course.jpg), [main-main.jpg](screens/main-main.jpg), [main-race.jpg](screens/main-race.jpg).
