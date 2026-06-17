/**
 * interaction.js — Unified pointer→terrain raycast for the Map Editor.
 *
 * Replaces topdown.js's naive container-listener + clamp model.
 *
 * Key guarantees:
 *   - Uses THREE.Raycaster against the terrain mesh; never clamps out-of-bounds.
 *     If the ray misses the terrain, nothing happens.
 *   - Guards against UI panels: pointer events whose target has [data-editor-ui]
 *     on itself or any ancestor are ignored.
 *   - Works identically in both 2D (OrthographicCamera) and 3D (PerspectiveCamera).
 *   - Applies the active brush (height raise/lower/flatten, zone paint, water carve)
 *     using the pure helpers re-exported from topdown.js.
 *   - Emits cursor position for the brush-cursor overlay and status bar.
 *
 * Usage:
 *   import { mountInteraction, unmountInteraction } from './interaction.js';
 *
 *   // camera can be Orthographic or Perspective — same API
 *   const iface = mountInteraction(canvas, doc, scene, terrainMesh, camera, onDocChanged);
 *   iface.updateCamera(newCamera);  // call on mode switch
 *   iface.updateDoc(newDoc);        // call after New/Load
 *   unmountInteraction();
 */

import * as THREE from 'three';
import { getState, subscribe } from './editor-state.js';
import {
  applyHeightBrush,
  applyZoneBrush,
  applyWaterCarve,
} from './topdown.js';

// ---------------------------------------------------------------------------
// Module-scope state
// ---------------------------------------------------------------------------

let _canvas    = null;
let _doc       = null;
let _camera    = null;
let _terrain   = null;  // THREE.Mesh — the terrain surface
let _onChanged = null;  // (doc, dirtyBounds?) => void
let _painting  = false;
let _rightDrag = false;
let _listeners = [];    // { el, type, fn, opts? } for cleanup
let _unsub     = null;  // unsubscribe from editor-state
let _onCursor  = null;  // optional (col, row, hit) => void cursor callback

const _rc = new THREE.Raycaster();

// ---------------------------------------------------------------------------
// Public
// ---------------------------------------------------------------------------

/**
 * @param {HTMLCanvasElement|HTMLElement} canvas   The renderer canvas / container
 * @param {MapDoc}           doc
 * @param {THREE.Scene}      scene                 (unused directly, kept for parity)
 * @param {THREE.Mesh}       terrainMesh
 * @param {THREE.Camera}     camera
 * @param {Function}         onDocChanged          (doc, dirtyBounds?) => void
 * @param {object}           [opts]
 * @param {Function}         [opts.onCursor]       (col, row, worldHit|null) => void
 * @returns {{ updateCamera, updateDoc, updateTerrain, dispose }}
 */
export function mountInteraction(canvas, doc, scene, terrainMesh, camera, onDocChanged, opts = {}) {
  // Tear down any previous instance
  unmountInteraction();

  _canvas    = canvas;
  _doc       = doc;
  _camera    = camera;
  _terrain   = terrainMesh;
  _onChanged = onDocChanged;
  _onCursor  = opts.onCursor ?? null;

  // Prevent browser context menu so right-drag works
  function onContextMenu(e) { e.preventDefault(); }

  function onPointerDown(e) {
    if (_isUiTarget(e.target)) return;
    _rightDrag = e.button === 2;
    _painting = true;
    _handlePointer(e);
  }

  function onPointerMove(e) {
    const hit = _raycastHit(e);
    if (_onCursor) {
      if (hit) {
        const { col, row } = _worldToGrid(hit.point);
        _onCursor(col, row, hit.point);
      } else {
        _onCursor(null, null, null);
      }
    }
    if (_painting) _handlePointer(e, hit);
  }

  function onPointerUp()     { _painting = false; _rightDrag = false; }
  function onPointerLeave()  { _painting = false; _rightDrag = false; _onCursor?.(null, null, null); }

  const el = _canvas;
  _listen(el, 'pointerdown',   onPointerDown);
  _listen(el, 'pointermove',   onPointerMove);
  _listen(el, 'pointerup',     onPointerUp);
  _listen(el, 'pointerleave',  onPointerLeave);
  _listen(el, 'contextmenu',   onContextMenu);

  // Watch for snap changes (no-op for now; snap affects object placement in Phase 2b)
  _unsub = subscribe(() => { /* state drives paint logic inline */ });

  return {
    /** Swap the active camera (called on 2D↔3D toggle). */
    updateCamera(cam) { _camera = cam; },
    /** Swap the active doc (called after New/Load). */
    updateDoc(doc)    { _doc = doc; },
    /** Swap the terrain mesh (called after rebuild). */
    updateTerrain(m)  { _terrain = m; },
    /** Full cleanup. */
    dispose: unmountInteraction,
  };
}

/**
 * Remove all listeners installed by mountInteraction.
 */
export function unmountInteraction() {
  for (const { el, type, fn, opts } of _listeners) {
    el.removeEventListener(type, fn, opts);
  }
  _listeners = [];
  if (_unsub) { _unsub(); _unsub = null; }
  _canvas    = null;
  _doc       = null;
  _camera    = null;
  _terrain   = null;
  _onChanged = null;
  _painting  = false;
  _rightDrag = false;
  _onCursor  = null;
}

// ---------------------------------------------------------------------------
// Pure helpers (exported for unit tests — no DOM dependency)
// ---------------------------------------------------------------------------

/**
 * Convert an NDC {x,y} + terrain-mesh hit into a grid (col, row).
 * Returns null if terrainMesh or camera is absent.
 *
 * @param {THREE.Vector3} worldPoint   intersection point in world space
 * @param {object}        doc          MapDoc (needs cols, rows, width_m, height_m, origin*)
 * @returns {{ col: number, row: number }}
 */
export function worldToGrid(worldPoint, doc) {
  // Grid spans width_m in X and height_m in Z, centred at origin (or doc.origin if set)
  const ox = doc.origin_x ?? 0;
  const oz = doc.origin_z ?? 0;
  const col = Math.round(((worldPoint.x - ox) / doc.width_m  + 0.5) * (doc.cols - 1));
  const row = Math.round(((worldPoint.z - oz) / doc.height_m + 0.5) * (doc.rows - 1));
  return {
    col: Math.max(0, Math.min(doc.cols - 1, col)),
    row: Math.max(0, Math.min(doc.rows - 1, row)),
  };
}

/**
 * Perform a raycaster hit test against a terrain mesh given NDC coords.
 * Returns the THREE.Intersection or null.
 *
 * @param {{ x: number, y: number }} ndc     Normalised device coordinates
 * @param {THREE.Camera}             camera
 * @param {THREE.Mesh}               mesh
 * @param {THREE.Raycaster}          [rc]    optional pre-created raycaster
 * @returns {THREE.Intersection | null}
 */
export function raycastTerrain(ndc, camera, mesh, rc) {
  if (!camera || !mesh) return null;
  const raycaster = rc ?? new THREE.Raycaster();
  raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
  const hits = raycaster.intersectObject(mesh, false);
  return hits.length > 0 ? hits[0] : null;
}

/**
 * Compute dirty brush bounds for a given hit (same logic as topdown.brushBounds).
 * Pure function, no side effects.
 */
export function brushBounds(doc, col, row, radius) {
  return {
    colMin: Math.max(0, Math.floor(col - radius)),
    colMax: Math.min(doc.cols - 1, Math.ceil(col + radius)),
    rowMin: Math.max(0, Math.floor(row - radius)),
    rowMax: Math.min(doc.rows - 1, Math.ceil(row + radius)),
  };
}

// ---------------------------------------------------------------------------
// Private helpers
// ---------------------------------------------------------------------------

/** Returns true when the event target is inside an editor UI panel. */
function _isUiTarget(target) {
  let el = target;
  while (el) {
    if (el.dataset?.editorUi) return true;
    el = el.parentElement;
  }
  return false;
}

function _ndcFromEvent(e) {
  const rect = _canvas.getBoundingClientRect();
  return {
    x:  ((e.clientX - rect.left) / rect.width)  * 2 - 1,
    y: -((e.clientY - rect.top)  / rect.height) * 2 + 1,
  };
}

function _raycastHit(e) {
  if (!_camera || !_terrain) return null;
  const ndc = _ndcFromEvent(e);
  return raycastTerrain(ndc, _camera, _terrain, _rc);
}

function _worldToGrid(pt) {
  return worldToGrid(pt, _doc);
}

function _handlePointer(e, cachedHit) {
  const { tool } = getState();
  if (tool === 'select' || tool === 'object') return;
  if (!_isUiTarget(e.target)) {
    const hit = cachedHit ?? _raycastHit(e);
    if (!hit) return;  // missed terrain — do nothing
    _paint(hit.point);
  }
}

function _paint(worldPoint) {
  const { tool, brushRadius, brushStrength, zone } = getState();
  const { col, row } = _worldToGrid(worldPoint);
  const bounds = brushBounds(_doc, col, row, brushRadius);

  if (tool === 'height') {
    const mode = _rightDrag ? 'lower' : 'raise';
    applyHeightBrush(_doc, col, row, brushRadius, brushStrength, mode);
  } else if (tool === 'water') {
    applyWaterCarve(_doc, col, row, brushRadius, _doc.water_level_m);
  } else if (tool === 'zone') {
    applyZoneBrush(_doc, col, row, brushRadius, zone);
  }

  _onChanged?.(_doc, bounds);
}

function _listen(el, type, fn, opts) {
  el.addEventListener(type, fn, opts);
  _listeners.push({ el, type, fn, opts });
}
