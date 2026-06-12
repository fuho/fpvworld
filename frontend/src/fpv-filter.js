// FPV video-link filters (X key, mappable): post-process the FPV camera view
// to look like a real transmission instead of a flawless render.
//
//   digital — HD digital link (DJI-ish): 720p feed, mild oversharpening,
//             color banding, and rare macroblock breakup under "link stress".
//   analog  — 5.8 GHz analog CVBS: 480-line feed, chroma bleed, luma smear,
//             scanlines, per-line jitter, RF snow, rolling tear, vignette.
//
// The realism trick is resolution: the scene is rendered into a render
// target at the link's native line count (480/720) and upscaled, so the
// softness is genuine undersampling, not a blur approximation.

import * as THREE from 'three';

export const FILTER_MODES = ['none', 'digital', 'analog'];
const STORAGE_KEY = 'fpv_filter_mode';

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

// Analog CVBS: every artifact is horizontal because that's how the scanline
// signal degrades — chroma lags luma (bleed), weak signal smears, sync
// wobble jitters whole lines, and impulse noise is white snow.
const ANALOG_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform float time;
  uniform vec2 resolution;
  varying vec2 vUv;
  ${NOISE}
  void main() {
    vec2 uv = vUv;

    // Per-scanline horizontal jitter (sync wobble), re-rolled at field rate.
    float line = floor(uv.y * resolution.y);
    uv.x += (hash(vec2(line, floor(time * 60.0))) - 0.5) * 0.002;

    // Rolling tear band: a horizontal stripe that drags the image sideways,
    // gated so it only happens now and then.
    float gate = step(0.75, hash(vec2(floor(time * 1.7), 7.0)));
    float band = exp(-pow((uv.y - fract(time * 0.11)) * 50.0, 2.0));
    uv.x += gate * band * 0.025;

    // Chroma bleed: red and blue land a few pixels off the green.
    float px = 1.0 / resolution.x;
    vec3 col = vec3(
      texture2D(tDiffuse, uv + vec2(px * 2.5, 0.0)).r,
      texture2D(tDiffuse, uv).g,
      texture2D(tDiffuse, uv - vec2(px * 2.5, 0.0)).b
    );

    // Luma smear: weak-signal horizontal lowpass.
    vec3 smear = texture2D(tDiffuse, uv - vec2(px, 0.0)).rgb
               + texture2D(tDiffuse, uv + vec2(px, 0.0)).rgb;
    col = mix(col, smear * 0.5, 0.4);

    // Washed-out CVBS tone: desaturate a touch, lift the blacks.
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(vec3(luma), col, 0.75) * 0.95 + 0.04;

    // Scanlines at the line count, RF snow on top.
    col *= 0.9 + 0.1 * sin(uv.y * resolution.y * 3.14159);
    col += (hash(uv * resolution + fract(time) * 271.0) - 0.5) * 0.14;

    // Lens/CRT vignette.
    vec2 d = vUv - 0.5;
    col *= 1.0 - dot(d, d) * 0.6;

    gl_FragColor = vec4(col, 1.0);
    // The scene target holds linear color; match the canvas's sRGB output.
    #include <colorspace_fragment>
  }
`;

// Digital HD link: clean and crisp until it isn't — oversharpened 720p with
// subtle banding, and occasional 16 px macroblocks misplacing themselves.
const DIGITAL_FRAGMENT = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform float time;
  uniform vec2 resolution;
  varying vec2 vUv;
  ${NOISE}
  void main() {
    vec2 uv = vUv;

    // Macroblock breakup comes in bursts: most seconds the link is clean,
    // then a stress window hits and a sprinkle of 16 px blocks sample from
    // the wrong place and posterize hard.
    float stress = step(0.72, hash(vec2(floor(time * 0.9), 3.0)));
    vec2 block = floor(uv * resolution / 16.0);
    float roll = hash(block + floor(time * 5.0));
    float glitch = stress * step(0.99, hash(vec2(roll, floor(time * 5.0))));
    uv += glitch * (vec2(roll, hash(block.yx)) - 0.5) * 0.05;

    vec3 col = texture2D(tDiffuse, uv).rgb;

    // Edge-enhancement halo: unsharp mask, the digital-feed tell.
    vec2 o = 1.0 / resolution;
    vec3 blur = (texture2D(tDiffuse, uv + vec2(o.x, 0.0)).rgb
               + texture2D(tDiffuse, uv - vec2(o.x, 0.0)).rgb
               + texture2D(tDiffuse, uv + vec2(0.0, o.y)).rgb
               + texture2D(tDiffuse, uv - vec2(0.0, o.y)).rgb) * 0.25;
    col += (col - blur) * 0.7;

    // Compression banding: gentle global quantize, brutal inside a glitch.
    float levels = mix(40.0, 8.0, glitch);
    col = floor(col * levels + 0.5) / levels;

    gl_FragColor = vec4(col, 1.0);
    // The scene target holds linear color; match the canvas's sRGB output.
    #include <colorspace_fragment>
  }
`;

// Native vertical resolution of each simulated link.
const MODE_LINES = { analog: 480, digital: 720 };

export class FpvFilter {
  constructor() {
    const saved = localStorage.getItem(STORAGE_KEY);
    this.mode = FILTER_MODES.includes(saved) ? saved : 'none';
    this._target = null;

    this._quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this._quadScene = new THREE.Scene();
    this._quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null);
    this._quad.frustumCulled = false;
    this._quadScene.add(this._quad);

    const makeMaterial = (fragmentShader) => new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader,
      uniforms: {
        tDiffuse: { value: null },
        time: { value: 0 },
        resolution: { value: new THREE.Vector2(1, 1) },
      },
      depthTest: false,
      depthWrite: false,
    });
    this._materials = {
      analog: makeMaterial(ANALOG_FRAGMENT),
      digital: makeMaterial(DIGITAL_FRAGMENT),
    };
  }

  cycle() {
    const i = FILTER_MODES.indexOf(this.mode);
    this.mode = FILTER_MODES[(i + 1) % FILTER_MODES.length];
    try {
      localStorage.setItem(STORAGE_KEY, this.mode);
    } catch { /* private mode: filter just won't persist */ }
    return this.mode;
  }

  // Render `scene` through `camera` into the link-resolution target, then
  // shade it up onto the screen rect (CSS px), blacking out any letterbox
  // bars across the full canvas. Caller guarantees mode !== 'none'.
  render(renderer, scene, camera, rect, fullW, fullH) {
    const lines = MODE_LINES[this.mode];
    const tw = Math.max(16, Math.round(lines * (rect.w / rect.h)));
    if (!this._target || this._target.width !== tw || this._target.height !== lines) {
      this._target?.dispose();
      this._target = new THREE.WebGLRenderTarget(tw, lines);
    }

    renderer.setRenderTarget(this._target);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);

    const mat = this._materials[this.mode];
    mat.uniforms.tDiffuse.value = this._target.texture;
    mat.uniforms.time.value = performance.now() / 1000;
    mat.uniforms.resolution.value.set(tw, lines);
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
