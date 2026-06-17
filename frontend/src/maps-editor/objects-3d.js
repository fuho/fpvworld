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
import { getActiveGenerator } from './palette.js';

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

// ---------------------------------------------------------------------------
// Public: set terrain mesh reference (shared with topdown.js)
// ---------------------------------------------------------------------------

export function setTerrainMesh(mesh) {
  _terrainMesh = mesh;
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

  // Gizmo (visual only — drag is a future task)
  _gizmo = createTransformGizmo(scene, { size: 4 });

  return { dispose, setActive };
}

export function mount(container, doc, scene, camera, renderer) {
  init(container, doc, scene, camera, renderer);
  _addListeners(renderer.domElement);
  _active = true;
}

export function unmount() {
  if (_renderer) _removeListeners(_renderer.domElement);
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

function _onClick(event) {
  if (!_active || !_camera || !_doc) return;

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
    while (hitGroup.parent && !hitGroup.userData.docIndex !== undefined) {
      if (hitGroup.userData.docIndex !== undefined) break;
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

  if (terrainHit.length > 0) {
    const gen = getActiveGenerator();
    if (!gen) return;  // no generator selected

    const pt = terrainHit[0].point;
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

function _spawnGroup(docIndex, generatorFn, position) {
  let mesh;
  try {
    mesh = generatorFn(docIndex);  // seed = docIndex for reproducibility
  } catch (e) {
    console.warn('[objects-3d] generator failed:', e);
    // Fallback: tiny box so placement is visible
    mesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0xff4400 }),
    );
  }

  const group = new THREE.Group();
  group.add(mesh);
  group.position.copy(position);
  group.userData.docIndex = docIndex;

  // Mark all descendants for hit-testing
  group.traverse(child => { child.userData.docIndex = docIndex; });

  _scene.add(group);
  _objectGroups.set(docIndex, { group });
}

function _selectObject(docIndex) {
  _selectedIndex = docIndex;
  const entry = _objectGroups.get(docIndex);
  if (entry && _gizmo) {
    _gizmo.attach(entry.group);
  }
}

function _deleteSelected() {
  if (_selectedIndex === -1 || !_doc) return;

  const entry = _objectGroups.get(_selectedIndex);
  if (entry) {
    _scene.remove(entry.group);
    _objectGroups.delete(_selectedIndex);
  }

  if (_gizmo) _gizmo.detach();
  removeObject(_doc, _selectedIndex);

  // Re-key the remaining groups since removeObject shifts indices
  _rebuildIndexMap();
  _selectedIndex = -1;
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
