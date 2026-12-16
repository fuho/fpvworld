import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FpvFilter } from './fpv-filter.js';
import {
  createTerrainSun,
  SUN_SHADOW_RANGE_M,
  SUN_SHADOW_WIDE_RANGE_M,
  _SUN_WARM_WHITE,
  _SUN_ORANGE,
  _MOON_BLUE,
  _SKY_NIGHT,
  _SKY_EMBER,
  _SKY_DAY,
} from './renderer-terrain-sun.js';

// Bundled into one object so the Renderer static getter accessors below
// have a clean closure reference without polluting the module scope further.
const _sunScratch = { _SUN_WARM_WHITE, _SUN_ORANGE, _MOON_BLUE, _SKY_NIGHT, _SKY_EMBER, _SKY_DAY };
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
import { createDroneRoster } from './drone-roster.js';
import { updatePropAssembly } from './prop-damage-mesh.js';
import { createGateMesh, applyGateOrientation } from './gate-mesh-factory.js';
import { createDebugView, createTextSprite, brightenColor as _brightenColor } from './debug-view.js';
import { updateSpvCamera } from './spv-camera-helpers.js';
import { CameraTransition } from './camera-transition.js';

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

// Re-export brightenColor from debug-view.js so external callers that
// import it from renderer.js continue to work (back-compat shim).
export { _brightenColor as brightenColor };

// Pure helper: project a physics-frame velocity onto the camera's screen axes.
// vel      — {x, y, z} in physics frame (x east, y north, z up)
// cameraQuat — THREE.Quaternion representing the camera's world orientation
// tmpVel/tmpRight/tmpUp — optional reusable Vector3 scratch to avoid per-call
//   heap allocation on the hot render path. They are transient workspace only:
//   the return value is a plain [u, v] number array, so nothing holds a
//   reference to the scratch after the call returns (no aliasing risk).
// Returns [u, v] each clamped to [-1, 1] with a 0.02 scale factor.
export function projectVelToScreen(
  vel,
  cameraQuat,
  tmpVel = new THREE.Vector3(),
  tmpRight = new THREE.Vector3(),
  tmpUp = new THREE.Vector3(),
) {
  const v3 = tmpVel.set(vel.x, vel.z, -vel.y); // physics -> THREE frame
  const right = tmpRight.set(1, 0, 0).applyQuaternion(cameraQuat);
  const up = tmpUp.set(0, 1, 0).applyQuaternion(cameraQuat);
  const cl = (v) => Math.max(-1, Math.min(1, v * 0.02));
  return [cl(right.dot(v3)), cl(up.dot(v3))];
}

// Pure helper: turn a clip-space-projected point into the race HUD's off-screen
// chevron geometry. Given the camera-projected normalized device coords
// (ndcX/ndcY in [-1,1], with z<1 in front of the camera when w>0) and whether
// the point is behind the camera, decide whether it's on-screen and, if not,
// where to clamp the chevron on the viewport edge and which way it points.
//
//   ndcX, ndcY — projected NDC. ndcY follows GL convention (+1 = top).
//   behind     — true when the point is behind the camera (w <= 0 / z > 1).
// Returns { onScreen, edgeX, edgeY, angleRad } where edgeX/edgeY are in screen
// fractions [0,1] (0,0 = top-left) clamped to a small inset, and angleRad is the
// chevron's rotation (0 = pointing right, CSS/screen convention, +y down).
export function gateChevronFromNdc(ndcX, ndcY, behind, inset = 0.06) {
  // Direction in screen space (+x right, +y DOWN). NDC +y is up, so flip y.
  let dx = ndcX;
  let dy = -ndcY;
  if (behind) {
    // Behind the camera the projection mirrors through the origin; the true
    // bearing is the opposite of the projected one. Force off-screen.
    dx = -dx;
    dy = -dy;
  }
  const onScreen = !behind && ndcX >= -1 && ndcX <= 1 && ndcY >= -1 && ndcY <= 1;
  const angleRad = Math.atan2(dy, dx);
  // Clamp the direction ray to the inset viewport rectangle [inset,1-inset].
  // Scale so the ray just touches the nearest edge.
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  const half = 0.5 - inset; // distance from center to the inset edge (fraction)
  let t = Infinity;
  if (ax > 1e-6) t = Math.min(t, half / ax);
  if (ay > 1e-6) t = Math.min(t, half / ay);
  if (!Number.isFinite(t)) t = 0;
  const edgeX = 0.5 + dx * t;
  const edgeY = 0.5 + dy * t;
  return { onScreen, edgeX, edgeY, angleRad };
}

export class Renderer {
  // Re-exported from renderer-terrain-sun.js for back-compat (tests + callers
  // that reference Renderer.SUN_SHADOW_RANGE_M or Renderer._SUN_WARM_WHITE etc.).
  static SUN_SHADOW_RANGE_M      = SUN_SHADOW_RANGE_M;
  static SUN_SHADOW_WIDE_RANGE_M = SUN_SHADOW_WIDE_RANGE_M;
  static _ZERO3 = new THREE.Vector3();
  static _XAXIS = new THREE.Vector3(1, 0, 0);
  static _YAXIS = new THREE.Vector3(0, 1, 0);
  // Scratch Color back-compat aliases (the instances now live in the module).
  // These point at the same Color objects as the module-level constants so any
  // mutation via .set()/.lerp() on the static field or via the module export
  // is visible through both references.
  static get _SUN_WARM_WHITE() { return _sunScratch._SUN_WARM_WHITE; }
  static get _SUN_ORANGE()     { return _sunScratch._SUN_ORANGE; }
  static get _MOON_BLUE()      { return _sunScratch._MOON_BLUE; }
  static get _SKY_NIGHT()      { return _sunScratch._SKY_NIGHT; }
  static get _SKY_EMBER()      { return _sunScratch._SKY_EMBER; }
  static get _SKY_DAY()        { return _sunScratch._SKY_DAY; }

  constructor(canvas) {
    this.canvas = canvas;
    // Logarithmic depth: the FPV camera spans a brutal range — a ≤3 mm near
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
    this._camTransition = new CameraTransition();

    this.droneMeshes = new Map();
    this.droneConfigs = new Map();
    // Gate meshes in course order; owned by addGates/clearGates so the gate
    // editor can swap the course or highlight a selection.
    this._gateMeshes = [];
    // Optional per-course LED accent theme (0xRRGGBB) for gate frames; set via
    // setGateTheme() from the course loader. undefined ⇒ per-gate hue gradient.
    this._gateTheme = undefined;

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
    // Scratch for projectGateToScreen (next-gate off-screen chevron); reused so
    // the per-frame race-HUD projection allocates nothing on the hot path.
    this._tmpProj = new THREE.Vector3();

    this._setupScene();
    this._setupCameras();

    // Drone lifecycle cluster: owns addDrone/removeDrone/ghost/prop-cache logic.
    // The Maps (droneMeshes, droneConfigs) are passed by reference so external
    // callers (photo-mode.js, terrain-sun) continue to access the live data.
    this._roster = createDroneRoster(this.scene, this._gltfLoader, RENDER_SCALE, {
      droneMeshes:       this.droneMeshes,
      droneConfigs:      this.droneConfigs,
      propGeometryCache: this._propGeometryCache,
      onDroneAdded:      () => this._bindActiveFpvCamera(),
      getViewport:       () => ({ w: this._vw(), h: this._vh() }),
    });

    this._debugView = createDebugView(document.getElementById('debug-canvas'));
    this._setupTrajectoryRibbon();
    this._setupRacingLineRibbon();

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

    // Terrain + sun cluster: create the factory after all scene lights exist.
    this._terrainSun = createTerrainSun({
      scene:        this.scene,
      sunLight:     this.sunLight,
      wideSunLight: this.wideSunLight,
      hemiLight:    this.hemiLight,
      ambientLight: this.ambientLight,
      droneMeshes:  this.droneMeshes,
      activeDroneId: () => this.activeDroneId,
      _tmpA: this._tmpA,
      _tmpB: this._tmpB,
      _tmpC: this._tmpC,
      _tmpD: this._tmpD,
      rendererCapabilities: this.renderer.capabilities,
    });

    if (new URLSearchParams(globalThis.location?.search).has('axes')) this._addWorldAxes();
  }

  // ---------------------------------------------------------------------------
  // Delegation wrappers for the terrain+sun cluster
  // ---------------------------------------------------------------------------

  // Drive the lighting from real solar geometry at the island's home
  // coordinates. Call again to change the time of day; getSunDate() returns
  // the currently applied date.
  setSunDate(date) { return this._terrainSun.setSunDate(date); }

  getSunDate() { return this._terrainSun.getSunDate(); }

  getSunAzEl() { return this._terrainSun.getSunAzEl(); }

  _updateSunPlacement() { return this._terrainSun._updateSunPlacement(); }

  // The terrain mesh is displaced from the physics heightfield.
  addTerrain(terrain) { return this._terrainSun.addTerrain(terrain); }
  setGrassCarpetMask(fn) { return this._terrainSun.setGrassCarpetMask?.(fn); }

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

  // Delegates to the createTextSprite helper from debug-view.js so that both
  // the main-scene axis labels and the debug-view labels use the same code.
  _createTextSprite(text, color, size) {
    return createTextSprite(text, color, size);
  }

  // Gates come from the physics world (single source of truth), serialized
  // as { center: [x, y, z], yaw_rad, radius_m, tube_radius_m, type, side } in
  // the physics frame. An unrotated torus already matches yaw_rad = 0 (ring in
  // the physics x-z plane); physics yaw about z maps to three rotation about y.
  //
  // The gate TYPE drives the silhouette (gate-types.js): fly-through gates draw
  // their frame (round=torus, square/finish=square tube frame, tri/penta/hexa=
  // an N-gon torus), while turn markers (flag/pylon) draw a vertical pole +
  // flag panel with NO opening. Every mesh is the gate's primary object pushed
  // to _gateMeshes (course-viz / editor index by it), so the per-gate mesh
  // count stays 1:1 with the gate list and existing callers are unaffected.
  addGates(gates) {
    // Pass course-order index/count + the optional course theme colour so the
    // gate factory can resolve each gate's LED accent (per-gate colour > theme >
    // order gradient > default). _gateTheme is set by setGateTheme() from the
    // course loader; undefined means "use the gradient", keeping every existing
    // course backward-compatible.
    const count = gates.length;
    const virtual = !!this._gatesVirtual;
    gates.forEach((g, index) => {
      const gate = createGateMesh(g, {
        index, count, themeColor: this._gateTheme, virtual,
      });
      gate.position.set(g.center[0], g.center[2], -g.center[1]);
      // Full orientation (yaw + P6 banked roll/pitch), kept consistent with the
      // scorer's gateNormal. A flat gate reduces to the old rotation.y = yaw.
      applyGateOrientation(gate, g);
      gate.castShadow = !virtual;
      this.scene.add(gate);
      this._gateMeshes.push(gate);
    });
  }

  // Set the LED accent THEME for the next course built via addGates/setGates: a
  // 0xRRGGBB int (or any THREE.Color input), or null/undefined to fall back to
  // the per-gate hue gradient. Does not rebuild existing gates; call before
  // (re)building them. Per-gate `gate.accent`/`gate.color` still wins over this.
  setGateTheme(color) {
    this._gateTheme = color ?? undefined;
  }

  // Toggle holographic virtual styling for the next course built via addGates/setGates.
  setGatesVirtual(virtual) {
    this._gatesVirtual = !!virtual;
  }

  // Drop every tracked gate mesh (editor course swaps). A gate may now be a
  // small hierarchy (square frame bars, flag pole + panel), so dispose every
  // mesh in the subtree; materials are shared per gate, so de-dupe disposals.
  clearGates() {
    for (const gate of this._gateMeshes) {
      this.scene.remove(gate);
      const seenMats = new Set();
      gate.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material && !seenMats.has(obj.material)) {
          seenMats.add(obj.material);
          obj.material.dispose();
        }
      });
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

  // Concrete launch slab at the origin. Must be registered before addTerrain.
  addLaunchPad(pad) { return this._terrainSun.addLaunchPad(pad); }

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

  // Resize the bottom-right debug 3D view to its window's body (the debug-view
  // window is now draggable/resizable). Delegates to the debug-view factory.
  resizeDebugView(w, h) {
    this._debugView.resize(w, h);
  }

  updateDebugView(state, config) {
    this._debugView.update(state, config);
  }

  renderDebug() {
    this._debugView.render();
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

  // Racing-line overlay ribbon. Same preallocated-strip approach as the
  // trajectory ribbon, but it's a horizontal band laid along the optimal line
  // through the gates (no per-sample attitude — the band lies flat, width set
  // by the craft scale) and its color is supplied per point by racing-line.js
  // (brake=blue / hold=white / accelerate=red). Reusing the trajectory ribbon's
  // mesh layout keeps a single proven path-ribbon implementation.
  _setupRacingLineRibbon() {
    const MAX_S = this._trajMaxSamples; // share the longest-horizon ceiling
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
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false, // a planning overlay: read it through gates/props
    });
    this.racingLine = new THREE.Mesh(geo, mat);
    this.racingLine.frustumCulled = false;
    this.racingLine.visible = false;
    this.racingLine.renderOrder = 1;
    this.scene.add(this.racingLine);

    // Pooled directional chevrons riding the racing-line ribbon, mirroring the
    // trajectory ribbon's chevron pool (same arrow shape + reuse-by-index +
    // hide-the-tail pattern). The racing line carries no per-sample attitude,
    // so each chevron is built from a frame derived purely from the path
    // geometry: nose down-track (tangent), the ribbon's flat width axis, and a
    // roll proportional to the local turn so the arrow banks where the line
    // banks. Spaced by arc length (~0.5 m) so spacing reads in metres, not
    // sample count, on the variable-density spline.
    this.racingChevrons = [];
    const shape = new THREE.Shape();
    shape.moveTo(0, 1);
    shape.lineTo(-0.55, -0.5);
    shape.lineTo(0, -0.15);
    shape.lineTo(0.55, -0.5);
    shape.closePath();
    const chevGeo = new THREE.ShapeGeometry(shape);
    for (let i = 0; i < 256; i++) {
      const m = new THREE.Mesh(
        chevGeo,
        new THREE.MeshBasicMaterial({
          transparent: true,
          opacity: 0.9,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      m.visible = false;
      m.renderOrder = 2;
      this.scene.add(m);
      this.racingChevrons.push(m);
    }

    this._racingTmp = {
      cur: new THREE.Vector3(),
      nxt: new THREE.Vector3(),
      right: new THREE.Vector3(),
      up: new THREE.Vector3(0, 1, 0),
      // scratch for chevron orientation so the per-frame update never allocates
      tan: new THREE.Vector3(),
      side: new THREE.Vector3(),
      normal: new THREE.Vector3(),
      mat3: new THREE.Matrix4(),
      q: new THREE.Quaternion(),
      roll: new THREE.Quaternion(),
      color: new THREE.Color(),
    };
  }

  // Draw (or hide) the optimal racing line. `positions` and `colors` are flat
  // stride-3 arrays in the PHYSICS frame (x east, y north, z up) as produced by
  // racing-line.js computeRacingLine(); pass null/empty to hide. The band is
  // widened sideways (perpendicular to the path, in the horizontal plane) and
  // lifted a hair off the terrain like the trajectory ribbon.
  setRacingLine(positions, colors) {
    const ribbon = this.racingLine;
    const count = positions ? positions.length / 3 : 0;
    if (!positions || count < 2) {
      ribbon.visible = false;
      for (const c of this.racingChevrons) c.visible = false;
      return;
    }
    const n = Math.min(count, this._trajMaxSamples);
    const { cur, nxt, right, up, tan, side, normal, mat3, q, roll, color } = this._racingTmp;
    const pos = ribbon.geometry.getAttribute('position');
    const col = ribbon.geometry.getAttribute('color');
    const wb = this.droneConfigs?.get(this.activeDroneId)?.frame?.wheelbase_m ?? 0.1;
    const half = Math.max(wb * 1.5, 0.15); // a touch wider than the craft

    // Chevrons are dropped by accumulated arc length so they land ~every 0.5 m
    // regardless of the spline's variable sample density. We reuse the pool by
    // index and hide the unused tail, exactly like the trajectory ribbon.
    const chevEveryM = 0.5;
    const chevScale = Math.max(half * 1.4, 0.2);
    let arc = 0;
    let nextChevAt = chevEveryM; // skip the very first sample
    let chevrons = 0;

    for (let k = 0; k < n; k++) {
      const o = k * 3;
      // Physics (x,y,z) -> three (x, z, -y); +0.02 lift avoids z-fighting.
      cur.set(positions[o], positions[o + 2] + 0.02, -positions[o + 1]);
      // Keep the finish aligned with the final segment on point-to-point routes.
      const o2 = (k === n - 1 ? k - 1 : k + 1) * 3;
      nxt.set(positions[o2], positions[o2 + 2] + 0.02, -positions[o2 + 1]);
      right.subVectors(nxt, cur);
      if (k === n - 1) right.negate();
      const segLen = right.length();
      if (right.lengthSq() < 1e-9) right.set(1, 0, 0);
      // Band lies flat: width axis = tangent x up (horizontal, perpendicular).
      right.cross(up);
      if (right.lengthSq() < 1e-9) right.set(1, 0, 0);
      right.normalize().multiplyScalar(half);
      pos.setXYZ(2 * k, cur.x - right.x, cur.y - right.y, cur.z - right.z);
      pos.setXYZ(2 * k + 1, cur.x + right.x, cur.y + right.y, cur.z + right.z);
      const r = colors ? colors[o] : 1;
      const g = colors ? colors[o + 1] : 1;
      const b = colors ? colors[o + 2] : 1;
      col.setXYZ(2 * k, r, g, b);
      col.setXYZ(2 * k + 1, r, g, b);

      // Drop a directional chevron each time we've walked ~0.5 m of arc length.
      arc += segLen;
      while (arc >= nextChevAt && chevrons < this.racingChevrons.length && k < n - 1) {
        nextChevAt += chevEveryM;
        const c = this.racingChevrons[chevrons++];
        // Down-track tangent (three frame); the chevron arrow is authored
        // nose-+Y with its face normal +Z.
        tan.subVectors(nxt, cur);
        if (tan.lengthSq() < 1e-9) tan.set(1, 0, 0);
        tan.normalize();
        // Ribbon-plane width axis (tangent x up) and the up-facing arrow normal.
        side.copy(tan).cross(up);
        if (side.lengthSq() < 1e-9) side.set(1, 0, 0);
        side.normalize();
        normal.copy(side).cross(tan).normalize();
        // Bank: lean the arrow about its tangent in proportion to the local
        // turn, so it banks into corners the way the line itself banks. The
        // turn (and its left/right sign) is the vertical component of
        // prevTangent x currentTangent; a hairpin is capped to a believable
        // lean so it still reads as flow rather than spinning flat.
        const op = ((k + n - 1) % count) * 3;
        // previous tangent (prev -> cur) in the three frame
        const ptx = cur.x - positions[op];
        const ptz = cur.z - -positions[op + 1];
        const pmag = Math.hypot(ptx, ptz) || 1;
        // y-up component of (prevTan x curTan), normalised — sin(turn angle)
        const turnSin = (ptx * tan.z - ptz * tan.x) / pmag;
        const bank = THREE.MathUtils.clamp(turnSin * 2.0, -0.7, 0.7);
        mat3.makeBasis(side, tan, normal);
        q.setFromRotationMatrix(mat3);
        roll.setFromAxisAngle(tan, bank);
        c.quaternion.copy(roll).multiply(q);
        c.position.copy(cur);
        c.scale.setScalar(chevScale);
        c.material.color.copy(color.setRGB(r, g, b));
        c.visible = true;
      }
    }
    for (let i = chevrons; i < this.racingChevrons.length; i++) this.racingChevrons[i].visible = false;

    pos.needsUpdate = true;
    col.needsUpdate = true;
    ribbon.geometry.setDrawRange(0, (n - 1) * 6);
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
    // Reuse instance scratch vectors so this per-frame call allocates nothing.
    // The result is a plain [u, v] array, so the scratch never escapes.
    return projectVelToScreen(
      vel,
      this.activeCamera.getWorldQuaternion(this._tmpQuat),
      this._tmpVel,
      this._tmpRight,
      this._tmpUp,
    );
  }

  // Project a PHYSICS-frame point (x east, y north, z up) onto the active
  // camera and return the off-screen-chevron geometry for the race HUD's
  // next-gate direction indicator. Returns gateChevronFromNdc()'s shape, or
  // null if no active camera. Allocation-free (reuses instance scratch).
  projectGateToScreen(centerPhys) {
    const cam = this.activeCamera;
    if (!cam) return null;
    // physics (x,y,z) -> three (x, z, -y), matching addGates/physToThree.
    const p = this._tmpProj.set(centerPhys[0], centerPhys[2], -centerPhys[1]);
    // project() returns NDC in [-1,1]; for points behind the camera the
    // perspective divide flips sign and pushes z outside [-1,1], so detect it.
    p.project(cam);
    const behind = p.z > 1 || p.z < -1;
    return gateChevronFromNdc(p.x, p.y, behind);
  }

  switchCamera() {
    this.cameraIndex = (this.cameraIndex + 1) % this.cameraOrder.length;
    return this.setCameraMode(this.cameraOrder[this.cameraIndex]);
  }

  setCameraMode(mode) {
    const idx = this.cameraOrder.indexOf(mode);
    if (idx < 0) return this.cameraMode;
    const prevCam = this.activeCamera;
    const changed = mode !== this.cameraMode;
    if (changed && !this._externalCamera && prevCam) {
      this._camTransition.begin(prevCam);
    }
    this.cameraIndex = idx;
    this.cameraMode = mode;
    this.activeCamera = this.cameras[mode];
    this.orbitControls.enabled = mode === 'global';
    if (mode === 'cine') this.cineCam.reset();
    return this.cameraMode;
  }

  // Cinematic-camera control: jump into cine mode if elsewhere, otherwise step
  // to the next beauty preset. Returns the active preset name for the banner.
  cycleCinePreset() {
    if (this.cameraMode !== 'cine') {
      if (!this._externalCamera && this.activeCamera) {
        this._camTransition.begin(this.activeCamera);
      }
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

  beginCameraTransition(fromCam = null, opts = undefined) {
    return this._camTransition.begin(fromCam || this._externalCamera || this.activeCamera, opts);
  }

  setCameraTransitionsEnabled(on) {
    return this._camTransition.setEnabled(on);
  }

  areCameraTransitionsEnabled() {
    return this._camTransition.isEnabled();
  }

  toggleCameraTransitions() {
    return this._camTransition.toggle();
  }

  setExternalCamera(cam) {
    const next = cam || null;
    if (next !== this._externalCamera) {
      const outgoing = this._externalCamera || this.activeCamera;
      if (outgoing) this._camTransition.begin(outgoing, { durationS: 0.55 });
    }
    this._externalCamera = next;
  }

  getTerrainMeta() {
    return this._terrainSun?.getTerrainMeta?.() ?? null;
  }

  setMicroTerrainCutout(threeX, threeZ, halfM) {
    this._terrainSun?.setMicroTerrainCutout?.(threeX, threeZ, halfM);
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

  // ---------------------------------------------------------------------------
  // Waypoint-run markers — one sphere per waypoint; the next-to-capture is
  // rendered larger and brighter; already-captured ones are hidden.
  // Coordinate convention: physics (x east, y north, z up) → Three.js (x, z, -y).
  // ---------------------------------------------------------------------------

  /**
   * Show or refresh waypoint spheres for a WAYPOINT_RUN drill.
   *
   * @param {{ x: number, y: number, z: number }[]} waypoints — all waypoints
   * @param {number} nextIndex — index of the next waypoint still to capture
   * @param {number} [captureRadius=3.0] — radius in metres (scales the sphere)
   */
  showWaypointMarkers(waypoints, nextIndex, captureRadius = 3.0) {
    if (!this._waypointMarkers) this._waypointMarkers = [];

    const markers = this._waypointMarkers;

    // Grow the pool if new drill has more waypoints than the previous one.
    while (markers.length < waypoints.length) {
      const geo = new THREE.SphereGeometry(1, 16, 12);
      const mat = new THREE.MeshBasicMaterial({
        color: 0x00ffff,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      });
      const sphere = new THREE.Mesh(geo, mat);
      sphere.renderOrder = 6;
      // Thin ring around the equator so it reads even in fpv view.
      const ringGeo = new THREE.TorusGeometry(1, 0.04, 8, 32);
      const ringMat = new THREE.MeshBasicMaterial({ color: 0x00ffff });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      sphere.add(ring);
      this.scene.add(sphere);
      markers.push({ sphere, ring, mat, ringMat, geo, ringGeo });
    }

    for (let i = 0; i < waypoints.length; i++) {
      const wp = waypoints[i];
      const { sphere, mat, ring, ringMat } = markers[i];

      if (i < nextIndex) {
        // Already captured — hide.
        sphere.visible = false;
        continue;
      }

      const isNext = i === nextIndex;
      // Physics → Three.js: three.x = phys.x, three.y = phys.z, three.z = -phys.y
      sphere.position.set(wp.x, wp.z, -wp.y);
      // Active marker: full capture-radius size.  Future markers: 60% smaller.
      const scale = captureRadius * (isNext ? 1.0 : 0.55);
      sphere.scale.setScalar(scale);

      if (isNext) {
        mat.color.setHex(0x00ffff);
        mat.opacity = 0.30;
        ringMat.color.setHex(0x00ffff);
      } else {
        mat.color.setHex(0xaaaaaa);
        mat.opacity = 0.12;
        ringMat.color.setHex(0x888888);
      }
      mat.needsUpdate = true;
      sphere.visible = true;
    }

    // Hide any excess markers from a previous (longer) drill.
    for (let i = waypoints.length; i < markers.length; i++) {
      markers[i].sphere.visible = false;
    }
  }

  /** Hide all waypoint markers. */
  hideWaypointMarkers() {
    if (!this._waypointMarkers) return;
    for (const { sphere } of this._waypointMarkers) sphere.visible = false;
  }

  // ---------------------------------------------------------------------------
  // Speed-burst indicator — a glowing ring that appears in world space ahead of
  // the drone when a SPEED_BURST drill is active.  Because speed drills have no
  // fixed target position, the indicator is a floating disc at a fixed look-ahead
  // distance from the drone, oriented to face it.
  // ---------------------------------------------------------------------------

  /**
   * Show the speed-burst visual aid.
   *
   * @param {{ x: number, y: number, z: number }} pos — drone position (physics)
   * @param {{ x: number, y: number, z: number }|null} forward — unit forward (physics)
   * @param {boolean} inBurst — true while speed is at or above the target
   */
  showSpeedBurstIndicator(pos, forward, inBurst) {
    if (!this._speedRing) {
      const geo = new THREE.TorusGeometry(1, 0.07, 8, 40);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffaa00, transparent: true, opacity: 0.55, depthWrite: false,
      });
      const ring = new THREE.Mesh(geo, mat);
      ring.renderOrder = 6;
      this._speedRing = ring;
      this._speedRingMat = mat;
      this.scene.add(ring);
    }

    const ring = this._speedRing;
    const mat = this._speedRingMat;

    // Place 12 m ahead of the drone in the forward direction (or straight ahead
    // along +y if no forward vector is available).
    const LOOK_AHEAD_M = 12;
    const fx = forward?.x ?? 0;
    const fy = forward?.y ?? 1;
    const fz = forward?.z ?? 0;
    const len = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1;
    const px = (pos?.x ?? 0) + (fx / len) * LOOK_AHEAD_M;
    const py = (pos?.y ?? 0) + (fy / len) * LOOK_AHEAD_M;
    const pz = (pos?.z ?? 0) + (fz / len) * LOOK_AHEAD_M;

    // Physics → Three.js
    ring.position.set(px, pz, -py);
    // Face the drone (look toward drone position converted to Three.js coords).
    ring.lookAt((pos?.x ?? 0), (pos?.z ?? 0), -(pos?.y ?? 0));

    // Active burst: bright green.  Coasting: amber.
    if (inBurst) {
      mat.color.setHex(0x33ff66);
      mat.opacity = 0.70;
    } else {
      mat.color.setHex(0xffaa00);
      mat.opacity = 0.45;
    }
    mat.needsUpdate = true;
    ring.visible = true;
  }

  /** Hide the speed-burst indicator ring. */
  hideSpeedBurstIndicator() {
    if (this._speedRing) this._speedRing.visible = false;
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
      if (sz <= 0) {
        // Shadows off: free the live shadow-map textures instead of leaving
        // them allocated on the GPU. (Disabling shadowMap.enabled stops them
        // being used but does NOT release the existing render targets.)
        this.sunLight.shadow.map?.dispose();
        this.sunLight.shadow.map = null;
        this.wideSunLight.shadow.map?.dispose();
        this.wideSunLight.shadow.map = null;
      }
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
  setCameraAngle(degrees, id = this.activeDroneId) {
    const mesh = this.droneMeshes.get(id);
    if (mesh) mesh.userData.targetCameraAngle = Math.max(-10, Math.min(50, degrees));
  }

  getCameraAngle() {
    return this.droneMeshes.get(this.activeDroneId)?.userData.targetCameraAngle ?? 30;
  }

  setPaused(paused) {
    this._paused = !!paused;
  }

  setActiveDrone(id) {
    const prevId = this.activeDroneId;
    if (id !== prevId && !this._externalCamera && this.activeCamera && this.activeCamera !== this._placeholderFpv) {
      this._camTransition.begin(this.activeCamera);
    }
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

  // ---------------------------------------------------------------------------
  // Drone lifecycle — delegated to createDroneRoster() (see drone-roster.js)
  // ---------------------------------------------------------------------------
  addDrone(id, config)                       { return this._roster.addDrone(id, config); }
  removeDrone(id)                            { return this._roster.removeDrone(id); }
  addGhostDrone(srcId, opacity, tint)        { return this._roster.addGhostDrone(srcId, opacity, tint); }
  removeGhostDrone()                         { return this._roster.removeGhostDrone(); }
  updateGhostPose(pose)                      { return this._roster.updateGhostPose(pose); }
  hasGhost()                                 { return this._roster.hasGhost(); }
  // Coach ghost — optimal racing-line ghost (amber, distinct from PB ghost).
  addCoachGhost(srcId, opacity, tint)        { return this._roster.addCoachGhost(srcId, opacity, tint); }
  removeCoachGhost()                         { return this._roster.removeCoachGhost(); }
  updateCoachPose(pose)                      { return this._roster.updateCoachPose(pose); }
  hasCoach()                                 { return this._roster.hasCoach(); }
  // Rival ghost — P8 shared-run ghost (magenta, distinct from PB/coach ghosts).
  addRivalGhost(srcId, opacity, tint)        { return this._roster.addRivalGhost(srcId, opacity, tint); }
  removeRivalGhost()                         { return this._roster.removeRivalGhost(); }
  updateRivalPose(pose)                      { return this._roster.updateRivalPose(pose); }
  hasRival()                                 { return this._roster.hasRival(); }

  updateDrone(id, state, config) {
    const mesh = this.droneMeshes.get(id);
    if (!mesh) return;

    // The active drone's raw physics state feeds the video-link signal model.
    if (id === this.activeDroneId) this._activeState = state;

    // Contact already supports the centre of mass above the surface. Adding a
    // second resting height here floats the craft and pushes the lens into roofs.
    mesh.position.set(state.position.x, state.position.z, -state.position.y);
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
      const dmg = propDamage[i] || 0;

      if (v.propAssembly) {
        updatePropAssembly(v.propAssembly, v.disc, {
          damage: dmg,
          spinAngle: v.spinAngle,
          blur,
          baseColor: v.baseColor,
        });
      } else {
        if (v.bladeMesh) {
          v.bladeMesh.rotation.z = v.spinAngle;
          v.bladeMesh.material.opacity = 1 - 0.85 * blur;
          v.bladeMesh.material.depthWrite = blur < 0.5;
        }
        // Fallback for custom/test meshes without propAssembly
        if (dmg > 0) {
          const base = v.baseColor;
          const br = (base >> 16) & 0xff;
          const bg = (base >> 8) & 0xff;
          const bb = base & 0xff;
          const t = Math.min(dmg, 1) * 0.35;
          const nr = Math.round(br + (0xc8 - br) * t);
          const ng = Math.round(bg + (0xcc - bg) * t);
          const nb = Math.round(bb + (0xd2 - bb) * t);
          const tintedColor = (nr << 16) | (ng << 8) | nb;
          v.disc.material.color.setHex(tintedColor);
          if (v.bladeMesh) v.bladeMesh.material.color.setHex(tintedColor);
        } else {
          v.disc.material.color.setHex(v.baseColor);
          v.disc.scale.set(1, 1, 1);
          if (v.bladeMesh) {
            v.bladeMesh.material.color.setHex(v.baseColor);
            const d = v.propScale;
            v.bladeMesh.scale.set(v.direction < 0 ? -d : d, d, d);
          }
        }
      }
    }

    // Ease the gimbal toward its commanded tilt. The drone's own camera
    // rides the gimbal, and in third-person views the cone "actor" shows
    // each drone's actual camera angle.
    ud.currentCameraAngle += (ud.targetCameraAngle - ud.currentCameraAngle) * 0.1;
    ud.gimbal.rotation.x = THREE.MathUtils.degToRad(ud.currentCameraAngle);

    // The craft stays visible in its own FPV view (arms, ducts, spinning/chipped
    // props in frame, shadow on the ground). Hide the FOV cone and the visual
    // nose camera barrel/canopy in own FPV view so the lens is never obstructed.
    const inOwnFpv = !this._externalCamera && this.cameraMode === 'fpv' && id === this.activeDroneId;
    ud.coneMesh.visible = !this._externalCamera && !inOwnFpv;
    if (ud.fpvHiddenMeshes) {
      for (let k = 0; k < ud.fpvHiddenMeshes.length; k++) {
        ud.fpvHiddenMeshes[k].visible = !inOwnFpv;
      }
    }

    // Chase/orbit cameras track only the drone being flown; the FPV camera
    // needs no per-frame work at all — it is parented to the gimbal.
    if (id !== this.activeDroneId) return;

    if (this.cameraMode === 'spv' && config) {
      if (!this._spvForward) this._spvForward = new THREE.Vector3(0, 1, 0);
      updateSpvCamera(
        this.cameras.spv,
        this._spvForward,
        state.position,
        state.orientation,
        config.frame.wheelbase_m,
        RENDER_SCALE,
        mesh.position,
      );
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
    if (this.orbitControls.enabled && !this._externalCamera) this.orbitControls.update();
    const targetCam = this._externalCamera || this.activeCamera;
    const blendCam = this._camTransition.step(this._frameDt || 0, targetCam);
    const renderCam = blendCam || targetCam;
    if (renderCam) {
      // The FPV camera is parented to the gimbal. Its local position is zero.
      const eye = renderCam.getWorldPosition(this._tmpA);
      this._terrainSun.updateGrassCarpet?.(eye.x, eye.z, eye.y);
    }

    if (blendCam) {
      this.renderer.render(this.scene, blendCam);
      return;
    }

    if (this._externalCamera) {
      this.renderer.render(this.scene, this._externalCamera);
      return;
    }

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
