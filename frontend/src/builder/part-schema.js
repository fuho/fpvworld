/**
 * builder/part-schema.js — Parametric drone part definitions.
 *
 * Each part type is a plain-object factory (no classes).
 * Parts expose:
 *   type        : string from PART_TYPES
 *   params      : type-specific param object (as passed in)
 *   mountPoints : array of { id, pos:[x,y,z], kind }
 *   massG       : number (grams)
 *   meshFactory : (params) => THREE.Group
 *   colliders   : (params) => array of {type,center,half?/radius?}
 */

import * as THREE from 'three';
import { MAT, mesh } from '../assets/_kit.js';

// ---------------------------------------------------------------------------
// Part type constants
// ---------------------------------------------------------------------------

export const PART_TYPES = {
  FRAME: 'frame',
  ARM: 'arm',
  CAMERA_HOOD: 'camera_hood',
  BATTERY: 'battery',
  FOOT: 'foot',
};

// ---------------------------------------------------------------------------
// Mount-point compatibility table
// which socket kind accepts which part type
// ---------------------------------------------------------------------------

export const MOUNT_COMPAT = {
  arm_socket:  'arm',
  cam_slot:    'camera_hood',
  tray:        'battery',
  motor_mount: 'foot',
  arm_tip:     'foot',
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const COS45 = Math.cos(Math.PI / 4);

// ---------------------------------------------------------------------------
// Frame
// ---------------------------------------------------------------------------

function _frameMountPoints(params) {
  const { wheelbase_m } = params;
  const r = (wheelbase_m / 2) * COS45;

  // 4 arm sockets at the diagonal corners (x/z plane, y=0)
  const armSockets = [
    { id: 'arm_fl', pos: [ r, 0,  r], kind: 'arm_socket' },
    { id: 'arm_fr', pos: [ r, 0, -r], kind: 'arm_socket' },
    { id: 'arm_rl', pos: [-r, 0,  r], kind: 'arm_socket' },
    { id: 'arm_rr', pos: [-r, 0, -r], kind: 'arm_socket' },
  ];

  return [
    ...armSockets,
    { id: 'cam_slot', pos: [wheelbase_m * 0.3, 0.01, 0], kind: 'cam_slot' },
    { id: 'tray',     pos: [0, -0.005, 0],                kind: 'tray' },
  ];
}

function _frameMeshFactory(params) {
  const { wheelbase_m } = params;
  const g = new THREE.Group();

  // Main body plate
  const bodyW = wheelbase_m * 0.4;
  const bodyGeo = new THREE.BoxGeometry(bodyW, 0.004, bodyW * 0.7);
  g.add(mesh(bodyGeo, MAT.metalDark, 0, 0, 0));

  // 4 arm stubs showing socket locations
  const r = (wheelbase_m / 2) * COS45;
  const stubLen = wheelbase_m * 0.1;
  const positions = [
    [ r, 0,  r],
    [ r, 0, -r],
    [-r, 0,  r],
    [-r, 0, -r],
  ];
  for (const [px, py, pz] of positions) {
    const stubGeo = new THREE.CylinderGeometry(0.003, 0.003, stubLen, 6);
    const stub = new THREE.Mesh(stubGeo, MAT.metalDark);
    stub.position.set(px, py, pz);
    stub.rotation.z = Math.PI / 2;
    g.add(stub);
  }

  return g;
}

function _frameColliders(params) {
  const { wheelbase_m } = params;
  const hw = wheelbase_m * 0.2;
  return [
    { type: 'box', center: [0, 0, 0], half: [hw, 0.003, hw * 0.7] },
  ];
}

// ---------------------------------------------------------------------------
// Arm
// ---------------------------------------------------------------------------

function _armMountPoints(params) {
  const { length_m } = params;
  return [
    { id: 'motor_tip', pos: [length_m, 0, 0], kind: 'arm_tip' },
  ];
}

function _armMeshFactory(params) {
  const { length_m } = params;
  const g = new THREE.Group();
  const geo = new THREE.CylinderGeometry(0.003, 0.003, length_m, 8);
  const m = new THREE.Mesh(geo, MAT.metal);
  // Cylinder is along Y by default; rotate to lie along X
  m.rotation.z = Math.PI / 2;
  m.position.set(length_m / 2, 0, 0);
  g.add(m);
  return g;
}

function _armColliders(params) {
  const { length_m } = params;
  return [
    { type: 'capsule', a: [0, 0, 0], b: [length_m, 0, 0], radius: 0.003 },
  ];
}

// ---------------------------------------------------------------------------
// Camera hood
// ---------------------------------------------------------------------------

function _cameraHoodMountPoints(_params) {
  return [];
}

function _cameraHoodMeshFactory(params) {
  const { angle_deg } = params;
  const g = new THREE.Group();

  const angleRad = (angle_deg * Math.PI) / 180;
  const w = 0.025;
  const h = 0.020;
  const d = 0.015;

  // Body box
  const bodyGeo = new THREE.BoxGeometry(w, h, d);
  g.add(mesh(bodyGeo, MAT.glassDark, 0, 0, 0));

  // Wedge suggestion: a small cone rotated forward
  const coneGeo = new THREE.ConeGeometry(w * 0.4, h * 0.6, 6);
  const cone = new THREE.Mesh(coneGeo, MAT.glassDark);
  cone.rotation.z = -Math.PI / 2 + angleRad;
  cone.position.set(w * 0.5, 0, 0);
  g.add(cone);

  return g;
}

function _cameraHoodColliders(_params) {
  return [
    { type: 'box', center: [0, 0, 0], half: [0.015, 0.012, 0.010] },
  ];
}

// ---------------------------------------------------------------------------
// Battery
// ---------------------------------------------------------------------------

function _batteryMountPoints(_params) {
  return [];
}

function _batteryMeshFactory(params) {
  const { cell_count, capacity_mah } = params;
  // Scale box with cell count / capacity
  const len = 0.02 + cell_count * 0.008;
  const w   = 0.035;
  const h   = 0.018;

  const g = new THREE.Group();
  const geo = new THREE.BoxGeometry(len, h, w);
  g.add(mesh(geo, MAT.metalDark, 0, 0, 0));
  return g;
}

function _batteryColliders(params) {
  const { cell_count } = params;
  const len = 0.02 + cell_count * 0.008;
  return [
    { type: 'box', center: [0, 0, 0], half: [len / 2, 0.009, 0.0175] },
  ];
}

// ---------------------------------------------------------------------------
// Foot
// ---------------------------------------------------------------------------

function _footMountPoints(_params) {
  return [];
}

function _footMeshFactory(params) {
  const { height_m } = params;
  const g = new THREE.Group();
  const geo = new THREE.CylinderGeometry(0.003, 0.004, height_m, 6);
  g.add(mesh(geo, MAT.metalDark, 0, -height_m / 2, 0));
  return g;
}

function _footColliders(params) {
  const { height_m } = params;
  return [
    { type: 'sphere', center: [0, -height_m / 2, 0], radius: 0.004 },
  ];
}

// ---------------------------------------------------------------------------
// Default params per type
// ---------------------------------------------------------------------------

export const DEFAULT_PARAMS = {
  frame: { wheelbase_m: 0.232, arm_length_m: 0.116, weight_g: 126.6 },
  arm:   { length_m: 0.116, weight_g: 15 },
  camera_hood: { angle_deg: 30, weight_g: 8 },
  battery: { cell_count: 6, capacity_mah: 1300, c_rating: 120, weight_g: 200 },
  foot: { height_m: 0.01, weight_g: 2 },
};

// ---------------------------------------------------------------------------
// createPart — public factory
// ---------------------------------------------------------------------------

export function createPart(type, params) {
  const merged = { ...(DEFAULT_PARAMS[type] ?? {}), ...params };

  let mountPoints, massG, meshFactory, colliders;

  switch (type) {
    case PART_TYPES.FRAME:
      mountPoints  = _frameMountPoints(merged);
      massG        = merged.weight_g;
      meshFactory  = (p) => _frameMeshFactory({ ...(DEFAULT_PARAMS.frame), ...p });
      colliders    = (p) => _frameColliders({ ...(DEFAULT_PARAMS.frame), ...p });
      break;

    case PART_TYPES.ARM:
      mountPoints  = _armMountPoints(merged);
      massG        = merged.weight_g;
      meshFactory  = (p) => _armMeshFactory({ ...(DEFAULT_PARAMS.arm), ...p });
      colliders    = (p) => _armColliders({ ...(DEFAULT_PARAMS.arm), ...p });
      break;

    case PART_TYPES.CAMERA_HOOD:
      mountPoints  = _cameraHoodMountPoints(merged);
      massG        = merged.weight_g;
      meshFactory  = (p) => _cameraHoodMeshFactory({ ...(DEFAULT_PARAMS.camera_hood), ...p });
      colliders    = (p) => _cameraHoodColliders({ ...(DEFAULT_PARAMS.camera_hood), ...p });
      break;

    case PART_TYPES.BATTERY:
      mountPoints  = _batteryMountPoints(merged);
      massG        = merged.weight_g;
      meshFactory  = (p) => _batteryMeshFactory({ ...(DEFAULT_PARAMS.battery), ...p });
      colliders    = (p) => _batteryColliders({ ...(DEFAULT_PARAMS.battery), ...p });
      break;

    case PART_TYPES.FOOT:
      mountPoints  = _footMountPoints(merged);
      massG        = merged.weight_g;
      meshFactory  = (p) => _footMeshFactory({ ...(DEFAULT_PARAMS.foot), ...p });
      colliders    = (p) => _footColliders({ ...(DEFAULT_PARAMS.foot), ...p });
      break;

    default:
      throw new Error(`[part-schema] Unknown part type: "${type}"`);
  }

  return {
    type,
    params: merged,
    mountPoints,
    massG,
    meshFactory,
    colliders,
  };
}
