# Renderer, Cameras, Shadows, and Post-FX

Three.js render pipeline for the FPV simulator. Source files: `frontend/src/renderer.js`, `frontend/src/renderer-terrain-sun.js`, `frontend/src/fpv-camera-helpers.js`, `frontend/src/spv-camera-helpers.js`, `frontend/src/post-fx.js`, `frontend/src/cine-cam.js`.

---

## Renderer class architecture

**File:** `frontend/src/renderer.js`

`Renderer` owns the scene, all cameras, and drives the per-frame render loop. It holds no physics state itself; physics state arrives per-frame via `updateDrone()`.

### Construction

```
new Renderer(canvas)
```

`canvas` is the `<canvas>` element below the menu bar. The renderer sizes itself to the canvas's CSS box (`clientWidth` / `clientHeight`), not the full window, so the 3D view fills the space below the menu bar. `_vw()` / `_vh()` are the single source of truth for every camera aspect ratio and `setSize` call. `_vh()` falls back to `window.innerHeight - 26` only when `canvas.clientHeight` is zero (before layout runs).

The WebGL renderer is created with `antialias: true` and `logarithmicDepthBuffer: true`. Log depth is required because the FPV near plane is 3 mm (so the drone's own props render at the lens) and the far plane is 1200 m; a linear depth buffer would quantise distant surfaces to metres and cause water-bobbing jitter under gyro noise.

Shadow maps are enabled globally with `PCFSoftShadowMap`.

### Scene ownership

`Renderer._setupScene()` adds:
- `AmbientLight` (0.25 intensity, kept low so directional light sculpts the terrain)
- `HemisphereLight` (sky `0xbfd8ff` / ground `0x5d6b45`, 0.45 intensity, sky/ground bounce)
- Near shadow `DirectionalLight` (`this.sunLight`) — 4096 × 4096 shadow map, 70 m half-extent frustum, `normalBias: 0.15`
- Wide shadow `DirectionalLight` (`this.wideSunLight`) — 2048 × 2048 shadow map, 600 m half-extent frustum, intensity driven by `setSunDate()` (50 % of total sun intensity at runtime), `normalBias: 0.8`
- World-axis debug lines (5 m, RGB = XYZ)

The trajectory prediction ribbon, racing-line ribbon (both preallocated, 1024-sample max), and crash particle system (initialized but no-op until a crash) are set up in the constructor via `_setupTrajectoryRibbon()`, `_setupRacingLineRibbon()`, and `initCrashParticles()` — not inside `_setupScene()`.

The scene fog (`Fog`, near 200 m, far 800 m) spans the 400 m map's 566 m diagonal. Both the fog color and `scene.background` are updated live by `setSunDate()`.

The terrain/sun cluster and drone lifecycle are extracted to `createTerrainSun()` and `createDroneRoster()` respectively. `Renderer` delegates via thin wrappers; those functions receive explicit references to scene objects and the shared `droneMeshes` Map so there is no circular import.

### Frame conversion: physicsQuatToThree / physicsVecToThree

The physics engine uses **x = right/east, y = forward/north, z = up**. Three.js uses **x = right/east, y = up, z = toward default camera (south)**. The mapping is -90° about the Three.js X axis:

```js
// renderer.js:38
const PHYS_TO_THREE = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));

// Apply body orientation then change of basis (premultiply).
export function physicsQuatToThree(q, target) {
  return target.set(q.x, q.y, q.z, q.w).premultiply(PHYS_TO_THREE);
}

// Position: physics (x, y, z) -> three (x, z, -y).
export function physicsVecToThree(v, target) {
  return target.set(v.x, v.z, -v.y);
}
```

`RENDER_SCALE` is `1.0` — drones are rendered at true physical size so visuals match physics colliders.

### Drone mesh wiring

Drone meshes are created by `createDroneRoster()` (see `drone-roster.js`) and stored in `this.droneMeshes: Map<id, THREE.Object3D>`. Each mesh carries `userData`:

| field | type | meaning |
|---|---|---|
| `fpvCamera` | `THREE.PerspectiveCamera` | the drone's own FPV camera, parented to the gimbal |
| `gimbal` | `THREE.Object3D` | rotates about X by `currentCameraAngle` each frame |
| `coneMesh` | `THREE.Mesh` | translucent camera-direction pyramid, hidden in FPV view for the active drone |
| `motorVisuals[i]` | object | `{ disc, bladeMesh, spinAngle, direction, maxRpm, propScale, baseColor }` |
| `targetCameraAngle` | number | commanded tilt (deg), adjustable via `setCameraAngle()`, clamped ±10..50 |
| `currentCameraAngle` | number | eases toward `targetCameraAngle` at rate 0.1 per frame |
| `groundOffset` | number | visual lift above physics position (meshes have their own ground contact) |

`updateDrone(id, state, config)` per frame:
1. Positions the mesh: `mesh.position.set(state.position.x, state.position.z + groundOffset, -state.position.y)`
2. Rotates the mesh via `physicsQuatToThree(state.orientation, mesh.quaternion)`
3. Animates prop spin / blur / damage for every motor
4. Eases gimbal tilt and updates cone visibility
5. Delegates to SPV/orbit/cine camera update for the active drone only

### Camera mode switching

`switchCamera()` cycles through `['fpv', 'spv', 'global', 'cine']` in order. `this.activeCamera` and `this.cameraMode` are always in sync. Orbit controls are enabled only in `'global'` mode. Entering `'cine'` calls `cineCam.reset()` so the camera snaps to the drone.

`_bindActiveFpvCamera()` updates `cameras.fpv` to point at the active drone's own `userData.fpvCamera`. A placeholder FPV camera covers the window before the first drone is registered.

### render() frame path

Each frame:
1. Measure `_frameDt` (wall-clock delta, clamped to 0.1 s so a background tab doesn't whip props)
2. Advance crash particles and call `_updateSunPlacement()`
3. Compute the viewport rect (letterbox/pillarbox for fixed FPV formats)
4. **FPV with filter:** hand off to `fpvFilter.render()` and return early
5. **FPV without filter, fixed format:** clear to black, scissor the inner rect, render, return
6. **Cine with active post-FX:** call `postFx.render()`; if it returns `true`, return early
7. **Default:** `renderer.render(scene, activeCamera)`

The FPV path never enters the post-FX chain — zero overhead on the default view.

---

## Camera math

### FPV camera: diagonal FOV to vertical FOV

**File:** `frontend/src/fpv-camera-helpers.js`

Real FPV cameras are rated by diagonal FOV (e.g. DJI O3 155°, analog nano ~160°). Three.js `PerspectiveCamera.fov` is the vertical FOV. The conversion in `applyFpvProjection()` (line 55):

```
tan(d/2)² = tan(h/2)² + tan(v/2)²
with tan(h/2) = aspect · tan(v/2)
→ tan(v/2) = tan(d/2) / sqrt(1 + aspect²)
```

The aspect fed into this formula is either the fixed format ratio (4/3 or 16/9) or the current window aspect for `'screen'` fill. `formatAspect()` returns `4/3`, `16/9`, or `null` (screen-fill).

`makeFpvCamera()` sets near = 0.003 m (a resting whoop's lens can sit under 1 cm off the ground). Far = 1200 m. The camera's `userData.fovDeg` and `userData.format` store the config values so `applyFpvProjection()` can re-derive on every resize without re-reading the config.

`normalizeCameraConfig()` applies defaults (120° diagonal, `'screen'` format, 30° tilt angle) for older saves missing camera config fields.

### SPV (chase) camera

**File:** `frontend/src/spv-camera-helpers.js`

The sub-pixel-view camera follows the active drone from yaw-behind. All scratch allocations are module-level singletons (`_scratchQ`, `_scratchFwd`, `_scratchCamPhys`, `_scratchCamThree`) so `updateSpvCamera()` allocates nothing on the hot path.

Algorithm each frame (`updateSpvCamera` → delegated from `renderer.js updateDrone`):

1. **`computeSpvDroneSize(wheelbase_m, renderScale)`** — chase distance = `max(wheelbase_m * renderScale * 4, 0.6)` m
2. **`updateSpvForward(spvForward, orientation)`** — take physics +Y (forward) through the orientation quaternion, zero the z component (project to horizontal plane), normalise. If the squared length of the projected vector is ≤ 1e-4 (i.e. actual length ≤ 0.01 — drone near-vertical), leave the stored vector unchanged so the camera doesn't snap during flips.
3. **`computeSpvCameraPosition(position, forward, droneSize)`** — `2 * droneSize` behind along the yaw axis, `1 * droneSize` above in physics +Z:
   ```
   camPhys = { x: pos.x - fwd.x * size * 2,
               y: pos.y - fwd.y * size * 2,
               z: pos.z + size }
   ```
4. Convert to Three.js frame via `physicsVecToThreeLocal(camPhys, target)` — same `(x, z, -y)` mapping
5. **`spvCam.position.lerp(_scratchCamThree, 0.15)`** — smooth 15% per frame
6. `spvCam.up.set(0, 1, 0); spvCam.lookAt(meshPosition)` — horizon-locked look-at the drone mesh

The `this._spvForward` vector on the `Renderer` instance is the persistent horizontal yaw state between frames.

### Cine-cam presets

**File:** `frontend/src/cine-cam.js`

`CineCam` owns one `THREE.PerspectiveCamera(50°, aspect, 0.05, 1400)` (flatter, less fish-eye than FPV; long far plane for scenery). It operates entirely in Three.js world coordinates — no physics frame conversion needed since the renderer hands it the drone mesh's already-converted world position/quaternion.

Four presets cycle via `cycleCinePreset()`:

| id | name | behavior |
|---|---|---|
| `flyby` | Fly-by | Stakes an eye 14 m ahead + 7 m right of the heading; re-stakes when drone gets within 6 m. Drone sweeps across frame. |
| `orbit` | Slow Orbit | 8 m radius circle around the drone, 3.5 m above. Orbit phase advances at 0.35 rad/s on wall clock (constant rate independent of presets). |
| `crane` | Crane | 10 m behind, 12 m above, looking down the heading — wide establishing shot. |
| `ground` | Ground Track | 9 m left of heading, 3 m behind, eye fixed at y = 1.2 m (knee height). Dramatic horizon-high framing. |

Damping is framerate-independent via `dampingAlpha(rate, dt) = 1 - exp(-rate * dt)`, dt clamped at 0.1 s. Eye damps at rate 2.2 (slower), look-at damps at rate 4.0 (faster), so framing leads the move and the camera feels mounted. On the first frame after `reset()` (entering cine mode), the camera jumps to the preset's eye position instead of gliding from a stale vantage.

In `renderer.js:1436`, cine update is skipped while `this._photoFreeze` is set (photo-mode uses OrbitControls instead).

---

## Terrain + sun cluster

**File:** `frontend/src/renderer-terrain-sun.js`

`createTerrainSun()` is a factory (not a class) that receives all scene objects as explicit deps and returns `{ setSunDate, getSunDate, getSunAzEl, addTerrain, addLaunchPad, _updateSunPlacement }`. There is no circular back-reference to `Renderer`.

### Solar geometry → light placement

`setSunDate(date)` calls `sunPosition(date)` (see `sun-position.js`) to get `{ azimuthDeg, elevationDeg }` for the island's home coordinates.

The sun direction vector:
```
az  = degToRad(azimuthDeg)         // from north, clockwise
el  = degToRad(max(elevationDeg, 8)) // pinned at 8° minimum — a horizon sun would
                                      // rake shadows across the whole map
east  = sin(az) * cos(el)
north = cos(az) * cos(el)
_sunDirThree = (east, sin(el), -north).normalize()   // Three.js: y=up, z=-north
```

Light intensity ramps:
- `dayness = clamp((elevationDeg - (-6)) / (10 - (-6)), 0, 1)` — civil twilight fade
- `warmth  = 1 - clamp((elevationDeg - 2) / (30 - 2), 0, 1)` — 1 = sun on horizon
- Sun color: `_SUN_WARM_WHITE.lerp(_SUN_ORANGE, warmth)` at dawn/dusk; switches to `0x8aa4d0` (moonlight blue) below civil twilight
- Total sun intensity: `0.08 + 1.3 * dayness`, split 50/50 between near and wide cascade lights (poor-man's CSM: within 70 m both apply; beyond 70 m only the wide map applies)
- Hemisphere: `0.1 + 0.4 * dayness`; ambient: `0.08 + 0.18 * dayness`
- Sky color: `night(0x0b1026) → ember(0xe08a52) → day(0x87ceeb)` across elevation bands; the scene `background` and `fog.color` are updated in-place (not replaced — replacing would corrupt the color on the next tick since the scratch fields are re-seeded each call)

All six Color scratch instances (`_SUN_WARM_WHITE`, `_SUN_ORANGE`, `_MOON_BLUE`, `_SKY_NIGHT`, `_SKY_EMBER`, `_SKY_DAY`) are module-level exports reused via `.set()/.copy()` to eliminate per-frame heap allocations. They are aliased as `Renderer` static getters for back-compatibility.

### Shadow cascade setup

Two `DirectionalLight` instances created in `Renderer._setupScene()`:

| | Near (sunLight) | Wide (wideSunLight) |
|---|---|---|
| shadow map | 4096 × 4096 | 2048 × 2048 |
| frustum half-extent | 70 m (`SUN_SHADOW_RANGE_M`) | 600 m (`SUN_SHADOW_WIDE_RANGE_M`) |
| far plane | 700 m | 1400 m |
| normalBias | 0.15 | 0.8 (coarser texels need more bias) |
| diffuse intensity | ~0.04..0.65 (dayness-driven) | same as near cascade (50/50 split of total sun intensity) |

At default 4096 px over 140 m, the near cascade is ~3.5 cm/texel — a whoop casts a readable shadow.

`_updateSunPlacement()` is called every frame. It snaps the shadow frustum to shadow-texel multiples in light space so shadows don't sub-texel-crawl as the drone moves. Algorithm:
1. Build light-space basis: `right = up × dir`, `lightUp = dir × right` (up = Y-axis unless the sun is near-zenith, where it falls back to X-axis)
2. Snap focus point to the nearest shadow texel grid in both light-space axes
3. Place `sunLight.target` at the snapped position; `sunLight.position` = snapped + dir × 320 m
4. Same for wide cascade (coarser snap, 700 m offset)

### Ground texture

`_createGroundTexture()` generates a 256 × 256 `CanvasTexture` procedurally:
- Bilinear-sampled 8-cell coarse noise lattice for patchy turf tones
- Per-pixel high-frequency grain on top
- 2 × 2 checker per tile for mowing-stripe field stripes
- 220 sparse dark speckle dots (clumps, dirt) for parallax detail
- Result is ~0.8–1.0 luminance with a slight green bias (so multiplication preserves grass saturation)
- `wrapS/T = RepeatWrapping`; repeats ~1 per 4 m; anisotropy capped at `min(8, maxAnisotropy)`

### Terrain mesh

`addTerrain(terrain)` builds a `BufferGeometry` from the physics heightfield (`width_m, spacing_m, cols, heights[]`, row-major). Vertex positions map physics (x, y) to Three.js (x, z, -y) with h as Three.js y. Two modifications to the raw heights:
- Launch pad footprint: vertices within `half_extent_m` are sunk 0.15 m so the visual slab's top face doesn't z-fight the heightfield
- Submerged shelf: vertices below `water_level_m` are further depressed by `max(0, 0.6 - (wl - h))` to open a geometric gap and prevent shoreline shimmer (depth precision is worst at altitude)

Vertex colors are computed from height bands (the first three are relative to `water_level_m`; the upper two use absolute height thresholds):
- `< wl - 0.2`: `wetColor 0x57533e`
- `wl - 0.2 .. wl + 0.6`: lerp wet → `sandColor 0xc4b287`
- `wl + 0.6 .. wl + 2.8`: lerp sand → `baseColor 0x4d9445` (grass)
- `wl + 2.8 .. 9 m (absolute)`: lerp base → `highColor 0x96915a` (dry grass)
- `9 .. 20 m (absolute)`: lerp high → `rockColor 0x7d7a72`
- `> 20 m (absolute)`: rockColor

After `computeVertexNormals()`, a post-pass multiplies in a slope-based tint toward `slopeColor 0x8a7351` (dirt/rock): `steep = clamp((1 - normal.y) * 7, 0, 1)`, applied at 70% weight so steep faces shift toward dirt without going full rock-grey.

Material: `MeshLambertMaterial({ vertexColors: true, map: groundTex })` with `receiveShadow = true`.

Water: a single `PlaneGeometry(6000, 6000)` at `water_level_m`, `MeshLambertMaterial(0x2e6f9e, opacity: 0.82)` with `polygonOffset: true, factor: -1, units: -1` to avoid z-fighting at the shoreline.

---

## Post-FX pipeline

**File:** `frontend/src/post-fx.js`

`PostFx` is used only for the `'cine'` camera. The FPV path never passes through it.

No `EffectComposer` or three/addons/postprocessing — entirely self-contained with `WebGLRenderTarget` + custom `ShaderMaterial` fullscreen quads.

### Render targets

Five targets, all `HalfFloatType` (half-precision HDR):

| field | size | depth texture | role |
|---|---|---|---|
| `_rtScene` | full | yes (`DepthFormat / UnsignedIntType`) | scene render + depth for DoF |
| `_rtA` | full | no | scratch / ping |
| `_rtB` | full | no | scratch / pong + motion-blur accumulator |
| `_rtBloom` | half (w>>1, h>>1) | no | brightpass output; also vertical-blur destination |
| `_rtBloom2` | half | no | horizontal-blur destination |

Targets are created lazily on first `render()` call and recreated on `resize()`. `disposeRenderTarget()` manually disposes the `depthTexture` before calling `.dispose()` because Three.js r0.170 `WebGLRenderTarget.dispose()` does not free an attached `DepthTexture` automatically.

### Effect order

Each effect is independently toggled via `setOptions({ dof, motionBlur, bloom, toneMap })`.

`render(scene, camera, w, h)`:

1. **Scene render** → `_rtScene` (always; includes depth buffer)

2. **DoF** (if `_dof`): reads `_rtScene.texture` + `_rtScene.depthTexture`, writes to `_rtA`.
   - Focus depth: `_focusMetres` (set each frame by the renderer from `camera.distanceTo(droneMesh)`) clamped to `[camera.near, camera.far]` — linear metres, same space as the shader's `linearDepth()` output
   - `linearDepth(z)` converts the GL depth buffer `[0,1]` to view-space depth: `2*near*far / (far+near - zNdc*(far-near))`
   - CoC: `clamp(abs(depth - focus) / focus, 0, 1)`
   - Blur: 13-tap Poisson disc, radius = `CoC * aperture * 8.0` texels (max ~8 texels at `aperture=1`, default 0.5)
   - Moves `current` to `_rtA`

3. **Motion blur** (if `_motionBlur`): temporal accumulation.
   - `_mbFirstFrame`: seeds `_rtB` with the current frame so the first visible frame is clean
   - Each frame: `mix(current, _rtB, amount)` → scratch RT; then blit result into `_rtB` (accumulator)
   - Ping-pong avoidance: if `current === _rtA`, the scratch target is `_rtScene`; otherwise `_rtA`
   - `amount` guard: NaN/Infinity is rejected at `setMotionBlur()` — a poisoned uniform permanently corrupts the `_rtB` accumulator

4. **Bloom** (if `_bloom`): brightpass → separable Gaussian → composite.
   - Brightpass at half-res into `_rtBloom`: `max(0, lum - threshold) / lum` weight per pixel (luminance = `dot(rgb, [0.2126, 0.7152, 0.0722])`, threshold default 0.85)
   - Horizontal Gaussian blur: `_rtBloom` → `_rtBloom2`, `dir = (1/bw, 0)`
   - Vertical Gaussian blur: `_rtBloom2` → `_rtBloom`, `dir = (0, 1/bh)`
   - 9-tap kernel, sigma≈2, weights `[0.0539, 0.0842, 0.1200, 0.1554, 0.1730, 0.1554, 0.1200, 0.0842, 0.0539]`
   - Additive composite at full-res into `_rtA`: `scene + bloom * strength` (default strength 0.4)
   - Moves `current` to `_rtA`

5. **Tone map** (if `_toneMap`, always last): writes to screen (`setRenderTarget(null)`).
   - Stephen Hill's ACES filmic approximation: `clamp((x*(a*x+b)) / (x*(c*x+d)+e), 0, 1)` with `a=2.51, b=0.03, c=2.43, d=0.59, e=0.14`
   - Gamma 2.2 encode: `pow(ldr, 1/2.2)`
   - If tone map is off, a plain blit of `current` goes to screen

The `setRenderQuality()` call in `Renderer` enables `toneMap` whenever any of DoF, blur, or bloom is on: `toneMap: !!(opts.cineDoF || opts.cineBlur || opts.cineBloom)`. The opts keys are prefixed `cine*` to distinguish the cine-mode effects from non-cine quality settings (shadows, pixel ratio, exposure).

### _pass helper

```js
_pass(mat, srcTex, dstRt)
```

Swaps `this._fsMesh.material` to `mat`, sets `mat.uniforms.tMap` if the slot exists (auto-detecting `WebGLRenderTarget` vs raw texture), sets the render target, and renders the fullscreen `_fsScene`. The DoF and motion-blur passes set uniforms manually before calling `r.render()` directly for finer control.

---

## Trajectory and gate chevron screen projection

### projectVelToScreen

**File:** `frontend/src/renderer.js:64`

```js
export function projectVelToScreen(vel, cameraQuat, tmpVel, tmpRight, tmpUp)
```

Projects a physics-frame velocity `{x, y, z}` onto the active camera's screen axes. Returns `[u, v]` each clamped to `[-1, 1]` with a 0.02 scale factor (so 50 m/s → ±1).

Steps:
1. Convert velocity to Three.js frame: `tmpVel.set(vel.x, vel.z, -vel.y)`
2. Extract camera right and up axes by applying `cameraQuat` to `(1,0,0)` and `(0,1,0)`
3. `u = clamp(right.dot(v3) * 0.02, -1, 1)`, `v = clamp(up.dot(v3) * 0.02, -1, 1)`

`tmpVel/tmpRight/tmpUp` are optional reusable `Vector3` scratch objects to avoid per-frame allocation. The return value is a plain `[u, v]` array so no scratch reference escapes. Used by `Renderer._screenVel()` which reuses the four instance-level scratch vectors (`_tmpQuat`, `_tmpVel`, `_tmpRight`, `_tmpUp`).

### gateChevronFromNdc

**File:** `frontend/src/renderer.js:89`

```js
export function gateChevronFromNdc(ndcX, ndcY, behind, inset = 0.06)
```

Given the camera-projected NDC coordinates of the next gate center, computes the off-screen chevron position and angle for the race HUD direction indicator.

- `ndcX/ndcY` in `[-1,1]` (GL convention, +y = top)
- `behind = true` when `p.z > 1 || p.z < -1` after `Vector3.project(camera)` — the point is behind the camera; the projection mirrors through the origin so the direction must be negated
- NDC y is flipped to screen y (screen +y = down): `dy = -ndcY`
- `onScreen = !behind && ndcX∈[-1,1] && ndcY∈[-1,1]`
- `angleRad = atan2(dy, dx)` — chevron rotation, 0 = pointing right, CSS/screen convention
- The direction ray is clamped to the inset viewport rectangle `[inset, 1-inset]` by finding the smallest `t` such that `|dx*t| = 0.5 - inset` or `|dy*t| = 0.5 - inset`; then `edgeX = 0.5 + dx*t`, `edgeY = 0.5 + dy*t`

`Renderer.projectGateToScreen(centerPhys)` uses this: it converts the physics-frame `[x, y, z]` center to Three.js with `_tmpProj.set(x, z, -y)`, calls `_tmpProj.project(activeCamera)` (returns NDC in-place), then delegates to `gateChevronFromNdc`. Allocation-free (reuses `this._tmpProj`).
