/**
 * objects-3d.js — 3D object placement mode for the Map Editor.
 *
 * Uses a perspective orbit camera. Click terrain to place the active palette
 * generator; click a placed object to select it and show a transform gizmo.
 * T/R/S keys switch gizmo mode (translate / rotate / scale).
 * Delete removes the selected object.
 */

import * as THREE from 'three';
import { createOrbitRig, pick, createTransformGizmo, ndcFromEvent } from '../edit-core/edit-core.js';
import { addObject, removeObject, updateObject } from './map-doc.js';
import { makeGroundHSampler } from '../world-layout-math.js';
import { getActiveGenerator, generatorFn } from './palette.js';
import { apply3d, save3d } from './camera-memory.js';
import { getState } from './editor-state.js';
import { snapToGrid } from './interaction.js';

// ---------------------------------------------------------------------------
// Module state
// ---------------------------------------------------------------------------

let _camera = null;
let _renderer = null;
let _scene = null;
let _doc = null;
let _orbitRig = null;
let _gizmo = null;
let _raycaster = new THREE.Raycaster();
let _terrainMesh = null;

// Map: docObjectIndex → { group: THREE.Group }
const _objectGroups = new Map();

let _selectedIndex = -1;   // doc.objects index of the selected object, or -1
let _active = false;
let _onSelectionChange = null;  // (index:number) => void — fired whenever selection changes (-1 = none)

/**
 * Register a callback fired whenever the selected object changes (e.g. a 3D
 * canvas click, an outliner row click, or a delete). Receives the doc index,
 * or -1 when nothing is selected. Used to keep the outliner / sidebar in sync.
 * @param {(index:number) => void} cb
 */
export function setSelectionCallback(cb) {
  _onSelectionChange = cb;
}

/** Current selected doc-object index, or -1. */
export function getSelectedIndex() {
  return _selectedIndex;
}

// ---------------------------------------------------------------------------
// Public: set terrain mesh reference (shared with topdown.js)
// ---------------------------------------------------------------------------

export function setTerrainMesh(mesh) {
  _terrainMesh = mesh;
}

/**
 * Keep the module's doc reference current even when the 3D scene isn't mounted
 * (2D placement/delete go through this module too). Call whenever activeDoc
 * changes (init / New / Load / resize).
 * @param {import('./map-doc.js').MapDoc} doc
 */
export function setDoc(doc) {
  _doc = doc;
}

// ---------------------------------------------------------------------------
// Public: init / mount / unmount
// ---------------------------------------------------------------------------

export function init(container, doc, scene, camera, renderer) {
  _doc = doc;
  _scene = scene;
  _renderer = renderer;

  // Camera
  const w = container.clientWidth || 800;
  const h = container.clientHeight || 600;
  _camera = new THREE.PerspectiveCamera(60, w / h, 0.5, 5000);
  _camera.position.set(0, 120, 200);
  _camera.lookAt(0, 0, 0);

  // Orbit rig
  _orbitRig = createOrbitRig(_camera, renderer.domElement, {
    target: new THREE.Vector3(0, 0, 0),
    maxDistance: 2000,
  });

  // Restore saved camera position if returning from 2D
  apply3d(_camera, _orbitRig.controls.target);

  // Gizmo — wire up drag interaction
  _gizmo = createTransformGizmo(scene, { size: 4 });

  // Apply transforms from gizmo drag to the selected group and write back to MapDoc
  _gizmo.onChange((type, delta) => {
    if (_selectedIndex === -1 || !_doc) return;
    const entry = _objectGroups.get(_selectedIndex);
    if (!entry) return;
    const group = entry.group;
    const obj = _doc.objects[_selectedIndex];
    if (!obj) return;

    if (type === 'translate') {
      group.position.x += delta.x;
      group.position.y += delta.y;
      group.position.z += delta.z;
      // Write back: Three.js x → physics x, Three.js z → physics y (north), Three.js y → physics z (up)
      updateObject(_doc, _selectedIndex, {
        x: group.position.x,
        y: -group.position.z,
        z: group.position.y,
      });
    } else if (type === 'rotate') {
      // Rotate about Y axis (yaw) — delta is radians
      group.rotation.y += delta;
      updateObject(_doc, _selectedIndex, { yaw: group.rotation.y });
    } else if (type === 'scale') {
      // Uniform scale — delta is a signed increment
      const newScale = Math.max(0.01, (obj.scale ?? 1) + delta);
      group.scale.setScalar(newScale);
      updateObject(_doc, _selectedIndex, { scale: newScale });
    }
  });

  // Add pointer drag to gizmo handles
  _wireGizmoDrag(renderer.domElement);

  // Re-attach the gizmo to a selection carried over from 2D (entering 3D).
  if (_selectedIndex >= 0 && _objectGroups.has(_selectedIndex)) {
    _gizmo.attach(_objectGroups.get(_selectedIndex).group);
  }

  return { dispose, setActive };
}

export function mount(container, doc, scene, camera, renderer) {
  init(container, doc, scene, camera, renderer);
  _addListeners(renderer.domElement);
  _active = true;
}

export function unmount() {
  // Persist camera state for the next 3D mount
  if (_camera && _orbitRig) {
    save3d(_camera, _orbitRig.controls.target);
  }
  if (_renderer) {
    _removeListeners(_renderer.domElement);
    _unwireGizmoDrag(_renderer.domElement);
  }
  _dragState = null;
  _active = false;
}

// ---------------------------------------------------------------------------
// Public: getCamera / update
// ---------------------------------------------------------------------------

export function getCamera() {
  return _camera;
}

export function update() {
  if (_orbitRig) _orbitRig.update();
  if (_gizmo) _gizmo.update();
}

// ---------------------------------------------------------------------------
// Public: clear all placed objects from scene
// ---------------------------------------------------------------------------

export function clearObjects(scene) {
  for (const { group } of _objectGroups.values()) {
    scene.remove(group);
  }
  _objectGroups.clear();
  _selectedIndex = -1;
  if (_gizmo) _gizmo.detach();
}

// ---------------------------------------------------------------------------
// Public: setActive
// ---------------------------------------------------------------------------

export function setActive(bool) {
  _active = bool;
}

// ---------------------------------------------------------------------------
// Public: setOrbitEnabled — let interaction.js pause orbit during painting
// ---------------------------------------------------------------------------

/**
 * Toggle whether LEFT-drag orbits the camera.
 *
 * When a paint tool is active we want left-drag to PAINT (handled by
 * interaction.js) and orbit/pan to remain available on the MIDDLE/RIGHT
 * buttons. Disabling the whole control (the old setOrbitEnabled) lost the
 * race against OrbitControls' own pointerdown listener AND killed right/middle
 * orbit too. Gating mouseButtons.LEFT is race-free: OrbitControls simply does
 * nothing on left-drag, so no camera rotation and no pointer capture fight.
 *
 * @param {boolean} enabled  true → left-drag orbits (select/object tools);
 *                           false → left-drag paints (height/water/zone tools)
 */
export function setLeftDragOrbit(enabled) {
  if (!_orbitRig) return;
  _orbitRig.controls.mouseButtons.LEFT = enabled ? THREE.MOUSE.ROTATE : null;
}

/**
 * Place an object at a world position.
 * Called by the 2D interaction layer when the 'object' tool is active.
 * Works without a mounted 3D scene — requires _scene and _doc to be set.
 *
 * @param {THREE.Vector3} position   world-space hit point
 * @param {import('./map-doc.js').MapDoc} doc
 * @param {THREE.Scene} scene
 * @returns {number | -1}  doc object index, or -1 on failure
 */
export function placeObjectAt(position, doc, scene) {
  _doc = doc;  // keep module ref current (2D placement path doesn't mount())
  const { getActiveGenerator } = _importPalette();
  const gen = getActiveGenerator();
  if (!gen) return -1;  // no generator selected

  // Apply snap: quantize XZ to grid spacing before writing to MapDoc.
  // Y is left as-is (terrain height already sampled at click point).
  const pt = position.clone ? position.clone() : { ...position };
  if (getState().snap && doc) snapToGrid(pt, doc);

  const docObj = {
    generator: gen.id,
    seed:      Math.floor(Math.random() * 65535),
    params:    {},
    x:  pt.x,
    y: -pt.z,   // Three.js z → physics y (north)
    z:  pt.y,   // Three.js y → physics z (up)
    yaw:   0,
    scale: 1,
  };

  const index = addObject(doc, docObj);
  // Spawn the visual. In 2D mode objects-3d.mount() was never called, so the
  // module-scope _scene is null — use the scene passed by the caller.
  const targetScene = _scene ?? scene;
  if (targetScene) {
    _spawnGroup(index, gen.fn, pt, targetScene);
  }
  return index;
}

/**
 * Scatter multiple objects of the active generator type at a set of pre-computed
 * world positions. Each point in `scatterPts` carries its own yaw + scale jitter.
 * Returns the array of new doc indices.
 *
 * @param {{ x:number, z:number, yaw:number, scale:number }[]} scatterPts
 * @param {number} groundY   Three.js world-Y to place objects at (terrain height)
 * @param {import('./map-doc.js').MapDoc} doc
 * @param {THREE.Scene} scene
 * @returns {number[]}  new doc indices
 */
export function scatterObjectsAt(scatterPts, groundY, doc, scene) {
  _doc = doc;
  const { getActiveGenerator: getGen } = _importPalette();
  const gen = getGen();
  if (!gen) return [];

  const indices = [];
  for (const pt of scatterPts) {
    const docObj = {
      generator: gen.id,
      seed:      Math.floor(Math.random() * 65535),
      params:    {},
      x:  pt.x,
      y: -pt.z,    // Three.js z → physics y (north)
      z:  groundY, // Three.js y → physics z (up)  — caller supplies terrain height
      yaw:   pt.yaw,
      scale: pt.scale,
    };

    const index = addObject(doc, docObj);
    const targetScene = _scene ?? scene;
    if (targetScene) {
      const pos = new THREE.Vector3(pt.x, groundY, pt.z);
      _spawnGroup(index, gen.fn, pos, targetScene);
      // Apply the per-point yaw + scale from scatter jitter
      const entry = _objectGroups.get(index);
      if (entry) {
        entry.group.rotation.y = pt.yaw;
        entry.group.scale.setScalar(pt.scale);
      }
    }
    indices.push(index);
  }
  return indices;
}

// Lazy import of palette to avoid circular dependency issues
let _paletteImport = null;
function _importPalette() {
  if (!_paletteImport) {
    // palette.js is a sibling module — import synchronously (already bundled)
    // We require the caller to pass getActiveGenerator as a parameter instead
    // to keep this module clean.  For now we use a deferred import pattern.
    // Because this runs in a browser/bundler environment, we use the cached ref.
    _paletteImport = { getActiveGenerator: () => null };
  }
  return _paletteImport;
}

/**
 * Register the palette accessor so placeObjectAt can retrieve the active generator.
 * Called by main.js after palette is built.
 * @param {{ getActiveGenerator: Function }} palette
 */
export function registerPalette(palette) {
  _paletteImport = palette;
}

/**
 * Public: re-spawn every object in the doc into the scene (e.g. after Load).
 * Clears existing visuals first. Restores each object's yaw + scale.
 * @param {import('./map-doc.js').MapDoc} doc
 * @param {THREE.Scene} scene
 */
export function spawnFromDoc(doc, scene) {
  clearObjects(scene);
  _doc = doc;
  if (!doc?.objects) return;
  doc.objects.forEach((o, i) => {
    const fn = generatorFn(o.generator) ?? (() => null);
    // MapDoc → Three.js: x=east, y(up)=o.z, z(north)=-o.y
    const pos = new THREE.Vector3(o.x, o.z, -o.y);
    _spawnGroup(i, fn, pos, scene);
    const entry = _objectGroups.get(i);
    if (entry) {
      entry.group.rotation.y = o.yaw ?? 0;
      entry.group.scale.setScalar(o.scale ?? 1);
    }
  });
}

// ---------------------------------------------------------------------------
// Private: event listeners
// ---------------------------------------------------------------------------

function _addListeners(domElement) {
  domElement.addEventListener('click', _onClick);
  domElement.addEventListener('keydown', _onKeyDown);
}

function _removeListeners(domElement) {
  domElement.removeEventListener('click', _onClick);
  domElement.removeEventListener('keydown', _onKeyDown);
}

// ---------------------------------------------------------------------------
// Private: gizmo drag wiring
// Adds pointerdown/move/up to the canvas so dragging a gizmo handle fires
// _gizmo._fireChange with the appropriate type + delta.
// ---------------------------------------------------------------------------

let _dragState = null; // null or { handle:'x'|'y'|'z'|'yaw'|'scale', startX, startY, prevX, prevY }

function _wireGizmoDrag(domElement) {
  domElement.addEventListener('pointerdown', _onGizmoPointerDown);
  domElement.addEventListener('pointermove', _onGizmoPointerMove);
  domElement.addEventListener('pointerup',   _onGizmoPointerUp);
}

function _unwireGizmoDrag(domElement) {
  domElement.removeEventListener('pointerdown', _onGizmoPointerDown);
  domElement.removeEventListener('pointermove', _onGizmoPointerMove);
  domElement.removeEventListener('pointerup',   _onGizmoPointerUp);
}

function _onGizmoPointerDown(e) {
  if (!_active || !_gizmo || _selectedIndex === -1) return;
  // Raycast against gizmo root children to detect which handle was hit
  if (!_camera) return;
  const ndc = ndcFromEvent(e, e.currentTarget ?? e.target);
  _raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), _camera);
  const hits = _raycaster.intersectObjects([_gizmo.root], true);
  if (hits.length === 0) return;

  // Walk up to find the named child of root
  let node = hits[0].object;
  let handle = null;
  // Identify axis by material color heuristic or ancestor
  // Walk up to root children (depth ≤ 2)
  for (let depth = 0; depth < 4 && node && node !== _gizmo.root; depth++) {
    const mat = node.material;
    if (mat) {
      const col = mat.color?.getHex?.() ?? -1;
      if (col === 0xff3333) { handle = 'x'; break; }
      if (col === 0x33ff33) { handle = 'y'; break; }
      if (col === 0x3399ff) { handle = 'z'; break; }
      if (col === 0xffff00) { handle = 'yaw'; break; }
      if (col === 0xffffff) { handle = 'scale'; break; }
    }
    node = node.parent;
  }
  if (!handle) return;

  // Capture pointer so we get move/up even when cursor leaves canvas
  e.currentTarget.setPointerCapture?.(e.pointerId);
  _dragState = { handle, prevX: e.clientX, prevY: e.clientY };
  // Disable orbit while dragging gizmo
  if (_orbitRig) _orbitRig.controls.enabled = false;
  e.stopPropagation();
}

function _onGizmoPointerMove(e) {
  if (!_dragState || !_gizmo) return;
  const dx = e.clientX - _dragState.prevX;
  const dy = e.clientY - _dragState.prevY;
  _dragState.prevX = e.clientX;
  _dragState.prevY = e.clientY;

  const TRANSLATE_SCALE = 0.5;  // world units per pixel
  const ROTATE_SCALE    = 0.01; // radians per pixel
  const SCALE_SCALE     = 0.005; // scale units per pixel

  const h = _dragState.handle;
  if (h === 'x') {
    _gizmo._fireChange('translate', new THREE.Vector3(dx * TRANSLATE_SCALE, 0, 0));
  } else if (h === 'y') {
    _gizmo._fireChange('translate', new THREE.Vector3(0, -dy * TRANSLATE_SCALE, 0));
  } else if (h === 'z') {
    _gizmo._fireChange('translate', new THREE.Vector3(0, 0, dy * TRANSLATE_SCALE));
  } else if (h === 'yaw') {
    _gizmo._fireChange('rotate', dx * ROTATE_SCALE);
  } else if (h === 'scale') {
    _gizmo._fireChange('scale', (dx - dy) * SCALE_SCALE);
  }
}

function _onGizmoPointerUp(e) {
  if (!_dragState) return;
  _dragState = null;
  if (_orbitRig) _orbitRig.controls.enabled = true;
  e.currentTarget?.releasePointerCapture?.(e.pointerId);
}

function _onClick(event) {
  if (!_active || !_camera || !_doc) return;
  const { tool } = getState();
  if (tool !== 'object' && tool !== 'select') return;

  const ndc = ndcFromEvent(event, event.currentTarget ?? event.target);
  _raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), _camera);

  // Collect all placed object groups for hit testing
  const groups = Array.from(_objectGroups.values()).map(v => v.group);

  // Test objects first
  const objHit = groups.length > 0
    ? _raycaster.intersectObjects(groups, true)
    : [];

  if (objHit.length > 0) {
    // Find which doc index owns the hit object
    let hitGroup = objHit[0].object;
    while (hitGroup.parent && hitGroup.userData.docIndex === undefined) {
      hitGroup = hitGroup.parent;
    }
    // Walk up to find the top-level group with docIndex
    let node = objHit[0].object;
    let docIndex = -1;
    while (node) {
      if (node.userData.docIndex !== undefined) {
        docIndex = node.userData.docIndex;
        break;
      }
      node = node.parent;
    }
    if (docIndex !== -1) {
      _selectObject(docIndex);
    }
    return;
  }

  // Test terrain
  const terrainTargets = _terrainMesh ? [_terrainMesh] : [];
  const terrainHit = terrainTargets.length > 0
    ? _raycaster.intersectObjects(terrainTargets, true)
    : [];

  if (tool === 'object' && terrainHit.length > 0) {
    const gen = getActiveGenerator();
    if (!gen) return;  // no generator selected

    const pt = terrainHit[0].point.clone();
    // Apply snap: quantize XZ to grid spacing; Y (height) stays as sampled from mesh.
    if (getState().snap && _doc) snapToGrid(pt, _doc);
    const docObj = {
      generator: gen.id,
      seed: Math.floor(Math.random() * 65535),
      params: {},
      x: pt.x,
      y: -pt.z,   // Three.js z → physics y (north)
      z: pt.y,    // Three.js y → physics z (up)
      yaw: 0,
      scale: 1,
    };

    const index = addObject(_doc, docObj);
    _spawnGroup(index, gen.fn, pt);
    _selectObject(index);
  }
}

function _onKeyDown(event) {
  if (!_active) return;

  // Ignore when typing in an input
  const tag = event.target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  switch (event.key.toUpperCase()) {
    case 'T':
      if (_gizmo) _gizmo.setMode('translate');
      break;
    case 'R':
      if (_gizmo) _gizmo.setMode('rotate');
      break;
    case 'S':
      if (_gizmo) _gizmo.setMode('scale');
      break;
    case 'DELETE':
    case 'BACKSPACE':
      _deleteSelected();
      break;
  }
}

// ---------------------------------------------------------------------------
// Private: helpers
// ---------------------------------------------------------------------------

function _spawnGroup(docIndex, generatorFn, position, scene = _scene) {
  let obj;
  let shapes = [];
  try {
    const record = _doc.objects[docIndex];
    const params = { ...record.params };
    if (record.generator === 'rocks') {
      const ground = makeGroundHSampler(_doc);
      const base = ground(record.x, -record.y);
      params.groundAt = (dx, dy) => ground(record.x + dx, -record.y - dy) - base;
    }
    const result = generatorFn(record.seed, params);
    shapes = result?.colliders ?? [];
    // World-asset generators return { group, colliders }; unwrap to the Object3D.
    obj = (result && result.isObject3D) ? result : result?.group;
    if (!obj) throw new Error('generator returned no Object3D');
  } catch (e) {
    console.warn('[objects-3d] generator failed:', e);
    // Fallback: tiny box so placement is visible
    obj = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0xff4400 }),
    );
  }

  const group = new THREE.Group();
  group.add(obj);
  group.position.copy(position);
  group.userData.docIndex = docIndex;
  group.userData.localColliders = shapes;

  // Mark all descendants for hit-testing
  group.traverse(child => { child.userData.docIndex = docIndex; });

  const targetScene = scene ?? _scene;
  if (!targetScene) {
    console.warn('[objects-3d] no scene to add object to');
    return;
  }
  targetScene.add(group);
  _objectGroups.set(docIndex, { group });
}

function _selectObject(docIndex) {
  _selectedIndex = docIndex;
  const entry = _objectGroups.get(docIndex);
  if (entry && _gizmo) {
    _gizmo.attach(entry.group);
  } else if (_gizmo && docIndex === -1) {
    _gizmo.detach();
  }
  _onSelectionChange?.(docIndex);
}

/**
 * Public: select an object by doc index (e.g. from the outliner). Attaches the
 * gizmo when a 3D scene is mounted; in 2D it just updates selection state.
 * Pass -1 to clear the selection.
 * @param {number} index
 */
export function selectObject(index) {
  _selectObject(index);
}

/**
 * Public: delete an object by doc index (e.g. from the outliner) and re-key the
 * remaining groups. Safe to call in 2D (no mounted scene uses the caller scene).
 * @param {number} index
 */
export function deleteObject(index) {
  _deleteAt(index);
}

/**
 * Public: frame the 3D orbit camera on a world point. No-op in 2D (the ortho
 * camera is owned by topdown.js / main.js).
 * @param {THREE.Vector3} worldPos
 */
export function focusOn(worldPos) {
  if (!_orbitRig || !_camera || !worldPos) return;
  _orbitRig.controls.target.copy(worldPos);
  // Pull the camera to a sensible distance along its current view direction.
  const dir = new THREE.Vector3().subVectors(_camera.position, worldPos);
  const dist = Math.min(Math.max(dir.length(), 30), 300);
  dir.setLength(dist);
  _camera.position.copy(worldPos).add(dir);
  _camera.lookAt(worldPos);
  _orbitRig.controls.update?.();
}

function _deleteSelected() {
  _deleteAt(_selectedIndex);
}

function _deleteAt(index) {
  if (index === -1 || !_doc) return;

  const entry = _objectGroups.get(index);
  if (entry) {
    (_scene ?? entry.group.parent)?.remove(entry.group);
    _objectGroups.delete(index);
  }

  if (_gizmo) _gizmo.detach();
  removeObject(_doc, index);

  // Re-key the remaining groups since removeObject shifts indices
  _rebuildIndexMap();
  _selectedIndex = -1;
  _onSelectionChange?.(-1);
}

/**
 * After a removeObject call, doc.objects indices shift for all items after
 * the removed one. Rebuild the Map accordingly.
 */
function _rebuildIndexMap() {
  const entries = Array.from(_objectGroups.entries());
  _objectGroups.clear();
  for (const [oldIndex, value] of entries) {
    // Find the group's new doc index by matching position
    const group = value.group;
    let newIndex = -1;
    for (let i = 0; i < _doc.objects.length; i++) {
      const o = _doc.objects[i];
      // Match by approximate position
      if (
        Math.abs(o.x - group.position.x) < 0.01 &&
        Math.abs(o.z - group.position.y) < 0.01
      ) {
        newIndex = i;
        break;
      }
    }
    if (newIndex !== -1) {
      group.userData.docIndex = newIndex;
      group.traverse(child => { child.userData.docIndex = newIndex; });
      _objectGroups.set(newIndex, value);
    }
  }
}

// ---------------------------------------------------------------------------
// Public: dispose
// ---------------------------------------------------------------------------

export function dispose() {
  unmount();
  if (_gizmo) { _gizmo.dispose(); _gizmo = null; }
  if (_orbitRig) { _orbitRig.dispose(); _orbitRig = null; }
}
