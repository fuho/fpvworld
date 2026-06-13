# Sprint vis — Rendering & Cinematic Fidelity

## 2026-06-14 01:41 — Epic complete

### Features shipped

#### post-fx.js (new)
Standalone post-processing pipeline using manual `WebGLRenderTarget` ping-pong passes
and inline GLSL shaders. No `EffectComposer` or external deps — fully self-contained.
- **Depth-of-Field (DoF)**: Poisson-disc bokeh blur driven by circle-of-confusion from
  the depth buffer. Aperture and focus distance adjustable. Focus auto-tracks the active
  drone in cine mode.
- **Motion blur**: Temporal accumulation (prev-frame blend) with configurable `amount`.
- **Bloom**: Brightpass (luminance threshold 0.85) → 2-pass separable Gaussian at half
  resolution → additive composite on full scene. Bloom strength 0.4 default.
- **ACES filmic tone mapping**: Approximation by Stephen Hill + gamma-2.2 encode.
  Applied last in the chain.
- All four effects independently toggleable; `active` getter short-circuits to false
  (no overhead) when all are off. FPV camera path bypasses PostFx entirely.

#### sky.js (new)
- **SkyDome**: Inverted sphere (radius 800 m, BackSide) with a GLSL gradient shader:
  zenith-to-horizon gradient, sun disc with corona + glow halo, night/day blending,
  haze horizon thickening. Reads live `scene.background` and `scene.fog` so it stays
  in sync with renderer.js's solar math and weather.js's fog. `renderOrder = -1000`,
  `depthWrite: false`, `fog: false` — no scene interference.
- **Cloud puffs**: 5 low-poly `IcosahedronGeometry` clusters at 80–150 m altitude.
  Drift in wind direction, opacity driven by `weatherState.cloud`. Off by default.
- **Fog density from haze**: Each frame updates `scene.fog.near/far` from `weatherState.haze`
  (near: 200→30, far: 800→120 as haze → 1.0).
- **buildRenderQualityPanel()**: Small floating control with pixel-ratio dropdown,
  shadow-quality dropdown, exposure slider, and Cine DoF/Blur/Bloom checkboxes.
  Returned as `{ el, getSettings, setOnChange }`.

#### renderer.js (modified — additive)
- `PostFx` imported and instantiated in constructor (`this.postFx`).
- `this.exposure` public property wired to `renderer.toneMappingExposure`.
- `setRenderQuality(opts)`: applies pixelRatio, shadow map size, exposure, and cine
  post-FX toggles in one call. Shadow map rebuild handled (disposes old maps).
- `render()`: cine-cam path forks through `postFx.render()` when any effect is active;
  FPV/spv/global paths unchanged.
- `_onResize()`: forwards to `postFx.resize(w, h)`.

#### photo-mode.js (new)
Pause + free-orbit camera + screenshot workflow.
- `enterPhotoMode(renderer, loopState)`: pauses sim, switches to cine mode, re-routes
  `OrbitControls` to the cine camera targeting the active drone. Shows HUD overlay.
- `exitPhotoMode(renderer, loopState)`: restores camera mode and orbit controls,
  resumes physics.
- Escape key exits automatically via a scoped `keydown` listener.
- `O` key toggles photo mode (added to `KEY_MAP` in input.js).

#### input.js (modified — additive)
- `KeyQ` → `toggleRenderQuality`
- `KeyO` → `togglePhotoMode`

#### flight-actions.js (modified — additive)
- Imports `togglePhotoMode` from `photo-mode.js`.
- Handles `toggleRenderQuality` → `window.fpvRqPanel.toggle()`.
- Handles `togglePhotoMode` → `togglePhotoMode(renderer, loopState)` with banner.

#### main.js (modified — additive)
- Imports `SkyDome`, `buildRenderQualityPanel` from `sky.js`.
- `skyDome` module-scope variable.
- After `initWeather(renderer)`: creates `SkyDome`, builds render-quality panel, injects
  into DOM as `#render-quality-panel` (hidden), exposes `window.fpvRqPanel`.
- Frame loop: calls `skyDome.update(window.fpvWeatherState ?? null, frameDt)` after
  `updateWeather()`.

### Tests
- 23 test files, 516 tests — all pass.
- `post-fx.test.js` (new): 12 tests covering PostFx flag API, state mutation, fast-path
  short-circuit, and `buildRenderQualityPanel` DOM integration.

### Key bindings added
| Key | Action |
|-----|--------|
| Q | Toggle render-quality panel |
| O | Toggle photo mode |

### FPV path impact
Zero — PostFx.render() returns false immediately when active===false, and the cine-cam
guard ensures FPV/spv/global never enter the post-FX chain.
