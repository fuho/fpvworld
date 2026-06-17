/**
 * edit-core.js — shared 3D editing primitives
 *
 * Editor-agnostic: no map knowledge, no drone knowledge.
 * Both the Map Editor (src/maps-editor) and the 3D Object Builder (src/builder)
 * import from here. The interface is FROZEN as of feature/world-editors — do not
 * add map- or builder-specific logic; file issues on those teams instead.
 *
 * Public API:
 *   createOrbitRig(camera, domElement, opts?) → rig
 *   pick(eventOrNdc, camera, objects, raycaster?) → THREE.Intersection | null
 *   createTransformGizmo(scene, opts?) → gizmo
 *   snapToGrid(vec3, step) → vec3 (mutates in-place, returns vec3)
 *   snapToAnchor(pos, anchors, radius) → THREE.Vector3 (nearest anchor or pos clone)
 *   ndcFromEvent(event, domElement) → { x, y }
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

// ---------------------------------------------------------------------------
// Camera rig — orbit + pan + zoom over a configurable target
// ---------------------------------------------------------------------------

/**
 * Create a camera rig wrapping THREE OrbitControls.
 *
 * @param {THREE.PerspectiveCamera} camera
 * @param {HTMLElement} domElement
 * @param {Object} [opts]
 * @param {THREE.Vector3} [opts.target]       initial orbit target (default origin)
 * @param {number}        [opts.minDistance]  default 1
 * @param {number}        [opts.maxDistance]  default 2000
 * @param {number}        [opts.maxPolarAngle] default Math.PI / 2 (no underground)
 * @returns {{ controls: OrbitControls, update: () => void, dispose: () => void }}
 */
export function createOrbitRig(camera, domElement, opts = {}) {
  const controls = new OrbitControls(camera, domElement);

  controls.target.copy(opts.target ?? new THREE.Vector3(0, 0, 0));
  controls.minDistance = opts.minDistance ?? 1;
  controls.maxDistance = opts.maxDistance ?? 2000;
  controls.maxPolarAngle = opts.maxPolarAngle ?? Math.PI / 2;
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.screenSpacePanning = true;

  function update() {
    controls.update();
  }

  function dispose() {
    controls.dispose();
  }

  return { controls, update, dispose };
}

// ---------------------------------------------------------------------------
// Pick helper — raycast intersection
// ---------------------------------------------------------------------------

/**
 * Convert a pointer event (or a plain {x,y} NDC object) to the first
 * intersection against `objects`.
 *
 * @param {MouseEvent|{x:number,y:number}} eventOrNdc
 * @param {THREE.Camera} camera
 * @param {THREE.Object3D[]} objects
 * @param {THREE.Raycaster} [raycaster]  supply to reuse; a fresh one is created otherwise
 * @returns {THREE.Intersection | null}
 */
export function pick(eventOrNdc, camera, objects, raycaster) {
  const rc = raycaster ?? new THREE.Raycaster();
  let ndc;
  if (eventOrNdc && typeof eventOrNdc.clientX === 'number') {
    ndc = ndcFromEvent(eventOrNdc, eventOrNdc.currentTarget ?? eventOrNdc.target);
  } else {
    ndc = eventOrNdc;
  }
  if (!ndc) return null;
  rc.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
  const hits = rc.intersectObjects(objects, true);
  return hits.length > 0 ? hits[0] : null;
}

// ---------------------------------------------------------------------------
// Transform gizmo — translate / rotate-Y(yaw) / uniform scale
// ---------------------------------------------------------------------------

/**
 * Minimal transform gizmo.  Renders three axis arrows (translate), a yaw ring
 * (rotate), or a scale handle depending on the active mode.
 *
 * @param {THREE.Scene} scene
 * @param {Object} [opts]
 * @param {string}  [opts.mode]     'translate' | 'rotate' | 'scale'  (default 'translate')
 * @param {number}  [opts.size]     handle size in world units (default 1)
 * @returns {Gizmo}
 *
 * Gizmo shape:
 *   .attach(object3D)          — attach to an object (copies its world pos)
 *   .detach()                  — hide and remove from scene
 *   .setMode(mode)             — 'translate' | 'rotate' | 'scale'
 *   .update()                  — call each frame to sync gizmo to attached object
 *   .onChange(callback)        — register fn(type, delta) called when user drags
 *   .dispose()                 — clean up geometry/materials
 */
export function createTransformGizmo(scene, opts = {}) {
  let mode = opts.mode ?? 'translate';
  const size = opts.size ?? 1;
  const changeCallbacks = [];

  // --- geometry helpers ---
  const mats = {
    x: new THREE.MeshBasicMaterial({ color: 0xff3333, depthTest: false }),
    y: new THREE.MeshBasicMaterial({ color: 0x33ff33, depthTest: false }),
    z: new THREE.MeshBasicMaterial({ color: 0x3399ff, depthTest: false }),
    yaw: new THREE.MeshBasicMaterial({ color: 0xffff00, depthTest: false, side: THREE.DoubleSide }),
    scale: new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }),
  };

  // Arrow geometry: shaft + head
  function makeArrow(material, direction) {
    const group = new THREE.Group();
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04 * size, 0.04 * size, size * 0.8, 6),
      material,
    );
    shaft.position.y = size * 0.4;
    const head = new THREE.Mesh(
      new THREE.ConeGeometry(0.12 * size, 0.2 * size, 6),
      material,
    );
    head.position.y = size * 0.9;
    group.add(shaft, head);
    // Rotate from Y-up to the target direction
    if (direction === 'x') group.rotation.z = -Math.PI / 2;
    if (direction === 'z') group.rotation.x = Math.PI / 2;
    return group;
  }

  function makeYawRing() {
    const geo = new THREE.TorusGeometry(size * 0.7, 0.04 * size, 6, 32);
    const mesh = new THREE.Mesh(geo, mats.yaw);
    mesh.rotation.x = Math.PI / 2; // lay flat in XZ plane
    return mesh;
  }

  function makeScaleHandle() {
    const group = new THREE.Group();
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04 * size, 0.04 * size, size * 0.8, 6),
      mats.scale,
    );
    shaft.position.y = size * 0.4;
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(0.16 * size, 0.16 * size, 0.16 * size),
      mats.scale,
    );
    box.position.y = size * 0.88;
    group.add(shaft, box);
    return group;
  }

  // Root group in scene
  const root = new THREE.Group();
  root.renderOrder = 999;
  root.visible = false;
  scene.add(root);

  let xArrow = null, yArrow = null, zArrow = null, yawRing = null, scaleHandle = null;

  function rebuildHandles() {
    root.clear();
    xArrow = yArrow = zArrow = yawRing = scaleHandle = null;
    if (mode === 'translate') {
      xArrow = makeArrow(mats.x, 'x'); root.add(xArrow);
      yArrow = makeArrow(mats.y, 'y'); root.add(yArrow);
      zArrow = makeArrow(mats.z, 'z'); root.add(zArrow);
    } else if (mode === 'rotate') {
      yawRing = makeYawRing(); root.add(yawRing);
    } else if (mode === 'scale') {
      scaleHandle = makeScaleHandle(); root.add(scaleHandle);
    }
  }

  rebuildHandles();

  let _attached = null;

  function update() {
    if (!_attached) return;
    _attached.updateWorldMatrix(true, false);
    const pos = new THREE.Vector3();
    _attached.getWorldPosition(pos);
    root.position.copy(pos);
  }

  function fireChange(type, delta) {
    for (const cb of changeCallbacks) cb(type, delta);
  }

  return {
    /** Attach gizmo to a Three.js Object3D. */
    attach(obj) {
      _attached = obj;
      root.visible = true;
      update();
    },
    /** Detach and hide the gizmo. */
    detach() {
      _attached = null;
      root.visible = false;
    },
    /** Switch transform mode. */
    setMode(m) {
      mode = m;
      rebuildHandles();
      if (_attached) update();
    },
    /** Call each animation frame. */
    update,
    /** Register a change listener: cb(type:'translate'|'rotate'|'scale', delta:Vector3|number) */
    onChange(cb) {
      changeCallbacks.push(cb);
    },
    /** Internal: fire a change (used by integrating editors that handle drag). */
    _fireChange: fireChange,
    /** The scene group — editors may add pointer listeners to its children. */
    root,
    /** Clean up. */
    dispose() {
      scene.remove(root);
      for (const mat of Object.values(mats)) mat.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// Grid snap helpers
// ---------------------------------------------------------------------------

/**
 * Snap a THREE.Vector3 to a uniform grid of `step` world units.
 * Mutates `vec` in-place and returns it.
 *
 * @param {THREE.Vector3} vec
 * @param {number} step  grid cell size in world units (must be > 0)
 * @returns {THREE.Vector3}
 */
export function snapToGrid(vec, step) {
  if (step <= 0) return vec;
  vec.x = Math.round(vec.x / step) * step;
  vec.y = Math.round(vec.y / step) * step;
  vec.z = Math.round(vec.z / step) * step;
  return vec;
}

/**
 * Return the nearest anchor position within `radius` of `pos`, or a clone
 * of `pos` if no anchor is close enough.
 *
 * @param {THREE.Vector3} pos
 * @param {THREE.Vector3[]} anchors
 * @param {number} radius  snap radius in world units
 * @returns {THREE.Vector3}
 */
export function snapToAnchor(pos, anchors, radius) {
  let best = null;
  let bestDist = Infinity;
  for (const a of anchors) {
    const d = pos.distanceTo(a);
    if (d < radius && d < bestDist) {
      bestDist = d;
      best = a;
    }
  }
  return best ? best.clone() : pos.clone();
}

// ---------------------------------------------------------------------------
// NDC conversion utility
// ---------------------------------------------------------------------------

/**
 * Convert a pointer/mouse event to Normalised Device Coordinates [-1, 1].
 *
 * @param {MouseEvent} event
 * @param {HTMLElement} domElement  the element the event was registered on
 * @returns {{ x: number, y: number }}
 */
export function ndcFromEvent(event, domElement) {
  const rect = domElement.getBoundingClientRect();
  return {
    x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
    y: -((event.clientY - rect.top) / rect.height) * 2 + 1,
  };
}
