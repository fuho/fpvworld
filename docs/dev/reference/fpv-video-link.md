# FPV Video-Link Simulation: Signal, Filters, and Glitch VFX

Subsystem: video-link realism (frontend)  
Source files: `frontend/src/fpv-signal.js`, `frontend/src/fpv-filter.js`, `frontend/src/signal-vfx.js`, `frontend/src/sky.js`, `frontend/src/weather.js`

---

## Overview

The video-link pipeline converts a raw WebGL scene render into a believable FPV transmission. Three subsystems compose:

1. **fpv-signal.js** — computes a per-frame scalar link quality from range, antenna orientation, and world occlusion, then smooths it with asymmetric one-pole dynamics.
2. **fpv-filter.js** — two-pass GPU post-process (CAMERA + LINK shader stages) that degrades the image to look like a real digital or analog feed.
3. **signal-vfx.js** — Canvas-2D overlay drawn on top of WebGL for hard sync-loss effects that the GPU pass does not cover.

`sky.js` and `weather.js` feed fog density and atmospheric state that affect scene visibility and therefore what the camera stage captures.

---

## Link Quality (fpv-signal.js)

### Signal model

`computeSignal(craft, station, quat, colliders, params)` returns a scalar in [0, 1] (1 = perfect, 0 = dead). It multiplies three independent factors:

```
signal = range_factor × null_factor × occlusion_factor
```

All coordinates are in the physics frame: **x east, y north, z up** — identical to drone state and world collider conventions.

#### Range factor

```js
s = range0 / (range0 + dist);          // 0.5 at range0 metres
s = rangeFloor + (1 - rangeFloor) * s; // asymptotic floor
```

Default `range0 = 140 m`, `rangeFloor = 0.04`. Range alone never kills the link — it approaches 0.04 asymptotically. (fpv-signal.js:18-24, :101-103)

#### Antenna-null factor

The whip antenna is modelled as body-z (`{0, 0, 1}` in body frame). The body vector is rotated to world frame via a Rodrigues quaternion multiply (`rotateByQuat`, :80-91). The null depth scales with `cos²(angle)` between the antenna axis and the LOS direction:

```js
s *= 1 - nullStrength * cosA * cosA;
```

Default `nullStrength = 0.2` — the signal loses at most 20 % when the antenna points directly at the ground station. At broadside (cos = 0) the null term vanishes. (fpv-signal.js:111-115)

#### Occlusion factor

Each world collider is approximated as a bounding sphere. For each sphere on the LOS segment, `segmentSphereCoverage` returns a coverage scalar in [0, 1] (0 = grazes tangentially, 1 = segment passes through the sphere center). The occlusion compound:

```js
occ *= 1 - occlusionLoss * coverage;
```

Default `occlusionLoss = 0.7`. The loop is capped at `maxColliders = 24` per frame to bound cost. (fpv-signal.js:23, :118-134)

### Collider preparation

`boundingSphere(col)` converts a raw physics collider (sphere, box, cylinder or capsule) to a `{x, y, z, r}` world-frame sphere. Box half-diagonals are `hypot(hx, hy, hz)`. Capsules use half-length plus radius. Cylinders use the hypotenuse of half-length and outer radius, including hollow pipes.

`prepareColliders(colliders)` pre-bakes the sphere set once at world load so the per-frame loop is allocation-free — `computeSignal` accepts either raw primitives or pre-baked spheres (detected by `c.r !== undefined`). (fpv-signal.js:28-61)

### SignalSmoother — asymmetric one-pole with shimmer

```js
new SignalSmoother(initial, { attack = 0.05, release = 0.5, shimmer = 0.015 })
```

`update(target, dt)` picks the time constant by direction: fast `attack` when target is worse than current, slow `release` when recovering. This makes the link drop hard and climb grudgingly — the dynamic that reads as a real radio on screen.

The returned display value adds shimmer: two detuned sines at angular frequencies 13.7 and 7.3 rad/s (~2.18 Hz and ~1.16 Hz) (to avoid a perceivable tone) scaled by `shimmer × (1 − value)` — a strong link is rock-steady; a weak link wavers. The internal `value` field is shimmer-free; the display value is the sum. (fpv-signal.js:141-167)

---

## Filter Pipeline (fpv-filter.js)

### Modes

`FILTER_MODES = ['none', 'digital', 'analog']`. Cycled with `FpvFilter.cycle()` (default key X). Persisted to `localStorage` key `fpv_filter_mode`.

Native vertical resolutions:
- `analog` — 480 lines (5.8 GHz CVBS)
- `digital` — 720 lines (DJI-style HD)

Link-resolution width is computed as `round(lines × aspect)` each frame, so the softness is genuine undersampling. (fpv-filter.js:390, :607-609)

### FILTER_PARAMS

All tunables are declared in the `FILTER_PARAMS` array (fpv-filter.js:47-85). Each entry has `{ id, label, min, max, def, scope, bank }`:

- `scope`: `'shared'` (both modes), `'analog'`, or `'digital'`
- `bank`: integer row index for the future `/filterlab` MIDI page (0-4)

Defaults match the previously hard-coded constants, so behaviour is identical until a value is changed. Values persist to `localStorage` key `fpvsim.filterParams` with a 300 ms debounce. A NaN-safe `clamp` guards both `setFilterParam` and the localStorage seed — a non-finite value maps to the low bound to prevent poisoning shader uniforms. (fpv-filter.js:37-111)

Public API: `setFilterParam(id, value)`, `setFilterParams(values)`, `getFilterParamValues()`, `resetFilterParams()`. Console hook: `window.fpvFilterParams`.

### Render passes

`FpvFilter.render(renderer, scene, camera, rect, fullW, fullH, ctx)` orchestrates four potential GPU passes:

```
scene → [rtFull]
         ↓ (optional bloom bright-pass + H/V blur at 1/4 res)
         ↓ CAMERA pass (lens + sensor) → [rtCam @ linkW × linkH]
                                           ↓ LINK pass (analog or digital) → screen
```

`ctx` carries `{ signal, exposure, angVel:[yaw,pitch], vel2D:[x,y], time, seed }` from the sim each frame. Defaults: `signal = 1`, `time = performance.now()/1000`.

#### CAMERA stage

Runs on the full-res scene target; writes the link-resolution sensor image. Effects in order (fpv-filter.js:145-210):

1. **Rolling shutter / jello** — each row is sheared by `angVel × rollingShutter × (y − 0.5)` plus a single sine vibration (`sin(y × 2π × 3 + time × vibHz)`) with amplitude `vibAmp` (`vibHz` is an angular frequency in rad/s, default 60).
2. **Barrel distortion** — `barrel(uv, k)` applies `f = 1 + k·r² + 0.4k·r⁴` with aspect-correct radial coordinates. `uDistortion` default 0.15.
3. **Edge chromatic aberration** — R and B channels offset radially by `chromaEdge × r² / max(resX, 1)` pixels in the lens-distorted space.
4. **Bloom** — a separate 1/4-res bright-pass (threshold on luma) followed by separable Gaussian (5-tap, offsets 0/1.385/3.231) blended in. Only runs when `bloomStrength > 1e-4`.
5. **AGC (auto-exposure)** — every 12 frames an 8×8 centre-crop readback from `rtCam` computes mean luma; `_agcTarget = clamp(0.4 / max(luma, 0.04), 0.4, 2.2)`. A one-pole at `agcSpeed` chases the blended target `1 + (agcTarget − 1) × agcStrength`. Applied as a multiply in the shader uniform `uExposure`. The pumping is intentional — it reads as a real camera flying in and out of the sun. (fpv-filter.js:573-591)
6. **Vignette** — `col *= 1 − dot(d, d) × vignette`.

Output stays in **linear** colour space; sRGB conversion is deferred to the link pass.

#### Analog LINK stage (ANALOG_FRAGMENT, fpv-filter.js:215-294)

Drives every artifact off `weak = 1 − signal`:

| Artifact | Mechanism |
|---|---|
| Per-scanline jitter | `hash(line, frame)` horizontal offset, ×(1 + weak×3) |
| Rolling tear | `gate × exp(-pow(y − fract(t×0.11), 2)×2500) × syncAmp × (1 + weak×2)` — more frequent as `uSyncGate − weak×0.4` lowers the gate threshold |
| Chroma bleed | R/B sampled `±chroma` pixels off green |
| Luma smear | Center pixel mixed toward the average of its two horizontal neighbours by `smear × (1 + weak)` |
| Comet streaks | Bright neighbours trail when `weak > 0`; `max(trail×0.5 − 0.6, 0) × comet × weak` |
| Dot crawl | 120°-spaced sine at pixel frequency on luma edges: CVBS subcarrier beat artefact |
| Chroma-killer | `smoothstep(colorKill×0.5, colorKill, signal)` — colour dies before luma as `signal` drops below `colorKill` (default 0.35) |
| CVBS tone | Desaturate to `desat` (default 0.75) + lift blacks: `col×0.95 + 0.04` |
| Scanlines | `1 − scanline + scanline × sin(y × resY × π)` |
| RF snow | `hash(uv, time) × snow × (1 + weak×4)` |

`uSeed` is per-session random (from `ctx.seed`) so noise patterns don't lock to deterministic hash patterns across reloads. The pass writes sRGB via `#include <colorspace_fragment>`.

#### Digital LINK stage (DIGITAL_FRAGMENT, fpv-filter.js:300-359)

`q = smoothstep(cliff − cliffWidth, cliff, signal)` — stays near 1.0, then falls off a cliff. Default `cliff = 0.35`, `cliffWidth = 0.12`, so the transition runs from signal ≈ 0.23 (q = 0) to signal = 0.35 (q = 1, cliff top). (fpv-filter.js:323)

| Artifact | Mechanism |
|---|---|
| Oversharpen | Unsharp mask: `col += (col − 4-tap-avg) × sharpen × q`; fades as `q` falls |
| Compression banding | `floor(col × levels + 0.5) / levels`; levels lerps from `bandLo` to `bandHi` on `q`, collapses to `bandLo` inside a glitch block |
| Macroblock glitch | `block = floor(uv × res / blockPx)` → per-block hash decides if a block is glitched this frame; glitched UVs are displaced by a random vector scaled by `glitchShift × stress + vel2D × (1−q) × 0.04` |
| Hard posterize | `floor(col×4+0.5)/4` mixed in by `glitch × macro` for block breakup |
| Stress glitch | Even at `q ≈ 1`, `step(glitchStress, hash(...))` can fire a partial glitch (default gate 0.72, so rare) |
| Motion smear | `vel2D` (screen-space velocity from `ctx.vel2D`) displaces glitch blocks along the motion vector, scaled by `smear2D` and `(1−q)` |

#### Freeze logic (digital only)

`_updateFreeze(q, dt, time)` mirrors the shader's smoothstep in JS so the freeze decision and what the GPU draws are consistent. When `q < 0.7`, the freeze probability per frame is `(0.7 − q) × dt × 8.0` (deterministic via `abs(sin(time×12.9898)×43758.5453 % 1)`). While frozen, the CAMERA re-render is **skipped** — `rtCam` holds its last frame. Freeze duration: `0.08 + (0.7 − q) × 0.5` seconds. (fpv-filter.js:525-547)

This is the analog of a real digital link "freezing the last good frame" before full dropout.

---

## Glitch VFX (signal-vfx.js)

`signal-vfx.js` draws a Canvas-2D overlay on a separate element (`#signal-vfx-canvas`) positioned above the WebGL canvas (`z-index: 14`, below OSD at 15). It handles severe signal loss effects that would be expensive or awkward inside the WebGL pipeline.

### Initialization

`initSignalVfx()` — call once from `main.js`. Creates the canvas (or reuses an existing `#signal-vfx-canvas`), attaches it to `#ui-overlay` or `body`, and binds a `resize` handler. The canvas is sized to `window.innerWidth × (window.innerHeight − 26)` at `devicePixelRatio` scale (the 26 px offset accounts for the top bar). (signal-vfx.js:13-44)

### Per-frame update

`updateSignalVfx(signal, cameraMode, dt)`:

- **Non-FPV camera**: clears the canvas immediately, returns.
- **`signal >= 0.30`**: clears the canvas, returns. No overlay.
- **`0.15 ≤ signal < 0.30`** (mild degradation): draws horizontal scanlines every 4 px with alpha ramping from 0 at s=0.30 to 0.25 at s=0.15. (signal-vfx.js:69-77)
- **`signal < 0.15`** (heavy breakup): blink cycle at **4 Hz** (`_blinkT × 4.0 % 1.0`):
  - `phase < 0.35` — static frame: grey fill at 55 % opacity + `8 + floor(s×5)` dark horizontal tears at positions driven by `sin(_blinkT × 17.3 + i × 2.7)` and heights by `sin(_blinkT × 5 + i)`.
  - `0.35 ≤ phase < 0.50` — momentary blue tint (analog "going to blue on signal loss") at up to 40 % opacity, fading out over the 0.15-wide window.
  - `phase ≥ 0.50` — pass-through; the underlying WebGL has already gone dark from the filter pipeline. (signal-vfx.js:79-100)

`_blinkT` is a monotonic accumulator advanced by `dt`; it is module-level (not per-instance) so there is one global blink phase regardless of camera.

---

## Atmosphere Coupling

### sky.js — SkyDome shader and fog density

`SkyDome.update(weatherState, dt)` runs every frame. It reads `weatherState.haze` (0..1) and directly writes the scene's `THREE.Fog` distances:

```js
scene.fog.near = THREE.MathUtils.lerp(200, 30, haze);
scene.fog.far  = THREE.MathUtils.lerp(800, 120, haze);
```

At `haze = 0` the fog is the sim's default (near 200 m, far 800 m). At `haze = 1` the fog collapses to 30/120 m, significantly reducing how much the camera stage can see. (sky.js:221-225)

The sky shader (`fragSky`) also receives `uHaze` and adds an extra horizon band: `pow(horiz, 3.0) × haze × 0.6` mixed toward `uSkyHorizon`. (sky.js:44-45)

The dome sphere (radius 800 m, `BackSide`, `renderOrder -1000`, `depthWrite false`, `fog false`) tracks the active camera position every frame so it never gets frustum-clipped. (sky.js:106-109, :213-217)

Cloud puffs (5 groups × 3 IcosahedronGeometry spheroids, `fog false`) are visible only when `cloud > 0.1`. They drift at `windSpeed × 0.03 m/s` toward +X with wraparound at ±300 m. (sky.js:227-248)

### weather.js — fog, cloud deck, rain, and wind

`updateWeather(dt)` runs every frame from the render loop. It always runs the deferred `pushWind()` call (until wind has been pushed at least once), then skips `snapshotBaseSky()` and `retint()` when `haze ≤ 0.01 && cloud ≤ 0.01 && rain ≤ 0.01`. The rain-column update then early-returns when `rain ≤ 0.01`.

#### Fog and sky background (retint, weather.js:366-409)

`hazeAmt = max(haze, rain × 0.6)` pulls fog near/far:

```js
fog.far  = lerp(800, 90,  hazeAmt);
fog.near = lerp(200, 4,   hazeAmt);   // clamped to far − 1
```

Fog colour blends from `baseSky` (snapshot of the last solar sky color) toward the preset `tint` at `hazeAmt × 0.85`, then toward `0x3a4046` (storm grey) at `rain × 0.4`. `scene.background` is kept matched to `fog.color` so the horizon dissolves cleanly.

The base-sky snapshot mechanism detects a solar repaint (sun-panel date change) by comparing `scene.background` against `_lastWrittenSky`; if they diverged, the new solar color becomes the new base before weather overwrites it.

#### Cloud deck

A 2400 m × 2400 m `PlaneGeometry` at altitude 140 m, `depthWrite false`, `renderOrder -1`. Procedural 256² canvas texture (240 radial-gradient blobs, radial alpha vignette). Opacity = `cloud × 0.92`; colour lerps `baseSky → tint × 0.6 → 0x4a525a × rain × 0.55`. (weather.js:79, :175-229, :395-399)

#### Rain

Two GPU point-cloud layers (RAIN_NEAR_COUNT = 1800, RAIN_FAR_COUNT = 1200) in a 60 m-radius, 90 m-tall column. A vertex shader advances each point's `phase + uTime × speed / height mod 1.0` to fall without per-frame CPU buffer writes. Point sprites are rendered as thin vertical streaks (thin column mask + top/bottom fade in the fragment shader), size scaled by `300 / -mv.z` so near rain is large. Scene fog uniforms (`fogNear`, `fogFar`, `fogColor`) are copied into the rain material each frame so rain dissolves into the haze. Fall speed: 38 m/s (near), 32.3 m/s (far). Opacity: `rain × 0.6` (near), `rain × 0.4` (far). (weather.js:83-312, :430-449)

#### Wind integration

`pushWind()` calls `window.fpvSim.set_wind(x, y, 0)` and `set_wind_turbulence(...)` from the live `state.windSpeed` / `state.windDir` / `state.turbulence`. Physics frame mapping: heading 0° → blowing toward +y (north), 90° → toward +x. Turbulence is per-axis Ornstein-Uhlenbeck with `MAX_SIGMA_H = 3.0 m/s`, `MAX_SIGMA_V = 1.8 m/s`, `TURB_TAU_H = 1.0 s`, `TURB_TAU_V = 0.4 s`. (weather.js:48-65)

Weather presets and their wind/turbulence defaults:

| Preset | haze | cloud | rain | wind (m/s) | turb |
|---|---|---|---|---|---|
| Clear | 0.00 | 0.00 | 0.00 | 0.0 | 0.15 |
| Hazy | 0.35 | 0.15 | 0.00 | 2.0 | 0.30 |
| Overcast | 0.45 | 0.75 | 0.00 | 3.5 | 0.35 |
| Light Rain | 0.55 | 0.85 | 0.45 | 4.5 | 0.45 |
| Storm | 0.75 | 1.00 | 0.95 | 9.0 | 0.80 |
| Sea Fog | 0.92 | 0.25 | 0.00 | 1.5 | 0.25 |

---

## Gotchas and Invariants

- **Coordinate frame**: fpv-signal.js uses physics frame (x east, y north, z up). Three.js scene is y-up; sky.js converts sun azimuth/elevation to Three.js frame explicitly. (sky.js:169-171)
- **NaN safety**: `fpv-filter.js` uses a custom `clamp` that maps NaN to `lo` (fpv-filter.js:37-40). A transient NaN in `ctx.signal` (e.g. from a drone-state race at init) would otherwise poison `uSignal` and break the shader.
- **Freeze skips render**: When the digital link is frozen, the scene and CAMERA pass are not re-rendered — `rtCam` holds the previous frame. This is both the visual effect and the cheaper path. (fpv-filter.js:639-666)
- **Bloom doubles the camera RT**: When `bloomStrength > 1e-4`, the full-res scene target is allocated at `linkW×2, linkH×2` so the bright-pass has room. At zero bloom, it matches `linkW × linkH`. (fpv-filter.js:632-634)
- **Weather does not own fog near/far**: `sky.js` also writes `fog.near/far` (from `haze` each frame). `weather.js` `retint()` writes the same fields. The last writer in the frame loop wins. They share the same base values (near 200 m, far 800 m at haze=0), but their fully-hazed targets differ: `sky.js` uses near=30/far=120, while `weather.js` uses near=4/far=90. The two diverge whenever `hazeAmt > 0`. (sky.js:221-225, weather.js:378-380)
- **Base-sky snapshot race**: `weather.js` uses `_lastWrittenSky` to detect a solar repaint. If the sun-panel and weather both write `scene.background` in the same frame, the snapshot can miss the sun's change until the next frame.
- **`signal-vfx.js` is camera-mode-gated**: The overlay only renders in `'fpv'` camera mode. In free-cam or orbit mode it clears every frame with no cost. (signal-vfx.js:55-58)
- **Rain buffer is static**: Rain positions are allocated once. The appearance of falling rain is purely from the vertex shader's wrapping-clock math on the `phase` attribute and `uTime`. No geometry is mutated per frame.
