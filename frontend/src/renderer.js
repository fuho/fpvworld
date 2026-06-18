import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { sunPosition } from './sun-position.js';
import { FpvFilter } from './fpv-filter.js';
import { computeSignal, prepareColliders, SignalSmoother, DEFAULT_SIGNAL_PARAMS } from './fpv-signal.js';
import { CineCam } from './cine-cam.js';
import { PostFx } from './post-fx.js';
import { initCrashParticles, updateCrashParticles } from './crash-particles.js';
import {
  normalizeCameraConfig,
  makeFpvCamera,
  applyFpvProjection,
  formatAspect,
} from './fpv-camera-helpers.js';

// Physics frame: x = right/east, y = forward/north, z = up.
// Three.js frame: x = right/east, y = up, z = toward the default camera (south).
// Change of basis F maps physics (x, y, z) -> three (x, z, -y): -90deg about X.
const PHYS_TO_THREE = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
// Drones render at true physical size so visuals match the colliders.
const RENDER_SCALE = 1.0;

// Drone meshes are authored in the physics body frame, so the world rotation
// is F * q_physics (body rotation first, then change of frame).
export function physicsQuatToThree(q, target) {
  return target.set(q.x, q.y, q.z, q.w).premultiply(PHYS_TO_THREE);
}

export function physicsVecToThree(v, target) {
  return target.set(v.x, v.z, -v.y);
}

// Lerp a packed 0xRRGGBB color toward white by `t` (0 = unchanged, 1 = white).
// Used for the debug prop rim: a brighter shade of the same hue as the fill.
export function brightenColor(hex, t) {
  const r = (hex >> 16) & 0xff;
  const g = (hex >> 8) & 0xff;
  const b = hex & 0xff;
  const nr = Math.round(r + (255 - r) * t);
  const ng = Math.round(g + (255 - g) * t);
  const nb = Math.round(b + (255 - b) * t);
  return (nr << 16) | (ng << 8) | nb;
}

// Pure helper: project a physics-frame velocity onto the camera's screen axes.
// vel      — {x, y, z} in physics frame (x east, y north, z up)
// cameraQuat — THREE.Quaternion representing the camera's world orientation
// Returns [u, v] each clamped to [-1, 1] with a 0.02 scale factor.
export function projectVelToScreen(vel, cameraQuat) {
  const v3 = new THREE.Vector3(vel.x, vel.z, -vel.y); // physics -> THREE frame
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cameraQuat);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cameraQuat);
  const cl = (v) => Math.max(-1, Math.min(1, v * 0.02));
  return [cl(right.dot(v3)), cl(up.dot(v3))];
}

export class Renderer {
  // Half-extent of the drone-following ortho shadow frustum (near / crisp).
  static SUN_SHADOW_RANGE_M = 70;
  // Half-extent of the wide cascade frustum (distant scenery).
  static SUN_SHADOW_WIDE_RANGE_M = 600;
  static _ZERO3 = new THREE.Vector3();
  static _XAXIS = new THREE.Vector3(1, 0, 0);
  static _YAXIS = new THREE.Vector3(0, 1, 0);
  // Scratch Color instances for setSunDate — reused via .set()/.copy() to
  // eliminate per-call allocations (was: 6 new THREE.Color per call → now: 0).
  static _SUN_WARM_WHITE = new THREE.Color(0xfff4e0); // horizon sun colour
  static _SUN_ORANGE     = new THREE.Color(0xff9a40); // warm-horizon lerp target
  static _MOON_BLUE      = new THREE.Color(0x8aa4d0); // night "moonlight"
  static _SKY_NIGHT      = new THREE.Color(0x0b1026); // deep night sky
  static _SKY_EMBER      = new THREE.Color(0xe08a52); // sunset ember
  static _SKY_DAY        = new THREE.Color(0x87ceeb); // midday sky blue

  constructor(canvas) {
    this.canvas = canvas;
    // Logarithmic depth: the FPV camera spans a brutal range — a 3 mm near
    // plane (so the drone's own props render right at the lens) out to a 1.2 km
    // far plane. A linear depth buffer packs almost all its precision into the
    // first few centimetres, so at altitude a distant surface like the sea
    // plane is quantised to *metres*; the drone's gyro-noise jitter then flips
    // it across those coarse steps and the water appears to bob up and down.
    // Log depth spreads precision across the whole range and holds it steady.
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      logarithmicDepthBuffer: true,
    });
    this.renderer.setPixelRatio(window.devicePixelRatio);
    // Size to the canvas's own box (it sits below the menu bar — see #canvas
    // CSS), not the full window, so the FPV view isn't squished or hidden.
    this.renderer.setSize(this._vw(), this._vh(), false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x87ceeb);
    // Fog reaches past the 400 m map's far corners (~566 m diagonal).
    this.scene.fog = new THREE.Fog(0x87ceeb, 200, 800);

    this.cameras = {};
    this.activeCamera = null;
    this.cameraMode = 'fpv';

    this.droneMeshes = new Map();
    // Gate meshes in course order; owned by addGates/clearGates so the gate
    // editor can swap the course or highlight a selection.
    this._gateMeshes = [];

    // Set by addLaunchPad (before addTerrain) so the terrain mesh can dip
    // under the slab footprint.
    this._launchPad = null;

    this.activeDroneId = 0;

    // Prop blade geometry from the Blender part library (1 m nominal
    // diameter, hub at origin, Z-up — assets/blender/README.md), cached as
    // one Promise per blade count and shared across every drone's clones.
    this._gltfLoader = new GLTFLoader();
    this._propGeometryCache = new Map();
    // Wall-clock frame delta measured in render(); drives prop spin.
    this._frameDt = 1 / 60;
    // When the sim is paused the drone is frozen, so props must stop turning
    // even though render() keeps ticking. Set via setPaused() from the loop.
    this._paused = false;
    // Scratch vectors for the per-frame shadow-frustum placement.
    this._tmpA = new THREE.Vector3();
    this._tmpB = new THREE.Vector3();
    this._tmpC = new THREE.Vector3();
    this._tmpD = new THREE.Vector3();

    // Video-link look (digital/analog/none) for the FPV view; X key cycles.
    this.fpvFilter = new FpvFilter();
    // Video-link signal model: a station point + world colliders (set once via
    // setLinkWorld), the active drone's last state, and an asymmetric smoother
    // so the link degrades by range/occlusion/attitude and recovers with lag.
    this._linkStation = null;
    this._linkColliders = [];
    this._activeState = null;
    this._signalSmoother = new SignalSmoother(1);
    // Raw signal target is recomputed at ~20 Hz (the occlusion scan over
    // thousands of colliders); the smoother still runs every frame.
    this._signalTarget = null;
    this._signalLastMs = -Infinity; // wall-clock of last raw-signal recompute (20 Hz gate)
    // Optional ctx overrides ({signal, time, seed}) for /filterlab — a manual
    // signal slider and deterministic single-frame rendering for contact sheets.
    this._linkOverride = {};
    // Scratch for the screen-space velocity used by the digital motion smear.
    this._tmpVel = new THREE.Vector3();
    this._tmpRight = new THREE.Vector3();
    this._tmpUp = new THREE.Vector3();
    this._tmpQuat = new THREE.Quaternion();

    this._setupScene();
    this._setupCameras();
    this._setupDebugView();
    this._setupTrajectoryRibbon();

    // Post-processing pipeline for the cine-cam view. All effects are off by
    // default; the render-quality panel (sky.js) drives setPostOptions().
    this.postFx = new PostFx(this.renderer);

    // Crash VFX: smoke/spark particle system (no-op until first crash).
    initCrashParticles(this.scene);
    // Renderer exposure (applied via renderer.toneMappingExposure). Public so
    // the quality panel can adjust it live.
    this.exposure = 1.0;

    window.addEventListener('resize', () => this._onResize());
  }

  // The drawable viewport = the main canvas's CSS box (full width, window
  // height minus the menu bar). Single source of truth for every camera aspect
  // and the renderer size, so the 3D view always fills the space below the menu.
  _vw() { return this.canvas.clientWidth || window.innerWidth; }
  _vh() { return this.canvas.clientHeight || (window.innerHeight - 26); }

  _setupScene() {
    // Keep ambient low so the directional light sculpts the terrain;
    // a hemisphere light adds sky/ground bounce without flattening relief.
    this.ambientLight = new THREE.AmbientLight(0xffffff, 0.25);
    this.scene.add(this.ambientLight);

    this.hemiLight = new THREE.HemisphereLight(0xbfd8ff, 0x5d6b45, 0.45);
    this.scene.add(this.hemiLight);

    // The sun: position and color driven by real solar geometry for the
    // island's home coordinates (see setSunDate). The shadow frustum is a
    // tight box that follows the active drone — at 4096 px over ~140 m
    // that's ~3.5 cm per texel, so even a whoop casts a readable shadow
    // (the old 600 m frustum spread one texel over 15 cm: invisible).
    const dirLight = new THREE.DirectionalLight(0xfff4e0, 1.25);
    dirLight.position.set(240, 140, 100);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 4096;
    dirLight.shadow.mapSize.height = 4096;
    const range = Renderer.SUN_SHADOW_RANGE_M;
    dirLight.shadow.camera.near = 1;
    dirLight.shadow.camera.far = 700;
    dirLight.shadow.camera.left = -range;
    dirLight.shadow.camera.right = range;
    dirLight.shadow.camera.top = range;
    dirLight.shadow.camera.bottom = -range;
    // Low sun angles rake the surfaces; normal bias kills the acne without
    // peter-panning the contact shadows.
    dirLight.shadow.normalBias = 0.15;
    this.sunLight = dirLight;
    this.scene.add(dirLight);
    this.scene.add(dirLight.target);
    // Direction the sunlight comes FROM (unit, three frame); updated by
    // setSunDate, consumed by the per-frame shadow-frustum placement.
    this._sunDirThree = new THREE.Vector3(240, 140, 100).normalize();

    // Second cascade: wide frustum for distant terrain shadows.
    // Intensity is 0 so it contributes no extra diffuse — shadow map only.
    // 2048 px over 1200 m = ~0.59 m/texel; coarse but spans the whole island.
    const wideLight = new THREE.DirectionalLight(0xfff4e0, 0);
    wideLight.castShadow = true;
    wideLight.shadow.mapSize.width = 2048;
    wideLight.shadow.mapSize.height = 2048;
    const wideRange = Renderer.SUN_SHADOW_WIDE_RANGE_M;
    wideLight.shadow.camera.near = 1;
    wideLight.shadow.camera.far = 1400;
    wideLight.shadow.camera.left = -wideRange;
    wideLight.shadow.camera.right = wideRange;
    wideLight.shadow.camera.top = wideRange;
    wideLight.shadow.camera.bottom = -wideRange;
    // Coarser texels need higher normalBias to suppress shadow acne.
    wideLight.shadow.normalBias = 0.8;
    this.wideSunLight = wideLight;
    this.scene.add(wideLight);
    this.scene.add(wideLight.target);

    this._addWorldAxes();
  }

  // Drive the lighting from real solar geometry at the island's home
  // coordinates. Call again to change the time of day; getSunDate() returns
  // the currently applied date.
  setSunDate(date) {
    this._sunDate = date;
    const { azimuthDeg, elevationDeg } = sunPosition(date);
    this._sunAzEl = { azimuthDeg, elevationDeg };

    // Light direction: azimuth is from north, clockwise; physics frame is
    // x east / y north / z up, three frame is x east / y up / z south.
    // Below ~8 deg the light source pivots no lower (a sun on the horizon
    // would rake shadows across the whole map) while intensity fades out.
    const az = THREE.MathUtils.degToRad(azimuthDeg);
    const el = THREE.MathUtils.degToRad(Math.max(elevationDeg, 8));
    const east = Math.sin(az) * Math.cos(el);
    const north = Math.cos(az) * Math.cos(el);
    this._sunDirThree.set(east, Math.sin(el), -north).normalize();

    // Day-night ramps. "dayness" fades over civil twilight (-6..+10 deg).
    const t = (lo, hi, x) => Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
    const dayness = t(-6, 10, elevationDeg);
    const warmth = 1 - t(2, 30, elevationDeg); // 1 = sun on the horizon

    // Direct sun: warm and weak at the horizon, bright white-ish high up;
    // a whisper of blue "moonlight" keeps night flyable.
    // Reuse static scratch Color fields — no allocations per call.
    const sunColor = Renderer._SUN_WARM_WHITE.set(0xfff4e0).lerp(Renderer._SUN_ORANGE.set(0xff9a40), warmth);
    // Poor-man's CSM: split the total sun intensity 50/50 between the near
    // and wide cascades so both cast real shadows.  Within 70 m both shadow
    // maps apply → full-depth shadows; beyond 70 m only the wide map applies
    // → half-depth shadows (fine at distance).  Total diffuse contribution
    // equals the original single-light value (0.08 + 1.3 * dayness).
    const totalSunIntensity = 0.08 + 1.3 * dayness;
    if (dayness > 0.02) {
      this.sunLight.color.copy(sunColor);
      this.wideSunLight.color.copy(sunColor);
    } else {
      this.sunLight.color.set(0x8aa4d0);
      this.wideSunLight.color.set(0x8aa4d0);
    }
    this.sunLight.intensity = totalSunIntensity * 0.5;
    this.wideSunLight.intensity = totalSunIntensity * 0.5;

    this.hemiLight.intensity = 0.1 + 0.4 * dayness;
    this.ambientLight.intensity = 0.08 + 0.18 * dayness;

    // Sky: night -> sunset ember -> daylight blue.
    // Reset scratch fields to their fixed palette values before lerping
    // (lerp mutates in place, so we must re-seed each call).
    const night = Renderer._SKY_NIGHT.set(0x0b1026);
    const ember = Renderer._SKY_EMBER.set(0xe08a52);
    const day   = Renderer._SKY_DAY.set(0x87ceeb);
    const sky = elevationDeg < 0
      ? night.lerp(ember, t(-10, 0, elevationDeg) * 0.7)
      : ember.lerp(day, t(0, 18, elevationDeg));
    // Copy into the existing scene.background Color (do NOT replace the
    // reference: scene.background would then point to a static scratch field
    // that gets re-seeded on every call, corrupting the colour on the next tick).
    this.scene.background.copy(sky);
    // The fog is the horizon; it has to dissolve into the same sky.
    if (this.scene.fog) this.scene.fog.color.copy(sky);
  }

  getSunDate() {
    return this._sunDate ?? null;
  }

  getSunAzEl() {
    return this._sunAzEl ?? null;
  }

  // Keep the tight shadow frustum centered on the active drone, snapped to
  // shadow-texel multiples in light space so the shadows don't crawl as the
  // drone moves.
  _updateSunPlacement() {
    const mesh = this.droneMeshes.get(this.activeDroneId);
    const focus = mesh ? mesh.position : Renderer._ZERO3;
    const dir = this._sunDirThree;
    const texel = (2 * Renderer.SUN_SHADOW_RANGE_M) / this.sunLight.shadow.mapSize.width;

    // Light-space basis for snapping.
    const up = Math.abs(dir.y) > 0.95 ? Renderer._XAXIS : Renderer._YAXIS;
    const right = this._tmpA.crossVectors(up, dir).normalize();
    const lightUp = this._tmpB.crossVectors(dir, right).normalize();
    const px = Math.round(focus.dot(right) / texel) * texel - focus.dot(right);
    const py = Math.round(focus.dot(lightUp) / texel) * texel - focus.dot(lightUp);
    const snapped = this._tmpC.copy(focus)
      .addScaledVector(right, px)
      .addScaledVector(lightUp, py);

    this.sunLight.target.position.copy(snapped);
    this.sunLight.position.copy(snapped).addScaledVector(dir, 320);

    // Wide cascade: coarser texel snapping, follows the drone so distant
    // terrain within the 600 m frustum is always covered.
    const wideTexel = (2 * Renderer.SUN_SHADOW_WIDE_RANGE_M) / this.wideSunLight.shadow.mapSize.width;
    const wpx = Math.round(focus.dot(right) / wideTexel) * wideTexel - focus.dot(right);
    const wpy = Math.round(focus.dot(lightUp) / wideTexel) * wideTexel - focus.dot(lightUp);
    const wideSnapped = this._tmpD.copy(focus)
      .addScaledVector(right, wpx)
      .addScaledVector(lightUp, wpy);
    this.wideSunLight.target.position.copy(wideSnapped);
    this.wideSunLight.position.copy(wideSnapped).addScaledVector(dir, 700);
  }

  // Near-white grass-noise tile with mowing-stripe and speckle variation.
  // It multiplies the height/slope vertex colors, so it only needs luminance
  // detail: high-frequency texture is the main speed cue when flying low.
  _createGroundTexture() {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');

    // Per-pixel value noise: fine grain plus a smoother low-frequency layer.
    const coarse = 8; // low-freq lattice cells per tile edge
    const lattice = [];
    for (let i = 0; i < (coarse + 1) * (coarse + 1); i++) lattice.push(Math.random());
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        // Bilinear sample of the coarse lattice (patchy turf tones).
        const fx = (x / size) * coarse, fy = (y / size) * coarse;
        const x0 = Math.floor(fx), y0 = Math.floor(fy);
        const tx = fx - x0, ty = fy - y0;
        const l = (ix, iy) => lattice[iy * (coarse + 1) + ix];
        const low = l(x0, y0) * (1 - tx) * (1 - ty) + l(x0 + 1, y0) * tx * (1 - ty)
                  + l(x0, y0 + 1) * (1 - tx) * ty + l(x0 + 1, y0 + 1) * tx * ty;
        const grain = Math.random();
        let v = 205 + low * 28 + grain * 24; // ~0.8..1.0 luminance
        // Subtle 2x2 checker per tile (~2 m squares in-world): field stripes.
        const checker = ((x >> 7) + (y >> 7)) & 1;
        if (checker) v -= 10;
        v = Math.max(0, Math.min(255, v));
        const i = (y * size + x) * 4;
        // Slight green bias so the multiply keeps grass saturated.
        img.data[i] = v * 0.94;
        img.data[i + 1] = v;
        img.data[i + 2] = v * 0.88;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Sparse darker speckles (clumps, dirt) for extra parallax detail.
    for (let i = 0; i < 220; i++) {
      const r = 1 + Math.random() * 3;
      ctx.fillStyle = `rgba(30, 45, 20, ${0.05 + Math.random() * 0.1})`;
      ctx.beginPath();
      ctx.arc(Math.random() * size, Math.random() * size, r, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    return tex;
  }

  // The terrain mesh is displaced from the physics heightfield, serialized
  // as { width_m, height_m, spacing_m, cols, rows, heights } with row-major
  // heights (index iy * cols + ix, x from -width_m/2, y from -height_m/2).
  // The default generated terrain is always square (cols === rows, width_m === height_m).
  addTerrain(terrain) {
    const cols = terrain.cols ?? terrain.samples;  // compat: old builds used samples
    const spacing = terrain.spacing_m;
    const sizeW = terrain.width_m  ?? terrain.size_m;
    const { heights } = terrain;
    // For the main renderer the terrain is square; use cols/sizeW throughout.
    const n = cols;
    const size = sizeW;
    const half = size / 2;

    const wl = terrain.water_level_m ?? -1.0;
    const wetColor = new THREE.Color(0x57533e);  // flooded ground, under water
    const sandColor = new THREE.Color(0xc4b287); // beaches and lake shores
    const baseColor = new THREE.Color(0x4d9445); // meadows: grass green
    const highColor = new THREE.Color(0x96915a); // hilltops: dry grass
    const rockColor = new THREE.Color(0x7d7a72); // rim mountains: bare rock

    const slopeColor = new THREE.Color(0x8a7351); // steep faces: dirt/rock

    const positions = new Float32Array(n * n * 3);
    const colors = new Float32Array(n * n * 3);
    const uvs = new Float32Array(n * n * 2);
    const color = new THREE.Color();
    for (let iy = 0; iy < n; iy++) {
      for (let ix = 0; ix < n; ix++) {
        const i = iy * n + ix;
        const x = ix * spacing - half;
        const y = iy * spacing - half;
        let h = heights[i];
        // Sink the heightfield under the launch slab (render only): the
        // crisp box is the visible surface there, and coincident plateau
        // triangles would z-fight its top face. The dipped skirt seam is
        // hidden behind the slab's side walls.
        const pad = this._launchPad;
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
        positions[i * 3] = x;
        positions[i * 3 + 1] = h;
        positions[i * 3 + 2] = -y;
        uvs[i * 2] = ix / (n - 1);
        uvs[i * 2 + 1] = iy / (n - 1);
        // Fixed height bands relative to the water line: wet ground under
        // the sea/lakes, sandy shores, grass over the rolling hills, dry
        // grass on the crests, bare rock up the rim mountains.
        if (h < wl - 0.2) {
          color.copy(wetColor);
        } else if (h <= wl + 0.6) {
          color.lerpColors(wetColor, sandColor, (h - (wl - 0.2)) / 0.8);
        } else if (h <= wl + 2.8) {
          color.lerpColors(sandColor, baseColor, (h - (wl + 0.6)) / 2.2);
        } else if (h <= 9) {
          color.lerpColors(baseColor, highColor, (h - (wl + 2.8)) / (9 - wl - 2.8));
        } else if (h <= 20) {
          color.lerpColors(highColor, rockColor, (h - 9) / 11);
        } else {
          color.copy(rockColor);
        }
        colors[i * 3] = color.r;
        colors[i * 3 + 1] = color.g;
        colors[i * 3 + 2] = color.b;
      }
    }

    const indices = [];
    for (let iy = 0; iy < n - 1; iy++) {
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
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals(); // after displacement, so shading follows the hills

    // Slope-based tint: steeper faces shift toward dirt/rock so the hills
    // read as 3D forms instead of a uniform green mass.
    const normals = geo.getAttribute('normal');
    for (let i = 0; i < n * n; i++) {
      const steep = Math.min(1, Math.max(0, (1 - normals.getY(i)) * 7));
      if (steep > 0) {
        color.setRGB(colors[i * 3], colors[i * 3 + 1], colors[i * 3 + 2]);
        color.lerp(slopeColor, steep * 0.7);
        colors[i * 3] = color.r;
        colors[i * 3 + 1] = color.g;
        colors[i * 3 + 2] = color.b;
      }
    }
    geo.getAttribute('color').needsUpdate = true;

    const groundTex = this._createGroundTexture();
    // One repeat per ~4 m regardless of map size: sub-cm grain at the mip top.
    const repeats = Math.max(1, Math.round(size / 4));
    groundTex.repeat.set(repeats, repeats);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, map: groundTex });
    const ground = new THREE.Mesh(geo, mat);
    ground.receiveShadow = true;
    this.scene.add(ground);

    // Sea/lake surface: one huge plane at the water line. It extends far
    // past the heightfield, matching the physics clamp (seafloor forever),
    // so the world ends in visible water instead of an invisible wall.
    const waterGeo = new THREE.PlaneGeometry(6000, 6000);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshLambertMaterial({
      color: 0x2e6f9e,
      transparent: true,
      opacity: 0.82,
      // Bias the surface toward the camera in depth so the shallows (terrain
      // sitting just under the water line) don't z-fight and shimmer when the
      // drone is high and moving. The GL offset scales with depth resolution,
      // so it stays effective at distance where precision is worst.
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const water = new THREE.Mesh(waterGeo, waterMat);
    water.position.y = wl;
    this.scene.add(water);
  }

  _addWorldAxes() {
    const axisLength = 5;
    const xMat = new THREE.LineBasicMaterial({ color: 0xff0000, linewidth: 3 });
    const yMat = new THREE.LineBasicMaterial({ color: 0x00ff00, linewidth: 3 });
    const zMat = new THREE.LineBasicMaterial({ color: 0x0000ff, linewidth: 3 });

    const xGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(axisLength, 0, 0)
    ]);
    const yGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, axisLength, 0)
    ]);
    const zGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, axisLength)
    ]);

    this.scene.add(new THREE.Line(xGeo, xMat));
    this.scene.add(new THREE.Line(yGeo, yMat));
    this.scene.add(new THREE.Line(zGeo, zMat));

    const labelSize = 0.3;
    const xLabel = this._createTextSprite('X', 0xff0000, labelSize);
    xLabel.position.set(axisLength + 0.3, 0, 0);
    this.scene.add(xLabel);

    const zLabel = this._createTextSprite('Z', 0x0000ff, labelSize);
    zLabel.position.set(0, 0, axisLength + 0.3);
    this.scene.add(zLabel);

    const yLabel = this._createTextSprite('Y', 0x00ff00, labelSize);
    yLabel.position.set(0, axisLength + 0.3, 0);
    this.scene.add(yLabel);
  }

  _createTextSprite(text, color, size) {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    canvas.width = 64;
    canvas.height = 64;
    context.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
    context.font = 'Bold 48px Arial';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, 32, 32);

    const texture = new THREE.CanvasTexture(canvas);
    const material = new THREE.SpriteMaterial({ map: texture });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(size, size, 1);
    return sprite;
  }

  // Gates come from the physics world (single source of truth), serialized
  // as { center: [x, y, z], yaw_rad, radius_m, tube_radius_m } in the physics
  // frame. An unrotated torus already matches yaw_rad = 0 (ring in the
  // physics x-z plane); physics yaw about z maps to three rotation about y.
  addGates(gates) {
    for (const g of gates) {
      const gateGeo = new THREE.TorusGeometry(g.radius_m, g.tube_radius_m, 8, 32);
      const gateMat = new THREE.MeshLambertMaterial({ color: 0xff4444 });
      const gate = new THREE.Mesh(gateGeo, gateMat);
      gate.position.set(g.center[0], g.center[2], -g.center[1]);
      gate.rotation.y = g.yaw_rad;
      gate.castShadow = true;
      this.scene.add(gate);
      this._gateMeshes.push(gate);
    }
  }

  // Drop every tracked gate mesh (editor course swaps).
  clearGates() {
    for (const gate of this._gateMeshes) {
      this.scene.remove(gate);
      gate.geometry.dispose();
      gate.material.dispose();
    }
    this._gateMeshes.length = 0;
  }

  // Replace the whole gate set in one call (the editor pushes its full list).
  setGates(gates) {
    this.clearGates();
    this.addGates(gates);
  }

  // The live gate meshes, in course order (highlighting / picking).
  getGateMeshes() {
    return this._gateMeshes;
  }

  // Concrete launch slab at the origin, serialized from the physics world as
  // { half_extent_m, top_m, thickness_m }. Its collision plateau is baked
  // into the terrain heightfield; this box is the crisp visual, its top
  // EXACTLY at the physics plateau so resting drones touch the concrete.
  // Must be registered before addTerrain, which dips the heightfield mesh
  // under the footprint so nothing z-fights the top face.
  addLaunchPad(pad) {
    this._launchPad = pad;
    const side = pad.half_extent_m * 2;
    const geo = new THREE.BoxGeometry(side, pad.thickness_m, side);
    const mat = new THREE.MeshLambertMaterial({ color: 0x8f8f8f });
    const slab = new THREE.Mesh(geo, mat);
    slab.position.set(0, pad.top_m - pad.thickness_m / 2, 0);
    slab.castShadow = true;
    slab.receiveShadow = true;
    this.scene.add(slab);
  }

  _setupCameras() {
    // Each drone carries its own FPV camera, built in addDrone and parented
    // to its gimbal; cameras.fpv tracks the active drone's instance. The
    // placeholder covers the frames before the first drone registers.
    this._placeholderFpv = this._makeFpvCamera(undefined);
    this.cameras.fpv = this._placeholderFpv;
    this.cameras.spv = new THREE.PerspectiveCamera(60, this._vw() / this._vh(), 0.01, 1200);
    this.cameras.spv.position.set(-5, 5, -5);
    this.cameras.global = new THREE.PerspectiveCamera(60, this._vw() / this._vh(), 0.01, 1200);
    // Start close: true-size drones vanish from the old 14 m vantage point.
    this.cameras.global.position.set(-2.5, 2, -2.5);
    this.cameras.global.lookAt(0, 0, 0);

    // Cinematic / spectator beauty cameras (fly-by, slow orbit, crane, ground
    // track). Owns its own camera and damps it toward the active preset's shot.
    this.cineCam = new CineCam(this._vw() / this._vh());
    this.cameras.cine = this.cineCam.camera;

    this.activeCamera = this.cameras.fpv;
    this.cameraOrder = ['fpv', 'spv', 'global', 'cine'];
    this.cameraIndex = 0;

    // Global view: drag to orbit, wheel to zoom; the target tracks the
    // active drone. Only listens while the global camera is up.
    this.orbitControls = new OrbitControls(this.cameras.global, this.canvas);
    this.orbitControls.enableDamping = true;
    this.orbitControls.maxDistance = 600;
    this.orbitControls.enabled = false;
  }

  _setupDebugView() {
    const debugCanvas = document.getElementById('debug-canvas');
    this.debugRenderer = new THREE.WebGLRenderer({ canvas: debugCanvas, antialias: true, alpha: true });
    this.debugRenderer.setPixelRatio(window.devicePixelRatio);
    this.debugRenderer.setSize(300, 300);
    this.debugRenderer.setClearColor(0x1a1a2e, 1);

    this.debugScene = new THREE.Scene();

    this.debugCamera = new THREE.OrthographicCamera(-0.3, 0.3, 0.3, -0.3, 0.01, 10);
    this.debugCamera.position.set(0, 0, 1);
    this.debugCamera.lookAt(0, 0, 0);

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.8);
    this.debugScene.add(ambientLight);

    this.debugDroneGroup = new THREE.Group();
    this.debugScene.add(this.debugDroneGroup);

    this.debugAxesGroup = new THREE.Group();
    this.debugScene.add(this.debugAxesGroup);
    this._createDebugAxes();

    this.debugMotorCylinders = [];
    this.debugPropDiscs = [];
    this.debugPropRims = [];
    this.debugMotorPositions = [];

    this.debugVelocityArrow = new THREE.ArrowHelper(
      new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 0.01), 0.1, 0x0088ff, 0.015, 0.008);
    this.debugVelocityArrow.visible = false;
    this.debugScene.add(this.debugVelocityArrow);

    this.debugThrustArrow = new THREE.ArrowHelper(
      new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, 0.01), 0.1, 0xff4400, 0.015, 0.008);
    this.debugThrustArrow.visible = false;
    this.debugScene.add(this.debugThrustArrow);
  }

  // Resize the bottom-right debug 3D view to its window's body (the debug-view
  // window is now draggable/resizable). Keeps the ortho frustum square-true so
  // the drone never stretches.
  resizeDebugView(w, h) {
    if (!this.debugRenderer || w < 1 || h < 1) return;
    this.debugRenderer.setSize(w, h, false);
    const cam = this.debugCamera;
    const half = 0.3;
    const aspect = w / h;
    if (aspect >= 1) {
      cam.left = -half * aspect; cam.right = half * aspect; cam.top = half; cam.bottom = -half;
    } else {
      cam.left = -half; cam.right = half; cam.top = half / aspect; cam.bottom = -half / aspect;
    }
    cam.updateProjectionMatrix();
  }

  _createDebugAxes() {
    const axisLength = 0.25;
    const xMat = new THREE.LineBasicMaterial({ color: 0xff4444, linewidth: 2 });
    const yMat = new THREE.LineBasicMaterial({ color: 0x44ff44, linewidth: 2 });

    const xGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0.001),
      new THREE.Vector3(axisLength, 0, 0.001)
    ]);
    const yGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0.001),
      new THREE.Vector3(0, axisLength, 0.001)
    ]);

    this.debugAxesGroup.add(new THREE.Line(xGeo, xMat));
    this.debugAxesGroup.add(new THREE.Line(yGeo, yMat));

    const xLabel = this._createTextSprite('X', 0xff4444, 0.04);
    xLabel.position.set(axisLength + 0.02, 0, 0.001);
    this.debugAxesGroup.add(xLabel);

    const yLabel = this._createTextSprite('Y', 0x44ff44, 0.04);
    yLabel.position.set(0, axisLength + 0.02, 0.001);
    this.debugAxesGroup.add(yLabel);
  }

  _initDebugDrone(config) {
    while (this.debugDroneGroup.children.length > 0) {
      this.debugDroneGroup.remove(this.debugDroneGroup.children[0]);
    }
    this.debugMotorCylinders = [];
    this.debugPropDiscs = [];
    this.debugPropRims = [];
    this.debugMotorPositions = [];

    const scale = 3.0;
    const armMat = new THREE.LineBasicMaterial({ color: 0x888888, linewidth: 2 });

    for (let i = 0; i < config.motors.length; i++) {
      const motor = config.motors[i];
      const physX = motor.position[0] * scale;
      const physY = motor.position[1] * scale;

      const armGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0.001),
        new THREE.Vector3(physX, physY, 0.001)
      ]);
      const arm = new THREE.Line(armGeo, armMat);
      this.debugDroneGroup.add(arm);
    }

    const propRadius = (config.props.diameter_m / 2) * scale;
    const propColors = [0xff4444, 0xff4444, 0x44ff44, 0x44ff44];

    for (let i = 0; i < config.motors.length; i++) {
      const motor = config.motors[i];
      const physX = motor.position[0] * scale;
      const physY = motor.position[1] * scale;

      const motorRadius = 0.008 * scale;
      const motorGeo = new THREE.CircleGeometry(motorRadius, 16);
      const motorMat = new THREE.MeshBasicMaterial({ color: 0x00ff00 });
      const motorMesh = new THREE.Mesh(motorGeo, motorMat);
      motorMesh.position.set(physX, physY, 0.002);
      this.debugDroneGroup.add(motorMesh);
      this.debugMotorCylinders.push(motorMesh);

      const propGeo = new THREE.CircleGeometry(propRadius, 48);
      const propMat = new THREE.MeshBasicMaterial({ 
        color: propColors[i], 
        transparent: true, 
        opacity: 0.6,
        side: THREE.DoubleSide
      });
      const prop = new THREE.Mesh(propGeo, propMat);
      prop.position.set(physX, physY, 0.003);
      this.debugDroneGroup.add(prop);
      this.debugPropDiscs.push(prop);

      // Bright rim marking the prop's full swept disc. It tracks RPM (like the
      // fill) but ignores damage, so a chipped prop reads as a shrunken fill
      // sitting inside an intact rim — the gap is the lost blade.
      const rimGeo = new THREE.RingGeometry(propRadius * 0.9, propRadius, 48);
      const rimMat = new THREE.MeshBasicMaterial({
        color: brightenColor(propColors[i], 0.55),
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      });
      const rim = new THREE.Mesh(rimGeo, rimMat);
      rim.position.set(physX, physY, 0.0032); // just above the fill disc
      this.debugDroneGroup.add(rim);
      this.debugPropRims.push(rim);

      this.debugMotorPositions.push(new THREE.Vector3(physX, physY, 0));
    }

    const centerGeo = new THREE.CircleGeometry(0.006 * scale, 12);
    const centerMat = new THREE.MeshBasicMaterial({ color: 0xffff00 });
    const center = new THREE.Mesh(centerGeo, centerMat);
    center.position.set(0, 0, 0.004);
    this.debugDroneGroup.add(center);

    // Nose indicator: forward is +Y in the physics frame.
    const frontGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0.005),
      new THREE.Vector3(0, 0.02 * scale, 0.005)
    ]);
    const frontMat = new THREE.LineBasicMaterial({ color: 0xffff00, linewidth: 2 });
    const frontLine = new THREE.Line(frontGeo, frontMat);
    this.debugDroneGroup.add(frontLine);
  }

  updateDebugView(state, config) {
    // Rebuild when the active drone changes (different motor layout/prop size).
    if (!this.debugMotorCylinders.length || this._debugConfigName !== config.name) {
      this._initDebugDrone(config);
      this._debugConfigName = config.name;
    }

    const propDamage = state.prop_damage || [0, 0, 0, 0];
    for (let i = 0; i < state.motors.length; i++) {
      const motor = state.motors[i];
      const cylinder = this.debugMotorCylinders[i];
      const disc = this.debugPropDiscs[i];
      const rim = this.debugPropRims[i];

      if (cylinder) {
        // Floor at 1 so a config with kv:0 / cell_count:0 can't divide to
        // NaN/Infinity and blank the prop visuals.
        const maxRpm = Math.max(1, config.battery.cell_count * config.motors[i].kv * 3.7);
        const rpmRatio = Math.min(motor.current_rpm / maxRpm, 1);

        const color = new THREE.Color();
        if (rpmRatio < 0.5) {
          color.setRGB(rpmRatio * 2, 1, 0);
        } else {
          color.setRGB(1, 2 - rpmRatio * 2, 0);
        }
        cylinder.material.color = color;

        // RPM drives the swept-disc size; the bright rim marks that full
        // extent. Damage shrinks only the inner fill, so the rim-to-fill gap
        // grows as a prop chips away (0 damage = fill meets rim).
        const rpmScale = 1 + rpmRatio * 0.5;
        const dmg = Math.min(Math.max(propDamage[i] || 0, 0), 1);
        const fillScale = rpmScale * (1 - dmg);
        disc.scale.set(fillScale, fillScale, 1);
        disc.material.opacity = 0.3 + rpmRatio * 0.4;
        if (rim) {
          rim.scale.set(rpmScale, rpmScale, 1);
          rim.material.opacity = 0.35 + rpmRatio * 0.5;
        }
      }
    }

    // The debug scene is drawn directly in physics coordinates (x east, y north,
    // z toward the top-down camera), so the physics quaternion applies as-is.
    const q = state.orientation;
    const physicsQ = new THREE.Quaternion(q.x, q.y, q.z, q.w);
    this.debugDroneGroup.quaternion.copy(physicsQ);

    const vel = state.linear_velocity;
    const velLength = Math.sqrt(vel.x * vel.x + vel.y * vel.y + vel.z * vel.z);
    const velHorizontal = Math.sqrt(vel.x * vel.x + vel.y * vel.y);
    if (velLength > 0.01 && velHorizontal > 1e-6) {
      this.debugVelocityArrow.setDirection(new THREE.Vector3(vel.x / velHorizontal, vel.y / velHorizontal, 0));
      this.debugVelocityArrow.setLength(Math.min(velLength * 0.05, 0.15), 0.015, 0.008);
      this.debugVelocityArrow.visible = true;
    } else {
      this.debugVelocityArrow.visible = false;
    }

    let totalThrust = 0;
    for (const motor of state.motors) {
      totalThrust += motor.thrust;
    }
    if (totalThrust > 0.01) {
      const thrustDir = new THREE.Vector3(0, 0, 1).applyQuaternion(physicsQ);
      this.debugThrustArrow.setDirection(thrustDir);
      this.debugThrustArrow.setLength(Math.min(totalThrust * 0.02, 0.15), 0.015, 0.008);
      this.debugThrustArrow.visible = true;
    } else {
      this.debugThrustArrow.visible = false;
    }
  }

  renderDebug() {
    if (this.debugRenderer && this.debugScene && this.debugCamera) {
      this.debugRenderer.render(this.debugScene, this.debugCamera);
    }
  }

  // Predicted-trajectory ribbon, fed each frame from the physics engine's
  // forward simulation. A translucent triangle strip spanned along the
  // predicted body-right axis at every sample: roll twists the band, the
  // taper to zero says "further = less certain". Buffers are preallocated
  // for the longest horizon and rewritten in place each update.
  _setupTrajectoryRibbon() {
    const MAX_S = 1024;
    this._trajMaxSamples = MAX_S;
    const geo = new THREE.BufferGeometry();
    const pos = new THREE.BufferAttribute(new Float32Array(MAX_S * 2 * 3), 3);
    const col = new THREE.BufferAttribute(new Float32Array(MAX_S * 2 * 3), 3);
    pos.setUsage(THREE.DynamicDrawUsage);
    col.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', pos);
    geo.setAttribute('color', col);
    const idx = new Uint32Array((MAX_S - 1) * 6);
    for (let i = 0; i < MAX_S - 1; i++) {
      const a = 2 * i;
      idx.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6);
    }
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      // The ribbon is a virtual world object: it writes depth so the props
      // occlude it like any other geometry — a solid blade hides it, and the
      // semi-transparent spin disc (rendered after, see _addDrone) blends over
      // it so you read it faintly through the rotating prop, the way a fast
      // prop only covers what's behind it part of the time.
      depthWrite: true,
    });
    this.trajRibbon = new THREE.Mesh(geo, mat);
    this.trajRibbon.frustumCulled = false; // the buffer's unused tail would skew the bounds
    this.trajRibbon.visible = false;
    this.trajRibbon.renderOrder = 1;
    this.scene.add(this.trajRibbon);

    // Pooled red X sprites marking predicted terrain/gate impacts.
    const xTex = this._createImpactTexture();
    this.trajImpacts = [];
    for (let i = 0; i < 32; i++) {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: xTex, transparent: true, depthWrite: false }),
      );
      s.visible = false;
      s.renderOrder = 2;
      this.scene.add(s);
      this.trajImpacts.push(s);
    }

    // Pooled attitude chevrons riding the ribbon every ~0.5 s, oriented by
    // the full predicted quaternion (authored nose-+Y in the body frame,
    // like the drone meshes). The ribbon itself can only show roll; the
    // chevron crabbing against the path direction is yaw, and it tilting
    // out of the ribbon plane is pitch.
    this.trajChevrons = [];
    const shape = new THREE.Shape();
    shape.moveTo(0, 1);
    shape.lineTo(-0.55, -0.5);
    shape.lineTo(0, -0.15);
    shape.lineTo(0.55, -0.5);
    shape.closePath();
    const chevGeo = new THREE.ShapeGeometry(shape);
    for (let i = 0; i < 48; i++) {
      const m = new THREE.Mesh(
        chevGeo,
        new THREE.MeshBasicMaterial({
          transparent: true,
          opacity: 0.85,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      m.visible = false;
      m.renderOrder = 2;
      this.scene.add(m);
      this.trajChevrons.push(m);
    }

    // Scratch objects so the per-frame update never allocates.
    this._trajTmp = {
      q: new THREE.Quaternion(),
      center: new THREE.Vector3(),
      right: new THREE.Vector3(),
      color: new THREE.Color(),
    };
  }

  _createImpactTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    ctx.strokeStyle = '#ff2222';
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(12, 12);
    ctx.lineTo(52, 52);
    ctx.moveTo(52, 12);
    ctx.lineTo(12, 52);
    ctx.stroke();
    return new THREE.CanvasTexture(c);
  }

  // Ribbon width at the root. In FPV it subtends ~a third of the viewport at
  // the ribbon's actual start distance — which now varies with speed, since
  // the start is a fixed time ahead — so it keeps a steady on-screen size;
  // elsewhere it scales with the craft.
  _ribbonBaseWidth(fpvStartDist = 0) {
    if (this.cameraMode === 'fpv') {
      const cam = this.cameras.fpv;
      const halfV = THREE.MathUtils.degToRad(cam.fov) / 2;
      return (2 * Math.tan(halfV) * cam.aspect * fpvStartDist) / 3;
    }
    const wb = this.droneConfigs?.get(this.activeDroneId)?.frame.wheelbase_m ?? 0.1;
    return wb * 2.5;
  }

  // samples: flat stride-8 [x, y, z, qx, qy, qz, qw, event] in the physics
  // frame (or null/empty to hide). The band spans the body-right axis at
  // each sample, so roll twists it; color runs cyan (now) -> magenta
  // (horizon) so depth along the path reads even where it overlaps itself
  // in a tumble. event = 1 samples get a red X; every ~0.5 s a chevron
  // carries the full predicted attitude.
  setTrajectory(samples, leadSamples = 0) {
    const ribbon = this.trajRibbon;
    if (!samples || samples.length < 16) {
      ribbon.visible = false;
      for (const s of this.trajImpacts) s.visible = false;
      for (const m of this.trajChevrons) m.visible = false;
      return;
    }
    const { q, center, right, color } = this._trajTmp;
    const pos = ribbon.geometry.getAttribute('position');
    const col = ribbon.geometry.getAttribute('color');
    const n = Math.min(samples.length / 8, this._trajMaxSamples);

    // In FPV the path starts at the CoG behind the lens; skip a fixed *time*
    // ahead (passed as a sample count) so the wide root sits out in front of
    // the camera instead of wallpapering the viewport. Other views draw the
    // path from the craft. A near-hover whose lead point barely moves shows
    // little-to-no ribbon — there is nowhere to go anyway.
    const first = this.cameraMode === 'fpv' ? Math.min(n, Math.round(leadSamples)) : 0;
    const m = n - first;
    if (m < 2) {
      ribbon.visible = false;
      for (const s of this.trajImpacts) s.visible = false;
      for (const c of this.trajChevrons) c.visible = false;
      return;
    }

    // FPV root width tracks how far ahead the ribbon actually starts (lead
    // time × speed), so it holds a steady on-screen size; at a near-hover the
    // start distance → 0 and the ribbon fades to nothing, which is correct.
    const o0 = first * 8;
    const sdx = samples[o0] - samples[0];
    const sdy = samples[o0 + 1] - samples[1];
    const sdz = samples[o0 + 2] - samples[2];
    const baseWidth = this._ribbonBaseWidth(Math.sqrt(sdx * sdx + sdy * sdy + sdz * sdz));
    const wb = this.droneConfigs?.get(this.activeDroneId)?.frame.wheelbase_m ?? 0.1;
    const impactSize = Math.max(wb * 3, 0.25);
    const chevEvery = 25; // samples; 0.5 s at the 50 Hz sample rate
    let impacts = 0;
    let chevrons = 0;

    for (let k = 0; k < m; k++) {
      const o = (first + k) * 8;
      // Physics (x, y, z) -> three (x, z, -y); a hair of lift keeps a path
      // sliding along the ground from z-fighting the terrain mesh.
      center.set(samples[o], samples[o + 2] + 0.01, -samples[o + 1]);
      physicsQuatToThree({ x: samples[o + 3], y: samples[o + 4], z: samples[o + 5], w: samples[o + 6] }, q);
      right.set(1, 0, 0).applyQuaternion(q);

      const t = k / (m - 1);
      const half = (baseWidth * (1 - t)) / 2;
      pos.setXYZ(2 * k, center.x - right.x * half, center.y - right.y * half, center.z - right.z * half);
      pos.setXYZ(2 * k + 1, center.x + right.x * half, center.y + right.y * half, center.z + right.z * half);
      col.setXYZ(2 * k, t, 1 - t, 1);
      col.setXYZ(2 * k + 1, t, 1 - t, 1);

      if (samples[o + 7] > 0.5 && impacts < this.trajImpacts.length) {
        const s = this.trajImpacts[impacts++];
        s.position.copy(center);
        s.scale.setScalar(impactSize);
        s.visible = true;
      }
      if (k > 0 && k % chevEvery === 0 && chevrons < this.trajChevrons.length) {
        const c = this.trajChevrons[chevrons++];
        c.position.copy(center);
        c.quaternion.copy(q);
        c.scale.setScalar(Math.max(baseWidth * (1 - t) * 0.35, 0.02));
        c.material.color.copy(color.setRGB(t, 1 - t, 1));
        c.visible = true;
      }
    }
    for (let i = impacts; i < this.trajImpacts.length; i++) this.trajImpacts[i].visible = false;
    for (let i = chevrons; i < this.trajChevrons.length; i++) this.trajChevrons[i].visible = false;

    pos.needsUpdate = true;
    col.needsUpdate = true;
    ribbon.geometry.setDrawRange(0, (m - 1) * 6);
    ribbon.visible = true;
  }

  cycleFpvFilter() {
    return this.fpvFilter.cycle();
  }

  getFpvFilterMode() {
    return this.fpvFilter.mode;
  }

  // Tell the video-link signal model where the ground station is (physics
  // {x,y,z}) and which world colliders can occlude line-of-sight. Called once
  // from main.js after the world layout is built.
  setLinkWorld({ station, colliders } = {}) {
    this._linkStation = station ?? null;
    this._linkColliders = prepareColliders(colliders ?? []);
  }

  // Override per-frame link ctx fields (pass {} to clear). `signal` pins the
  // link quality (bypassing the range/occlusion model + smoother); `time` and
  // `seed` pin the shader clock so contact-sheet frames are reproducible.
  setLinkOverride(override = {}) {
    this._linkOverride = override || {};
  }

  // Build the per-frame link context for the FPV filter from the active drone:
  // a smoothed signal quality, body angular rate (rolling-shutter shear) and
  // screen-space velocity (digital motion smear). Falls back to a perfect
  // signal when the world/drone state isn't wired yet.
  _buildLinkCtx(nowMs) {
    const o = this._linkOverride;
    const time = o.time != null ? o.time : nowMs / 1000;
    const seed = o.seed ?? 0;
    const st = this._activeState;
    if (!st || !st.position) return { time, seed, signal: o.signal ?? 1 };

    const dt = this._frameDt || 1 / 60;
    let signal = 1;
    if (o.signal != null) {
      signal = o.signal; // manual / pinned link quality (no model, no smoothing)
    } else if (this._linkStation) {
      // Recompute the raw target on a ~20 Hz wall-clock cadence (independent of
      // render framerate, so the occlusion scan cost doesn't scale with a
      // high-refresh display); smooth toward it every frame.
      if (this._signalTarget === null || nowMs - this._signalLastMs >= 50) {
        this._signalTarget = computeSignal(
          st.position, this._linkStation, st.orientation, this._linkColliders, DEFAULT_SIGNAL_PARAMS,
        );
        this._signalLastMs = nowMs;
      }
      signal = this._signalSmoother.update(this._signalTarget, dt);
    }

    // Body angular velocity: yaw (about up=z) shears rows horizontally, pitch
    // (about right=x) vertically. Scaled into a sane shader range.
    const av = st.angular_velocity || { x: 0, y: 0, z: 0 };
    const cl = (v) => Math.max(-1, Math.min(1, v));
    const angVel = [cl(av.z * 0.05), cl(av.x * 0.05)];

    return { time, signal, angVel, vel2D: this._screenVel(st.linear_velocity), seed };
  }

  // World velocity (physics frame) projected onto the active camera's screen
  // axes, normalized to roughly [-1, 1] for the digital macroblock smear.
  _screenVel(vel) {
    if (!vel) return [0, 0];
    return projectVelToScreen(vel, this.activeCamera.getWorldQuaternion(this._tmpQuat));
  }

  switchCamera() {
    this.cameraIndex = (this.cameraIndex + 1) % this.cameraOrder.length;
    this.cameraMode = this.cameraOrder[this.cameraIndex];
    this.activeCamera = this.cameras[this.cameraMode];
    this.orbitControls.enabled = this.cameraMode === 'global';
    // Re-arm the cine cam so it snaps onto the drone instead of sailing in.
    if (this.cameraMode === 'cine') this.cineCam.reset();
    return this.cameraMode;
  }

  // Cinematic-camera control: jump into cine mode if elsewhere, otherwise step
  // to the next beauty preset. Returns the active preset name for the banner.
  cycleCinePreset() {
    if (this.cameraMode !== 'cine') {
      this.cameraIndex = this.cameraOrder.indexOf('cine');
      this.cameraMode = 'cine';
      this.activeCamera = this.cameras.cine;
      this.orbitControls.enabled = false;
      this.cineCam.reset();
      return this.cineCam.currentPreset().name;
    }
    return this.cineCam.cyclePreset();
  }

  getCameraMode() {
    return this.cameraMode;
  }

  // Show/position the hover-drill target volume: a semi-transparent green box
  // with bright edges, NO physics collider (purely a visual goal). Args are in
  // PHYSICS frame (cx east, cy north, cz up) + half-extents. physics (x,y,z) ->
  // three (x, z, -y); box size is (2hx, 2hz, 2hy) in three's axes.
  showHoverTarget(cx, cy, cz, hx, hy, hz) {
    if (!this._hoverTarget) {
      const geo = new THREE.BoxGeometry(1, 1, 1);
      const mat = new THREE.MeshBasicMaterial({
        color: 0x33ff66, transparent: true, opacity: 0.16,
        depthWrite: false, side: THREE.DoubleSide,
      });
      const box = new THREE.Mesh(geo, mat);
      box.renderOrder = 5;
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(geo),
        new THREE.LineBasicMaterial({ color: 0x66ff99, transparent: true, opacity: 0.7 }),
      );
      box.add(edges);
      this._hoverTarget = box;
      this.scene.add(box);
    }
    this._hoverTarget.position.set(cx, cz, -cy);
    this._hoverTarget.scale.set(2 * hx, 2 * hz, 2 * hy);
    this._hoverTarget.visible = true;
  }

  hideHoverTarget() {
    if (this._hoverTarget) this._hoverTarget.visible = false;
  }

  // World position of the audio listener in PHYSICS frame (x east, y north,
  // z up), used for active-drone Doppler. Returns null in fpv/spv where the
  // listener rides the drone (no self-Doppler), and the camera position in the
  // spectator views (global/cine) where a flyby has real relative motion.
  // three (x, y=up, z=-north) -> physics (x, y=north, z=up).
  getListenerPositionPhysics() {
    if (this.cameraMode !== 'global' && this.cameraMode !== 'cine') return null;
    const p = this._listenerTmp || (this._listenerTmp = new THREE.Vector3());
    this.activeCamera.getWorldPosition(p);
    return { x: p.x, y: -p.z, z: p.y };
  }

  // Apply render-quality settings from the quality panel. Safe to call each
  // time a control changes — each setter is idempotent.
  // opts: { pixelRatio, shadows, exposure, cineDoF, cineBlur, cineBloom }
  setRenderQuality(opts = {}) {
    if (opts.pixelRatio != null) {
      this.renderer.setPixelRatio(opts.pixelRatio);
    }
    if (opts.shadows != null) {
      const sz = opts.shadows;
      this.renderer.shadowMap.enabled = sz > 0;
      if (sz > 0) {
        this.sunLight.shadow.mapSize.width = sz;
        this.sunLight.shadow.mapSize.height = sz;
        // Wide cascade half the near resolution.
        const wide = Math.max(512, sz >> 1);
        this.wideSunLight.shadow.mapSize.width = wide;
        this.wideSunLight.shadow.mapSize.height = wide;
        // Force shadow map rebuild.
        this.sunLight.shadow.map?.dispose();
        this.sunLight.shadow.map = null;
        this.wideSunLight.shadow.map?.dispose();
        this.wideSunLight.shadow.map = null;
      }
    }
    if (opts.exposure != null) {
      this.exposure = opts.exposure;
      this.renderer.toneMappingExposure = opts.exposure;
    }
    // Cine post-FX: DoF, motion blur, bloom — active only while in cine mode.
    this.postFx.setOptions({
      dof:        !!opts.cineDoF,
      motionBlur: !!opts.cineBlur,
      bloom:      !!opts.cineBloom,
      toneMap:    !!(opts.cineDoF || opts.cineBlur || opts.cineBloom),
    });
  }

  // Commanded camera tilt for the ACTIVE drone (the radio's live adjustment);
  // each drone keeps its own angle, seeded from its config's angle_deg.
  setCameraAngle(degrees) {
    const mesh = this.droneMeshes.get(this.activeDroneId);
    if (mesh) mesh.userData.targetCameraAngle = Math.max(-10, Math.min(50, degrees));
  }

  getCameraAngle() {
    return this.droneMeshes.get(this.activeDroneId)?.userData.targetCameraAngle ?? 30;
  }

  setPaused(paused) {
    this._paused = !!paused;
  }

  setActiveDrone(id) {
    this.activeDroneId = id;
    this._bindActiveFpvCamera();
  }

  // Point cameras.fpv at the active drone's own camera instance (placeholder
  // when that drone isn't registered, e.g. mid configurator rebuild).
  _bindActiveFpvCamera() {
    const cam = this.droneMeshes.get(this.activeDroneId)?.userData.fpvCamera
      ?? this._placeholderFpv;
    if (cam === this.cameras.fpv) return;
    this.cameras.fpv = cam;
    if (this.cameraMode === 'fpv') this.activeCamera = cam;
  }

  // Tolerates undefined/partial camera config sections (older saves).
  // Delegates to the extracted pure helper.
  _normalizeCameraConfig(camera) { return normalizeCameraConfig(camera); }

  // A drone's own FPV camera, lens/format from its config's camera section.
  // Delegates to the extracted pure helper.
  _makeFpvCamera(camera) { return makeFpvCamera(camera, this._vw(), this._vh()); }

  // Apply a drone config's camera section ({ fov_deg, format }) to the
  // active drone's FPV camera, so configurator edits land live. The tilt
  // (angle_deg) is deliberately not reset here: it is radio-adjustable and
  // this runs every frame — it would stomp the pilot's setting.
  setFpvCameraConfig(camera) {
    const cam = this.cameras.fpv;
    const { fovDeg, format } = normalizeCameraConfig(camera);
    if (fovDeg === cam.userData.fovDeg && format === cam.userData.format) return;
    cam.userData.fovDeg = fovDeg;
    cam.userData.format = format;
    applyFpvProjection(cam, this._vw(), this._vh());
  }

  // Delegates to the extracted pure helper.
  _applyFpvProjection(cam, w, h) { applyFpvProjection(cam, w, h); }

  // Numeric aspect of a fixed FPV format, or null for screen-fill.
  // Delegates to the extracted pure helper.
  _formatAspect(format) { return formatAspect(format); }

  _fpvFormatAspect() {
    return formatAspect(this.cameras.fpv.userData.format);
  }

  // Physics-matching body-box height: inverts the drag silhouettes
  // (ax = d*h, ay = w*h, az = w*d) exactly like drone.rs body_box_m, with
  // the same wheelbase-relative clamps and fallback.
  _bodyBoxHeight(config) {
    const wb = config.frame.wheelbase_m;
    const a = config.drag_areas_m2;
    let h = wb * 0.12;
    if (a && a[0] > 0 && a[1] > 0 && a[2] > 0) {
      h = Math.sqrt((a[0] * a[1]) / a[2]);
    }
    return Math.min(Math.max(h, wb * 0.08), wb * 0.6);
  }

  addDrone(id, config) {
    const group = new THREE.Group();

    // Geometry is authored in the physics body frame: x = right, y = forward, z = up.
    const s = RENDER_SCALE;
    const wheelbase = config.frame.wheelbase_m * s;
    const propRadius = (config.props.diameter_m / 2) * s;
    // Body height mirrors the physics contact box (solved from the drag
    // silhouettes in drone.rs body_box_m), so a resting craft stands on its
    // visual bottom plate exactly where the contact solver puts it.
    const bodyW = wheelbase * 0.3;
    const bodyL = wheelbase * 0.45;
    const bodyH = this._bodyBoxHeight(config) * s;
    const motorRadius = wheelbase * 0.045;
    const motorHeight = wheelbase * 0.12;
    const propColors = [0xff3333, 0xff3333, 0x33ff33, 0x33ff33];
    const motorVisuals = [];

    for (let i = 0; i < config.motors.length; i++) {
      const motor = config.motors[i];
      // glam vectors serialize over WASM as [x, y, z] arrays.
      const physX = motor.position[0] * s;
      const physY = motor.position[1] * s;

      const armLength = Math.sqrt(physX * physX + physY * physY);
      const armGeo = new THREE.CylinderGeometry(wheelbase * 0.02, wheelbase * 0.02, armLength, 16);
      const armMat = new THREE.MeshLambertMaterial({ color: 0x333333 });
      const arm = new THREE.Mesh(armGeo, armMat);
      arm.castShadow = true;
      arm.position.set(physX / 2, physY / 2, 0);
      // Cylinder axis is +Y; spin it within the XY plane to point at the motor.
      arm.rotation.z = Math.atan2(physY, physX) - Math.PI / 2;
      group.add(arm);

      const motorGeo = new THREE.CylinderGeometry(motorRadius, motorRadius, motorHeight, 24);
      const motorMat = new THREE.MeshLambertMaterial({ color: 0x444444 });
      const motorMesh = new THREE.Mesh(motorGeo, motorMat);
      motorMesh.castShadow = true;
      motorMesh.position.set(physX, physY, motorHeight / 2);
      motorMesh.rotation.x = Math.PI / 2; // cylinder axis +Y -> +Z
      motorMesh.userData.motorIndex = i;
      group.add(motorMesh);

      // The disc is the motion-blur layer: invisible at rest, fading in as
      // the motor spools while the blade mesh (attached async below)
      // dissolves — real props vanish into a shimmer within a few k rpm.
      const propGeo = new THREE.CircleGeometry(propRadius, 64);
      const propMat = new THREE.MeshBasicMaterial({
        color: propColors[i],
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        // The spin disc is a translucent blur, not a solid wall: it doesn't
        // write depth, so it blends *over* whatever's behind (the trajectory
        // ribbon, gates, …) rather than fully hiding it — you see through the
        // rotating prop in proportion to the disc's alpha. renderOrder 2 keeps
        // it drawn after the ribbon so the blend lands on top of it.
        depthWrite: false,
      });
      const prop = new THREE.Mesh(propGeo, propMat); // circle already faces +Z
      prop.position.set(physX, physY, motorHeight + wheelbase * 0.015);
      prop.userData.motorIndex = i;
      prop.renderOrder = 2;
      group.add(prop);

      motorVisuals.push({
        disc: prop,
        bladeMesh: null, // filled by _attachPropBlades once the glb lands
        direction: Math.sign(motor.direction) || 1,
        // Floor at 1 to guard the rpm-ratio divide against kv:0 / cell_count:0.
        maxRpm: Math.max(1, config.battery.cell_count * motor.kv * 3.7),
        spinAngle: 0,
        baseColor: propColors[i], // pristine colour for damage lerp
        propScale: config.props.diameter_m * RENDER_SCALE, // full blade scale
      });
    }

    const bodyGeo = new THREE.BoxGeometry(bodyW, bodyL, bodyH);
    const bodyMat = new THREE.MeshLambertMaterial({ color: 0x222222 });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.castShadow = true;
    group.add(body);

    // FPV camera rig on the nose: a gimbal pivot at the lens carries both
    // the cone "actor" (apex at the lens, base — the field of view —
    // opening outward) and this drone's own camera, so the depicted tilt,
    // the rendered view, and any future per-drone lens effects always agree.
    const camSize = wheelbase * 0.08;
    const camAngleDeg = this._normalizeCameraConfig(config.camera).angleDeg;
    const gimbal = new THREE.Group();
    gimbal.position.set(0, bodyL / 2, bodyH * 0.4);
    gimbal.rotation.x = THREE.MathUtils.degToRad(camAngleDeg);
    const cameraGeo = new THREE.ConeGeometry(camSize, camSize * 2, 4);
    const cameraMat = new THREE.MeshLambertMaterial({
      color: 0x3399ff,
      transparent: true,
      opacity: 0.7,
    });
    const cameraMesh = new THREE.Mesh(cameraGeo, cameraMat);
    cameraMesh.position.set(0, camSize, 0);
    cameraMesh.rotation.x = Math.PI; // cone apex +Y -> backward into the lens
    gimbal.add(cameraMesh);

    const fpvCamera = this._makeFpvCamera(config.camera);
    // three.js cameras look down -Z with +Y up; the body-frame view is +Y
    // (forward) with +Z (body up) up.
    fpvCamera.rotation.x = Math.PI / 2;
    gimbal.add(fpvCamera);
    group.add(gimbal);

    // Rest the model on its body bottom when the physics CoG sits at z = 0.
    group.userData.groundOffset = bodyH / 2 + wheelbase * 0.02;
    group.userData.gimbal = gimbal;
    group.userData.coneMesh = cameraMesh;
    group.userData.fpvCamera = fpvCamera;
    group.userData.targetCameraAngle = camAngleDeg;
    group.userData.currentCameraAngle = camAngleDeg;
    group.userData.motorVisuals = motorVisuals;

    this.scene.add(group);
    this.droneMeshes.set(id, group);
    this.droneConfigs = this.droneConfigs || new Map();
    this.droneConfigs.set(id, config);
    // Configurator rebuilds re-add the active drone: re-point cameras.fpv.
    this._bindActiveFpvCamera();

    // The discs alone cover the frames until the blade glb arrives (and the
    // armed look forever, if it never does).
    this._attachPropBlades(id, group, config).catch((e) => {
      console.warn('Prop blade model unavailable, keeping blur discs:', e);
    });
  }

  // Blade geometry for a blade count, loaded once and shared by reference
  // across all drones. Counts without an authored part fall back to 3-blade
  // (what every current preset flies anyway).
  _loadPropGeometry(bladeCount) {
    const n = [2, 3, 4].includes(bladeCount) ? bladeCount : 3;
    if (!this._propGeometryCache.has(n)) {
      this._propGeometryCache.set(n, new Promise((resolve, reject) => {
        this._gltfLoader.load(`/models/prop_${n}blade.glb`, (gltf) => {
          let geo = null;
          gltf.scene.updateMatrixWorld(true);
          gltf.scene.traverse((c) => {
            if (!geo && c.isMesh) {
              geo = c.geometry;
              geo.applyMatrix4(c.matrixWorld); // bake any node transform
            }
          });
          if (geo) resolve(geo);
          else reject(new Error(`no mesh in prop_${n}blade.glb`));
        }, undefined, reject);
      }));
    }
    return this._propGeometryCache.get(n);
  }

  async _attachPropBlades(id, group, config) {
    const geo = await this._loadPropGeometry(config.props.blade_count);
    if (this.droneMeshes.get(id) !== group) return; // rebuilt/removed meanwhile
    const d = config.props.diameter_m * RENDER_SCALE;
    for (const v of group.userData.motorVisuals) {
      const mat = new THREE.MeshLambertMaterial({
        color: v.disc.material.color,
        transparent: true,
        side: THREE.DoubleSide, // mirrored clones flip the winding order
        // depthWrite is driven per-frame in updateDrone: a solid (slow) plastic
        // blade writes depth and fully occludes the ribbon; as it spools up and
        // dissolves into the spin disc it stops writing depth so it no longer
        // hard-hides what's behind. renderOrder 2 draws it after the ribbon.
        depthWrite: true,
      });
      const blade = new THREE.Mesh(geo, mat);
      blade.userData.sharedGeometry = true; // cache-owned: never dispose
      blade.position.copy(v.disc.position);
      // CW and CCW props are mirror-handed; flip one side across X.
      blade.scale.set(v.direction < 0 ? -d : d, d, d);
      blade.castShadow = true;
      blade.renderOrder = 2;
      group.add(blade);
      v.bladeMesh = blade;
    }
  }

  removeDrone(id) {
    const mesh = this.droneMeshes.get(id);
    if (mesh) {
      this.scene.remove(mesh);
      mesh.traverse((child) => {
        // Blade clones reference cache-owned geometry shared across drones.
        if (child.geometry && !child.userData.sharedGeometry) child.geometry.dispose();
        if (child.material) {
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          for (const m of mats) m.dispose();
        }
      });
      this.droneMeshes.delete(id);
      this.droneConfigs?.delete(id);
      // Removing the active drone takes its camera with it.
      this._bindActiveFpvCamera();
    }
  }

  // --- Ghost replay support (race-your-ghost) -------------------------------
  // A ghost is a translucent clone of an existing drone group, driven by a
  // recorded pose stream instead of the live sim. Geometry is shared by
  // reference (the clone never disposes it — see removeGhostDrone); materials
  // are cloned per-mesh so dimming them never touches the source drone.
  addGhostDrone(srcId, opacity = 0.28, tint = 0x44aaff) {
    const src = this.droneMeshes.get(srcId);
    if (!src) return false;
    this.removeGhostDrone();

    const ghost = src.clone(true);
    ghost.traverse((child) => {
      if (!child.material) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      child.material = mats.map((m) => {
        const c = m.clone();
        c.transparent = true;
        c.opacity = opacity;
        c.depthWrite = false; // translucent: don't occlude the live drone
        if (c.color) c.color.setHex(tint);
        if (c.emissive) c.emissive.setHex(tint);
        return c;
      });
      child.castShadow = false; // a ghost throws no shadow
    });
    ghost.userData = { groundOffset: src.userData.groundOffset || 0 };
    ghost.visible = false; // shown once playback feeds it a pose
    this.scene.add(ghost);
    this._ghostMesh = ghost;
    return true;
  }

  // Drive the ghost to a physics-frame pose { position:{x,y,z}, orientation:
  // {x,y,z,w} }. Same frame mapping as updateDrone so live + ghost agree.
  updateGhostPose(pose) {
    const ghost = this._ghostMesh;
    if (!ghost || !pose) return;
    const off = ghost.userData.groundOffset || 0;
    ghost.position.set(pose.position.x, pose.position.z + off, -pose.position.y);
    physicsQuatToThree(pose.orientation, ghost.quaternion);
    ghost.visible = true;
  }

  hasGhost() { return !!this._ghostMesh; }

  removeGhostDrone() {
    const ghost = this._ghostMesh;
    if (!ghost) return;
    this.scene.remove(ghost);
    ghost.traverse((child) => {
      // Geometry is shared with the source drone (clone reuses it): never
      // dispose. Materials are this clone's own clones, so free them.
      if (child.material) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of mats) m.dispose();
      }
    });
    this._ghostMesh = null;
  }

  updateDrone(id, state, config) {
    const mesh = this.droneMeshes.get(id);
    if (!mesh) return;

    // The active drone's raw physics state feeds the video-link signal model.
    if (id === this.activeDroneId) this._activeState = state;

    const groundOffset = mesh.userData.groundOffset || 0;
    mesh.position.set(state.position.x, state.position.z + groundOffset, -state.position.y);
    physicsQuatToThree(state.orientation, mesh.quaternion);

    // Prop spin + blade/blur crossfade, for every drone in view.
    const ud = mesh.userData;
    const propDamage = state.prop_damage || [0, 0, 0, 0];
    for (let i = 0; i < ud.motorVisuals.length && i < state.motors.length; i++) {
      const v = ud.motorVisuals[i];
      const rpm = state.motors[i].current_rpm;
      const ratio = Math.min(rpm / v.maxRpm, 1);
      // Crisp blades at rest, dissolving into the blur disc as the motor
      // spools; a sliver of blade ghost stays so the disc reads as a prop.
      const blur = THREE.MathUtils.smoothstep(ratio, 0.02, 0.15);
      v.disc.material.opacity = 0.45 * blur;
      // True spin rate up to a cap (~4 rev/s) past which rotation would
      // just strobe — by then the blur disc carries the motion anyway.
      const radPerSec = (Math.min(rpm, 240) / 60) * 2 * Math.PI;
      // Frozen while paused: the physics clock isn't advancing, so neither
      // should the visible blades.
      v.spinAngle += v.direction * radPerSec * (this._paused ? 0 : this._frameDt);
      if (v.bladeMesh) {
        v.bladeMesh.rotation.z = v.spinAngle;
        v.bladeMesh.material.opacity = 1 - 0.85 * blur;
        // While the blade still reads as a solid plastic disc (low spin) it
        // writes depth and fully occludes the ribbon; once it's dissolved into
        // the blur disc it stops, so the disc's alpha alone gates how much of
        // the ribbon shows through the rotating prop.
        v.bladeMesh.material.depthWrite = blur < 0.5;
      }

      // --- Prop damage visuals ---
      // damage 0 → pristine colour; damage 1 → charred dark brown.
      // Heavy damage (>0.7) also shortens the blade to a broken stub.
      const dmg = propDamage[i] || 0;
      if (dmg > 0) {
        // Colour: lerp base → charcoal-orange (0x3a1a05) as damage climbs.
        const base = v.baseColor;
        const br = (base >> 16) & 0xff;
        const bg = (base >> 8) & 0xff;
        const bb = base & 0xff;
        const dr = 0x3a, dg = 0x1a, db = 0x05; // damaged charcoal-orange
        const t = Math.min(dmg, 1);
        const nr = Math.round(br + (dr - br) * t);
        const ng = Math.round(bg + (dg - bg) * t);
        const nb = Math.round(bb + (db - bb) * t);
        const tintedColor = (nr << 16) | (ng << 8) | nb;
        v.disc.material.color.setHex(tintedColor);
        if (v.bladeMesh) v.bladeMesh.material.color.setHex(tintedColor);

        // Scale: blade shrinks to a stub above 0.7 damage (chipped/broken).
        // Below 0.7 full scale; above 0.7 linearly shortens to 30% of full.
        const stubFraction = dmg > 0.7
          ? 1.0 - 0.7 * THREE.MathUtils.smoothstep(dmg, 0.7, 1.0)
          : 1.0;
        if (v.bladeMesh) {
          const d = v.propScale * stubFraction;
          v.bladeMesh.scale.set(v.direction < 0 ? -d : d, d, d);
        }
        // Blur disc radius mirrors the blade so the motion-blur disc doesn't
        // extend beyond the actual (shorter) broken blades.
        v.disc.scale.set(stubFraction, stubFraction, 1);
      } else {
        // Restore pristine appearance (handles reset after crash).
        v.disc.material.color.setHex(v.baseColor);
        v.disc.scale.set(1, 1, 1);
        if (v.bladeMesh) {
          v.bladeMesh.material.color.setHex(v.baseColor);
          const d = v.propScale;
          v.bladeMesh.scale.set(v.direction < 0 ? -d : d, d, d);
        }
      }
    }

    // Ease the gimbal toward its commanded tilt. The drone's own camera
    // rides the gimbal, and in third-person views the cone "actor" shows
    // each drone's actual camera angle.
    ud.currentCameraAngle += (ud.targetCameraAngle - ud.currentCameraAngle) * 0.1;
    ud.gimbal.rotation.x = THREE.MathUtils.degToRad(ud.currentCameraAngle);

    // The craft stays visible in its own FPV view (props in frame, shadow on
    // the ground). Only the cone hides: a lens can't see itself, and the
    // translucent pyramid would sit dead center in the picture.
    ud.coneMesh.visible = this.cameraMode !== 'fpv' || id !== this.activeDroneId;

    // Chase/orbit cameras track only the drone being flown; the FPV camera
    // needs no per-frame work at all — it is parented to the gimbal.
    if (id !== this.activeDroneId) return;

    if (this.cameraMode === 'spv' && config) {
      // True-size drones are small; keep a floor on the chase distance so
      // the camera doesn't sit inside the grass.
      const droneSize = Math.max(config.frame.wheelbase_m * RENDER_SCALE * 4, 0.6);

      // Yaw-only forward (projected onto the horizontal plane) keeps the chase
      // camera horizon-aligned regardless of drone roll/pitch.
      const q = state.orientation;
      const physicsQ = new THREE.Quaternion(q.x, q.y, q.z, q.w);
      const fwd = new THREE.Vector3(0, 1, 0).applyQuaternion(physicsQ);
      fwd.z = 0;
      if (!this._spvForward) this._spvForward = new THREE.Vector3(0, 1, 0);
      if (fwd.lengthSq() > 1e-4) {
        this._spvForward.copy(fwd.normalize());
      }
      const f = this._spvForward;

      // Two drone-lengths behind, one above (computed in physics coords).
      const camPhys = new THREE.Vector3(
        state.position.x - f.x * droneSize * 2,
        state.position.y - f.y * droneSize * 2,
        state.position.z + droneSize,
      );
      const camThree = physicsVecToThree(camPhys, new THREE.Vector3());
      this.cameras.spv.position.lerp(camThree, 0.15);
      this.cameras.spv.up.set(0, 1, 0);
      this.cameras.spv.lookAt(mesh.position);
    }

    if (this.cameraMode === 'global') {
      this.orbitControls.target.lerp(mesh.position, 0.1);
    }

    // Cine cameras compose from the active drone's world pose and damp toward
    // the preset's shot. _frameDt is the wall-clock delta render() measures.
    // In photo mode the pilot drives the cine camera via OrbitControls, so we
    // freeze the auto-compose — otherwise it drags the view back every frame.
    if (this.cameraMode === 'cine' && !this._photoFreeze) {
      this.cineCam.update(mesh.position, mesh.quaternion, this._frameDt);
    }
  }

  render() {
    const nowMs = performance.now();
    if (this._lastRenderMs !== undefined) {
      // Clamped so a background tab doesn't whip the props on return.
      this._frameDt = Math.min((nowMs - this._lastRenderMs) / 1000, 0.1);
    }
    this._lastRenderMs = nowMs;

    // Advance crash particle VFX (no-op between crashes).
    updateCrashParticles(this._frameDt || 0);

    this._updateSunPlacement();
    if (this.orbitControls.enabled) this.orbitControls.update();

    const w = this._vw();
    const h = this._vh();
    const formatAspect = this._fpvFormatAspect();

    // Fixed-format FPV feed: largest centered rect of that aspect inside
    // the canvas, with black letterbox/pillarbox bars around it.
    let rect = null;
    if (this.cameraMode === 'fpv' && formatAspect !== null) {
      let vw = w;
      let vh = h;
      if (w / h > formatAspect) {
        vw = h * formatAspect; // window wider than format: pillarbox
      } else {
        vh = w / formatAspect; // window taller than format: letterbox
      }
      rect = { x: (w - vw) / 2, y: (h - vh) / 2, w: vw, h: vh };
    }

    // Video-link filter: only the FPV view goes through the "transmission";
    // chase/orbit cameras are observer views, not the radio feed.
    if (this.cameraMode === 'fpv' && this.fpvFilter.mode !== 'none') {
      this.fpvFilter.render(
        this.renderer, this.scene, this.activeCamera,
        rect ?? { x: 0, y: 0, w, h }, w, h, this._buildLinkCtx(nowMs),
      );
      return;
    }

    if (rect) {
      const r = this.renderer;
      r.setScissorTest(false);
      r.setViewport(0, 0, w, h);
      r.setClearColor(0x000000, 1);
      r.clear(); // paint the bars black across the full canvas
      r.setViewport(rect.x, rect.y, rect.w, rect.h);
      r.setScissor(rect.x, rect.y, rect.w, rect.h);
      r.setScissorTest(true);
      r.render(this.scene, this.activeCamera);
      // Restore full-canvas state for other camera modes / overlays.
      r.setScissorTest(false);
      r.setViewport(0, 0, w, h);
      r.setScissor(0, 0, w, h);
      return;
    }

    // Cine-cam path: run post-FX chain (DoF, motion blur, bloom, tone map).
    // The FPV path never uses post-FX — zero overhead on the default view.
    if (this.cameraMode === 'cine' && this.postFx.active) {
      // Update DoF focus distance: lock onto the active drone's position.
      const droneMesh = this.droneMeshes.get(this.activeDroneId);
      if (droneMesh) {
        const focusDist = this.activeCamera.position.distanceTo(droneMesh.position);
        this.postFx.setFocusDistance(focusDist);
      }
      if (this.postFx.render(this.scene, this.activeCamera, w, h)) return;
    }
    this.renderer.render(this.scene, this.activeCamera);
  }

  _onResize() {
    const w = this._vw();
    const h = this._vh();
    this.renderer.setSize(w, h, false);
    this.postFx.resize(w, h);
    for (const [name, cam] of Object.entries(this.cameras)) {
      if (name === 'fpv') continue; // handled with the per-drone cameras below
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
    }
    // Every FPV camera re-derives its vertical FOV from the diagonal spec:
    // a fixed format (if any) is kept — the viewport bars in render() absorb
    // the window-shape change — but the conversion depends on the aspect.
    this._applyFpvProjection(this._placeholderFpv, w, h);
    for (const mesh of this.droneMeshes.values()) {
      this._applyFpvProjection(mesh.userData.fpvCamera, w, h);
    }
  }
}
