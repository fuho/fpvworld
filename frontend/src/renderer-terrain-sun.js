/**
 * renderer-terrain-sun.js
 *
 * Terrain + sun cluster extracted from renderer.js (T3 refactor).
 *
 * The public surface is a factory:
 *   createTerrainSun({ scene, sunLight, wideSunLight, hemiLight, ambientLight,
 *                      droneMeshes, activeDroneId,
 *                      _tmpA, _tmpB, _tmpC, _tmpD,
 *                      rendererCapabilities })
 *   → { setSunDate, getSunDate, getSunAzEl, addTerrain, addLaunchPad,
 *       _updateSunPlacement, _launchPad (getter) }
 *
 * The factory does NOT store a circular reference back to the Renderer class.
 * All THREE scene objects are received as explicit arguments.
 */

import * as THREE from 'three';
import { makeRng } from './assets/_kit.js';
import { buildLushGrassGeometry } from './assets/nature.js';
import { makeGroundHSampler } from './world-layout-math.js';
import { ROAD_MAT, LANE_MAT, ROAD_SHOULDER_MAT, PLINTH_MAT } from './world-materials.js';
import { sunPosition } from './sun-position.js';
import { canyonAxis } from './venue.js';

// ---------------------------------------------------------------------------
// Module-level constants (moved from Renderer static fields)
// ---------------------------------------------------------------------------

/** Half-extent of the drone-following ortho shadow frustum (near / crisp). */
export const SUN_SHADOW_RANGE_M = 70;

/** Half-extent of the wide cascade frustum (distant scenery). */
export const SUN_SHADOW_WIDE_RANGE_M = 600;

// Shared axis singletons used in _updateSunPlacement (read-only references).
const _ZERO3  = new THREE.Vector3();
const _XAXIS  = new THREE.Vector3(1, 0, 0);
const _YAXIS  = new THREE.Vector3(0, 1, 0);

// Scratch Color instances for setSunDate — reused via .set()/.copy() to
// eliminate per-call allocations (6 new THREE.Color per call → 0).
// Exported so the existing renderer-sun-alloc tests can import them directly.
export const _SUN_WARM_WHITE = new THREE.Color(0xfff4e0);
export const _SUN_ORANGE     = new THREE.Color(0xff9a40);
export const _MOON_BLUE      = new THREE.Color(0x8aa4d0);
export const _SKY_NIGHT      = new THREE.Color(0x0b1026);
export const _SKY_EMBER      = new THREE.Color(0xe08a52);
export const _SKY_DAY        = new THREE.Color(0x87ceeb);
const _SKY_ZENITH_DAY        = new THREE.Color(0x3b7bc4);
const _SKY_ZENITH_EMBER      = new THREE.Color(0x28365c);
const _SKY_ZENITH_NIGHT      = new THREE.Color(0x040714);
const _SKY_ZENITH_TMP        = new THREE.Color();
const _DESERT_HORIZON_DAY    = new THREE.Color(0xdcc2a4);
const _DESERT_HORIZON_NIGHT  = new THREE.Color(0x16141e);
const _DESERT_ZENITH_DAY     = new THREE.Color(0x2f6cb0);
const _DESERT_TMP            = new THREE.Color();

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * @param {object} deps
 * @param {THREE.Scene}             deps.scene
 * @param {THREE.DirectionalLight}  deps.sunLight
 * @param {THREE.DirectionalLight}  deps.wideSunLight
 * @param {THREE.HemisphereLight}   deps.hemiLight
 * @param {THREE.AmbientLight}      deps.ambientLight
 * @param {Map}                     deps.droneMeshes  — shared ref from Renderer
 * @param {function(): number}      deps.activeDroneId — getter for active id
 * @param {THREE.Vector3}           deps._tmpA/_tmpB/_tmpC/_tmpD — shared scratch
 * @param {object}                  deps.rendererCapabilities — {getMaxAnisotropy}
 */
export function createTerrainSun({
  scene,
  sunLight,
  wideSunLight,
  hemiLight,
  ambientLight,
  droneMeshes,
  activeDroneId,
  _tmpA,
  _tmpB,
  _tmpC,
  _tmpD,
  rendererCapabilities,
}) {
  // ---- Private state -------------------------------------------------------

  let _sunDate = undefined;
  let _sunAzEl = undefined;

  // Initial sun direction (same default as _setupScene).
  const _sunDirThree = new THREE.Vector3(240, 140, 100).normalize();

  // Set by addLaunchPad, consumed by addTerrain.
  let _launchPad = null, _padMesh = null;
  let _terrainMesh = null;
  let _terrainMeta = null;
  const _microCutoutUniform = { value: typeof THREE.Vector3 === 'function' ? new THREE.Vector3(0, 0, -1) : { x: 0, y: 0, z: -1, set() {} } };
  const millLights = [];
  let _waterMesh = null;
  let _distantSkirtMesh = null;
  let _sceneId = 'island';

  // ---- Atmospheric Sky Dome (Rayleigh/Mie gradient + cirrus wisps + horizon mist) ----
  // Pre-allocated uniforms so setSunDate() stays 0-allocation per call.
  let _skyDome = null;
  let _skyUniforms = null;
  if (typeof THREE.ShaderMaterial === 'function' && typeof THREE.SphereGeometry === 'function') {
    _skyUniforms = {
      uZenithColor:  { value: new THREE.Color(0x3b7bc4) },
      uHorizonColor: { value: new THREE.Color(0x87ceeb) },
      uSunColor:     { value: new THREE.Color(0xfff4e0) },
      uSunDir:       { value: _sunDirThree.clone() },
      uWarmth:       { value: 0.15 },
      uDayness:      { value: 1.0 },
      uDesert:       { value: 0.0 },
    };
    const skyMat = new THREE.ShaderMaterial({
      uniforms: _skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uZenithColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        uniform float uWarmth;
        uniform float uDayness;
        uniform float uDesert;
        varying vec3 vWorldDir;

        float cloudNoise(vec2 p) {
          float n = 0.0;
          n += 0.50 * sin(p.x * 1.15 + sin(p.y * 0.85)) * cos(p.y * 1.05 - cos(p.x * 0.65));
          n += 0.30 * sin(p.x * 2.4 - p.y * 1.9 + 1.2);
          n += 0.20 * cos(p.x * 4.7 + p.y * 3.8 + 0.5);
          return n * 0.5 + 0.5;
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);
          // Smooth atmospheric Rayleigh gradient from horizon haze up to deep sky zenith
          float grad = pow(h, 0.52);
          vec3 col = mix(uHorizonColor, uZenithColor, grad);

          // Subtle wispy cirrus cloud / high-altitude haze band synced to sun tint
          if (dir.y > 0.03) {
            vec2 skyUV = dir.xz / (dir.y + 0.26);
            float c1 = cloudNoise(skyUV * 1.15 + vec2(0.4, -0.7));
            float c2 = cloudNoise(skyUV * 2.65 + vec2(-1.3, 0.9));
            float wisp = smoothstep(0.56, 0.86, c1 * 0.65 + c2 * 0.35);
            float bandMask = smoothstep(0.04, 0.22, dir.y) * smoothstep(0.88, 0.25, dir.y);
            vec3 cloudCol = mix(vec3(0.95, 0.97, 1.0), uSunColor, 0.28 + uWarmth * 0.45);
            float cloudAlpha = wisp * bandMask * (0.22 - uDesert * 0.09) * uDayness;
            col = mix(col, cloudCol, cloudAlpha);
          }

          // Warm solar-azimuth horizon glow + Mie forward scattering
          vec3 sunN = normalize(uSunDir);
          float sunDot = max(dot(dir, sunN), 0.0);
          float horizonBand = exp(-abs(dir.y) * 10.5);
          float sunAzBias = 0.45 + 0.55 * pow(sunDot, 2.0);
          col = mix(col, mix(uHorizonColor, uSunColor, 0.55), horizonBand * uWarmth * 0.34 * uDayness * sunAzBias);

          float halo = (pow(sunDot, 8.0) * 0.14 + pow(sunDot, 42.0) * 0.24) * uDayness;
          float core = smoothstep(0.9985, 0.9994, sunDot) * 1.10 * uDayness;
          col += uSunColor * (halo + core) * smoothstep(-0.02, 0.06, dir.y);

          // Guarantee exact match with distance fog color right at & below the horizon
          // so the ocean or distant desert floor melts seamlessly into the sky.
          float seamFade = smoothstep(0.0, 0.075, dir.y);
          col = mix(uHorizonColor, col, seamFade);

          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    _skyDome = new THREE.Mesh(new THREE.SphereGeometry(960, 32, 20), skyMat);
    _skyDome.name = 'AtmosphericSkyDome';
    _skyDome.frustumCulled = false;
    _skyDome.renderOrder = -10;
    _skyDome.onBeforeRender = (_r, _s, cam) => {
      if (cam?.matrixWorld) _skyDome.position.setFromMatrixPosition(cam.matrixWorld);
      // Keep sky horizon locked to live scene.fog.color (which weather.js may tint).
      if (scene.fog?.color) _skyUniforms.uHorizonColor.value.copy(scene.fog.color);
    };
    scene.add(_skyDome);
  }

  // ---- Private helpers -----------------------------------------------------

  // Keep the tight shadow frustum centered on the active drone, snapped to
  // shadow-texel multiples in light space so the shadows don't crawl as the
  // drone moves.
  function _updateSunPlacement() {
    const id = typeof activeDroneId === 'function' ? activeDroneId() : activeDroneId;
    const mesh = droneMeshes.get(id);
    const focus = mesh ? mesh.position : _ZERO3;
    const dir = _sunDirThree;
    const texel = (2 * SUN_SHADOW_RANGE_M) / sunLight.shadow.mapSize.width;

    // Light-space basis for snapping.
    const up = Math.abs(dir.y) > 0.95 ? _XAXIS : _YAXIS;
    const right   = _tmpA.crossVectors(up, dir).normalize();
    const lightUp = _tmpB.crossVectors(dir, right).normalize();
    const px = Math.round(focus.dot(right)   / texel) * texel - focus.dot(right);
    const py = Math.round(focus.dot(lightUp) / texel) * texel - focus.dot(lightUp);
    const snapped = _tmpC.copy(focus)
      .addScaledVector(right, px)
      .addScaledVector(lightUp, py);

    sunLight.target.position.copy(snapped);
    sunLight.position.copy(snapped).addScaledVector(dir, 320);

    // Wide cascade: coarser texel snapping, follows the drone so distant
    // terrain within the 600 m frustum is always covered.
    const wideTexel = (2 * SUN_SHADOW_WIDE_RANGE_M) / wideSunLight.shadow.mapSize.width;
    const wpx = Math.round(focus.dot(right)   / wideTexel) * wideTexel - focus.dot(right);
    const wpy = Math.round(focus.dot(lightUp) / wideTexel) * wideTexel - focus.dot(lightUp);
    const wideSnapped = _tmpD.copy(focus)
      .addScaledVector(right, wpx)
      .addScaledVector(lightUp, wpy);
    wideSunLight.target.position.copy(wideSnapped);
    wideSunLight.position.copy(wideSnapped).addScaledVector(dir, 700);
  }

  // Seamless periodic multi-octave tile generator for close-up FPV speed cues.
  // Modes: 'ground' (turf/soil), 'asphalt' (weathered road), 'shoulder' (gravel verge),
  // and 'concrete' (weathered slab/masonry with expansion joints & staining).
  function _createSurfaceTexture(kind = 'ground') {
    if (typeof document === 'undefined') return null;
    const seeds = { ground: 219, asphalt: 341, shoulder: 487, concrete: 613, canyon: 733 };
    const rng = makeRng(seeds[kind] ?? 219);
    const size = kind === 'ground' || kind === 'asphalt' || kind === 'canyon' ? 512 : 256;
    const canvas = document.createElement('canvas');
    if (typeof canvas?.getContext !== 'function') return null;
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Two periodic value-noise octaves (coarse + mid) so tiling edges stay seamless
    // and visible repetition breaks up at low altitude.
    const makeLattice = (n) => Array.from({ length: n * n }, () => rng());
    const c1 = kind === 'concrete' ? 6 : 8;
    const c2 = kind === 'concrete' ? 18 : 24;
    const lat1 = makeLattice(c1);
    const lat2 = makeLattice(c2);
    const sample = (lat, n, fx, fy) => {
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const tx = fx - x0, ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const l = (ix, iy) => lat[((iy % n + n) % n) * n + ((ix % n + n) % n)];
      return l(x0, y0) * (1 - sx) * (1 - sy) + l(x0 + 1, y0) * sx * (1 - sy)
           + l(x0, y0 + 1) * (1 - sx) * sy + l(x0 + 1, y0 + 1) * sx * sy;
    };

    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      const ny = y / size;
      for (let x = 0; x < size; x++) {
        const nx = x / size;
        const low = sample(lat1, c1, nx * c1, ny * c1);
        const mid = sample(lat2, c2, nx * c2, ny * c2);
        const grain = rng();
        const i = (y * size + x) * 4;
        if (kind === 'asphalt') {
          const v = 132 + low * 34 + mid * 28 + grain * 58;
          img.data[i] = v;
          img.data[i + 1] = v * 0.99;
          img.data[i + 2] = v * 0.97;
        } else if (kind === 'shoulder') {
          const v = 148 + low * 40 + mid * 34 + grain * 44;
          img.data[i] = Math.min(255, v * 1.05);
          img.data[i + 1] = Math.min(255, v * 0.98);
          img.data[i + 2] = Math.min(255, v * 0.85);
        } else if (kind === 'concrete') {
          const stain = low * 38 + mid * 24;
          const v = 166 + stain + grain * 26;
          img.data[i] = Math.min(255, v * 1.01);
          img.data[i + 1] = Math.min(255, v * 1.00);
          img.data[i + 2] = Math.min(255, v * 0.96);
        } else if (kind === 'canyon') {
          // Isotropic multi-octave desert sandstone grain & weathered mineral mottling
          // (no parallel UV striping — geological strata are applied by elevation).
          const mottle = (low - 0.5) * 44 + (mid - 0.5) * 30;
          const v = 188 + mottle + (grain - 0.5) * 28;
          img.data[i]     = Math.min(255, Math.max(0, v * 1.06));
          img.data[i + 1] = Math.min(255, Math.max(0, v * 0.96));
          img.data[i + 2] = Math.min(255, Math.max(0, v * 0.87));
        } else {
          // Ground luminance detail (multiplies terrain vertex colours)
          const v = 168 + low * 44 + mid * 24 + grain * 28;
          img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.min(255, v);
        }
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    if (kind === 'concrete') {
      // Subtle concrete slab control joints and weathered blotches
      ctx.strokeStyle = 'rgba(55, 52, 46, 0.24)';
      ctx.lineWidth = 2;
      for (const pos of [size * 0.25, size * 0.75]) {
        ctx.beginPath(); ctx.moveTo(pos, 0); ctx.lineTo(pos, size); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, pos); ctx.lineTo(size, pos); ctx.stroke();
      }
      for (let i = 0; i < 90; i++) {
        const r = 2 + rng() * 11;
        ctx.fillStyle = `rgba(60, 56, 48, ${0.03 + rng() * 0.06})`;
        ctx.beginPath(); ctx.arc(rng() * size, rng() * size, r, 0, Math.PI * 2); ctx.fill();
      }
    } else if (kind === 'asphalt') {
      // Sparse weathered aggregate & hairline tar repairs
      for (let i = 0; i < 420; i++) {
        const r = 0.8 + rng() * 2.2;
        const bright = rng() > 0.45 ? 210 : 50;
        ctx.fillStyle = `rgba(${bright}, ${bright}, ${bright}, ${0.06 + rng() * 0.1})`;
        ctx.beginPath(); ctx.arc(rng() * size, rng() * size, r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = 'rgba(30, 28, 26, 0.22)';
      ctx.lineWidth = 1.5;
      for (let c = 0; c < 6; c++) {
        let px = rng() * size, py = rng() * size;
        ctx.beginPath(); ctx.moveTo(px, py);
        for (let s = 0; s < 5; s++) {
          px += (rng() - 0.5) * 42;
          py += (rng() - 0.5) * 42;
          ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    } else if (kind === 'shoulder') {
      // Coarse gravel stones & dry grass flecks along road verges
      for (let i = 0; i < 360; i++) {
        const r = 1 + rng() * 2.6;
        const c = rng() > 0.5 ? '175, 162, 138' : '72, 64, 50';
        ctx.fillStyle = `rgba(${c}, ${0.12 + rng() * 0.16})`;
        ctx.beginPath(); ctx.arc(rng() * size, rng() * size, r, 0, Math.PI * 2); ctx.fill();
      }
    } else if (kind === 'canyon') {
      // Organic desert sandstone mineral blotches, varied hairline cracks, & fine gravel
      for (let i = 0; i < 140; i++) {
        const r = 4 + rng() * 18;
        ctx.fillStyle = rng() > 0.5
          ? `rgba(110, 58, 34, ${0.03 + rng() * 0.05})`
          : `rgba(226, 186, 142, ${0.03 + rng() * 0.05})`;
        ctx.beginPath();
        ctx.arc(rng() * size, rng() * size, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(72, 38, 22, 0.11)';
      ctx.lineWidth = 1.1;
      for (let i = 0; i < 14; i++) {
        let px = rng() * size, py = rng() * size;
        const baseAng = rng() * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(px, py);
        for (let s = 0; s < 5; s++) {
          const a = baseAng + (rng() - 0.5) * 1.1;
          const step = 12 + rng() * 24;
          px += Math.cos(a) * step;
          py += Math.sin(a) * step;
          ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
      for (let i = 0; i < 640; i++) {
        const r = 0.8 + rng() * 2.8;
        const dark = rng() > 0.45;
        ctx.fillStyle = dark ? 'rgba(68, 40, 24, 0.11)' : 'rgba(226, 190, 148, 0.10)';
        ctx.beginPath();
        ctx.arc(rng() * size, rng() * size, r, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Rich plush turf detail: layered organic clover/moss blotches, subtle soil
      // flecks, and hundreds of directional grass-blade strokes so low-altitude
      // flight reads like tactile ground instead of a flat shaded plane.
      for (let i = 0; i < 420; i++) {
        const r = 2 + rng() * 6.5;
        ctx.fillStyle = rng() > 0.28
          ? `rgba(28, 46, 18, ${0.05 + rng() * 0.08})`
          : `rgba(116, 102, 64, ${0.04 + rng() * 0.07})`;
        ctx.beginPath();
        ctx.arc(rng() * size, rng() * size, r, 0, Math.PI * 2);
        ctx.fill();
      }
      // Fine overlapping grass blade wisps (dark root + sunlit olive tips)
      ctx.lineCap = 'round';
      for (let i = 0; i < 1600; i++) {
        const px = rng() * size;
        const py = rng() * size;
        const ang = rng() * Math.PI * 2;
        const len = 3 + rng() * 7;
        const bright = rng() > 0.45;
        ctx.strokeStyle = bright
          ? `rgba(218, 232, 172, ${0.09 + rng() * 0.12})`
          : `rgba(26, 40, 18, ${0.10 + rng() * 0.14})`;
        ctx.lineWidth = 0.8 + rng() * 1.1;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len);
        ctx.stroke();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(8, rendererCapabilities.getMaxAnisotropy());
    return tex;
  }

  // Seamless periodic turf micro-relief heightmap so sunlight catches tiny
  // grass clumps, soil texture, and pebbles across every square metre of ground.
  function _createGroundBumpTexture() {
    if (typeof document === 'undefined') return null;
    const size = 256;
    const canvas = document.createElement('canvas');
    if (typeof canvas?.getContext !== 'function') return null;
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const img = ctx.createImageData(size, size);
    const rng = makeRng(9173);
    const makeLattice = (cells) => {
      const g = new Float32Array(cells * cells);
      for (let i = 0; i < g.length; i++) g[i] = rng();
      return g;
    };
    const sample = (g, cells, u, v) => {
      const x0 = Math.floor(u) % cells, y0 = Math.floor(v) % cells;
      const x1 = (x0 + 1) % cells, y1 = (y0 + 1) % cells;
      const fx = u - Math.floor(u), fy = v - Math.floor(v);
      const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      const a = g[y0 * cells + x0] * (1 - sx) + g[y0 * cells + x1] * sx;
      const b = g[y1 * cells + x0] * (1 - sx) + g[y1 * cells + x1] * sx;
      return a * (1 - sy) + b * sy;
    };
    const l1 = makeLattice(12), l2 = makeLattice(36);
    for (let y = 0; y < size; y++) {
      const ny = y / size;
      for (let x = 0; x < size; x++) {
        const nx = x / size;
        const h = sample(l1, 12, nx * 12, ny * 12) * 0.45
          + sample(l2, 36, nx * 36, ny * 36) * 0.35
          + rng() * 0.20;
        const v = Math.max(0, Math.min(255, Math.round(h * 255)));
        const idx = (y * size + x) * 4;
        img.data[idx] = img.data[idx + 1] = img.data[idx + 2] = v;
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    // Crisp high-frequency turf clump ridges
    ctx.lineCap = 'round';
    for (let i = 0; i < 900; i++) {
      const px = rng() * size, py = rng() * size;
      const ang = rng() * Math.PI * 2, len = 2 + rng() * 5;
      const shade = rng() > 0.4 ? 230 : 35;
      ctx.strokeStyle = `rgba(${shade}, ${shade}, ${shade}, 0.28)`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = Math.min(4, rendererCapabilities.getMaxAnisotropy());
    return tex;
  }

  // Seamless periodic multi-directional capillary ripple heightmap for restrained
  // water highlights that respond naturally to the time-of-day sun direction.
  function _createWaterBumpTexture() {
    if (typeof document === 'undefined') return null;
    const size = 256;
    const canvas = document.createElement('canvas');
    if (typeof canvas?.getContext !== 'function') return null;
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const img = ctx.createImageData(size, size);
    const tau = Math.PI * 2;
    for (let y = 0; y < size; y++) {
      const v = (y / size) * tau;
      for (let x = 0; x < size; x++) {
        const u = (x / size) * tau;
        // Periodic crossed swells + fine wind ripples (tileable across [0, 2π])
        const h =
          Math.sin(u * 2 + v * 1) * 0.30 +
          Math.sin(u * -1 + v * 3 + 0.9) * 0.24 +
          Math.sin(u * 4 - v * 2 + 1.7) * 0.18 +
          Math.sin(u * 3 + v * 5 + 2.4) * 0.14 +
          Math.sin(u * -6 + v * 4 + 0.4) * 0.14;
        const g = Math.max(0, Math.min(255, Math.round(128 + h * 110)));
        const idx = (y * size + x) * 4;
        img.data[idx] = img.data[idx + 1] = img.data[idx + 2] = g;
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(340, 340);
    tex.anisotropy = Math.min(4, rendererCapabilities.getMaxAnisotropy());
    return tex;
  }

  function _createGroundTexture(asphalt = false) {
    return _createSurfaceTexture(asphalt ? 'asphalt' : 'ground');
  }

  // ---- Public API ----------------------------------------------------------

  // Drive the lighting from real solar geometry at the island's home
  // coordinates. Call again to change the time of day; getSunDate() returns
  // the currently applied date.
  function setSunDate(date) {
    _sunDate = date;
    const { azimuthDeg, elevationDeg } = sunPosition(date);
    _sunAzEl = { azimuthDeg, elevationDeg };

    // Light direction: azimuth is from north, clockwise; physics frame is
    // x east / y north / z up, three frame is x east / y up / z south.
    // Below ~8 deg the light source pivots no lower (a sun on the horizon
    // would rake shadows across the whole map) while intensity fades out.
    const az = THREE.MathUtils.degToRad(azimuthDeg);
    const el = THREE.MathUtils.degToRad(Math.max(elevationDeg, 8));
    const east  = Math.sin(az) * Math.cos(el);
    const north = Math.cos(az) * Math.cos(el);
    _sunDirThree.set(east, Math.sin(el), -north).normalize();

    // Day-night ramps. "dayness" fades over civil twilight (-6..+10 deg).
    const t = (lo, hi, x) => Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
    const dayness = t(-6, 10, elevationDeg);
    const warmth  = 1 - t(2, 30, elevationDeg); // 1 = sun on the horizon

    // Direct sun: warm and weak at the horizon, bright white-ish high up;
    // a whisper of blue "moonlight" keeps night flyable.
    // Reuse module-level scratch Color fields — no allocations per call.
    const sunColor = _SUN_WARM_WHITE.set(0xfff4e0).lerp(_SUN_ORANGE.set(0xff9a40), warmth);
    // Poor-man's CSM: split the total sun intensity 50/50 between the near
    // and wide cascades so both cast real shadows.  Within 70 m both shadow
    // maps apply → full-depth shadows; beyond 70 m only the wide map applies
    // → half-depth shadows (fine at distance).  Total diffuse contribution
    // equals the original single-light value (0.08 + 2.65 * dayness).
    const totalSunIntensity = 0.08 + 2.65 * dayness;
    if (dayness > 0.02) {
      sunLight.color.copy(sunColor);
      wideSunLight.color.copy(sunColor);
    } else {
      sunLight.color.set(0x8aa4d0);
      wideSunLight.color.set(0x8aa4d0);
    }
    sunLight.intensity      = totalSunIntensity * 0.5;
    wideSunLight.intensity  = totalSunIntensity * 0.5;

    hemiLight.intensity    = 0.1 + 0.86 * dayness;
    ambientLight.intensity = 0.08 + 0.36 * dayness;

    // Sky: night -> sunset ember -> daylight blue.
    // Reset scratch fields to their fixed palette values before lerping
    // (lerp mutates in place, so we must re-seed each call).
    const night = _SKY_NIGHT.set(0x0b1026);
    const ember = _SKY_EMBER.set(0xe08a52);
    const day   = _SKY_DAY.set(0x87ceeb);
    const sky   = elevationDeg < 0
      ? night.lerp(ember, t(-10, 0, elevationDeg) * 0.7)
      : ember.lerp(day, t(0, 18, elevationDeg));
    // For arid Canyon, warm the horizon haze toward sunlit desert dust so
    // distant sandstone mesas dissolve naturally into atmospheric warmth.
    if (_sceneId === 'canyon') {
      const desertHaze = _DESERT_TMP.copy(_DESERT_HORIZON_NIGHT).lerp(_DESERT_HORIZON_DAY, dayness);
      sky.lerp(desertHaze, 0.58);
    }
    // Copy into the existing scene.background Color (do NOT replace the
    // reference: scene.background would then point to a static scratch field
    // that gets re-seeded on every call, corrupting the colour on the next tick).
    scene.background.copy(sky);
    // The fog is the horizon; it has to dissolve into the same sky.
    if (scene.fog) scene.fog.color.copy(sky);

    // Sync sky dome uniforms without allocating new Color/Vector3 instances.
    if (_skyUniforms) {
      _skyUniforms.uHorizonColor.value.copy(sky);
      const zNight = _SKY_ZENITH_NIGHT.set(0x040714);
      const zEmber = _SKY_ZENITH_EMBER.set(0x28365c);
      const zDay   = _SKY_ZENITH_DAY.set(_sceneId === 'canyon' ? _DESERT_ZENITH_DAY.getHex() : 0x3b7bc4);
      const zenith = elevationDeg < 0
        ? _SKY_ZENITH_TMP.copy(zNight).lerp(zEmber, t(-10, 0, elevationDeg) * 0.65)
        : _SKY_ZENITH_TMP.copy(zEmber).lerp(zDay, t(0, 22, elevationDeg));
      _skyUniforms.uZenithColor.value.copy(zenith);
      _skyUniforms.uSunColor.value.copy(sunColor);
      _skyUniforms.uSunDir.value.copy(_sunDirThree);
      _skyUniforms.uWarmth.value = warmth;
      _skyUniforms.uDayness.value = dayness;
      _skyUniforms.uDesert.value = _sceneId === 'canyon' ? 1.0 : 0.0;
    }
  }

  function getSunDate() {
    return _sunDate ?? null;
  }

  function getSunAzEl() {
    return _sunAzEl ?? null;
  }

  // The terrain mesh is displaced from the physics heightfield, serialized
  // as { width_m, height_m, spacing_m, cols, rows, heights } with row-major
  // heights (index iy * cols + ix, x from -width_m/2, y from -height_m/2).
  // The default generated terrain is always square (cols === rows, width_m === height_m).
  function addTerrain(terrain) {
    _sceneId = terrain.sceneId ?? 'island';
    // Flight menus can switch from Bando to a custom map and back repeatedly.
    for (const light of millLights) scene.remove(light);
    millLights.length = 0;
    if (_padMesh) _padMesh.visible = _sceneId !== 'custom';
    // Allow hot-swapping terrain at runtime (e.g. launching a Map Editor custom world).
    if (_terrainMesh && typeof scene.remove === 'function') {
      scene.remove(_terrainMesh);
      _terrainMesh.geometry?.dispose?.();
      _terrainMesh = null;
    }
    if (_waterMesh && typeof scene.remove === 'function') {
      scene.remove(_waterMesh);
      _waterMesh.geometry?.dispose?.();
      _waterMesh = null;
    }
    if (_distantSkirtMesh && typeof scene.remove === 'function') {
      scene.remove(_distantSkirtMesh);
      _distantSkirtMesh.geometry?.dispose?.();
      _distantSkirtMesh = null;
    }
    if (_grassCarpet && typeof scene.remove === 'function') {
      scene.remove(_grassCarpet);
      _grassCarpet.geometry?.dispose?.();
      _grassCarpet = null;
      _grassGroundH = null;
      _grassMaskFn = null;
    }
    if (terrain.externalGround) {
      _terrainMeta = null;
      _microCutoutUniform.value.set(0, 0, -1);
      return; // World Studio owns its ground, water and vegetation.
    }
    const cols = terrain.cols ?? terrain.samples;  // compat: old builds used samples
    const spacing = terrain.spacing_m;
    const sizeW = terrain.width_m ?? terrain.size_m;
    const { heights } = terrain;
    const rows = terrain.rows ?? cols;
    const sizeH = terrain.height_m ?? sizeW;
    const n    = cols;
    const size = sizeW;
    const half = size / 2;

    const wl        = terrain.water_level_m ?? -1.0;
    const wetColor  = new THREE.Color(0x57533e);  // flooded ground, under water
    const shallowBedColor = new THREE.Color(0x63aba7); // sunlit turquoise coastal shallows
    const deepBedColor    = new THREE.Color(0x1b465e); // deep seabed under cove/ocean
    const foamShoreColor  = new THREE.Color(0xdbe3d8); // delicate coastal surf/foam line
    const sandColor = new THREE.Color(0xc4b287);  // beaches and lake shores
    const canyon = terrain.sceneId === 'canyon';
    const surfaces = terrain.sceneId === 'custom' && typeof terrain.surfaces === 'string' &&
      terrain.surfaces.length === rows * cols ? terrain.surfaces : null;
    const gravelColor = new THREE.Color(0x9b9080);
    const baseColor = new THREE.Color(canyon ? 0xb9a376 : 0x678f42);  // meadows: lush grass green
    const highColor = new THREE.Color(canyon ? 0xa57956 : 0x878c52);  // hilltops: warm highland grass
    const rockColor = new THREE.Color(canyon ? 0xba8964 : 0x7d7a72);  // rim mountains: bare rock
    const slopeColor = new THREE.Color(canyon ? 0x955d44 : 0x8a7351); // steep faces: dirt/rock

    const positions = new Float32Array(n * rows * 3);
    const colors    = new Float32Array(n * rows * 3);
    const uvs       = new Float32Array(n * rows * 2);
    const color     = new THREE.Color();
    for (let iy = 0; iy < rows; iy++) {
      for (let ix = 0; ix < n; ix++) {
        const i = iy * n + ix;
        const x = ix * spacing - half;
        const y = iy * spacing - sizeH / 2;
        let h = heights[i];
        // Sink the heightfield under the launch slab (render only): the
        // crisp box is the visible surface there, and coincident plateau
        // triangles would z-fight its top face. The dipped skirt seam is
        // hidden behind the slab's side walls.
        const pad = terrain.sceneId === 'custom' ? null : _launchPad;
        if (pad && Math.abs(x) <= pad.half_extent_m && Math.abs(y) <= pad.half_extent_m) {
          h -= 0.15;
        }
        // Shoreline anti-shimmer (render only): terrain sitting just under the
        // water line is near-coplanar with the flat water plane and z-fights —
        // flickering at the shore — as the camera moves at altitude, where depth
        // precision is worst. polygonOffset only biases that contest; here we
        // open a real geometric gap. Sink the submerged shelf so every vertex
        // below the water line clears the plane by at least ~0.6 m: the drop
        // grows from 0 well below water up to 0.6 m right at the shore. The
        // crossing (h = wl) itself is untouched, so the visible beach and
        // waterline don't move; the depressed shelf is hidden under the
        // semi-opaque water anyway.
        if (h < wl) {
          h -= Math.max(0, 0.6 - (wl - h));
        }
        // Physics (x, y, z) -> three (x, z, -y).
        positions[i * 3]     = x;
        positions[i * 3 + 1] = h;
        positions[i * 3 + 2] = -y;
        uvs[i * 2]     = ix / (n - 1);
        uvs[i * 2 + 1] = iy / (rows - 1);
        // Fixed height bands relative to the water line: turquoise coastal shallows
        // grading to deep seabed under water, delicate foam/sand shore, lush meadows,
        // warm highland crests, and bare rim rock.
        if (h < wl - 0.18) {
          if (terrain.sceneId === 'island') {
            const depthT = Math.min(1, Math.max(0, (wl - h - 0.6) / 3.4));
            color.lerpColors(shallowBedColor, deepBedColor, depthT);
          } else {
            color.copy(wetColor);
          }
        } else if (h <= wl + 0.16 && terrain.sceneId === 'island') {
          const shoreT = (h - (wl - 0.18)) / 0.34;
          color.lerpColors(foamShoreColor, sandColor, shoreT * 0.65);
        } else if (h <= wl + 0.6) {
          color.lerpColors(terrain.sceneId === 'island' ? foamShoreColor : wetColor, sandColor,
            Math.min(1, Math.max(0, (h - (wl - 0.2)) / 0.8)));
        } else if (terrain.sceneId === 'custom') {
          // Custom maps (e.g. Living World valleys) can sit at arbitrary altitudes;
          // shade elevation bands relative to water level so meadows stay green.
          const relH = h - wl;
          if (relH <= 2.8) {
            color.lerpColors(sandColor, baseColor, Math.max(0, (relH - 0.6) / 2.2));
          } else if (relH <= 28) {
            color.lerpColors(baseColor, highColor, (relH - 2.8) / 25.2);
          } else if (relH <= 58) {
            color.lerpColors(highColor, rockColor, (relH - 28) / 30);
          } else {
            color.copy(rockColor);
          }
        } else if (h <= wl + 2.8) {
          color.lerpColors(sandColor, baseColor, (h - (wl + 0.6)) / 2.2);
        } else if (h <= 9) {
          color.lerpColors(baseColor, highColor, (h - (wl + 2.8)) / (9 - wl - 2.8));
        } else if (h <= 20) {
          color.lerpColors(highColor, rockColor, (h - 9) / 11);
        } else {
          color.copy(rockColor);
        }
        // Editor rows start at the north edge. Water colour is a surface
        // hint only. The actual water plane follows the physical heightfield.
        if (surfaces && h >= wl) {
          const surface = surfaces[(rows - 1 - iy) * cols + ix];
          if (surface === '1') color.copy(sandColor);
          if (surface === '2') color.copy(shallowBedColor);
          if (surface === '3') color.copy(gravelColor);
          if (surface === '4') color.copy(rockColor);
        }
        colors[i * 3]     = color.r;
        colors[i * 3 + 1] = color.g;
        colors[i * 3 + 2] = color.b;
      }
    }

    const indices = [];
    for (let iy = 0; iy < rows - 1; iy++) {
      for (let ix = 0; ix < n - 1; ix++) {
        const a = iy * n + ix;
        const b = a + 1;
        const c = a + n;
        const d = c + 1;
        // Wound for +three-y (up) normals given z = -y.
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color',    new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('uv',       new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals(); // after displacement, so shading follows the hills

    // Slope-based tint: steeper faces shift toward dirt/rock so the hills
    // read as 3D forms instead of a uniform green mass.
    const normals = geo.getAttribute('normal');
    const creekDryColor  = new THREE.Color(0xcab289); // sunlit sandy arroyo bank
    const creekDampColor = new THREE.Color(0x88765e); // damp pebble wash centerline
    const concreteColor  = new THREE.Color(0x9e9b94);
    const gravelVerge    = new THREE.Color(0x8a8272);
    const drivewayColor  = new THREE.Color(0x6d6a64);
    for (let i = 0; i < n * rows; i++) {
      const steep = Math.min(1, Math.max(0, (1 - normals.getY(i)) * 7));
      color.setRGB(colors[i * 3], colors[i * 3 + 1], colors[i * 3 + 2]);
      color.lerp(slopeColor, steep * 0.7);
      const x = positions[i * 3], h = positions[i * 3 + 1], z = positions[i * 3 + 2];
      if (canyon) {
        // Multi-octave organic sandstone rock variation + distinct elevation strata
        // concentrated on steeper cliff faces so canyon walls read as layered mesas.
        const warp = 1.4 * Math.sin(z * 0.055 + x * 0.04) + 0.8 * Math.cos(x * 0.11 - z * 0.09);
        const primaryStrata = Math.sin((h + warp) * 1.15);
        const secondaryStrata = Math.cos((h - warp * 0.55) * 0.48);
        const strata = (0.115 * primaryStrata + 0.065 * secondaryStrata) * (0.32 + 0.68 * steep);
        const mottle = 0.065 * Math.sin(x * 0.08 + z * 0.06) + 0.045 * Math.cos(x * 0.19 - z * 0.15);
        color.multiplyScalar(1 + strata + mottle);
        if (steep > 0.35 && primaryStrata > 0.45) {
          // Pale buff sandstone ledge band contrasting against darker red-ochre strata
          color.lerp(creekDryColor, 0.18 * steep);
        }

        // Subtle dry/shallow meandering creekbed wash along canyonAxis
        const py = -z;
        const wander = 1.1 * Math.sin(py * 0.09) + 0.55 * Math.cos(py * 0.21);
        const distAxis = Math.abs(x - (canyonAxis(py) + wander));
        if (distAxis < 5.0 && steep < 0.45 && h > wl + 0.4) {
          const bankT = Math.max(0, 1 - distAxis / 5.0);
          const channelT = Math.max(0, 1 - distAxis / 1.9);
          color.lerp(creekDryColor, bankT * 0.48 * (1 - steep));
          color.lerp(creekDampColor, channelT * 0.55 * (1 - steep));
        }
      } else if (terrain.sceneId === 'bando') {
        // Soften the stark concrete pad perimeter into a feathered gravel/dirt verge
        // plus a weathered access driveway heading south-east across the hills.
        const padDist = Math.max(Math.abs(x) - 51, Math.abs(z) - 41);
        const edgeNoise = 1.6 * Math.sin(x * 0.14 + z * 0.11) + 0.9 * Math.cos(x * 0.27 - z * 0.19);
        const driveDist = Math.abs(x - (10.5 + 3.2 * Math.sin((z - 42) * 0.035)));
        if (padDist <= 0) {
          color.copy(concreteColor);
          const blotch = 0.04 * Math.sin(x * 0.13 + z * 0.17) + 0.03 * Math.cos(x * 0.31 - z * 0.23);
          color.multiplyScalar(1 + blotch);
        } else if (z > 40 && z < 142 && driveDist < 5.5) {
          const tRoad = Math.max(0, 1 - Math.max(0, driveDist - 3.2) / 2.3);
          color.lerp(gravelVerge, tRoad * 0.65);
          if (driveDist < 3.5) color.lerp(drivewayColor, 0.78);
        } else if (padDist < 8 + edgeNoise) {
          const tPad = Math.max(0, Math.min(1, padDist / Math.max(2, 8 + edgeNoise)));
          const mixCol = _DESERT_TMP.copy(concreteColor).lerp(gravelVerge, Math.min(1, tPad * 1.4));
          color.lerp(mixCol, 1 - tPad);
        } else {
          const macro = 0.08 * Math.sin(x * 0.09 + z * 0.07) + 0.06 * Math.cos(x * 0.05 - z * 0.11);
          const mid = 0.06 * Math.sin(x * 0.37 + z * 0.29) + 0.05 * Math.cos(x * 0.29 - z * 0.57);
          color.multiplyScalar(1 + macro + mid);
        }
      } else {
        // Non-axis-aligned multi-scale organic breakup to hide ground tile repetition.
        const macro = 0.08 * Math.sin(x * 0.09 + z * 0.07) + 0.06 * Math.cos(x * 0.05 - z * 0.11);
        const mid = 0.07 * Math.sin(x * 0.41 + z * 0.29) + 0.06 * Math.cos(x * 0.31 - z * 0.67);
        color.multiplyScalar(1 + macro + mid);
      }
      colors[i * 3]     = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
    geo.getAttribute('color').needsUpdate = true;

    if (terrain.sceneId === 'bando') {
      // Two pools of light beneath the inner rows of strip fixtures.
      for (const side of [-1, 1]) {
        const light = new THREE.PointLight(side > 0 ? 0xffc28a : 0xa2e1ff, 48, 16, 2);
        light.position.set(side * 5, 7.6, side * 7);
        millLights.push(light);
        scene.add(light);
      }
    }
    if ((terrain.sceneId === 'island' || terrain.sceneId === 'custom') && !ROAD_MAT.map) {
      ROAD_MAT.map = LANE_MAT.map = _createSurfaceTexture('asphalt');
      ROAD_MAT.color.set(0x646367);
      LANE_MAT.color.set(0x82786a);
      ROAD_SHOULDER_MAT.map = _createSurfaceTexture('shoulder');
      ROAD_SHOULDER_MAT.color.set(0x9a8f78);
      PLINTH_MAT.map = _createSurfaceTexture('concrete');
      PLINTH_MAT.color.set(0x9b968c);
    }
    const groundTex = canyon ? _createSurfaceTexture('canyon') : _createGroundTexture();
    const groundBump = _createGroundBumpTexture();
    // Wider repeat (1 tile per ~5.5 m) with 512 px turf/sandstone grain + bump relief gives
    // plush tactile micro-detail at low altitude without visible repetition.
    const repeats = Math.max(1, Math.round(size / (canyon ? 8.5 : 5.5)));
    const repeatsY = Math.max(1, Math.round(sizeH / (canyon ? 8.5 : 5.5)));
    if (groundTex) groundTex.repeat.set(repeats, repeatsY);
    if (groundBump) groundBump.repeat.set(Math.round(repeats * 1.4), Math.round(repeatsY * 1.4));
    const matOpts = { vertexColors: true, map: groundTex };
    if (groundBump) {
      matOpts.bumpMap = groundBump;
      matOpts.bumpScale = canyon ? 0.36 : 0.28;
    }
    const mat    = new THREE.MeshLambertMaterial(matOpts);
    // Open a clean world-space cutout inside the active 64x64 m sliding
    // micro-terrain patch so micro valleys never suffer macro triangle poke-through.
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uMicroCutout = _microCutoutUniform;
      shader.vertexShader = 'varying vec3 vMicroWorldPos;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vMicroWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
      shader.fragmentShader = 'uniform vec3 uMicroCutout;\nvarying vec3 vMicroWorldPos;\n' + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace(
        'void main() {',
        `void main() {
         if (uMicroCutout.z > 0.0 && abs(vMicroWorldPos.x - uMicroCutout.x) < uMicroCutout.z && abs(vMicroWorldPos.z - uMicroCutout.y) < uMicroCutout.z) discard;`,
      );
    };
    const ground = new THREE.Mesh(geo, mat);
    ground.receiveShadow = true;
    _terrainMesh = ground;
    _terrainMeta = {
      cols,
      rows,
      widthM: sizeW,
      heightM: sizeH,
      spacingM: spacing,
      sceneId: _sceneId,
      hasSurfaceH: Array.isArray(terrain.surface_h) && terrain.surface_h.length > 0,
      colorArray: colors,
      material: mat,
    };
    scene.add(ground);

    // Dynamic camera-following plush 3D grass carpet on the island scene:
    // 1 single InstancedMesh recycled on a deterministic world-space grid so
    // everywhere you fly low has lush 3D blades with zero swimming or popping.
    if ((terrain.sceneId === 'island' || terrain.sceneId === 'custom') && typeof THREE.InstancedMesh === 'function') {
      _initGrassCarpet(terrain);
    }

    // Distant horizon plane: ocean water for Island/Custom maps, warm desert
    // mesa plain + distant sandstone ridge skirt for Canyon, and rolling valley
    // countryside skirt for Bando so neither inland venue floats in blue ocean.
    if (canyon) {
      const desertPlaneGeo = new THREE.PlaneGeometry(6000, 6000);
      desertPlaneGeo.rotateX(-Math.PI / 2);
      const desertMat = new THREE.MeshLambertMaterial({ color: 0xb3774f });
      const desertFloor = new THREE.Mesh(desertPlaneGeo, desertMat);
      desertFloor.position.y = wl;
      desertFloor.receiveShadow = true;
      _waterMesh = desertFloor;
      scene.add(desertFloor);

      // Distant low-poly mesa/butte silhouette ring fading smoothly into desert haze
      if (typeof THREE.CylinderGeometry === 'function') {
        const segs = 72;
        const skirtGeo = new THREE.CylinderGeometry(420, 490, 48, segs, 2, true);
        const sp = skirtGeo.getAttribute('position');
        for (let i = 0; i < sp.count; i++) {
          const vx = sp.getX(i), vy = sp.getY(i), vz = sp.getZ(i);
          if (vy > 0) {
            const a = Math.atan2(vz, vx);
            // Stepped mesa profiles along the distant horizon
            const ridge = 14 * Math.sin(a * 5 + 0.7) + 10 * Math.cos(a * 11 - 0.4) + 6 * Math.sin(a * 19 + 1.5);
            const flatTop = Math.max(-10, Math.min(22, Math.round(ridge / 7) * 7));
            sp.setY(i, 12 + flatTop);
          } else {
            sp.setY(i, wl - 8);
          }
        }
        skirtGeo.computeVertexNormals();
        const skirtMat = new THREE.MeshLambertMaterial({ color: 0xb07550, side: THREE.DoubleSide });
        _distantSkirtMesh = new THREE.Mesh(skirtGeo, skirtMat);
        _distantSkirtMesh.castShadow = false;
        _distantSkirtMesh.receiveShadow = false;
        scene.add(_distantSkirtMesh);
      }
      if (_sunDate) setSunDate(_sunDate);
    } else if (terrain.sceneId === 'bando') {
      const valleyGeo = new THREE.PlaneGeometry(6000, 6000);
      valleyGeo.rotateX(-Math.PI / 2);
      const valleyMat = new THREE.MeshLambertMaterial({ color: 0x5c6e44 });
      const valleyFloor = new THREE.Mesh(valleyGeo, valleyMat);
      valleyFloor.position.y = -11.5;
      valleyFloor.receiveShadow = true;
      _waterMesh = valleyFloor;
      scene.add(valleyFloor);
      if (_sunDate) setSunDate(_sunDate);
    } else {
      // Sea/lake surface: one huge plane at the water line with subtle ripple normals
      // and restrained specular highlights that stay consistent with sunLight & fog.
      const waterGeo = new THREE.PlaneGeometry(6000, 6000);
      waterGeo.rotateX(-Math.PI / 2);
      const waterBump = _createWaterBumpTexture();
      const waterMat = new THREE.MeshPhongMaterial({
        color: 0x1e608a,
        specular: new THREE.Color(0x6e8fa8),
        shininess: 38,
        bumpMap: waterBump,
        bumpScale: 0.13,
        transparent: true,
        opacity: 0.76,
        // Bias the surface toward the camera in depth so the shallows (terrain
        // sitting just under the water line) don't z-fight and shimmer when the
        // drone is high and moving.
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const water = new THREE.Mesh(waterGeo, waterMat);
      // Match the editor. A new custom map starts exactly at sea level.
      water.position.y = terrain.sceneId === 'custom' ? wl - 0.03 : wl;
      water.receiveShadow = true;
      if (waterBump) {
        water.onBeforeRender = () => {
          const t = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
          waterBump.offset.set((t * 0.014) % 1, (t * 0.009) % 1);
        };
      }
      _waterMesh = water;
      scene.add(water);
      if (_sunDate) setSunDate(_sunDate);
    }
  }

  // Concrete launch slab at the origin, serialized from the physics world as
  // { half_extent_m, top_m, thickness_m }. Its collision plateau is baked
  // into the terrain heightfield; this box is the crisp visual, its top
  // EXACTLY at the physics plateau so resting drones touch the concrete.
  // Must be registered before addTerrain, which dips the heightfield mesh
  // under the footprint so nothing z-fights the top face.
  function addLaunchPad(pad) {
    _launchPad = pad;
    const side = pad.half_extent_m * 2;
    const geo  = new THREE.BoxGeometry(side, pad.thickness_m, side);
    const concreteTex = _createSurfaceTexture('concrete');
    if (concreteTex) concreteTex.repeat.set(2, 2);
    const mat  = new THREE.MeshLambertMaterial({ color: 0xaba69d, map: concreteTex });
    const slab = new THREE.Mesh(geo, mat);
    slab.position.set(0, pad.top_m - pad.thickness_m / 2, 0);
    _padMesh = slab;
    slab.name = 'Launch pad';
    slab.castShadow    = true;
    slab.receiveShadow = true;
    scene.add(slab);
  }

  // ---- Dynamic camera-following plush 3D grass carpet ----------------------
  // Keeps a 38 m radius around the active camera blanketed in lush, world-locked
  // 3D grass tufts (1 draw call, zero per-frame allocations, updates only when
  // the camera moves across a 3.5 m cell boundary).
  let _grassCarpet = null;
  let _grassGroundH = null;
  let _grassWaterLevel = -1;
  let _grassHalfExtent = 195, _grassHalfHeight = 195;
  let _grassMaskFn = null;
  let _grassCarpetBaseCount = 0;
  let _grassLastCellX = Infinity;
  let _grassLastCellZ = Infinity;

  const GRASS_MAX_INSTANCES = 4500;
  const GRASS_RADIUS_M = 36;
  const GRASS_FADE_START_M = 27;
  const GRASS_GRID_STEP_M = 0.92;
  const GRASS_CELL_QUANT_M = 3.5;

  const _grassMat4 = typeof THREE.Matrix4 === 'function' ? new THREE.Matrix4() : null;
  const _grassQuat = typeof THREE.Quaternion === 'function' ? new THREE.Quaternion() : null;
  const _grassPos = typeof THREE.Vector3 === 'function' ? new THREE.Vector3() : null;
  const _grassScale = typeof THREE.Vector3 === 'function' ? new THREE.Vector3() : null;
  const _grassUp = typeof THREE.Vector3 === 'function' ? new THREE.Vector3(0, 1, 0) : null;
  const _grassPalette = typeof THREE.Color === 'function'
    ? [0x5e8232, 0x6f923a, 0x4b7031, 0x829b45, 0x577b30, 0x76943c, 0x91a34f].map((c) => new THREE.Color(c))
    : [];

  function _hash2(ix, iz, salt) {
    let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(salt, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  const _grassWindUniform = { value: 0 };

  function _initGrassCarpet(terrain) {
    if (!_grassMat4 || !_grassQuat || !_grassPos || !_grassScale) return;
    _grassGroundH = makeGroundHSampler(terrain);
    _grassWaterLevel = terrain.water_level_m ?? -1;
    _grassHalfExtent = (terrain.size_m ?? terrain.width_m ?? 400) / 2 - 4;
    _grassHalfHeight = terrain.height_m ? terrain.height_m / 2 - 4 : _grassHalfExtent;
    const geo = buildLushGrassGeometry(404, { blades: 10, heightScale: 0.94, spread: 0.30 });
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    // GPU vertex-shader breeze sway: zero CPU cost, bends only upper blade tips
    // with traveling world-space sine waves so meadows feel alive in motion.
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = _grassWindUniform;
      shader.vertexShader = 'uniform float uWindTime;\n' + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         float bladeBend = max(0.0, position.y);
         vec4 instOrigin = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
         float wave = sin(instOrigin.x * 0.32 + uWindTime * 2.0) * 0.055
                    + cos(instOrigin.z * 0.27 + uWindTime * 1.55) * 0.04;
         transformed.x += wave * bladeBend * 2.2;
         transformed.z += wave * bladeBend * 1.4;`,
      );
    };
    _grassCarpet = new THREE.InstancedMesh(geo, mat, GRASS_MAX_INSTANCES);
    _grassCarpet.count = 0;
    _grassCarpetBaseCount = 0;
    _grassCarpet.receiveShadow = true;
    _grassCarpet.castShadow = false;
    _grassCarpet.frustumCulled = false;
    // Skip drawing sub-pixel grass blades from high aerial cameras (> 65 m above ground).
    _grassCarpet.name = 'NearFieldGrass';
    _grassCarpet.onBeforeRender = (_r, _s, cam) => {
      if (!cam?.matrixWorld) return;
      const eye = _grassPos.setFromMatrixPosition(cam.matrixWorld);
      const gH = _grassGroundH ? _grassGroundH(eye.x, -eye.z) : 0;
      const agl = eye.y - Math.max(gH, _grassWaterLevel);
      _grassCarpet.count = agl > 65 ? 0 : _grassCarpetBaseCount;
    };
    scene.add(_grassCarpet);
    _grassLastCellX = Infinity;
    _grassLastCellZ = Infinity;
    updateGrassCarpet(0, 0, 2);
  }

  function setGrassCarpetMask(acceptFn) {
    _grassMaskFn = typeof acceptFn === 'function' ? acceptFn : null;
    _grassLastCellX = Infinity;
    _grassLastCellZ = Infinity;
  }

  function updateGrassCarpet(camX, camZ, camY = null) {
    if (_skyDome) _skyDome.position.set(camX, camY ?? 0, camZ);
    _grassWindUniform.value = (typeof performance !== 'undefined' ? performance.now() : Date.now()) * 0.001;
    if (!_grassCarpet || !_grassGroundH) return;
    if (camY !== null) {
      const agl = camY - Math.max(_grassGroundH(camX, -camZ), _grassWaterLevel);
      if (agl > 65) {
        _grassCarpet.visible = false;
        return;
      }
      _grassCarpet.visible = true;
    }
    const qx = Math.round(camX / GRASS_CELL_QUANT_M) * GRASS_CELL_QUANT_M;
    const qz = Math.round(camZ / GRASS_CELL_QUANT_M) * GRASS_CELL_QUANT_M;
    if (qx === _grassLastCellX && qz === _grassLastCellZ) return;
    _grassLastCellX = qx;
    _grassLastCellZ = qz;

    const minIx = Math.floor((qx - GRASS_RADIUS_M) / GRASS_GRID_STEP_M);
    const maxIx = Math.ceil((qx + GRASS_RADIUS_M) / GRASS_GRID_STEP_M);
    const minIz = Math.floor((qz - GRASS_RADIUS_M) / GRASS_GRID_STEP_M);
    const maxIz = Math.ceil((qz + GRASS_RADIUS_M) / GRASS_GRID_STEP_M);
    const r2Max = GRASS_RADIUS_M * GRASS_RADIUS_M;

    let count = 0;
    for (let iz = minIz; iz <= maxIz && count < GRASS_MAX_INSTANCES; iz++) {
      for (let ix = minIx; ix <= maxIx && count < GRASS_MAX_INSTANCES; ix++) {
        // World-locked jittered position in Three XZ (physics x = wx, physics y = -wz)
        const wx = (ix + _hash2(ix, iz, 1) * 0.85) * GRASS_GRID_STEP_M;
        const wz = (iz + _hash2(ix, iz, 2) * 0.85) * GRASS_GRID_STEP_M;
        const dx = wx - qx, dz = wz - qz;
        const d2 = dx * dx + dz * dz;
        if (d2 > r2Max) continue;
        const py = -wz;
        if (Math.abs(wx) > _grassHalfExtent || Math.abs(py) > _grassHalfHeight) continue;

        if (_grassMaskFn) {
          if (!_grassMaskFn(wx, py)) continue;
        } else {
          if (Math.max(Math.abs(wx), Math.abs(py)) < 6.0) continue;
        }

        const h = _grassGroundH(wx, py);
        if (h < _grassWaterLevel + 0.35 || h > 36) continue;
        // Skip very steep rocky cliffs
        const hx = _grassGroundH(wx + 1.0, py);
        const hy = _grassGroundH(wx, py + 1.0);
        if (Math.abs(hx - h) + Math.abs(hy - h) > 0.65) continue;

        const dist = Math.sqrt(d2);
        const edgeFade = dist > GRASS_FADE_START_M
          ? Math.max(0.05, 1 - (dist - GRASS_FADE_START_M) / (GRASS_RADIUS_M - GRASS_FADE_START_M))
          : 1.0;

        const yaw = _hash2(ix, iz, 3) * Math.PI * 2;
        const baseScale = 0.72 + _hash2(ix, iz, 4) * 0.68;
        const sXZ = baseScale * (0.85 + 0.15 * edgeFade);
        const sY = baseScale * edgeFade;

        _grassQuat.setFromAxisAngle(_grassUp, yaw);
        _grassPos.set(wx, h, wz);
        _grassScale.set(sXZ, sY, sXZ);
        _grassMat4.compose(_grassPos, _grassQuat, _grassScale);
        _grassCarpet.setMatrixAt(count, _grassMat4);
        const colIdx = Math.floor(_hash2(ix, iz, 5) * _grassPalette.length);
        _grassCarpet.setColorAt(count, _grassPalette[colIdx]);
        count++;
      }
    }
    _grassCarpetBaseCount = count;
    _grassCarpet.count = count;
    _grassCarpet.instanceMatrix.needsUpdate = true;
    if (_grassCarpet.instanceColor) _grassCarpet.instanceColor.needsUpdate = true;
  }

  function getTerrainMeta() {
    return _terrainMeta;
  }

  function setMicroTerrainCutout(threeX, threeZ, halfM) {
    _microCutoutUniform.value.set(threeX, threeZ, halfM);
  }

  // ---- Returned interface --------------------------------------------------
  return {
    setSunDate,
    getSunDate,
    getSunAzEl,
    addTerrain,
    addLaunchPad,
    setGrassCarpetMask,
    updateGrassCarpet,
    getTerrainMeta,
    setMicroTerrainCutout,
    _updateSunPlacement,
    // Expose _launchPad as a getter so tests can inspect it.
    get _launchPad() { return _launchPad; },
  };
}
