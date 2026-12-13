// world-materials.js — shared material constants for world layout scenes.
//
// Extracted from world-layout.js (Phase B of T3 refactor). All constants were
// previously private to that module; they are now centralised here so
// bando-layout, canyon-layout, and any future layout can share them without
// duplication.
//
// Back-compat: world-layout.js re-exports everything from this module, so
// existing importers that happen to grab these symbols from world-layout.js
// continue to work without change.

import * as THREE from 'three';

// Roads/markings/water are decals draped a few cm over the terrain. Their tiny
// vertical lift falls below the depth buffer's resolution once the drone is high
// and far, so they z-fight the ground and shimmer as the camera moves. A negative
// polygon offset biases them toward the camera in *depth-buffer* units — which
// the GL formula scales by the local depth resolution, so the bias stays
// effective at any distance — pinning them reliably in front of the terrain.
// Markings get a stronger offset so they keep winning over the road beneath them.
export function drapeOffset(mat, factor = -1, units = -1) {
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = factor;
  mat.polygonOffsetUnits = units;
  return mat;
}

// Darker asphalt so roads read clearly from 30-100 m altitude.
export const ROAD_MAT = drapeOffset(new THREE.MeshLambertMaterial({ color: 0x3a3830 }));
export const LANE_MAT = drapeOffset(new THREE.MeshLambertMaterial({ color: 0x4a453c }));
// Weathered gravel/dirt verge flanking asphalt roads so edges blend naturally.
export const ROAD_SHOULDER_MAT = drapeOffset(new THREE.MeshLambertMaterial({ color: 0x7c725e }), -0.5, -0.5);
// Centre-line dashes and edge striping: bright enough to see at altitude.
export const ROAD_MARK_MAT = drapeOffset(new THREE.MeshLambertMaterial({ color: 0xf0e060 }), -2, -2);
export const ROAD_EDGE_MAT = drapeOffset(new THREE.MeshLambertMaterial({ color: 0xe8e8d0 }), -2, -2);
// Matches the renderer's sea plane so river and lakes read as one water body.
export const RIVER_MAT = drapeOffset(new THREE.MeshLambertMaterial({ color: 0x2e6f9e, transparent: true, opacity: 0.82 }));
export const PLINTH_MAT = new THREE.MeshLambertMaterial({ color: 0x9a958b });
