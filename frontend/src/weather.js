// Weather & atmosphere layer (Z = panel, I = cycle presets).
//
// Sits on top of the real solar sky/light system (renderer.setSunDate, see
// renderer.js ~186 and sun-panel.js): the sun still owns the *base* sky color
// and fog color each time the date changes; weather then re-tints fog and the
// cloud deck from that live base so dawn clouds glow ember and noon clouds go
// white.  Everything here is GPU-cheap on purpose — the world is batched to
// ~25 draw calls and this adds at most three more (cloud deck + 2 rain point
// clouds), with no per-frame CPU geometry churn.
//
// Reaches the scene through window.fpvRenderer handles (scene, fog, the live
// sky color) exactly like the sun panel does, so it stays a bolt-on module
// with only tiny hooks in input/flight-actions/main.

import * as THREE from 'three';
import { registerWindow, openWindow, closeWindow } from './window-chrome.js';

const _tmpCamWorldPos = new THREE.Vector3();

// localStorage key for the persisted weather state (preset + custom sliders).
const STORAGE_KEY = 'fpv_weather_v1';

// The island's fog defaults, copied from renderer.js so "Clear" restores the
// exact look the sim ships with (Fog near 200 m, far 800 m past the corners).
const BASE_FOG_NEAR = 200;
const BASE_FOG_FAR = 800;

// Presets are dramatic on purpose (project taste: believable-from-pilot-height
// beats subtle).  Each is a multiplier/blend on top of the live solar sky, so
// they read correctly at any time of day.
//   haze   0..1  pulls the fog in (1 = whiteout soup) and lifts its color
//   cloud  0..1  opacity of the overhead deck (0 = clear sky)
//   rain   0..1  rain intensity (0 = dry); also darkens fog/cloud toward grey
//   tint   hex   color the fog/cloud lean toward as haze/rain climb
//   wind   m/s   steady prevailing wind speed pushed into the physics
//   turb   0..1  turbulence intensity (gustiness) pushed into the physics
const PRESETS = [
  { name: 'Clear',     haze: 0.0,  cloud: 0.0,  rain: 0.0,  tint: 0xbfd0e0, wind: 0.0, turb: 0.15 },
  { name: 'Hazy',      haze: 0.35, cloud: 0.15, rain: 0.0,  tint: 0xcdd6dd, wind: 2.0, turb: 0.30 },
  { name: 'Overcast',  haze: 0.45, cloud: 0.75, rain: 0.0,  tint: 0x9aa3ab, wind: 3.5, turb: 0.35 },
  { name: 'Light Rain',haze: 0.55, cloud: 0.85, rain: 0.45, tint: 0x7c858c, wind: 4.5, turb: 0.45 },
  { name: 'Storm',     haze: 0.75, cloud: 1.0,  rain: 0.95, tint: 0x565d63, wind: 9.0, turb: 0.80 },
  { name: 'Sea Fog',   haze: 0.92, cloud: 0.25, rain: 0.0,  tint: 0xd8dde0, wind: 1.5, turb: 0.25 },
];

// Wind physics mapping. The turbulence knob (0..1) scales the per-axis
// Ornstein-Uhlenbeck stddev; horizontal eddies are stronger and slower than
// vertical ones (matches the engine's WindField defaults). Direction is a
// heading in degrees: 0 = blowing toward +y (forward/north), 90 = toward +x.
const MAX_SIGMA_H = 3.0;  // m/s horizontal stddev at turbulence = 1
const MAX_SIGMA_V = 1.8;  // m/s vertical stddev at turbulence = 1
const TURB_TAU_H = 1.0;   // s horizontal correlation time
const TURB_TAU_V = 0.4;   // s vertical correlation time

import { getRuntime } from './app-runtime.js';

// Push the current wind/turbulence into the physics sim (all drones). Safe to
// call before the sim exists (no-op until fpvSim is set at boot).
let _windPushed = false;
function pushWind() {
  const sim = getRuntime('fpvSim');
  if (!sim) return;
  const rad = (state.windDir * Math.PI) / 180;
  // Physics frame: x = right/east, y = forward/north, z = up.
  sim.set_wind(Math.sin(rad) * state.windSpeed, Math.cos(rad) * state.windSpeed, 0);
  const t = state.turbulence;
  sim.set_wind_turbulence(t * MAX_SIGMA_H, t * MAX_SIGMA_H, t * MAX_SIGMA_V, TURB_TAU_H, TURB_TAU_H, TURB_TAU_V);
  _windPushed = true;
}

// Fire a one-cosine gust in the current wind direction (~1.5× the steady speed,
// floor 4 m/s so it's felt even in calm air).
function triggerGust() {
  const sim = getRuntime('fpvSim');
  if (!sim) return;
  const rad = (state.windDir * Math.PI) / 180;
  const peak = Math.max(state.windSpeed * 1.5, 4.0);
  sim.trigger_wind_gust(Math.sin(rad) * peak, Math.cos(rad) * peak, 0, 0.4, 0.3);
}

// Cloud deck sits well above pilot/gate height (drones top out ~80 m) so you
// fly under it; a single big plane is one draw call and reads as a ceiling.
const CLOUD_ALTITUDE_M = 140;
const CLOUD_SIZE_M = 2400; // overshoots the fog far plane so no hard edge shows

// Rain is two GPU point-clouds (near + far) that wrap in a column around the
// camera; we only ever translate the column and advance a time uniform, so the
// CPU cost per frame is two matrix writes.  Streaks are drawn by a tiny shader
// that stretches each point vertically and fades it with fog distance.
const RAIN_COLUMN_RADIUS = 60; // m — column half-width around the camera
const RAIN_COLUMN_HEIGHT = 90; // m — top of the column above the camera
const RAIN_NEAR_COUNT = 1800;
const RAIN_FAR_COUNT = 1200;
const RAIN_FALL_SPEED = 38; // m/s downward (streaky, not drifting snow)

let panelEl = null;
let visible = false;

// The live weather model.  `presetIndex` < 0 means "Custom" (sliders edited).
let state = {
  presetIndex: 0,
  haze: 0.0,
  cloud: 0.0,
  rain: 0.0,
  tint: 0xbfd0e0,
  windSpeed: 0.0,   // m/s steady
  windDir: 0.0,     // degrees, heading the wind blows toward
  turbulence: 0.15, // 0..1 gustiness (≈ engine default light turbulence)
};

// THREE objects, created lazily on first attach so importing this module is
// free until weather is actually used.
let cloudMesh = null;
let rainNear = null;
let rainFar = null;
let rainMaterials = [];
let attachedRenderer = null;
let rainTime = 0;

// The untinted solar sky we blend weather off of.  The sun (setSunDate) repaints
// scene.background/scene.fog.color from real solar geometry; weather then
// overwrites them.  We snapshot the sun's value here so dawn/dusk shifts feed
// the haze/cloud color instead of weather tinting its own previous output.
// `_lastWrittenSky` is what weather last pushed to scene.background, so the
// per-frame tick can detect a fresh sun repaint (the sun changed it out from
// under us) and re-snapshot the base.
let baseSky = new THREE.Color(0x87ceeb);
let _lastWrittenSky = new THREE.Color(0x87ceeb);

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (_) { /* private mode / quota — weather just won't persist */ }
}

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const s = JSON.parse(raw);
    if (s && typeof s === 'object') {
      // presetIndex must be a valid index into PRESETS or -1 (Custom). Reject
      // out-of-range integers (corrupt/forward-incompatible storage): otherwise
      // a stale index leaks into state, cycleWeather() jumps to an arbitrary
      // preset ((idx+1) % len), and opening the panel dereferences
      // PRESETS[idx].name in syncPanel() and throws. Fall back to Custom.
      const pi = s.presetIndex;
      const validPreset = Number.isInteger(pi) && pi >= 0 && pi < PRESETS.length;
      state = {
        presetIndex: validPreset ? pi : -1,
        haze: clamp01(s.haze),
        cloud: clamp01(s.cloud),
        rain: clamp01(s.rain),
        tint: typeof s.tint === 'number' ? s.tint : 0xbfd0e0,
        windSpeed: Number.isFinite(s.windSpeed) ? Math.max(0, Math.min(15, s.windSpeed)) : 0,
        windDir: Number.isFinite(s.windDir) ? ((s.windDir % 360) + 360) % 360 : 0,
        turbulence: clamp01(s.turbulence),
      };
    }
  } catch (_) { /* corrupt entry — fall back to the Clear default */ }
}

function clamp01(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
}

// ---------------------------------------------------------------------------
// Scene objects
// ---------------------------------------------------------------------------

// Build the overhead cloud deck: a flat plane with a soft radial alpha so it
// dissolves at the horizon instead of showing a rim.  Procedural canvas
// texture (no asset fetch); cheap and self-contained.
function makeCloudDeck() {
  const tex = makeCloudTexture();
  const geo = new THREE.PlaneGeometry(CLOUD_SIZE_M, CLOUD_SIZE_M, 1, 1);
  // Plane is XY in three; rotate flat so it's a ceiling (normal pointing down).
  geo.rotateX(Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity: 0,
    depthWrite: false, // never occlude the world it floats over
    fog: true,         // dissolves into the fog/sky at the edges
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = CLOUD_ALTITUDE_M;
  mesh.renderOrder = -1; // draw behind the world so it never pops in front
  mesh.frustumCulled = false;
  return mesh;
}

// A 256² blotchy cloud texture with a soft circular vignette so the deck has
// internal structure and fades to nothing at its rim.  Drawn once.
function makeCloudTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  // Scatter soft grey blobs for texture.
  for (let i = 0; i < 240; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 6 + Math.random() * 34;
    const g = 200 + Math.floor(Math.random() * 55);
    const a = 0.05 + Math.random() * 0.18;
    const grd = ctx.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, `rgba(${g},${g},${g},${a})`);
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grd;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Radial alpha vignette: opaque center, transparent rim.
  const vg = ctx.createRadialGradient(size / 2, size / 2, size * 0.18, size / 2, size / 2, size * 0.5);
  vg.addColorStop(0, 'rgba(255,255,255,1)');
  vg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// One rain layer: `count` points scattered in a [-R..R] × [0..H] × [-R..R]
// column.  A vertex shader makes each point fall on a wrapping clock (modulo
// the column height) so the buffer is static — no per-frame CPU updates — and
// stretches it into a streak; the fragment shader applies the scene fog so
// rain dissolves into the horizon haze.
function makeRainLayer(count, opts) {
  const { size, speed, color } = opts;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count); // 0..1 start offset down the column
  for (let i = 0; i < count; i++) {
    positions[i * 3 + 0] = (Math.random() * 2 - 1) * RAIN_COLUMN_RADIUS;
    positions[i * 3 + 1] = Math.random() * RAIN_COLUMN_HEIGHT;
    positions[i * 3 + 2] = (Math.random() * 2 - 1) * RAIN_COLUMN_RADIUS;
    phases[i] = Math.random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('phase', new THREE.BufferAttribute(phases, 1));
  // Bounding sphere is the whole column; never cull (it tracks the camera).
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, RAIN_COLUMN_HEIGHT / 2, 0), RAIN_COLUMN_RADIUS * 2);

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSpeed: { value: speed },
      uHeight: { value: RAIN_COLUMN_HEIGHT },
      uSize: { value: size },
      uOpacity: { value: 0 },
      uColor: { value: new THREE.Color(color) },
      // Fog uniforms, fed each frame from scene.fog so rain matches the haze.
      fogColor: { value: new THREE.Color(0xffffff) },
      fogNear: { value: BASE_FOG_NEAR },
      fogFar: { value: BASE_FOG_FAR },
    },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */`
      attribute float phase;
      uniform float uTime;
      uniform float uSpeed;
      uniform float uHeight;
      uniform float uSize;
      varying float vFogDepth;
      void main() {
        vec3 p = position;
        // Fall on a wrapping clock so the static buffer animates for free.
        float fall = mod(phase + uTime * uSpeed / uHeight, 1.0);
        p.y = uHeight - fall * uHeight;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vFogDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
        // Point size shrinks with distance; clamped so near rain reads.
        gl_PointSize = uSize * (300.0 / max(-mv.z, 1.0));
      }
    `,
    fragmentShader: /* glsl */`
      precision mediump float;
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform vec3 fogColor;
      uniform float fogNear;
      uniform float fogFar;
      varying float vFogDepth;
      void main() {
        // Vertical streak: keep a thin column inside the point sprite, fade ends.
        vec2 uv = gl_PointCoord - 0.5;
        float streak = smoothstep(0.5, 0.0, abs(uv.x) * 6.0); // thin vertically
        float along = smoothstep(0.5, 0.1, abs(uv.y));        // fade top/bottom
        float a = streak * along * uOpacity;
        if (a < 0.01) discard;
        float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
        vec3 col = mix(uColor, fogColor, fogFactor);
        gl_FragColor = vec4(col, a * (1.0 - fogFactor));
      }
    `,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  pts.renderOrder = 2; // over the world, after the cloud deck
  rainMaterials.push(mat);
  return pts;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

// Attach the weather objects to the renderer's scene.  Idempotent; safe to
// call once after the renderer exists (main.js).  Reads persisted state and
// applies it immediately so a reload restores the last sky.
export function initWeather(renderer) {
  if (!renderer || !renderer.scene) return;
  attachedRenderer = renderer;
  load();

  cloudMesh = makeCloudDeck();
  renderer.scene.add(cloudMesh);

  rainNear = makeRainLayer(RAIN_NEAR_COUNT, { size: 2.2, speed: RAIN_FALL_SPEED, color: 0xb8c6d4 });
  rainFar = makeRainLayer(RAIN_FAR_COUNT, { size: 1.4, speed: RAIN_FALL_SPEED * 0.85, color: 0x95a6b6 });
  renderer.scene.add(rainNear);
  renderer.scene.add(rainFar);

  // Seed the base sky from whatever the sun already set at boot, then apply.
  if (renderer.scene.background instanceof THREE.Color) {
    baseSky.copy(renderer.scene.background);
  }
  applyWeather();
}

// Push the current `state` into the scene and persist it.  Call this on a
// real change (preset/slider); per-frame uses the cheaper retint() below.
export function applyWeather() {
  snapshotBaseSky();
  retint();
  pushWind();
  save();
}

// If the sun has repainted scene.background since we last wrote it, take that
// as the new base sky (a sun-panel date change or the boot setSunDate).
function snapshotBaseSky() {
  const scene = attachedRenderer && attachedRenderer.scene;
  if (!scene) return;
  if (scene.background instanceof THREE.Color
      && !scene.background.equals(_lastWrittenSky)) {
    baseSky.copy(scene.background);
  } else if (scene.fog && scene.fog.color
      && !scene.fog.color.equals(_lastWrittenSky)) {
    baseSky.copy(scene.fog.color);
  }
}

// Write fog distance/color, background, cloud, and rain from `state` + baseSky.
// No localStorage write — safe to run every frame.
function retint() {
  const r = attachedRenderer;
  if (!r || !r.scene) return;
  const scene = r.scene;
  const tint = new THREE.Color(state.tint);
  const wet = state.rain;                              // darkens/greys
  const hazeAmt = Math.max(state.haze, state.rain * 0.6); // pulls fog in

  // Fog: pull the far plane in hard with haze (near-whiteout at 1), tug the
  // color toward the tint, then darken with rain.  Clear (haze 0) restores the
  // shipped 200/800 m fog exactly.
  if (scene.fog) {
    const far = THREE.MathUtils.lerp(BASE_FOG_FAR, 90, hazeAmt);
    const near = THREE.MathUtils.lerp(BASE_FOG_NEAR, 4, hazeAmt);
    scene.fog.far = far;
    scene.fog.near = Math.min(near, far - 1);
    const fogCol = baseSky.clone().lerp(tint, hazeAmt * 0.85);
    fogCol.lerp(new THREE.Color(0x3a4046), wet * 0.4);
    scene.fog.color.copy(fogCol);
    // Keep the horizon (background) matched to the fog so they dissolve, and
    // remember what we wrote so snapshotBaseSky can spot the next sun repaint.
    if (scene.background instanceof THREE.Color) {
      scene.background.copy(fogCol);
      _lastWrittenSky.copy(fogCol);
    }
  }

  // Cloud deck: opacity from the cloud knob; color = sky tinted, then darkened
  // by rain so storm clouds go slate.
  if (cloudMesh) {
    cloudMesh.material.opacity = state.cloud * 0.92;
    const cloudCol = baseSky.clone().lerp(tint, 0.6).lerp(new THREE.Color(0x4a525a), wet * 0.55);
    cloudMesh.material.color.copy(cloudCol);
    cloudMesh.visible = state.cloud > 0.01;
  }

  // Rain layers: opacity from the rain knob (near brighter than far).
  if (rainNear && rainFar) {
    rainNear.material.uniforms.uOpacity.value = wet * 0.6;
    rainFar.material.uniforms.uOpacity.value = wet * 0.4;
    rainNear.visible = wet > 0.01;
    rainFar.visible = wet > 0.01;
  }
}

// Per-frame tick from the render loop (main.js).  Keeps weather glued to the
// moving sun (re-snapshots the base sky if the sun repainted, then retints),
// advances the rain clock, and wraps the rain column around the active camera.
// Fully no-ops when the sky is Clear and dry.
export function updateWeather(dt) {
  const r = attachedRenderer;
  if (!r) return;

  // window.fpvSim is set after initWeather() at boot, so push the persisted
  // wind once it becomes available (independent of the visual weather state —
  // wind can be active while the sky is clear).
  if (!_windPushed) pushWind();

  const active = state.haze > 0.01 || state.cloud > 0.01 || state.rain > 0.01;
  if (active) {
    snapshotBaseSky(); // catch a sun-panel date change without an event bus
    retint();          // cheap (a few color lerps); no localStorage write
  }

  if (state.rain <= 0.01 || !rainNear) return;
  rainTime += dt;

  // Park the rain column on the currently rendered camera's WORLD position
  // (works identically for Truck Drive Cam, Driver FPV, and gimbal-parented Drone FPV!).
  const cam = r._externalCamera || r.activeCamera;
  if (cam) {
    if (typeof cam.getWorldPosition === 'function') {
      cam.getWorldPosition(_tmpCamWorldPos);
      rainNear.position.set(_tmpCamWorldPos.x, _tmpCamWorldPos.y - RAIN_COLUMN_HEIGHT * 0.4, _tmpCamWorldPos.z);
    } else if (cam.position) {
      rainNear.position.set(cam.position.x, cam.position.y - RAIN_COLUMN_HEIGHT * 0.4, cam.position.z);
    }
    rainFar.position.copy(rainNear.position);
  }

  const fog = r.scene && r.scene.fog;
  for (const mat of rainMaterials) {
    mat.uniforms.uTime.value = rainTime;
    if (fog) {
      mat.uniforms.fogColor.value.copy(fog.color);
      mat.uniforms.fogNear.value = fog.near;
      mat.uniforms.fogFar.value = fog.far;
    }
  }
}

// Apply a preset by index and refresh the scene.
export function setPreset(i) {
  const idx = ((i % PRESETS.length) + PRESETS.length) % PRESETS.length;
  const p = PRESETS[idx];
  state.presetIndex = idx;
  state.haze = p.haze;
  state.cloud = p.cloud;
  state.rain = p.rain;
  state.tint = p.tint;
  state.windSpeed = p.wind;
  state.turbulence = p.turb;
  applyWeather();
  if (visible) syncPanel();
}

/// Current steady wind speed (m/s) from the live weather state.  Used by the
/// wind-audio howl layer to scale the environmental wind cue.
export function getWeatherWindSpeed() {
  return state.windSpeed;
}

/// Current live rain intensity in [0, 1] for cab roof patter & windshield drops.
export function getWeatherRain() {
  return state.rain;
}

/**
 * Current steady prevailing wind vector in physics coordinates (`x` east, `y` north, m/s)
 * plus speed & compass heading (degrees, direction wind blows toward).
 */
export function getWeatherWindVector() {
  const rad = (state.windDir * Math.PI) / 180;
  return {
    x: Math.sin(rad) * state.windSpeed,
    y: Math.cos(rad) * state.windSpeed,
    speed: state.windSpeed,
    dirDeg: state.windDir,
  };
}

/// Human-readable name of the active weather preset (or 'Custom').
export function getWeatherPresetName() {
  return state.presetIndex >= 0 && PRESETS[state.presetIndex]
    ? PRESETS[state.presetIndex].name
    : 'Custom';
}

// Step to the next preset (I key or a mapped TX switch).  Returns its name so
// the caller can flash a banner.
export function cycleWeather() {
  const next = (state.presetIndex < 0 ? 0 : state.presetIndex + 1) % PRESETS.length;
  setPreset(next);
  return PRESETS[next].name;
}

// ---------------------------------------------------------------------------
// Panel (styled to match sun-panel.js)
// ---------------------------------------------------------------------------

export function toggleWeatherPanel() {
  visible = !visible;
  if (!visible) {
    closeWindow('weather-panel');
    return;
  }
  if (!panelEl) buildPanel();
  registerWindow(panelEl, {
    id: 'weather-panel', title: 'Weather', defaultSize: { width: 260 },
    persistOpen: true,
    onClose: () => { visible = false; },
  });
  openWindow('weather-panel');
  syncPanel();
}

function buildPanel() {
  panelEl = document.createElement('div');
  panelEl.id = 'weather-panel';
  panelEl.innerHTML = `
    <div class="wx-title">WEATHER & ATMOSPHERE</div>
    <div class="wx-row" id="wx-presets"></div>
    <div class="wx-slider"><label>Haze</label><input type="range" id="wx-haze" min="0" max="1" step="0.01"><span id="wx-haze-v"></span></div>
    <div class="wx-slider"><label>Cloud</label><input type="range" id="wx-cloud" min="0" max="1" step="0.01"><span id="wx-cloud-v"></span></div>
    <div class="wx-slider"><label>Rain</label><input type="range" id="wx-rain" min="0" max="1" step="0.01"><span id="wx-rain-v"></span></div>
    <div class="wx-title" style="margin-top:8px">WIND</div>
    <div class="wx-slider"><label>Speed</label><input type="range" id="wx-wind" min="0" max="15" step="0.5"><span id="wx-wind-v"></span></div>
    <div class="wx-slider"><label>Dir</label><input type="range" id="wx-winddir" min="0" max="360" step="5"><span id="wx-winddir-v"></span></div>
    <div class="wx-slider"><label>Turb</label><input type="range" id="wx-turb" min="0" max="1" step="0.01"><span id="wx-turb-v"></span></div>
    <div class="wx-row" style="margin-top:4px"><button id="wx-gust">Gust</button></div>
    <div class="wx-readout" id="wx-readout"></div>
  `;
  Object.assign(panelEl.style, {
    position: 'absolute',
    top: '70px',
    left: '12px',
    padding: '10px 12px',
    background: 'rgba(20, 20, 40, 0.92)',
    border: '1px solid #2a2a4a',
    borderRadius: '6px',
    font: '12px monospace',
    color: '#cfe3ff',
    zIndex: 30,
    pointerEvents: 'auto',
    minWidth: '190px',
  });
  (document.getElementById('ui-overlay') || document.body).appendChild(panelEl);

  // Preset buttons.
  const presetRow = panelEl.querySelector('#wx-presets');
  PRESETS.forEach((p, i) => {
    const b = document.createElement('button');
    b.textContent = p.name;
    b.dataset.idx = String(i);
    b.addEventListener('click', () => setPreset(i));
    presetRow.appendChild(b);
  });

  // Sliders → Custom: editing any slider drops the preset selection.
  const bind = (id, key) => {
    const el = panelEl.querySelector(id);
    el.addEventListener('input', () => {
      state[key] = parseFloat(el.value);
      state.presetIndex = -1; // custom
      applyWeather();
      syncPanel();
    });
  };
  bind('#wx-haze', 'haze');
  bind('#wx-cloud', 'cloud');
  bind('#wx-rain', 'rain');
  // Wind sliders share the same "editing drops the preset" behavior; they push
  // into the physics via applyWeather() → pushWind().
  bind('#wx-wind', 'windSpeed');
  bind('#wx-winddir', 'windDir');
  bind('#wx-turb', 'turbulence');
  panelEl.querySelector('#wx-gust').addEventListener('click', triggerGust);

  // Style buttons/sliders to match the sun panel idiom.
  for (const b of panelEl.querySelectorAll('button')) {
    Object.assign(b.style, {
      background: '#22224a', color: '#cfe3ff', border: '1px solid #3a3a6a',
      borderRadius: '4px', margin: '2px', padding: '2px 8px', cursor: 'pointer',
      font: 'inherit',
    });
  }
  for (const s of panelEl.querySelectorAll('input[type=range]')) {
    Object.assign(s.style, { flex: '1', accentColor: '#cfe3ff', margin: '0 6px' });
  }
  for (const row of panelEl.querySelectorAll('.wx-slider')) {
    Object.assign(row.style, { display: 'flex', alignItems: 'center', marginTop: '4px' });
    const label = row.querySelector('label');
    Object.assign(label.style, { minWidth: '3.2em' });
    const val = row.querySelector('span');
    Object.assign(val.style, { minWidth: '2.4em', textAlign: 'right' });
  }
  Object.assign(presetRow.style, { display: 'flex', flexWrap: 'wrap', marginBottom: '4px' });
}

// Reflect `state` into the panel widgets.
function syncPanel() {
  if (!panelEl) return;
  panelEl.querySelector('#wx-haze').value = state.haze;
  panelEl.querySelector('#wx-cloud').value = state.cloud;
  panelEl.querySelector('#wx-rain').value = state.rain;
  panelEl.querySelector('#wx-haze-v').textContent = state.haze.toFixed(2);
  panelEl.querySelector('#wx-cloud-v').textContent = state.cloud.toFixed(2);
  panelEl.querySelector('#wx-rain-v').textContent = state.rain.toFixed(2);
  panelEl.querySelector('#wx-wind').value = state.windSpeed;
  panelEl.querySelector('#wx-winddir').value = state.windDir;
  panelEl.querySelector('#wx-turb').value = state.turbulence;
  panelEl.querySelector('#wx-wind-v').textContent = `${state.windSpeed.toFixed(1)}m/s`;
  panelEl.querySelector('#wx-winddir-v').textContent = `${Math.round(state.windDir)}°`;
  panelEl.querySelector('#wx-turb-v').textContent = state.turbulence.toFixed(2);
  // Highlight the active preset button (none when Custom).
  for (const b of panelEl.querySelectorAll('#wx-presets button')) {
    const on = Number(b.dataset.idx) === state.presetIndex;
    b.style.background = on ? '#3a3a8a' : '#22224a';
    b.style.borderColor = on ? '#6a6acf' : '#3a3a6a';
  }
  const label = state.presetIndex >= 0 ? PRESETS[state.presetIndex].name : 'Custom';
  panelEl.querySelector('#wx-readout').textContent = `${label}`;
}
