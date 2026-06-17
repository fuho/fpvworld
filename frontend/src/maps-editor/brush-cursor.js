/**
 * brush-cursor.js — Visual brush ring following the pointer on the terrain.
 *
 * Shows a ring/disc at the raycast hit point sized to brushRadius.
 * Works in both 2D (orthographic) and 3D (perspective) views.
 * Hidden for the 'select' and 'object' tools.
 *
 * Usage:
 *   import { createBrushCursor, disposeBrushCursor } from './brush-cursor.js';
 *
 *   const cursor = createBrushCursor(scene);
 *   // Each frame / on pointer move:
 *   cursor.update(worldHitPoint, radiusInGridCells, spacingM, visible);
 *   // On cleanup:
 *   cursor.dispose();
 */

import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const RING_SEGMENTS = 64;
const RING_TUBE     = 0.04;   // thin tube, looks good in both views
const RING_COLOR    = 0x19f0a5;
const RING_OPACITY  = 0.85;
const DISC_COLOR    = 0x19f0a5;
const DISC_OPACITY  = 0.08;

// Slight vertical offset so the ring sits just above terrain, not clipping
const Y_OFFSET = 0.15;

// ---------------------------------------------------------------------------
// Public
// ---------------------------------------------------------------------------

/**
 * Create a brush cursor in `scene`.
 * @param {THREE.Scene} scene
 * @returns {{ update, setVisible, dispose }}
 */
export function createBrushCursor(scene) {
  // Outer ring (torus)
  const ringGeo = new THREE.TorusGeometry(1, RING_TUBE, 6, RING_SEGMENTS);
  const ringMat = new THREE.MeshBasicMaterial({
    color:       RING_COLOR,
    opacity:     RING_OPACITY,
    transparent: true,
    depthTest:   false,
    depthWrite:  false,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = Math.PI / 2;  // lay flat in XZ plane
  ring.renderOrder = 998;

  // Inner disc (circle fill — helps visibility in 2D top-down)
  const discGeo = new THREE.CircleGeometry(1, RING_SEGMENTS);
  const discMat = new THREE.MeshBasicMaterial({
    color:       DISC_COLOR,
    opacity:     DISC_OPACITY,
    transparent: true,
    side:        THREE.DoubleSide,
    depthTest:   false,
    depthWrite:  false,
  });
  const disc = new THREE.Mesh(discGeo, discMat);
  disc.rotation.x = -Math.PI / 2;  // lay flat
  disc.renderOrder = 997;

  const group = new THREE.Group();
  group.add(ring, disc);
  group.visible = false;
  group.renderOrder = 997;
  scene.add(group);

  let _lastColor = RING_COLOR;

  /**
   * Update cursor position and size.
   *
   * @param {THREE.Vector3|null} worldPos   terrain hit point; null hides cursor
   * @param {number}             radiusCells brush radius in grid cells
   * @param {number}             spacingM    doc.spacing_m (cells to metres)
   * @param {boolean}            [show]      override visibility (default true when worldPos is not null)
   * @param {number}             [color]     ring/disc colour (hex) — feedback for the active tool
   */
  function update(worldPos, radiusCells, spacingM, show, color) {
    if (!worldPos || show === false) {
      group.visible = false;
      return;
    }
    if (color !== undefined && color !== _lastColor) {
      _lastColor = color;
      ringMat.color.setHex(color);
      discMat.color.setHex(color);
    }
    const radiusM = radiusCells * spacingM;
    group.position.set(worldPos.x, worldPos.y + Y_OFFSET, worldPos.z);
    group.scale.setScalar(radiusM);
    group.visible = true;
  }

  /** Force visibility on/off without position update. */
  function setVisible(v) {
    group.visible = !!v;
  }

  /** Remove from scene and free GPU resources. */
  function dispose() {
    scene.remove(group);
    ringGeo.dispose();
    ringMat.dispose();
    discGeo.dispose();
    discMat.dispose();
  }

  return { update, setVisible, dispose };
}
