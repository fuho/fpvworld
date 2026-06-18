// FPV video-link filters (X key, mappable): post-process the FPV camera view
// to look like a real transmission instead of a flawless render.
//
//   digital — HD digital link (DJI-ish): 720p feed, mild oversharpening,
//             color banding, and a pristine -> freeze -> macroblock "cliff"
//             when the link runs out of margin.
//   analog  — 5.8 GHz analog CVBS: 480-line feed, chroma bleed, luma smear,
//             scanlines, per-line jitter, RF snow, rolling tear, comet
//             streaks and a chroma-killer that drops color before luma.
//
// The pipeline is two render passes over the FPV view (plus an optional
// bloom chain): a CAMERA stage that models the lens + sensor (barrel
// distortion, edge chroma, rolling shutter, AGC, bloom, vignette) at the
// link's native line count, then a LINK stage that adds the transmission
// drama and upscales to the screen. The realism trick is still resolution:
// the camera stage outputs at 480/720 lines, so the softness is genuine
// undersampling, not a blur approximation.
//
// Every tunable lives in FILTER_PARAMS, seeded from the constants this
// filter used to hardcode, so the look is unchanged until tuned. Values
// persist to localStorage; a future /filterlab page (and MIDI knobs) drive
// the same params the sim uses. The artifacts respond to a per-frame
// signal-quality scalar (`ctx.signal`) and craft motion (`ctx.angVel`,
// `ctx.vel2D`), which is what makes a feed read as a real radio link.

import * as THREE from 'three';

export const FILTER_MODES = ['none', 'digital', 'analog'];
const STORAGE_KEY = 'fpv_filter_mode';
const PARAMS_KEY = 'fpvsim.filterParams';

// NaN-safe clamp. A naive `v < lo ? lo : v > hi ? hi : v` lets NaN through
// (NaN compares false against both bounds), which would then poison a shader
// uniform (e.g. uSignal from a transient NaN drone-state) or a stored param
// (the localStorage seed below bypasses setFilterParam's NaN guard). Map any
// non-finite input to the low bound so the result is always in [lo, hi].
function clamp(v, lo, hi) {
  if (!(v >= lo)) return lo; // catches NaN and v < lo
  return v > hi ? hi : v;
}

// Declarative registry of every tunable. `scope` ('shared' | 'analog' |
// 'digital') and `bank` (rows of 8 for the future MIDI lab) are metadata for
// the lab; the sim just reads the live values. Defaults are seeded from the
// constants the shaders used to hardcode, so behaviour is identical until a
// value is changed. New lens/signal knobs default to a subtle, realistic look.
export const FILTER_PARAMS = [
  // Bank A — camera / lens (applies to both modes).
  { id: 'distortion',    label: 'Barrel Distortion', min: 0,    max: 0.6,  def: 0.15,   scope: 'shared',  bank: 0 },
  { id: 'chromaEdge',    label: 'Edge Chroma Ab.',   min: 0,    max: 4,    def: 1.0,    scope: 'shared',  bank: 0 },
  { id: 'rollingShutter',label: 'Rolling Shutter',   min: 0,    max: 1,    def: 0.35,   scope: 'shared',  bank: 0 },
  { id: 'vibAmp',        label: 'Jello Amp',         min: 0,    max: 0.01, def: 0.0015, scope: 'shared',  bank: 0 },
  { id: 'vibHz',         label: 'Jello Freq',        min: 0,    max: 120,  def: 60,     scope: 'shared',  bank: 0 },
  { id: 'agcStrength',   label: 'Auto Exposure',     min: 0,    max: 1,    def: 0.6,    scope: 'shared',  bank: 0 },
  { id: 'agcSpeed',      label: 'AGC Speed',         min: 0.2,  max: 8,    def: 2.5,    scope: 'shared',  bank: 0 },
  { id: 'vignette',      label: 'Vignette',          min: 0,    max: 1.5,  def: 0.6,    scope: 'shared',  bank: 0 },
  { id: 'bloomStrength', label: 'Bloom',             min: 0,    max: 2,    def: 0.0,    scope: 'shared',  bank: 0 },
  { id: 'bloomThreshold',label: 'Bloom Threshold',   min: 0,    max: 1.5,  def: 0.8,    scope: 'shared',  bank: 0 },

  // Bank B — analog link.
  { id: 'chroma',     label: 'Chroma Bleed',   min: 0,    max: 6,    def: 2.5,   scope: 'analog', bank: 1 },
  { id: 'smear',      label: 'Luma Smear',     min: 0,    max: 1,    def: 0.4,   scope: 'analog', bank: 1 },
  { id: 'scanline',   label: 'Scanlines',      min: 0,    max: 0.5,  def: 0.1,   scope: 'analog', bank: 1 },
  { id: 'snow',       label: 'RF Snow',        min: 0,    max: 0.6,  def: 0.14,  scope: 'analog', bank: 1 },
  { id: 'lineJitter', label: 'Sync Jitter',    min: 0,    max: 0.01, def: 0.002, scope: 'analog', bank: 1 },
  { id: 'syncGate',   label: 'Tear Rarity',    min: 0,    max: 1,    def: 0.75,  scope: 'analog', bank: 1 },
  { id: 'syncAmp',    label: 'Tear Amount',    min: 0,    max: 0.1,  def: 0.025, scope: 'analog', bank: 1 },
  { id: 'desat',      label: 'CVBS Desat',     min: 0,    max: 1,    def: 0.75,  scope: 'analog', bank: 2 },
  { id: 'colorKill',  label: 'Chroma Killer',  min: 0,    max: 1,    def: 0.35,  scope: 'analog', bank: 2 },
  { id: 'comet',      label: 'Comet Streak',   min: 0,    max: 1,    def: 0.5,   scope: 'analog', bank: 2 },
  { id: 'dotCrawl',   label: 'Dot Crawl',      min: 0,    max: 1,    def: 0.3,   scope: 'analog', bank: 2 },

  // Bank C — digital link.
  { id: 'sharpen',      label: 'Oversharpen',    min: 0,   max: 1.5, def: 0.7,  scope: 'digital', bank: 3 },
  { id: 'bandHi',       label: 'Banding Clean',  min: 8,   max: 64,  def: 40,   scope: 'digital', bank: 3 },
  { id: 'bandLo',       label: 'Banding Glitch', min: 2,   max: 32,  def: 8,    scope: 'digital', bank: 3 },
  { id: 'glitchStress', label: 'Stress Gate',    min: 0,   max: 1,   def: 0.72, scope: 'digital', bank: 3 },
  { id: 'glitchRate',   label: 'Block Rate',     min: 0,   max: 1,   def: 0.99, scope: 'digital', bank: 3 },
  { id: 'blockPx',      label: 'Macroblock Px',  min: 4,   max: 48,  def: 16,   scope: 'digital', bank: 3 },
  { id: 'glitchShift',  label: 'Block Shift',    min: 0,   max: 0.2, def: 0.05, scope: 'digital', bank: 3 },
  { id: 'cliff',        label: 'Signal Cliff',   min: 0,   max: 1,   def: 0.35, scope: 'digital', bank: 4 },
  { id: 'cliffWidth',   label: 'Cliff Width',    min: 0.01,max: 0.5, def: 0.12, scope: 'digital', bank: 4 },
  { id: 'macro',        label: 'Macroblock Mix', min: 0,   max: 1,   def: 0.6,  scope: 'digital', bank: 4 },
  { id: 'smear2D',      label: 'Motion Smear',   min: 0,   max: 1,   def: 0.5,  scope: 'digital', bank: 4 },
];

// Live values, defaults overlaid with whatever the lab last saved.
const FP = {};
for (const p of FILTER_PARAMS) FP[p.id] = p.def;
try {
  const saved = JSON.parse(localStorage.getItem(PARAMS_KEY) || '{}');
  for (const p of FILTER_PARAMS) {
    if (typeof saved[p.id] === 'number') FP[p.id] = clamp(saved[p.id], p.min, p.max);
  }
} catch { /* corrupt storage — keep defaults */ }

let persistTimer = null;
function schedulePersist() {
  clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    try { localStorage.setItem(PARAMS_KEY, JSON.stringify(FP)); } catch { /* quota */ }
  }, 300);
}

/// Set one parameter (real units, clamped to its registry range).
export function setFilterParam(id, value) {
  const meta = FILTER_PARAMS.find((p) => p.id === id);
  if (!meta || typeof value !== 'number' || Number.isNaN(value)) return;
  FP[id] = clamp(value, meta.min, meta.max);
  schedulePersist();
}

/// Bulk set (snapshot recall). Missing keys keep their current value.
export function setFilterParams(values) {
  for (const [id, v] of Object.entries(values || {})) setFilterParam(id, v);
}

/// Snapshot of current values keyed by param id.
export function getFilterParamValues() {
  return { ...FP };
}

export function resetFilterParams() {
  for (const p of FILTER_PARAMS) setFilterParam(p.id, p.def);
}

const VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const NOISE = /* glsl */ `
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
`;

// CAMERA stage: lens + sensor, run before the link downsample. Samples the
// full-res scene target and writes the link-resolution sensor image (still
// linear — colour management happens on the final link pass). Every effect is
// a no-op at zero strength, so default tunings stay faithful.
const CAMERA_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;   // full-res scene (linear)
  uniform sampler2D tBloom;     // 1/4-res bright blur (linear), black when off
  uniform float time;
  uniform vec2  resolution;     // output (link) resolution
  uniform float uAspect;        // linkW / linkH, for round distortion
  uniform float uDistortion;
  uniform float uChromaEdge;
  uniform float uRollShutter;
  uniform vec2  uAngVel;        // screen-space angular rate (yaw, pitch)
  uniform float uVibAmp;
  uniform float uVibHz;
  uniform float uExposure;      // AGC multiply (JS one-pole chasing luma)
  uniform float uBloomStrength;
  uniform float uVignette;
  varying vec2 vUv;

  vec2 barrel(vec2 uv, float k) {
    vec2 c = uv - 0.5;
    c.x *= uAspect;
    float r2 = dot(c, c);
    float f = 1.0 + k * r2 + k * 0.4 * r2 * r2;
    c *= f;
    c.x /= uAspect;
    return c + 0.5;
  }

  void main() {
    vec2 uv = vUv;

    // Rolling shutter: each row is exposed a little later, so yaw/pitch rate
    // and frame vibration shear rows (the "jello" tell).
    float jello = sin(uv.y * 6.2831 * 3.0 + time * uVibHz) * uVibAmp;
    uv.x += uAngVel.x * uRollShutter * (uv.y - 0.5) * 0.1 + jello;
    uv.y += uAngVel.y * uRollShutter * (uv.y - 0.5) * 0.02;

    // Barrel distortion + edge chromatic aberration (R/B split grows with r^2).
    vec2 d = uv - 0.5; d.x *= uAspect;
    float r = length(d);
    vec2 dir = (r > 1e-4) ? d / r : vec2(0.0);
    dir.x /= uAspect;
    vec2 base = barrel(uv, uDistortion);
    float ca = uChromaEdge * r * r / max(resolution.x, 1.0);
    vec3 col = vec3(
      texture2D(tDiffuse, base + dir * ca).r,
      texture2D(tDiffuse, base).g,
      texture2D(tDiffuse, base - dir * ca).b
    );

    // The lens can't see past the sensor edge.
    vec2 ob = step(vec2(0.0), base) * step(base, vec2(1.0));
    col *= ob.x * ob.y;

    // Bloom (bright areas already extracted + blurred at 1/4 res).
    col += texture2D(tBloom, base).rgb * uBloomStrength;

    // AGC auto-exposure: gentle, laggy multiply (pumping is the realism).
    col *= uExposure;

    // Lens vignette.
    col *= 1.0 - dot(d, d) * uVignette;

    gl_FragColor = vec4(col, 1.0);
    // Stays linear — the link pass does the sRGB conversion on screen.
  }
`;

// LINK stage (analog): CVBS transmission over the sensor image. Drives every
// artifact off `uSignal` (1 = perfect, 0 = dead) so the link "fights" with
// range / line-of-sight. Writes to screen, so it converts linear -> sRGB.
const ANALOG_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;   // link-res sensor image (linear)
  uniform float time;
  uniform vec2  resolution;
  uniform float uSignal;
  uniform float uChroma;
  uniform float uSmear;
  uniform float uScanline;
  uniform float uSnow;
  uniform float uLineJitter;
  uniform float uSyncGate;
  uniform float uSyncAmp;
  uniform float uDesat;
  uniform float uColorKill;
  uniform float uComet;
  uniform float uDotCrawl;
  uniform float uSeed;
  varying vec2 vUv;
  ${NOISE}

  void main() {
    vec2 uv = vUv;
    float weak = 1.0 - uSignal; // 0 = perfect, 1 = no signal

    // Per-scanline horizontal jitter (sync wobble), worse on weak signal.
    float line = floor(uv.y * resolution.y);
    uv.x += (hash(vec2(line, floor(time * 60.0) + uSeed)) - 0.5)
            * uLineJitter * (1.0 + weak * 3.0);

    // Rolling tear band — more frequent as the signal drops.
    float gate = step(uSyncGate - weak * 0.4, hash(vec2(floor(time * 1.7), 7.0 + uSeed)));
    float band = exp(-pow((uv.y - fract(time * 0.11)) * 50.0, 2.0));
    uv.x += gate * band * uSyncAmp * (1.0 + weak * 2.0);

    // Chroma bleed: red/blue land a few pixels off the green.
    float px = 1.0 / resolution.x;
    vec3 col = vec3(
      texture2D(tDiffuse, uv + vec2(px * uChroma, 0.0)).r,
      texture2D(tDiffuse, uv).g,
      texture2D(tDiffuse, uv - vec2(px * uChroma, 0.0)).b
    );

    // Luma smear: weak-signal horizontal lowpass.
    vec3 smear = texture2D(tDiffuse, uv - vec2(px, 0.0)).rgb
               + texture2D(tDiffuse, uv + vec2(px, 0.0)).rgb;
    col = mix(col, smear * 0.5, clamp(uSmear * (1.0 + weak), 0.0, 1.0));

    // Comet streak: bright pixels drag a horizontal trail when signal is poor.
    vec3 trail = texture2D(tDiffuse, uv - vec2(px * 4.0, 0.0)).rgb
               + texture2D(tDiffuse, uv - vec2(px * 8.0, 0.0)).rgb;
    col += max(trail * 0.5 - 0.6, 0.0) * uComet * weak;

    // Dot-crawl rainbow on luma edges (subcarrier beat), from neighbour taps.
    float lumaR = dot(texture2D(tDiffuse, uv + vec2(px, 0.0)).rgb, vec3(0.299, 0.587, 0.114));
    float lumaL = dot(texture2D(tDiffuse, uv - vec2(px, 0.0)).rgb, vec3(0.299, 0.587, 0.114));
    float edge = abs(lumaR - lumaL);
    vec3 crawl = vec3(
      sin(uv.x * resolution.x * 2.0 + time * 10.0),
      sin(uv.x * resolution.x * 2.0 + 2.094 + time * 10.0),
      sin(uv.x * resolution.x * 2.0 + 4.188 + time * 10.0)
    );
    col += crawl * edge * uDotCrawl * 0.5;

    // Chroma-killer: below threshold, colour dies before luma does.
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    float chromaAmt = smoothstep(uColorKill * 0.5, uColorKill, uSignal);
    col = mix(vec3(luma), col, chromaAmt);

    // Washed-out CVBS tone: desaturate a touch, lift the blacks.
    col = mix(vec3(luma), col, uDesat) * 0.95 + 0.04;

    // Scanlines + RF snow (snow rises hard as the signal fails).
    col *= 1.0 - uScanline + uScanline * sin(uv.y * resolution.y * 3.14159);
    col += (hash(uv * resolution + fract(time) * 271.0 + uSeed) - 0.5)
           * uSnow * (1.0 + weak * 4.0);

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

// LINK stage (digital): clean and crisp until a signal cliff drops it into
// freeze + macroblock breakup. `q` (1 = pristine, 0 = collapsed) is a
// smoothstep on `uSignal`; the JS freeze logic holds the last sensor frame
// (by skipping the camera re-render), so this shader only adds the breakup.
const DIGITAL_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;   // link-res sensor image (linear)
  uniform float time;
  uniform vec2  resolution;
  uniform float uSignal;
  uniform float uSharpen;
  uniform float uBandHi;
  uniform float uBandLo;
  uniform float uGlitchStress;
  uniform float uGlitchRate;
  uniform float uBlockPx;
  uniform float uGlitchShift;
  uniform float uCliff;
  uniform float uCliffWidth;
  uniform float uMacro;
  uniform vec2  uVel2D;         // screen-space velocity, for motion smear
  uniform float uSeed;
  varying vec2 vUv;
  ${NOISE}

  void main() {
    vec2 uv = vUv;
    // q: stays high, then falls off a cliff as the link runs out of margin.
    float q = smoothstep(uCliff - uCliffWidth, uCliff, uSignal);

    // Macroblock burst: mostly below the cliff, plus a rare stress flicker
    // even when healthy.
    float stress = max(1.0 - q,
      step(uGlitchStress, hash(vec2(floor(time * 0.9), 3.0 + uSeed))) * 0.4);
    vec2 block = floor(uv * resolution / uBlockPx);
    float roll = hash(block + floor(time * 5.0) + uSeed);
    float glitch = step(uGlitchRate, hash(vec2(roll, floor(time * 5.0))))
                 * step(0.001, stress);
    // Wrong-place block sample, dragged along the motion vector (motion smear).
    vec2 disp = (vec2(roll, hash(block.yx)) - 0.5) * uGlitchShift * stress
              + uVel2D * (1.0 - q) * 0.04;
    uv += glitch * disp;

    vec3 col = texture2D(tDiffuse, uv).rgb;

    // Edge-enhancement halo (the digital tell), fades as the link degrades.
    vec2 o = 1.0 / resolution;
    vec3 blur = (texture2D(tDiffuse, uv + vec2(o.x, 0.0)).rgb
               + texture2D(tDiffuse, uv - vec2(o.x, 0.0)).rgb
               + texture2D(tDiffuse, uv + vec2(0.0, o.y)).rgb
               + texture2D(tDiffuse, uv - vec2(0.0, o.y)).rgb) * 0.25;
    col += (col - blur) * uSharpen * q;

    // Compression banding: gentle when clean, brutal inside a glitch.
    float levels = mix(uBandLo, uBandHi, q);
    levels = mix(levels, uBandLo, glitch);
    col = floor(col * levels + 0.5) / levels;

    // Hard posterize tint when a block breaks up.
    col = mix(col, floor(col * 4.0 + 0.5) / 4.0, glitch * uMacro);

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

// Bloom: bright-pass then separable blur, at 1/4 res. Only run when enabled.
const BRIGHT_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform float uThreshold;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(tDiffuse, vUv).rgb;
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    gl_FragColor = vec4(c * step(uThreshold, l), 1.0);
  }
`;

const BLUR_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec2 uTexel;
  uniform vec2 uDir;
  varying vec2 vUv;
  void main() {
    vec2 d = uTexel * uDir;
    vec3 c = texture2D(tDiffuse, vUv).rgb * 0.227;
    c += texture2D(tDiffuse, vUv + d * 1.385).rgb * 0.316;
    c += texture2D(tDiffuse, vUv - d * 1.385).rgb * 0.316;
    c += texture2D(tDiffuse, vUv + d * 3.231).rgb * 0.070;
    c += texture2D(tDiffuse, vUv - d * 3.231).rgb * 0.070;
    gl_FragColor = vec4(c, 1.0);
  }
`;

// Native vertical resolution of each simulated link.
const MODE_LINES = { analog: 480, digital: 720 };

export class FpvFilter {
  constructor() {
    // Guard: localStorage may be absent in SSR/headless environments; treat as
    // no saved preference (mode = 'none') rather than throwing a ReferenceError.
    let saved = null;
    try { saved = localStorage.getItem(STORAGE_KEY); } catch { /* no storage */ }
    this.mode = FILTER_MODES.includes(saved) ? saved : 'none';

    this._quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this._quadScene = new THREE.Scene();
    this._quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null);
    this._quad.frustumCulled = false;
    this._quadScene.add(this._quad);

    // 1x1 black stand-in so the bloom sampler is always bound.
    this._black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
    this._black.needsUpdate = true;

    // Cached render targets, realloc-guarded on size change.
    this._rtFull = null;   // full-res scene (camera-stage input)
    this._rtCam = null;    // link-res sensor image (camera-stage output)
    this._rtBloomA = null;
    this._rtBloomB = null;

    this._prevTime = 0;
    this._frozen = false;
    this._freezeT = 0;
    this._camValid = false; // RT_cam holds a valid frame (freeze can hold it)

    // Auto-exposure (AGC): a laggy one-pole chasing a center-metered luma,
    // refreshed from a tiny readback every few frames so the pumping is cheap.
    this._frame = 0;
    this._exposure = 1;
    this._agcTarget = 1;
    this._lumaBuf = new Uint8Array(8 * 8 * 4);

    this._camMaterial = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: CAMERA_FRAGMENT,
      depthTest: false, depthWrite: false,
      uniforms: {
        tDiffuse: { value: null }, tBloom: { value: this._black },
        time: { value: 0 }, resolution: { value: new THREE.Vector2(1, 1) },
        uAspect: { value: 1 }, uDistortion: { value: 0 }, uChromaEdge: { value: 0 },
        uRollShutter: { value: 0 }, uAngVel: { value: new THREE.Vector2() },
        uVibAmp: { value: 0 }, uVibHz: { value: 0 }, uExposure: { value: 1 },
        uBloomStrength: { value: 0 }, uVignette: { value: 0 },
      },
    });
    this._brightMaterial = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: BRIGHT_FRAGMENT,
      depthTest: false, depthWrite: false,
      uniforms: { tDiffuse: { value: null }, uThreshold: { value: 0.8 } },
    });
    this._blurMaterial = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: BLUR_FRAGMENT,
      depthTest: false, depthWrite: false,
      uniforms: {
        tDiffuse: { value: null }, uTexel: { value: new THREE.Vector2() },
        uDir: { value: new THREE.Vector2(1, 0) },
      },
    });

    const linkUniforms = (extra) => ({
      tDiffuse: { value: null }, time: { value: 0 },
      resolution: { value: new THREE.Vector2(1, 1) },
      uSignal: { value: 1 }, uSeed: { value: 0 }, ...extra,
    });
    this._materials = {
      analog: new THREE.ShaderMaterial({
        vertexShader: VERTEX, fragmentShader: ANALOG_FRAGMENT,
        depthTest: false, depthWrite: false,
        uniforms: linkUniforms({
          uChroma: { value: 2.5 }, uSmear: { value: 0.4 }, uScanline: { value: 0.1 },
          uSnow: { value: 0.14 }, uLineJitter: { value: 0.002 }, uSyncGate: { value: 0.75 },
          uSyncAmp: { value: 0.025 }, uDesat: { value: 0.75 }, uColorKill: { value: 0.35 },
          uComet: { value: 0.5 }, uDotCrawl: { value: 0.3 },
        }),
      }),
      digital: new THREE.ShaderMaterial({
        vertexShader: VERTEX, fragmentShader: DIGITAL_FRAGMENT,
        depthTest: false, depthWrite: false,
        uniforms: linkUniforms({
          uSharpen: { value: 0.7 }, uBandHi: { value: 40 }, uBandLo: { value: 8 },
          uGlitchStress: { value: 0.72 }, uGlitchRate: { value: 0.99 }, uBlockPx: { value: 16 },
          uGlitchShift: { value: 0.05 }, uCliff: { value: 0.35 }, uCliffWidth: { value: 0.12 },
          uMacro: { value: 0.6 }, uVel2D: { value: new THREE.Vector2() },
        }),
      }),
    };
  }

  cycle() {
    const i = FILTER_MODES.indexOf(this.mode);
    this.mode = FILTER_MODES[(i + 1) % FILTER_MODES.length];
    try {
      localStorage.setItem(STORAGE_KEY, this.mode);
    } catch { /* private mode: filter just won't persist */ }
    // A fresh frame is needed after a mode change — don't hold a stale one.
    this._camValid = false;
    this._frozen = false;
    return this.mode;
  }

  _ensureRT(rt, w, h) {
    if (rt && rt.width === w && rt.height === h) return rt;
    rt?.dispose();
    return new THREE.WebGLRenderTarget(w, h);
  }

  /// Release every GPU resource this filter owns. Safe to call once on teardown
  /// (e.g. renderer re-init). Idempotent: nulls fields so a double-call no-ops.
  dispose() {
    for (const rt of [this._rtFull, this._rtCam, this._rtBloomA, this._rtBloomB]) {
      rt?.dispose();
    }
    this._rtFull = this._rtCam = this._rtBloomA = this._rtBloomB = null;
    this._black?.dispose();
    this._quad?.geometry?.dispose();
    for (const m of [this._camMaterial, this._brightMaterial, this._blurMaterial,
      ...Object.values(this._materials || {})]) {
      m?.dispose();
    }
  }

  _runPass(renderer, material, dst) {
    this._quad.material = material;
    renderer.setRenderTarget(dst);
    renderer.render(this._quadScene, this._quadCamera);
    renderer.setRenderTarget(null);
  }

  // Digital signal cliff, mirrored from the shader's smoothstep so the JS
  // freeze logic agrees with what the GPU draws.
  _digitalQ(signal) {
    const a = FP.cliff - FP.cliffWidth;
    const t = clamp((signal - a) / Math.max(FP.cliff - a, 1e-4), 0, 1);
    return t * t * (3 - 2 * t);
  }

  // Decide whether the digital decoder holds the last frame this tick. Below
  // the cliff it drops short freezes more often the worse `q` gets; while
  // frozen it counts down a held window. Deterministic in `time` so the
  // future contact sheets reproduce.
  _updateFreeze(q, dt, time) {
    if (this._frozen) {
      this._freezeT -= dt;
      if (this._freezeT <= 0) this._frozen = false;
    } else if (q < 0.7) {
      const r = Math.abs(Math.sin(time * 12.9898) * 43758.5453 % 1);
      if (r < (0.7 - q) * dt * 8.0) {
        this._frozen = true;
        this._freezeT = 0.08 + (0.7 - q) * 0.5;
      }
    }
    return this._frozen;
  }

  _renderBloom(renderer, srcTex, w, h) {
    const bw = Math.max(1, w >> 2);
    const bh = Math.max(1, h >> 2);
    this._rtBloomA = this._ensureRT(this._rtBloomA, bw, bh);
    this._rtBloomB = this._ensureRT(this._rtBloomB, bw, bh);

    this._brightMaterial.uniforms.tDiffuse.value = srcTex;
    this._brightMaterial.uniforms.uThreshold.value = FP.bloomThreshold;
    this._runPass(renderer, this._brightMaterial, this._rtBloomA);

    const bm = this._blurMaterial;
    bm.uniforms.uTexel.value.set(1 / bw, 1 / bh);
    bm.uniforms.tDiffuse.value = this._rtBloomA.texture;
    bm.uniforms.uDir.value.set(1, 0);
    this._runPass(renderer, bm, this._rtBloomB);
    bm.uniforms.tDiffuse.value = this._rtBloomB.texture;
    bm.uniforms.uDir.value.set(0, 1);
    this._runPass(renderer, bm, this._rtBloomA);

    return this._rtBloomA.texture;
  }

  // Auto-exposure: center-meter the last sensor frame every few frames (cheap
  // 8x8 readback) and lag `_exposure` toward a key-brightness target. The lag
  // is the point — real AGC pumps when you fly into and out of the sun.
  _updateAGC(renderer, w, h, dt) {
    if (this._camValid && this._frame % 12 === 0) {
      const sx = Math.max(0, (w >> 1) - 4);
      const sy = Math.max(0, (h >> 1) - 4);
      try {
        renderer.readRenderTargetPixels(this._rtCam, sx, sy, 8, 8, this._lumaBuf);
        let sum = 0;
        for (let i = 0; i < 64; i++) {
          const o = i * 4;
          sum += 0.299 * this._lumaBuf[o] + 0.587 * this._lumaBuf[o + 1] + 0.114 * this._lumaBuf[o + 2];
        }
        const luma = sum / 64 / 255;
        this._agcTarget = clamp(0.4 / Math.max(luma, 0.04), 0.4, 2.2);
      } catch { this._agcTarget = 1; }
    }
    const blended = 1 + (this._agcTarget - 1) * FP.agcStrength;
    this._exposure += (blended - this._exposure) * clamp(FP.agcSpeed * dt, 0, 1);
  }

  // Render `scene` through `camera` as a simulated video link onto the screen
  // rect (CSS px), blacking out any letterbox bars. `ctx` carries the live
  // link state from the sim; it defaults to a perfect signal + live clock so
  // the call site can stay unchanged. Caller guarantees mode !== 'none'.
  //   ctx = { signal, exposure, angVel:[yaw,pitch], vel2D:[x,y], time, seed }
  render(renderer, scene, camera, rect, fullW, fullH, ctx) {
    const mode = this.mode;
    const lines = MODE_LINES[mode];
    // Guard a zero/degenerate viewport: a minimised window, a display:none
    // canvas, or a pre-layout first frame can hand us rect.h === 0, which makes
    // `rect.w / rect.h` Infinity/NaN. That non-finite aspect then poisons the
    // link render-target width (Math.round(lines * aspect)) — fed straight into
    // THREE.WebGLRenderTarget — and the camera shader's uAspect uniform. Fall
    // back to a sane 16:9 so we allocate a valid (if unseen) frame instead.
    const aspect = (rect.h > 0 && rect.w > 0) ? rect.w / rect.h : 16 / 9;
    const linkW = Math.max(16, Math.round(lines * aspect));
    const linkH = lines;

    const time = ctx?.time ?? performance.now() / 1000;
    const signal = clamp(ctx?.signal ?? 1, 0, 1);
    const angVel = ctx?.angVel ?? [0, 0];
    const vel2D = ctx?.vel2D ?? [0, 0];
    const seed = ctx?.seed ?? 0;

    let dt = time - this._prevTime;
    if (!(dt > 0) || dt > 0.1) dt = 0.016;
    this._prevTime = time;

    // Auto-exposure runs off last frame's sensor image; a caller (the lab) may
    // still pin exposure explicitly via ctx.
    this._frame++;
    this._updateAGC(renderer, linkW, linkH, dt);
    const exposure = ctx?.exposure ?? this._exposure;

    const frozen = mode === 'digital'
      ? this._updateFreeze(this._digitalQ(signal), dt, time)
      : false;

    const bloomOn = FP.bloomStrength > 1e-4;
    const camW = bloomOn ? linkW * 2 : linkW;
    const camH = bloomOn ? linkH * 2 : linkH;

    this._rtFull = this._ensureRT(this._rtFull, camW, camH);
    this._rtCam = this._ensureRT(this._rtCam, linkW, linkH);

    // Hold the last sensor frame while the digital link is frozen — skipping
    // the scene + camera re-render is also the cheaper path.
    if (!frozen || !this._camValid) {
      renderer.setRenderTarget(this._rtFull);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);

      const bloomTex = bloomOn
        ? this._renderBloom(renderer, this._rtFull.texture, camW, camH)
        : this._black;

      const cu = this._camMaterial.uniforms;
      cu.tDiffuse.value = this._rtFull.texture;
      cu.tBloom.value = bloomTex;
      cu.time.value = time;
      cu.resolution.value.set(linkW, linkH);
      cu.uAspect.value = aspect;
      cu.uDistortion.value = FP.distortion;
      cu.uChromaEdge.value = FP.chromaEdge;
      cu.uRollShutter.value = FP.rollingShutter;
      cu.uAngVel.value.set(angVel[0], angVel[1]);
      cu.uVibAmp.value = FP.vibAmp;
      cu.uVibHz.value = FP.vibHz;
      cu.uExposure.value = exposure;
      cu.uBloomStrength.value = FP.bloomStrength;
      cu.uVignette.value = FP.vignette;
      this._runPass(renderer, this._camMaterial, this._rtCam);
      this._camValid = true;
    }

    // Link pass -> screen, applying mode drama and the letterbox dance.
    const mat = this._materials[mode];
    const u = mat.uniforms;
    u.tDiffuse.value = this._rtCam.texture;
    u.time.value = time;
    u.resolution.value.set(linkW, linkH);
    u.uSignal.value = signal;
    u.uSeed.value = seed;
    if (mode === 'analog') {
      u.uChroma.value = FP.chroma; u.uSmear.value = FP.smear;
      u.uScanline.value = FP.scanline; u.uSnow.value = FP.snow;
      u.uLineJitter.value = FP.lineJitter; u.uSyncGate.value = FP.syncGate;
      u.uSyncAmp.value = FP.syncAmp; u.uDesat.value = FP.desat;
      u.uColorKill.value = FP.colorKill; u.uComet.value = FP.comet;
      u.uDotCrawl.value = FP.dotCrawl;
    } else {
      u.uSharpen.value = FP.sharpen; u.uBandHi.value = FP.bandHi;
      u.uBandLo.value = FP.bandLo; u.uGlitchStress.value = FP.glitchStress;
      u.uGlitchRate.value = FP.glitchRate; u.uBlockPx.value = FP.blockPx;
      u.uGlitchShift.value = FP.glitchShift; u.uCliff.value = FP.cliff;
      u.uCliffWidth.value = FP.cliffWidth; u.uMacro.value = FP.macro;
      u.uVel2D.value.set(vel2D[0] * FP.smear2D, vel2D[1] * FP.smear2D);
    }
    this._quad.material = mat;

    const r = renderer;
    r.setScissorTest(false);
    r.setViewport(0, 0, fullW, fullH);
    r.setClearColor(0x000000, 1);
    r.clear();
    r.setViewport(rect.x, rect.y, rect.w, rect.h);
    r.setScissor(rect.x, rect.y, rect.w, rect.h);
    r.setScissorTest(true);
    r.render(this._quadScene, this._quadCamera);
    r.setScissorTest(false);
    r.setViewport(0, 0, fullW, fullH);
    r.setScissor(0, 0, fullW, fullH);
  }
}

// Console hook for tuning before the /filterlab page lands.
if (typeof window !== 'undefined') {
  window.fpvFilterParams = {
    set: setFilterParam, setAll: setFilterParams,
    get: getFilterParamValues, reset: resetFilterParams, list: FILTER_PARAMS,
  };
}
