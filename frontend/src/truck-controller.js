/**
 * truck-controller.js — 3-Truck FPV Overland Fleet controller:
 *   1. 1978 Ford F-350 Highboy (5" lift, 37" balloon tires, 460 Big-Block V8)
 *   2. 1988 Nissan D21 Hardbody 4x4 (2.4L I4, compact mini-truck)
 *   3. 2003 GMT800 GMC Sierra 1500 Z71 (5.3L Vortec LS V8)
 *
 * Includes:
 * - Articulated Blender GLBs (suspension, steer, spin, hinged tailgate, 3-cup roof anemometer, wind vane)
 * - Physics-driven flexible rear corner whip flags showing acceleration + live wind speed/direction
 * - Real-recording fitted WebAudio engine synthesis (truck-audio.js)
 * - Unified Arm/Disarm (Space / RC Arm switch) = Engine Start/Stop + automatic Park brake
 * - Unified Camera key (V / switchCamera) + 50% horizon-stabilized Hood Cam
 * - Full RC controller & Gamepad driving support
 * - Single R = Upright in place, Double R = Teleport Home
 * - Deep-water intake submersion stall & automatic recovery to home base
 */

import * as THREE from 'three';
import { findArrival, arrivalInput } from './truck-arrival.js';
import { actionForEvent, keyLabel } from './keyboard-bindings.js';
import { getWeatherWindVector, getWeatherWindSpeed, getWeatherRain } from './weather.js';
import { updateTruckAudio, disposeTruckAudio } from './truck-audio.js';
import { triggerImpact } from './collision-audio.js';
import { registerWindow, openWindow, closeWindow } from './window-chrome.js';

const PRESET_STORAGE_KEY = 'fpvsim.truckPreset';
const ARCADE_STORAGE_KEY = 'fpvsim.truckArcade';

export function loadTruckArcadePref() {
  try {
    if (typeof localStorage === 'undefined') return 0.0;
    const raw = parseFloat(localStorage.getItem(ARCADE_STORAGE_KEY));
    if (Number.isFinite(raw)) return Math.max(0, Math.min(1, raw));
  } catch { /* ignore */ }
  return 0.0; // Default: Max Realism!
}

export function saveTruckArcadePref(val) {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(val) ? val : 0));
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(ARCADE_STORAGE_KEY, clamped.toFixed(3));
  } catch { /* ignore */ }
  return clamped;
}

export const TRUCK_FLEET = Object.freeze([
  {
    id: 'ford_f350_70s',
    shortName: '78 F-350 460',
    displayName: '1978 Ford F-350 · 460 V8 (5" Lift)',
    modelUrl: '/models/ford_f350_70s.glb',
    whipX: 0.90,
    whipY: 1.07,
    whipZ: -2.44,
    headlightY: 1.22,
    headlightZ: -2.56,
    driverX: -0.44,
    driverFwd: 0.14,
    driverUp: 1.90,
    fallbackColor: 0x94331a,
  },
  {
    id: 'nissan_hardbody_88',
    shortName: '88 Hardbody',
    displayName: '1988 Nissan Hardbody · 2.4L I4',
    modelUrl: '/models/nissan_hardbody_88.glb',
    whipX: 0.80,
    whipY: 0.73,
    whipZ: -2.10,
    headlightY: 0.84,
    headlightZ: -2.18,
    driverX: -0.37,
    driverFwd: 0.02,
    driverUp: 1.50,
    fallbackColor: 0xc7b58f,
  },
  {
    id: 'gmc_sierra_gmt800',
    shortName: '03 GMC Sierra',
    displayName: '2003 GMC Sierra 1500 · 5.3L V8',
    modelUrl: '/models/gmc_sierra_gmt800.glb',
    whipX: 0.90,
    whipY: 0.87,
    whipZ: -2.36,
    headlightY: 1.04,
    headlightZ: -2.42,
    driverX: -0.44,
    driverFwd: 0.12,
    driverUp: 1.66,
    fallbackColor: 0x265452,
  },
]);

export function getTruckPresetMeta(id) {
  return TRUCK_FLEET.find((t) => t.id === id) || TRUCK_FLEET[0];
}

const DRIVE_CAM_MODES = ['chase', 'hood', 'orbit'];
const CAM_LABELS = { chase: 'Chase Cam', hood: 'Driver FPV', orbit: 'Orbit Cam' };
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const DOUBLE_RESET_MS = 480;
const FLOOD_RECOVERY_DELAY_S = 1.8;

const WHIP_LEN_M = 1.35;
const WHIP_SEGS = 7;

export function physQuatToGlbThree(q, target) {
  return target.set(q[0], q[2], -q[1], q[3]);
}

export function defaultTruckSpawnForVenue(venueId = 'island') {
  switch (venueId) {
    case 'bando':
      return { x: 8.5, y: -7.0, yawRad: 0.35 };
    case 'canyon':
      return { x: 7.5, y: -6.5, yawRad: 0.25 };
    case 'custom':
      return { x: 7.0, y: -5.0, yawRad: 0.2 };
    case 'island':
    default:
      return { x: 8.0, y: -4.5, yawRad: 0.35 };
  }
}

function compassLabel(deg) {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

function shortestAngleDelta(from, to) {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function loadSavedPresetId() {
  try {
    const saved = typeof localStorage !== 'undefined' && localStorage.getItem(PRESET_STORAGE_KEY);
    if (saved && TRUCK_FLEET.some((t) => t.id === saved)) return saved;
  } catch { /* ignore */ }
  return 'ford_f350_70s';
}

function savePresetId(id) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(PRESET_STORAGE_KEY, id);
  } catch { /* ignore */ }
}

function createWhipFlagRig(sideX, mountY, mountZ, flagColorHex) {
  const mount = new THREE.Group();
  mount.name = sideX < 0 ? 'WhipFlag_FL' : 'WhipFlag_FR';
  mount.position.set(sideX, mountY, mountZ);

  const ringVerts = 4;
  const vertCount = (WHIP_SEGS + 1) * ringVerts;
  const rodPositions = new Float32Array(vertCount * 3);
  const rodIndices = [];
  for (let s = 0; s < WHIP_SEGS; s++) {
    const a = s * ringVerts;
    const b = (s + 1) * ringVerts;
    for (let k = 0; k < ringVerts; k++) {
      const kNext = (k + 1) % ringVerts;
      rodIndices.push(a + k, b + k, b + kNext, a + k, b + kNext, a + kNext);
    }
  }
  const rodGeo = new THREE.BufferGeometry();
  const rodPosAttr = new THREE.BufferAttribute(rodPositions, 3);
  rodPosAttr.setUsage(THREE.DynamicDrawUsage);
  rodGeo.setAttribute('position', rodPosAttr);
  rodGeo.setIndex(rodIndices);
  const rodMat = new THREE.MeshLambertMaterial({ color: 0xe2e8f0 });
  const rodMesh = new THREE.Mesh(rodGeo, rodMat);
  rodMesh.castShadow = true;
  mount.add(rodMesh);

  const flagPivot = new THREE.Group();
  mount.add(flagPivot);

  const flagPos = new Float32Array([
    0,  0.09, 0.00,
    0, -0.09, 0.00,
    0,  0.06, 0.14,
    0, -0.06, 0.14,
    0,  0.025, 0.28,
    0, -0.025, 0.28,
    0,  0.00, 0.42,
  ]);
  const flagGeo = new THREE.BufferGeometry();
  const flagPosAttr = new THREE.BufferAttribute(flagPos, 3);
  flagPosAttr.setUsage(THREE.DynamicDrawUsage);
  flagGeo.setAttribute('position', flagPosAttr);
  flagGeo.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6]);
  flagGeo.computeVertexNormals();
  const flagMat = new THREE.MeshLambertMaterial({
    color: flagColorHex,
    side: THREE.DoubleSide,
    emissive: flagColorHex,
    emissiveIntensity: 0.14,
  });
  const flagMesh = new THREE.Mesh(flagGeo, flagMat);
  flagMesh.castShadow = true;
  flagPivot.add(flagMesh);

  return {
    mount,
    rodGeo,
    rodPosAttr,
    flagPivot,
    flagPosAttr,
    tipX: 0,
    tipZ: 0,
    velX: 0,
    velZ: 0,
    flagYaw: 0,
    flutterPhase: sideX < 0 ? 0.0 : 1.7,
    prevWheelComp: 0.35,
    wheelIdx: sideX < 0 ? 0 : 1,
  };
}

export class TruckController {
  constructor({ sim, renderer, onRequestExitDrive = null, onBanner = null }) {
    this.sim = sim;
    this.renderer = renderer;
    this.onRequestExitDrive = onRequestExitDrive;
    this.onBanner = onBanner;

    this.presetId = loadSavedPresetId();
    this.arcadeFactor = loadTruckArcadePref();
    this.driving = false;
    this.loaded = false;
    this.headlightsOn = false;
    this.camModeIndex = 0;
    this.state = null;
    this._homePose = defaultTruckSpawnForVenue('island');
    this._modelLoadSeq = 0;
    this._lastResetPressMs = 0;
    this._floodTimerS = 0;
    this._wasFlooded = false;

    this.root = new THREE.Group();
    this.root.name = 'FpvPickupTruck';
    this.renderer?.scene?.add(this.root);

    this._tailgatePivot = null;
    this._anemometer = null;
    this._windVane = null;
    this._steeringWheel = null;
    this._anemAngle = 0;
    this._vaneAngle = 0;
    this._wheelSteerPivots = [null, null, null, null];
    this._wheelSpinGroups = [null, null, null, null];
    this._taillightMat = null;
    this._headlightSpots = [];
    this._modelNode = null;
    this._whips = [];
    this._lastImpactMs = 0;

    const w = renderer?._vw?.() || (typeof window !== 'undefined' ? window.innerWidth : 1280);
    const h = renderer?._vh?.() || (typeof window !== 'undefined' ? window.innerHeight : 720);
    this.camera = new THREE.PerspectiveCamera(64, Math.max(0.5, w / Math.max(1, h)), 0.08, 2500);
    this._camPos = new THREE.Vector3();
    this._camLook = new THREE.Vector3();
    this._camInit = false;
    this._orbitYaw = 0.55;
    this._orbitPitch = 0.28;
    this._orbitDist = 9.0;
    this._orbitDragging = false;
    this._orbitLastX = 0;
    this._orbitLastY = 0;

    this._tmpPos = new THREE.Vector3();
    this._tmpQuat = new THREE.Quaternion();
    this._tmpInvQuat = new THREE.Quaternion();
    this._tmpHorizonQuat = new THREE.Quaternion();
    this._tmpCamQuat = new THREE.Quaternion();
    this._tmpFwd = new THREE.Vector3();
    this._tmpRight = new THREE.Vector3();
    this._tmpUp = new THREE.Vector3();
    this._tmpAir = new THREE.Vector3();
    this._tmpAcc = new THREE.Vector3();
    this._tmpDesiredPos = new THREE.Vector3();
    this._tmpDesiredLook = new THREE.Vector3();
    this._tmpPoleUp = new THREE.Vector3();
    this._tmpFlagFly = new THREE.Vector3();
    this._tmpFlagSide = new THREE.Vector3();
    this._tmpFlagMat = new THREE.Matrix4();

    this._rainCanvas = null;
    this._rainCtx = null;
    this._rainDrops = [];
    this._rainSpawnAccum = 0;

    this._keys = new Set();
    this._prevPadArmPressed = false;
    this._prevPadCamPressed = false;
    this._prevRcArmed = null;
    this._hudEl = null;
    this._hudEls = null;
    this._lastHudText = '';

    this._bindDomListeners();
    this._buildHud();
    this._loadModel(this.presetId);
  }

  _bindDomListeners() {
    if (typeof window === 'undefined') return;
    this._onKeyDown = (e) => {
      if (!this.driving) return;
      const tag = e.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const code = e.code;

      if (
        code === 'KeyW' || code === 'KeyS' || code === 'KeyA' || code === 'KeyD'
        || code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight'
      ) {
        this._keys.add(code);
        e.preventDefault();
        return;
      }

      // Quick truck switcher: 1 = 78 F-350, 2 = 88 Hardbody, 3 = 03 GMC Sierra
      if (!e.repeat && (code === 'Digit1' || code === 'Digit2' || code === 'Digit3')) {
        const idx = Number(code.slice(5)) - 1;
        if (TRUCK_FLEET[idx]) {
          this.selectPreset(TRUCK_FLEET[idx].id);
          e.preventDefault();
          e.stopPropagation();
          return;
        }
      }

      const action = actionForEvent(e);
      if ((action === 'toggleArm' || code === 'Space') && !e.repeat) {
        this.toggleEngine();
        e.preventDefault();
        e.stopPropagation();
      } else if (action === 'switchCamera' && !e.repeat) {
        this.cycleCamera();
        e.preventDefault();
        e.stopPropagation();
      } else if (code === 'KeyL' && !e.repeat) {
        this.toggleHeadlights();
        e.preventDefault();
        e.stopPropagation();
      } else if (code === 'KeyG' && !e.repeat) {
        this.toggleLowRange();
        e.preventDefault();
        e.stopPropagation();
      } else if ((action === 'reset' || code === 'KeyR') && !e.repeat) {
        this.handleResetPress();
        e.preventDefault();
        e.stopPropagation();
      }
    };
    this._onKeyUp = (e) => {
      this._keys.delete(e.code);
    };
    this._onBlur = () => {
      this._keys.clear();
      this._orbitDragging = false;
    };
    this._onPointerDown = (e) => {
      if (!this.driving || this.getCameraMode() !== 'orbit') return;
      if (e.target?.closest?.('.app-window, #menu-bar')) return;
      this._orbitDragging = true;
      this._orbitLastX = e.clientX;
      this._orbitLastY = e.clientY;
    };
    this._onPointerMove = (e) => {
      if (!this._orbitDragging) return;
      const dx = e.clientX - this._orbitLastX;
      const dy = e.clientY - this._orbitLastY;
      this._orbitLastX = e.clientX;
      this._orbitLastY = e.clientY;
      this._orbitYaw -= dx * 0.006;
      this._orbitPitch = Math.max(0.08, Math.min(1.15, this._orbitPitch + dy * 0.005));
    };
    this._onPointerUp = () => {
      this._orbitDragging = false;
    };
    this._onResize = () => {
      if (!this.camera) return;
      const w = this.renderer?._vw?.() || window.innerWidth || 1280;
      const h = this.renderer?._vh?.() || window.innerHeight || 720;
      this.camera.aspect = Math.max(0.5, w / Math.max(1, h));
      this.camera.updateProjectionMatrix();
    };

    window.addEventListener('keydown', this._onKeyDown, { capture: true });
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    window.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('resize', this._onResize);
  }

  _buildHud() {
    if (typeof document === 'undefined' || !document.body) return;
    if (document.getElementById('truck-cluster') || document.getElementById('truck-controls')) return;
    const armKey = keyLabel('toggleArm') || 'Space';
    const camKey = keyLabel('switchCamera') || 'V';
    const presetMeta = getTruckPresetMeta(this.presetId);

    // 1) Windshield raindrops canvas (Driver FPV only, zero cost when dry)
    const rainCanvas = document.createElement('canvas');
    rainCanvas.id = 'truck-windshield-rain';
    rainCanvas.hidden = true;
    document.body.appendChild(rainCanvas);
    this._rainCanvas = rainCanvas;
    try {
      this._rainCtx = rainCanvas.getContext('2d');
    } catch {
      this._rainCtx = null;
    }

    // 2) Standard movable/resizable Truck Cluster window (bottom-right, dim bg by default)
    const clusterEl = document.createElement('div');
    clusterEl.id = 'truck-cluster';
    clusterEl.className = 'truck-cluster-body';
    clusterEl.setAttribute('aria-label', 'Truck instrument cluster');
    clusterEl.innerHTML = `
      <div class="truck-model-tag" id="truck-model-tag">${presetMeta.displayName}</div>
      <div class="truck-speed-row">
        <span class="truck-gear-badge parked" id="truck-gear-badge">P</span>
        <span class="truck-speed-val" id="truck-speed-val">0</span>
        <span class="truck-speed-unit">km/h</span>
      </div>
      <div class="truck-meta-row">
        <span id="truck-rpm-label">ENGINE OFF · PARK</span>
      </div>
      <div class="truck-wind-row" id="truck-wind-label">Roof Wind: Calm · 64m Micro</div>
    `;
    document.body.appendChild(clusterEl);
    registerWindow(clusterEl, {
      id: 'truck-cluster',
      title: 'Truck Cluster',
      persistOpen: false,
      startOpen: false,
      defaultBg: 'dim',
      hud: true,
      defaultPos: { right: 18, bottom: 18 },
      defaultSize: { width: 224 },
    });

    // 3) Unified movable/resizable Drive Controls & Hints window (bottom-center, transparent bg by default)
    const controlsEl = document.createElement('div');
    controlsEl.id = 'truck-controls';
    controlsEl.className = 'truck-controls-body';
    controlsEl.setAttribute('role', 'toolbar');
    controlsEl.setAttribute('aria-label', 'Pickup truck driving controls');
    controlsEl.innerHTML = `
      <div class="truck-controls-bar">
        <button type="button" class="truck-pill truck-pill-primary" id="truck-fly-btn" title="Park truck, drop tailgate, and launch drone (Tab)">
          Park &amp; Fly <kbd>Tab</kbd>
        </button>
        <button type="button" class="truck-pill" id="truck-preset-btn" title="Switch truck (1: F-350, 2: Hardbody, 3: GMC Sierra)">
          <span id="truck-preset-label">${presetMeta.shortName}</span> <kbd>1–3</kbd>
        </button>
        <button type="button" class="truck-pill truck-pill-engine-off" id="truck-engine-btn" title="Start or stop engine (${armKey})">
          <span class="truck-dot" id="truck-engine-dot"></span>
          <span id="truck-engine-label">Start Engine</span> <kbd id="truck-arm-kbd">${armKey}</kbd>
        </button>
        <button type="button" class="truck-pill" id="truck-cam-btn" title="Cycle driving camera (${camKey})">
          <span id="truck-cam-label">Chase Cam</span> <kbd id="truck-cam-kbd">${camKey}</kbd>
        </button>
        <button type="button" class="truck-pill" id="truck-low-btn" title="Toggle 4-LO low-range transfer case (G — also auto-engages on steep hills)">
          <span id="truck-low-label">4-HI</span> <kbd>G</kbd>
        </button>
        <button type="button" class="truck-pill" id="truck-lights-btn" title="Toggle headlights (L)">
          Lights <kbd>L</kbd>
        </button>
        <button type="button" class="truck-pill" id="truck-reset-btn" title="Upright truck (R) or double-press (RR) to return home">
          Reset <kbd>R</kbd>/<kbd>RR</kbd>
        </button>
      </div>
    `;
    document.body.appendChild(controlsEl);
    registerWindow(controlsEl, {
      id: 'truck-controls',
      title: 'Drive Controls',
      persistOpen: false,
      startOpen: false,
      defaultBg: 'transparent',
      hud: true,
      defaultPos: { bottom: 14, left: 18 },
      defaultSize: { width: 690 },
    });

    this._hudEl = controlsEl;
    this._clusterEl = clusterEl;
    this._hudEls = {
      flyBtn: controlsEl.querySelector('#truck-fly-btn'),
      presetBtn: controlsEl.querySelector('#truck-preset-btn'),
      presetLabel: controlsEl.querySelector('#truck-preset-label'),
      modelTag: clusterEl.querySelector('#truck-model-tag'),
      engineBtn: controlsEl.querySelector('#truck-engine-btn'),
      engineDot: controlsEl.querySelector('#truck-engine-dot'),
      engineLabel: controlsEl.querySelector('#truck-engine-label'),
      armKbd: controlsEl.querySelector('#truck-arm-kbd'),
      camBtn: controlsEl.querySelector('#truck-cam-btn'),
      camLabel: controlsEl.querySelector('#truck-cam-label'),
      camKbd: controlsEl.querySelector('#truck-cam-kbd'),
      lowBtn: controlsEl.querySelector('#truck-low-btn'),
      lowLabel: controlsEl.querySelector('#truck-low-label'),
      lightsBtn: controlsEl.querySelector('#truck-lights-btn'),
      resetBtn: controlsEl.querySelector('#truck-reset-btn'),
      gearBadge: clusterEl.querySelector('#truck-gear-badge'),
      speedVal: clusterEl.querySelector('#truck-speed-val'),
      rpmLabel: clusterEl.querySelector('#truck-rpm-label'),
      windLabel: clusterEl.querySelector('#truck-wind-label'),
    };
    this._hudEls.flyBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this._hudEls.flyBtn.blur();
      this.onRequestExitDrive?.();
    });
    this._hudEls.presetBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this._hudEls.presetBtn.blur();
      this.cyclePreset();
    });
    this._hudEls.engineBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this._hudEls.engineBtn.blur();
      this.toggleEngine();
    });
    this._hudEls.camBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this._hudEls.camBtn.blur();
      this.cycleCamera();
    });
    this._hudEls.lowBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this._hudEls.lowBtn.blur();
      this.toggleLowRange();
    });
    this._hudEls.lightsBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this._hudEls.lightsBtn.blur();
      this.toggleHeadlights();
    });
    this._hudEls.resetBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this._hudEls.resetBtn.blur();
      this.handleResetPress();
    });
  }

  _loadModel(presetId) {
    const meta = getTruckPresetMeta(presetId);
    const seq = ++this._modelLoadSeq;
    const loader = this.renderer?._gltfLoader;
    if (!loader || typeof loader.load !== 'function') {
      this._buildFallbackModel(meta);
      return;
    }
    this.loaded = false;
    loader.load(
      meta.modelUrl,
      (gltf) => {
        if (seq !== this._modelLoadSeq) return;
        if (!gltf?.scene) {
          this._buildFallbackModel(meta);
          return;
        }
        this._attachScene(gltf.scene, meta);
        this.loaded = true;
        if (this.state) this.syncVisuals(this.state);
      },
      undefined,
      () => {
        if (seq !== this._modelLoadSeq) return;
        this._buildFallbackModel(meta);
      },
    );
  }

  _attachScene(model, meta) {
    if (this._modelNode) this.root.remove(this._modelNode);
    for (const w of this._whips) this.root.remove(w.mount);
    this._whips = [];

    this._modelNode = model;
    this.root.add(model);

    this._tailgatePivot = null;
    this._anemometer = null;
    this._windVane = null;
    this._steeringWheel = null;
    this._wheelSteerPivots = [null, null, null, null];
    this._wheelSpinGroups = [null, null, null, null];

    model.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        if (obj.material && (obj.name === 'BodyShell' || obj.name === 'BodyTwoTone' || obj.name === 'CabWindows')) {
          obj.material.side = THREE.FrontSide;
        }
        if (obj.name === 'Taillights' && obj.material) {
          this._taillightMat = obj.material.clone();
          obj.material = this._taillightMat;
        }
      }
      if (obj.name === 'TailgatePivot') this._tailgatePivot = obj;
      if (obj.name === 'RoofAnemometer') this._anemometer = obj;
      if (obj.name === 'RoofWindVane') this._windVane = obj;
      if (obj.name === 'SteeringWheel') {
        this._steeringWheel = obj;
        if (obj.rotation) obj.rotation.order = 'XYZ';
      }
    });

    const wheelNames = ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'];
    for (let i = 0; i < 4; i++) {
      const node = model.getObjectByName(wheelNames[i]);
      if (!node || !node.parent) continue;
      const parent = node.parent;
      const steerPivot = new THREE.Group();
      steerPivot.name = `${wheelNames[i]}_Steer`;
      steerPivot.position.copy(node.position);
      parent.add(steerPivot);

      const spinGroup = new THREE.Group();
      spinGroup.name = `${wheelNames[i]}_Spin`;
      steerPivot.add(spinGroup);

      node.position.set(0, 0, 0);
      spinGroup.add(node);

      this._wheelSteerPivots[i] = steerPivot;
      this._wheelSpinGroups[i] = spinGroup;
    }

    if (typeof THREE.BufferGeometry === 'function') {
      const leftWhip = createWhipFlagRig(-meta.whipX, meta.whipY, meta.whipZ, 0xff6b1a);
      const rightWhip = createWhipFlagRig(meta.whipX, meta.whipY, meta.whipZ, 0xff6b1a);
      this.root.add(leftWhip.mount);
      this.root.add(rightWhip.mount);
      this._whips = [leftWhip, rightWhip];
      this._updateWhipsGeometry(0.016, 0, 0, 0, 0, null);
    }

    this._attachHeadlights(meta);
  }

  _buildFallbackModel(meta) {
    const group = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(1.86, 0.72, 4.72),
      new THREE.MeshLambertMaterial({ color: meta.fallbackColor }),
    );
    body.position.set(0, 0.9, 0);
    group.add(body);
    const tailgate = new THREE.Group();
    tailgate.name = 'TailgatePivot';
    tailgate.position.set(0, 0.74, 2.32);
    group.add(tailgate);
    const anem = new THREE.Group();
    anem.name = 'RoofAnemometer';
    anem.position.set(0.56, 2.77, 0.28);
    group.add(anem);
    const vane = new THREE.Group();
    vane.name = 'RoofWindVane';
    vane.position.set(0.56, 2.66, 0.28);
    group.add(vane);
    const wCoords = [[-0.86, 0.42, -1.48], [0.86, 0.42, -1.48], [-0.86, 0.42, 1.48], [0.86, 0.42, 1.48]];
    const wheelNames = ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'];
    for (let i = 0; i < 4; i++) {
      const w = new THREE.Group();
      w.name = wheelNames[i];
      w.position.set(...wCoords[i]);
      group.add(w);
    }
    this._attachScene(group, meta);
    this.loaded = true;
  }

  _attachHeadlights(meta) {
    for (const entry of this._headlightSpots) {
      this.root.remove(entry.light);
      this.root.remove(entry.target);
    }
    this._headlightSpots = [];
    if (typeof THREE.SpotLight !== 'function') return;
    const intensity = this.headlightsOn ? 18 : 0;
    for (const sx of [-0.68, 0.68]) {
      const light = new THREE.SpotLight(0xfff1d6, intensity, 60, Math.PI / 4.2, 0.45, 1.2);
      light.position.set(sx, meta.headlightY, meta.headlightZ);
      const target = new THREE.Object3D();
      target.position.set(sx * 0.6, 0.1, -18.0);
      this.root.add(light);
      this.root.add(target);
      light.target = target;
      this._headlightSpots.push({ light, target });
    }
  }

  selectPreset(presetId) {
    const meta = getTruckPresetMeta(presetId);
    this.presetId = meta.id;
    savePresetId(meta.id);
    const wasRunning = Boolean(this.state?.engine_running);
    const [x, y] = this.state?.position || [this._homePose.x, this._homePose.y];
    const yaw = this.state?.yaw_rad ?? this._homePose.yawRad;

    this._loadModel(meta.id);
    this._spawnPresetAt(meta.id, x, y, yaw);
    if (wasRunning && this.driving && !this.state?.engine_running) this.setEngineRunning(true);
    this._lastHudText = '';
    this._updateHud(this.state);
    this.onBanner?.('truck-preset', `Switched to ${meta.displayName}`, 2800);
    return meta.id;
  }

  cyclePreset() {
    const idx = TRUCK_FLEET.findIndex((t) => t.id === this.presetId);
    const next = TRUCK_FLEET[(idx + 1) % TRUCK_FLEET.length];
    return this.selectPreset(next.id);
  }

  cancelArrival() {
    if (!this.arrival) return;
    this.arrival = null;
    this.sim.set_truck_parked(true);
  }

  bringToDrone(drone, camera, terrain, roads, colliders) {
    const route = findArrival(drone, camera, terrain, roads, colliders, this.sim);
    if (!route) return 'No clear, dry approach near the drone';
    this.spawnAt(...route.start, route.yaw, { updateHome: false });
    if (route.park) return 'Truck parked nearby on clear ground';
    this.sim.set_truck_parked(false);
    this.sim.set_truck_engine(true);
    this.arrival = route;
    return route.road ? 'Truck approaching by road' : 'Truck approaching across open ground';
  }

  _spawnPresetAt(presetId, x, y, yawRad) {
    this.cancelArrival();
    const spawnFn = this.sim?.spawn_truck_preset;
    if (typeof spawnFn === 'function') {
      this.state = this.sim.spawn_truck_preset(presetId, x, y, yawRad);
    } else if (typeof this.sim?.spawn_truck === 'function') {
      this.state = this.sim.spawn_truck(x, y, yawRad);
    } else {
      return null;
    }
    this.sim.set_truck_parked(!this.driving);
    if (typeof this.sim?.set_truck_arcade === 'function') {
      this.sim.set_truck_arcade(this.arcadeFactor);
    }
    this._floodTimerS = 0;
    this._wasFlooded = false;
    if (this.state) this.syncVisuals(this.state);
    this._camInit = false;
    return this.state;
  }

  spawnAt(x, y, yawRad = 0, { updateHome = true } = {}) {
    if (updateHome) this._homePose = { x, y, yawRad };
    return this._spawnPresetAt(this.presetId, x, y, yawRad);
  }

  spawnForVenue(venueId = 'island') {
    const p = defaultTruckSpawnForVenue(venueId);
    return this.spawnAt(p.x, p.y, p.yawRad, { updateHome: true });
  }

  uprightTruck() {
    if (!this.state) return;
    const wasRunning = Boolean(this.state.engine_running);
    const [x, y] = this.state.position;
    const yaw = this.state.yaw_rad || 0;
    this._spawnPresetAt(this.presetId, x, y, yaw);
    if (wasRunning && this.driving && !this.state?.engine_running) this.setEngineRunning(true);
  }

  teleportHome() {
    const { x, y, yawRad } = this._homePose;
    this._spawnPresetAt(this.presetId, x, y, yawRad);
    this.onBanner?.('truck-reset', 'Truck returned to home base', 2600);
  }

  /**
   * Single press R → upright in place; double press R (within 480 ms) → teleport to home base!
   */
  handleResetPress(nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()) {
    const isDouble = (nowMs - this._lastResetPressMs) <= DOUBLE_RESET_MS;
    this._lastResetPressMs = nowMs;
    if (isDouble) {
      this._lastResetPressMs = 0;
      this.teleportHome();
      return 'home';
    }
    this.uprightTruck();
    this.onBanner?.('truck-reset', 'Truck reset — press R again quickly to return home', 2200);
    return 'upright';
  }

  setEngineRunning(running) {
    const next = Boolean(running);
    if (typeof this.sim?.set_truck_engine === 'function') {
      this.sim.set_truck_engine(next);
    }
    if (typeof this.sim?.get_truck_state === 'function') {
      const st = this.sim.get_truck_state();
      if (st) this.state = st;
    }
    this._updateHud(this.state);
    return Boolean(this.state?.engine_running);
  }

  toggleEngine() {
    const cur = Boolean(this.state?.engine_running || this.state?.engine_cranking);
    return this.setEngineRunning(!cur);
  }

  isEngineRunning() {
    return Boolean(this.state?.engine_running);
  }

  setDriving(on) {
    const next = Boolean(on);
    if (this.driving === next) return this.driving;
    this.driving = next;
    this._keys.clear();
    this._camInit = false;
    this._prevRcArmed = null;

    if (typeof this.sim?.set_truck_parked === 'function') {
      this.sim.set_truck_parked(!next);
    }
    if (!next) {
      this.setEngineRunning(false);
    }
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('driving-truck', next);
    }
    if (next) {
      openWindow('truck-cluster');
      openWindow('truck-controls');
    } else {
      closeWindow('truck-cluster');
      closeWindow('truck-controls');
      if (this._rainCanvas) this._rainCanvas.hidden = true;
    }
    if (next && this.state) {
      this._updateDriveCamera(this.state, 0.016);
    }
    this.renderer?.setExternalCamera?.(next ? this.camera : null);
    this._lastHudText = '';
    this._updateHud(this.state);
    return this.driving;
  }

  getCameraMode() {
    return DRIVE_CAM_MODES[this.camModeIndex];
  }

  cycleCamera() {
    this.renderer?.beginCameraTransition?.(this.camera, { durationS: 0.42 });
    this.camModeIndex = (this.camModeIndex + 1) % DRIVE_CAM_MODES.length;
    this._camInit = false;
    if (this.driving && this.state) {
      this._updateDriveCamera(this.state, 0.016);
    }
    const mode = this.getCameraMode();
    if (this._hudEls?.camLabel) {
      this._hudEls.camLabel.textContent = CAM_LABELS[mode] || mode;
    }
    return mode;
  }

  setArcadeFactor(val) {
    this.arcadeFactor = saveTruckArcadePref(val);
    if (typeof this.sim?.set_truck_arcade === 'function') {
      this.sim.set_truck_arcade(this.arcadeFactor);
    }
    if (typeof this.sim?.get_truck_state === 'function') {
      const st = this.sim.get_truck_state();
      if (st) this.state = st;
    }
    this._lastHudText = '';
    this._updateHud(this.state);
    return this.arcadeFactor;
  }

  getArcadeFactor() {
    return this.arcadeFactor;
  }

  toggleLowRange(force) {
    const next = typeof force === 'boolean' ? force : !this.state?.low_range_locked;
    if (typeof this.sim?.set_truck_low_range === 'function') {
      this.sim.set_truck_low_range(next);
    }
    if (typeof this.sim?.get_truck_state === 'function') {
      const st = this.sim.get_truck_state();
      if (st) this.state = st;
    }
    this._lastHudText = '';
    this._updateHud(this.state);
    this.onBanner?.('truck-low', next ? '4-LO locked (low-range crawl)' : '4-HI (auto 4-LO on steep climbs)', 2400);
    return next;
  }

  toggleHeadlights(force) {
    this.headlightsOn = typeof force === 'boolean' ? force : !this.headlightsOn;
    const intensity = this.headlightsOn ? 18 : 0;
    for (const entry of this._headlightSpots) {
      entry.light.intensity = intensity;
    }
    if (this._hudEls?.lightsBtn) {
      this._hudEls.lightsBtn.style.borderColor = this.headlightsOn
        ? 'rgba(253, 224, 71, 0.7)'
        : '';
    }
    return this.headlightsOn;
  }

  /**
   * Read driving inputs from keyboard, calibrated FPV RC radio (`rcInput` + `rcActions`),
   * AND standard Xbox/PlayStation gamepads (`gamepad`).
   */
  readDriveInput(gamepad = null, rcInput = null, rcActions = null) {
    let throttle = 0;
    let brake = 0;
    let steer = 0;

    if (this._keys.has('KeyW') || this._keys.has('ArrowUp')) throttle += 1;
    if (this._keys.has('KeyS') || this._keys.has('ArrowDown')) brake += 1;
    if (this._keys.has('KeyD') || this._keys.has('ArrowRight')) steer += 1;
    if (this._keys.has('KeyA') || this._keys.has('ArrowLeft')) steer -= 1;

    const dead = (v, d = 0.08) => (Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d));

    // 1) Calibrated FPV RC Radio / Mapped Controller (`controller-mapping.js`)
    if (gamepad && rcInput) {
      // Right stick Y (pitch): push up = throttle, pull back = brake/reverse!
      const rcPitch = dead(rcInput.pitch ?? 0, 0.10);
      if (rcPitch > 0) throttle = Math.max(throttle, rcPitch);
      else if (rcPitch < 0) brake = Math.max(brake, -rcPitch);

      // Right stick X (roll) or Left stick X (yaw) steers smoothly
      const rcRoll = dead(rcInput.roll ?? 0, 0.10);
      const rcYaw = dead(rcInput.yaw ?? 0, 0.12);
      const rcSteer = Math.abs(rcRoll) >= Math.abs(rcYaw) ? rcRoll : rcYaw;
      if (Math.abs(rcSteer) > Math.abs(steer)) steer = rcSteer;

      // Physical TX Arm switch edge starts/stops engine!
      if (typeof rcInput.armed === 'boolean') {
        if (this._prevRcArmed !== null && rcInput.armed !== this._prevRcArmed) {
          this.setEngineRunning(rcInput.armed);
        }
        this._prevRcArmed = rcInput.armed;
      }

      if (rcActions?.switchCamera) this.cycleCamera();
      if (rcActions?.reset) this.handleResetPress();
    } else {
      this._prevRcArmed = null;
    }

    // 2) Standard Gamepad triggers & face buttons (Xbox / PlayStation)
    if (gamepad) {
      const rt = gamepad.buttons?.[7]?.value ?? 0;
      const lt = gamepad.buttons?.[6]?.value ?? 0;
      if (rt > 0.05) throttle = Math.max(throttle, rt);
      if (lt > 0.05) brake = Math.max(brake, lt);
      const axSteer = dead(gamepad.axes?.[0] ?? 0, 0.10);
      if (Math.abs(axSteer) > Math.abs(steer)) steer = axSteer;
      if (!rcInput && rt <= 0.05 && lt <= 0.05) {
        const ay = dead(-(gamepad.axes?.[1] ?? 0), 0.18);
        if (ay > 0) throttle = Math.max(throttle, ay);
        else if (ay < 0) brake = Math.max(brake, -ay);
      }
      const armBtn = Boolean(gamepad.buttons?.[0]?.pressed);
      if (armBtn && !this._prevPadArmPressed) this.toggleEngine();
      this._prevPadArmPressed = armBtn;

      const camBtn = Boolean(gamepad.buttons?.[3]?.pressed);
      if (camBtn && !this._prevPadCamPressed) this.cycleCamera();
      this._prevPadCamPressed = camBtn;
    } else {
      this._prevPadArmPressed = false;
      this._prevPadCamPressed = false;
    }

    return {
      throttle: Math.max(-1, Math.min(1, throttle)),
      brake: Math.max(0, Math.min(1, brake)),
      steer: Math.max(-1, Math.min(1, steer)),
      handbrake: false,
    };
  }

  update(dt, gamepad = null, rcInput = null, rcActions = null) {
    if (typeof this.sim?.step_truck !== 'function') return null;

    if (this.driving) {
      const inp = this.readDriveInput(gamepad, rcInput, rcActions);
      this.sim.set_truck_input(inp.throttle, inp.brake, inp.steer, inp.handbrake);
    }

    if (this.arrival) {
      const input = arrivalInput(this.arrival, this.state, dt);
      if (input) this.sim.set_truck_input(...input);
      else this.cancelArrival();
    }
    this.sim.step_truck(dt);
    const st = this.sim.get_truck_state();
    if (!st) return null;
    this.state = st;

    // Deep-water full-submersion stall & automatic recovery home!
    if (st.engine_flooded) {
      if (!this._wasFlooded) {
        this._wasFlooded = true;
        this._floodTimerS = FLOOD_RECOVERY_DELAY_S;
        this.onBanner?.('truck-flood', 'Engine flooded underwater — recovering truck to home base…', 3000);
      } else if (this._floodTimerS > 0) {
        this._floodTimerS -= Math.min(dt, 0.05);
        if (this._floodTimerS <= 0) {
          this.teleportHome();
          return this.state;
        }
      }
    } else {
      this._wasFlooded = false;
      this._floodTimerS = 0;
    }

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (this.driving && (st.last_impact_m_s || 0) > 1.8 && nowMs - this._lastImpactMs > 180) {
      this._lastImpactMs = nowMs;
      triggerImpact(st.last_impact_m_s);
    }

    this.syncVisuals(st, dt);
    const rain = getWeatherRain();
    const windSpeed = getWeatherWindSpeed();
    const inCab = this.getCameraMode() === 'hood';
    updateTruckAudio(st, this.driving, { rain, windSpeed, inCab });

    if (this.driving) {
      this._updateDriveCamera(st, dt);
      this._updateWindshieldRain(dt, rain, st.speed_m_s || 0, inCab);
      this._updateHud(st);
    }
    return st;
  }

  _updateWindshieldRain(dt, rain, speedMs, inCab) {
    const canvas = this._rainCanvas;
    const c = this._rainCtx;
    if (!canvas || !c) return;
    const active = this.driving && inCab && rain > 0.02;
    if (!active) {
      if (!canvas.hidden) {
        canvas.hidden = true;
        this._rainDrops.length = 0;
        c.clearRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }
    canvas.hidden = false;
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const clampedDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    // Spawn droplets inside the visible windshield glass window
    this._rainSpawnAccum += clampedDt * (10 + rain * 46);
    while (this._rainSpawnAccum >= 1 && this._rainDrops.length < 130) {
      this._rainSpawnAccum -= 1;
      this._rainDrops.push({
        x: (0.14 + Math.random() * 0.78) * w,
        y: (0.14 + Math.random() * 0.56) * h,
        r: 1.8 + Math.random() * 2.8,
        vy: 14 + Math.random() * 34,
        vx: (Math.random() - 0.5) * 10,
        life: 0,
        maxLife: 1.4 + Math.random() * 2.4,
      });
    }
    c.clearRect(0, 0, w, h);
    const aeroPush = Math.max(0, (speedMs - 8) * 6.5);
    for (let i = this._rainDrops.length - 1; i >= 0; i--) {
      const d = this._rainDrops[i];
      d.life += clampedDt;
      // At low speed gravity pulls beads down; at highway speed airflow pushes streaks slightly up/outward!
      const netVy = d.vy * (0.45 + 0.55 * rain) - aeroPush;
      d.y += netVy * clampedDt;
      d.x += (d.vx + Math.sin(d.life * 6 + i) * 5) * clampedDt;
      if (d.life >= d.maxLife || d.y > h * 0.80 || d.y < h * 0.10) {
        this._rainDrops.splice(i, 1);
        continue;
      }
      const alpha = Math.min(1, d.life / 0.18) * Math.min(1, (d.maxLife - d.life) / 0.4) * (0.30 + 0.35 * rain);
      const streak = Math.min(26, Math.abs(netVy) * 0.16);
      c.strokeStyle = `rgba(215, 236, 255, ${(alpha * 0.55).toFixed(3)})`;
      c.lineWidth = d.r * 0.85;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(d.x, d.y);
      c.lineTo(d.x, d.y - Math.sign(netVy || 1) * streak);
      c.stroke();

      c.fillStyle = `rgba(235, 248, 255, ${(alpha * 0.85).toFixed(3)})`;
      c.beginPath();
      c.arc(d.x, d.y, d.r, 0, Math.PI * 2);
      c.fill();
    }
  }

  syncVisuals(st, dt = 1 / 60) {
    if (!st) return;
    const p = st.position;
    this.root.position.set(p[0], p[2], -p[1]);
    physQuatToGlbThree(st.orientation, this.root.quaternion);

    if (this._tailgatePivot) {
      this._tailgatePivot.rotation.x = (st.tailgate_open ?? 0) * (Math.PI * 0.5);
    }

    if (this._steeringWheel && this._steeringWheel.rotation) {
      this._steeringWheel.rotation.z = -(st.steer_rad || 0) * 3.8;
    }

    const wheels = st.wheels || [];
    for (let i = 0; i < 4 && i < wheels.length; i++) {
      const w = wheels[i];
      const steerPivot = this._wheelSteerPivots[i];
      const spinGroup = this._wheelSpinGroups[i];
      if (steerPivot) {
        steerPivot.position.y = w.local_hub_z;
        steerPivot.rotation.y = -(w.steer_rad || 0);
      }
      if (spinGroup) {
        spinGroup.rotation.x = -(w.spin_rad || 0);
      }
    }

    if (this._taillightMat && 'emissiveIntensity' in this._taillightMat) {
      this._taillightMat.emissiveIntensity = st.brake_lights ? 5.0 : 1.5;
    }

    const clampedDt = Math.min(Math.max(dt || 0.016, 0.001), 0.05);
    const wind = getWeatherWindVector();
    const vel = st.velocity || [0, 0, 0];
    const acc = st.acceleration || [0, 0, 0];

    const airPhysX = wind.x - vel[0];
    const airPhysY = wind.y - vel[1];
    const airPhysZ = -vel[2];
    this._tmpInvQuat.copy(this.root.quaternion).invert();
    this._tmpAir.set(airPhysX, airPhysZ, -airPhysY).applyQuaternion(this._tmpInvQuat);
    this._tmpAcc.set(acc[0], acc[2], -acc[1]).applyQuaternion(this._tmpInvQuat);

    const airSpeed = Math.hypot(this._tmpAir.x, this._tmpAir.z);

    if (this._anemometer) {
      this._anemAngle = (this._anemAngle + airSpeed * 1.9 * clampedDt) % (Math.PI * 2);
      this._anemometer.rotation.y = this._anemAngle;
    }

    if (this._windVane && airSpeed > 0.2) {
      const targetVaneYaw = Math.atan2(this._tmpAir.x, this._tmpAir.z);
      const delta = shortestAngleDelta(this._vaneAngle, targetVaneYaw);
      const gain = Math.min(1, clampedDt * (3.5 + airSpeed * 0.45));
      this._vaneAngle += delta * gain;
      this._windVane.rotation.y = this._vaneAngle;
    }

    this._updateWhipsGeometry(
      clampedDt,
      this._tmpAir.x,
      this._tmpAir.z,
      this._tmpAcc.x,
      this._tmpAcc.z,
      wheels,
    );
  }

  _updateWhipsGeometry(dt, airX, airZ, accX, accZ, wheels) {
    if (!this._whips.length) return;
    const airSpeed = Math.hypot(airX, airZ);
    const springK = 38.0;
    const dampingC = 4.6;
    const maxDeflect = WHIP_LEN_M * 0.56;

    for (const whip of this._whips) {
      let bumpKick = 0;
      if (wheels && wheels[whip.wheelIdx]) {
        const comp = wheels[whip.wheelIdx].compression || 0;
        bumpKick = (comp - whip.prevWheelComp) * 14.0;
        whip.prevWheelComp = comp;
      }

      const fx = -accX * 0.045 + airX * airSpeed * 0.0095 + bumpKick * (whip.wheelIdx === 2 ? -0.18 : 0.18);
      const fz = -accZ * 0.045 + airZ * airSpeed * 0.0095 + Math.abs(bumpKick) * 0.08;

      const ax = (fx * springK) - springK * whip.tipX - dampingC * whip.velX;
      const az = (fz * springK) - springK * whip.tipZ - dampingC * whip.velZ;
      whip.velX += ax * dt;
      whip.velZ += az * dt;
      whip.tipX += whip.velX * dt;
      whip.tipZ += whip.velZ * dt;

      const dLen = Math.hypot(whip.tipX, whip.tipZ);
      if (dLen > maxDeflect) {
        const sc = maxDeflect / dLen;
        whip.tipX *= sc;
        whip.tipZ *= sc;
        whip.velX *= 0.4;
        whip.velZ *= 0.4;
      }

      const arr = whip.rodPosAttr.array;
      const tipY = Math.sqrt(Math.max(0.25, WHIP_LEN_M * WHIP_LEN_M - whip.tipX * whip.tipX - whip.tipZ * whip.tipZ));
      let ptr = 0;
      for (let s = 0; s <= WHIP_SEGS; s++) {
        const u = s / WHIP_SEGS;
        const bend = u * u;
        const cx = whip.tipX * bend;
        const cz = whip.tipZ * bend;
        const cy = tipY * u;
        const r = 0.015 * (1 - 0.58 * u);
        arr[ptr++] = cx - r; arr[ptr++] = cy; arr[ptr++] = cz - r;
        arr[ptr++] = cx + r; arr[ptr++] = cy; arr[ptr++] = cz - r;
        arr[ptr++] = cx + r; arr[ptr++] = cy; arr[ptr++] = cz + r;
        arr[ptr++] = cx - r; arr[ptr++] = cy; arr[ptr++] = cz + r;
      }
      whip.rodPosAttr.needsUpdate = true;
      whip.rodGeo.computeVertexNormals();

      // Glue the pennant's ENTIRE 18 cm hoist edge collinear along the curved top section of the whip rod!
      const hoistLen = 0.18;
      const uBot = Math.max(0.2, 1.0 - hoistLen / WHIP_LEN_M);
      const bx = whip.tipX * uBot * uBot;
      const by = tipY * uBot;
      const bz = whip.tipZ * uBot * uBot;

      this._tmpPoleUp.set(whip.tipX - bx, tipY - by, whip.tipZ - bz);
      if (this._tmpPoleUp.lengthSq() < 1e-6) this._tmpPoleUp.set(0, 1, 0);
      else this._tmpPoleUp.normalize();

      whip.flagPivot.position.set(
        (whip.tipX + bx) * 0.5,
        (tipY + by) * 0.5,
        (whip.tipZ + bz) * 0.5,
      );

      if (airSpeed > 0.25) {
        const targetFlagYaw = Math.atan2(airX, airZ);
        whip.flagYaw += shortestAngleDelta(whip.flagYaw, targetFlagYaw) * Math.min(1, dt * (5.0 + airSpeed * 0.6));
      } else if (dLen > 0.05) {
        const targetFlagYaw = Math.atan2(whip.tipX, whip.tipZ);
        whip.flagYaw += shortestAngleDelta(whip.flagYaw, targetFlagYaw) * Math.min(1, dt * 3.0);
      }
      // Project downwind fly vector perpendicular to the bent pole axis so the sleeve hugs the rod cleanly
      this._tmpFlagFly.set(Math.sin(whip.flagYaw), 0, Math.cos(whip.flagYaw));
      this._tmpFlagFly.addScaledVector(this._tmpPoleUp, -this._tmpFlagFly.dot(this._tmpPoleUp));
      if (this._tmpFlagFly.lengthSq() < 1e-5) this._tmpFlagFly.set(0, 0, 1);
      else this._tmpFlagFly.normalize();
      this._tmpFlagSide.crossVectors(this._tmpPoleUp, this._tmpFlagFly).normalize();
      this._tmpFlagMat.makeBasis(this._tmpFlagSide, this._tmpPoleUp, this._tmpFlagFly);
      whip.flagPivot.quaternion.setFromRotationMatrix(this._tmpFlagMat);

      whip.flutterPhase += dt * (4.5 + airSpeed * 2.2);
      const amp = Math.min(0.055, 0.008 + airSpeed * 0.0042);
      const droop = Math.max(0, 1.0 - airSpeed / 2.2) * 0.08;
      const fArr = whip.flagPosAttr.array;
      fArr[6]  = Math.sin(whip.flutterPhase) * amp * 0.45;
      fArr[9]  = Math.sin(whip.flutterPhase + 0.3) * amp * 0.45;
      fArr[12] = Math.sin(whip.flutterPhase - 1.1) * amp * 0.85;
      fArr[15] = Math.sin(whip.flutterPhase - 0.9) * amp * 0.85;
      fArr[18] = Math.sin(whip.flutterPhase - 2.1) * amp * 1.25;
      fArr[19] = -droop;
      whip.flagPosAttr.needsUpdate = true;
    }
  }

  _updateDriveCamera(st, dt) {
    const p = st.position;
    const meta = getTruckPresetMeta(this.presetId);
    this._tmpPos.set(p[0], p[2], -p[1]);
    physQuatToGlbThree(st.orientation, this._tmpQuat);

    this._tmpFwd.set(0, 0, -1).applyQuaternion(this._tmpQuat);
    this._tmpRight.set(1, 0, 0).applyQuaternion(this._tmpQuat);
    this._tmpUp.set(0, 1, 0).applyQuaternion(this._tmpQuat);

    const mode = this.getCameraMode();
    const desiredFov = mode === 'hood' ? 74 : 64;
    if (Math.abs(this.camera.fov - desiredFov) > 0.05) {
      this.camera.fov = desiredFov;
      this.camera.updateProjectionMatrix?.();
    }

    if (mode === 'hood') {
      // Positioned inside the cab at each truck's exact driver-seat eye position
      // (left seat, per-truck height & longitudinal seat position).
      this._tmpDesiredPos
        .copy(this._tmpPos)
        .addScaledVector(this._tmpRight, meta.driverX)
        .addScaledVector(this._tmpFwd, meta.driverFwd)
        .addScaledVector(this._tmpUp, meta.driverUp);
      this._tmpHorizonQuat.setFromAxisAngle(Y_AXIS, -(st.yaw_rad || 0));
      this._tmpCamQuat.copy(this._tmpHorizonQuat).slerp(this._tmpQuat, 0.5);
      this.camera.position.copy(this._tmpDesiredPos);
      this.camera.quaternion.copy(this._tmpCamQuat);
      return;
    }

    if (mode === 'orbit') {
      const yaw = (st.yaw_rad || 0) + this._orbitYaw;
      const horiz = Math.cos(this._orbitPitch) * this._orbitDist;
      const dy = Math.sin(this._orbitPitch) * this._orbitDist;
      this._tmpDesiredPos.set(
        this._tmpPos.x + Math.sin(yaw) * horiz,
        this._tmpPos.y + 1.2 + dy,
        this._tmpPos.z + Math.cos(yaw) * horiz,
      );
      this._tmpDesiredLook.set(this._tmpPos.x, this._tmpPos.y + 1.2, this._tmpPos.z);
    } else {
      const horizFwd = this._tmpFwd.set(this._tmpFwd.x, 0, this._tmpFwd.z);
      if (horizFwd.lengthSq() < 1e-4) horizFwd.set(0, 0, -1);
      else horizFwd.normalize();

      const speedPull = Math.min(2.4, Math.abs(st.forward_speed_m_s || 0) * 0.09);
      const dist = 7.6 + speedPull;
      const height = 3.15 + speedPull * 0.22;
      this._tmpDesiredPos.set(
        this._tmpPos.x - horizFwd.x * dist,
        this._tmpPos.y + height,
        this._tmpPos.z - horizFwd.z * dist,
      );
      this._tmpDesiredLook.set(
        this._tmpPos.x + horizFwd.x * 4.5,
        this._tmpPos.y + 1.35,
        this._tmpPos.z + horizFwd.z * 4.5,
      );
    }

    if (typeof this.sim?.sample_micro_height_full === 'function') {
      const camGround = this.sim.sample_micro_height_full(
        this._tmpDesiredPos.x,
        -this._tmpDesiredPos.z,
      );
      if (Number.isFinite(camGround)) {
        this._tmpDesiredPos.y = Math.max(this._tmpDesiredPos.y, camGround + 0.9);
      }
    }

    const alpha = this._camInit ? 1 - Math.exp(-Math.min(dt, 0.05) * 9.5) : 1;
    this._camInit = true;
    this._camPos.lerp(this._tmpDesiredPos, alpha);
    this._camLook.lerp(this._tmpDesiredLook, alpha);
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(this._camLook);
  }

  _updateHud(st) {
    if (!this._hudEls || !st) return;
    const meta = getTruckPresetMeta(st.preset_id || this.presetId);
    const armKey = keyLabel('toggleArm') || 'Space';
    const camKey = keyLabel('switchCamera') || 'V';
    const kmh = Math.round(Math.abs(st.speed_m_s || 0) * 3.6);
    const running = Boolean(st.engine_running);
    const cranking = Boolean(st.engine_cranking);
    const flooded = Boolean(st.engine_flooded);
    const subm = st.submerged_s || 0;
    const gear = st.gear || (running ? 'D1' : 'P');
    const lowRange = Boolean(st.low_range);
    const lowLocked = Boolean(st.low_range_locked);
    const slip = (st.wheel_slip || 0) > 0.14;
    const surface = (st.surface || 'grass').toUpperCase();
    const rpm = Math.round((st.engine_rpm || 0) / 10) * 10;
    const wind = getWeatherWindVector();
    const windStr = wind.speed > 0.1
      ? `${wind.speed.toFixed(1)} m/s ${compassLabel(wind.dirDeg)}`
      : 'Calm';

    const textKey = `${meta.id}|${kmh}|${running}|${cranking}|${flooded}|${subm > 0.25}|${gear}|${lowRange}|${lowLocked}|${slip}|${surface}|${rpm}|${windStr}|${armKey}|${camKey}`;
    if (textKey === this._lastHudText) return;
    this._lastHudText = textKey;

    if (this._hudEls.presetLabel) this._hudEls.presetLabel.textContent = meta.shortName;
    if (this._hudEls.modelTag) this._hudEls.modelTag.textContent = meta.displayName;
    if (this._hudEls.armKbd) this._hudEls.armKbd.textContent = armKey;
    if (this._hudEls.camKbd) this._hudEls.camKbd.textContent = camKey;

    if (this._hudEls.engineDot) {
      this._hudEls.engineDot.classList.toggle('running', running);
      this._hudEls.engineDot.classList.toggle('cranking', cranking);
    }
    if (this._hudEls.engineBtn) {
      this._hudEls.engineBtn.classList.toggle('truck-pill-engine-on', running);
      this._hudEls.engineBtn.classList.toggle('truck-pill-engine-off', !running);
    }
    if (this._hudEls.engineLabel) {
      this._hudEls.engineLabel.textContent = flooded
        ? 'Flooded'
        : (cranking ? 'Cranking…' : (running ? 'Stop Engine' : 'Start Engine'));
    }
    if (this._hudEls.lowLabel) {
      this._hudEls.lowLabel.textContent = lowLocked ? '4-LO LOCK' : (lowRange ? '4-LO AUTO' : '4-HI');
    }
    if (this._hudEls.lowBtn) {
      this._hudEls.lowBtn.style.borderColor = lowRange ? 'rgba(251, 146, 60, 0.85)' : '';
    }
    if (this._hudEls.gearBadge) {
      this._hudEls.gearBadge.textContent = gear;
      this._hudEls.gearBadge.classList.toggle('parked', !running || gear === 'P');
    }
    if (this._hudEls.speedVal) this._hudEls.speedVal.textContent = String(kmh);
    if (this._hudEls.rpmLabel) {
      if (flooded) {
        this._hudEls.rpmLabel.textContent = 'ENGINE FLOODED · RECOVERING…';
      } else if (cranking) {
        this._hudEls.rpmLabel.textContent = 'STARTER CRANKING…';
      } else if (subm > 0.25) {
        this._hudEls.rpmLabel.textContent = `WATER INTAKE WARNING (${rpm} RPM)`;
      } else if (running) {
        const tag = st.in_water ? 'WADING' : (slip ? 'WHEELSPIN' : (lowRange ? '4-LO' : '4-HI'));
        this._hudEls.rpmLabel.textContent = `${rpm} RPM · ${tag}`;
      } else {
        this._hudEls.rpmLabel.textContent = 'ENGINE OFF · PARK BRAKE';
      }
    }
    if (this._hudEls.windLabel) {
      this._hudEls.windLabel.textContent = `${surface} · Wind ${windStr}`;
    }
  }

  getTailgateLaunchPose() {
    return this.state?.tailgate_pose || null;
  }

  getBedStowPosition() {
    return this.state?.bed_stow_pos || null;
  }

  getAntennaPosition() {
    const a = this.state?.antenna_pos;
    return a ? { x: a[0], y: a[1], z: a[2] } : null;
  }

  dispose() {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', this._onKeyDown, { capture: true });
      window.removeEventListener('keyup', this._onKeyUp);
      window.removeEventListener('blur', this._onBlur);
      window.removeEventListener('pointerdown', this._onPointerDown);
      window.removeEventListener('pointermove', this._onPointerMove);
      window.removeEventListener('pointerup', this._onPointerUp);
      window.removeEventListener('resize', this._onResize);
    }
    this.setDriving(false);
    disposeTruckAudio();
    this._rainCanvas?.remove?.();
    this._hudEl?.closest?.('.app-window')?.remove?.();
    this._clusterEl?.closest?.('.app-window')?.remove?.();
    this.renderer?.scene?.remove(this.root);
  }
}
