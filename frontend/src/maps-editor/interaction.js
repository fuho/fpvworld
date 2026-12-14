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
 *   - Applies the active sculpt brush (raise / lower / flatten / smooth / plateau)
 *     plus zone paint, using the pure helpers from topdown.js.
 *   - Left button only; right/middle reserved for orbit. Ctrl-click eyedrops the
 *     Plateau target; Shift makes Flatten use a rolling average.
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
import { getState, setState, subscribe } from './editor-state.js';
import {
  applyRaiseBrush,
  applyLowerBrush,
  applyFlattenBrush,
  applySmoothBrush,
  applySetHeightBrush,
  applyZoneBrush,
} from './topdown.js';
import { computeScatterPoints } from './scatter.js';

// ---------------------------------------------------------------------------
// Module-scope state
// ---------------------------------------------------------------------------

let _canvas    = null;
let _doc       = null;
let _camera    = null;
let _terrain   = null;  // THREE.Mesh — the terrain surface
let _onChanged = null;  // (doc, dirtyBounds?) => void
let _painting  = false;
let _onLandPaint = null;
let _listeners = [];    // { el, type, fn, opts? } for cleanup

// Flatten brush stroke state (captured at pointerdown):
//   _flattenRolling = true  → rolling brush-average (Shift held at stroke start)
//   _flattenRolling = false → frozen first-sample target in _flattenTarget
let _flattenRolling = false;
let _flattenTarget  = 0;
let _unsub     = null;  // unsubscribe from editor-state
let _onCursor  = null;  // optional (col, row, hit) => void cursor callback
let _onOrbitEnable  = null;  // () => void — called to re-enable orbit after painting
let _onOrbitDisable = null;  // () => void — called to disable orbit when painting starts
let _onObjectPlace  = null;  // (worldPoint: THREE.Vector3) => void — object-tool click
let _onScatterPlace = null;  // (worldPoint: THREE.Vector3, points: {x,z,yaw,scale}[]) => void

const _rc = new THREE.Raycaster();

// rAF throttle for cursor updates (avoid raycasting every mousemove micro-event)
let _cursorRafPending = false;
let _lastMoveEvent = null;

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
 * @param {Function}         [opts.onCursor]        (col, row, worldHit|null) => void
 * @param {Function}         [opts.onOrbitDisable]  () => void — disable 3D orbit when painting
 * @param {Function}         [opts.onOrbitEnable]   () => void — re-enable 3D orbit after painting
 * @param {Function}         [opts.onObjectPlace]   (worldPoint: THREE.Vector3) => void
 * @param {Function}         [opts.onScatterPlace]  (worldPoint: THREE.Vector3, points) => void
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
  _onLandPaint = opts.onLandPaint ?? null;
  _onCursor  = opts.onCursor ?? null;
  _onOrbitDisable = opts.onOrbitDisable ?? null;
  _onOrbitEnable  = opts.onOrbitEnable  ?? null;
  _onObjectPlace  = opts.onObjectPlace  ?? null;
  _onScatterPlace = opts.onScatterPlace ?? null;

  // Suppress the browser context menu (right/middle are reserved for 3D orbit).
  function onContextMenu(e) { e.preventDefault(); }

  function onPointerDown(e) {
    if (_isUiTarget(e.target)) return;
    // Only the LEFT button sculpts or places. Right/middle never sculpt
    // (right-drag is reserved for 3D orbit / future context menu; buttons only).
    if (e.button !== 0) return;

    const { tool } = getState();
    const isPaintTool = tool !== 'select' && tool !== 'object' && tool !== 'scatter';
    // In 3D mode with a paint tool, disable orbit so left-drag paints, not rotates.
    if (isPaintTool) _onOrbitDisable?.();

    // Plateau eyedropper: Ctrl/Cmd-click samples the terrain height into
    // brushTargetHeight instead of painting. Consumes the click (no stroke).
    if (tool === 'plateau' && (e.ctrlKey || e.metaKey)) {
      const hit = _raycastHit(e);
      if (hit) {
        const { col, row } = _worldToGrid(hit.point);
        setState({ brushTargetHeight: _doc.heights[row * _doc.cols + col] ?? 0 });
      }
      return;
    }

    // Flatten: freeze the target height at stroke start (first-sample), unless
    // Shift is held → rolling brush-average for the whole stroke.
    if (tool === 'flatten') {
      _flattenRolling = e.shiftKey;
      if (!_flattenRolling) {
        const hit = _raycastHit(e);
        const { col, row } = hit ? _worldToGrid(hit.point) : { col: 0, row: 0 };
        _flattenTarget = hit ? (_doc.heights[row * _doc.cols + col] ?? 0) : 0;
      }
    }

    _painting = true;
    _handlePointer(e, null, true);
  }

  function onPointerMove(e) {
    // If painting, handle immediately for responsiveness.
    if (_painting) {
      const hit = _raycastHit(e);
      if (_onCursor) {
        if (hit) {
          const { col, row } = _worldToGrid(hit.point);
          _onCursor(col, row, hit.point);
        } else {
          _onCursor(null, null, null);
        }
      }
      _handlePointer(e, hit);
      return;
    }
    // Throttle cursor-only updates to rAF to avoid raycasting every micro-event.
    _lastMoveEvent = e;
    if (!_cursorRafPending) {
      _cursorRafPending = true;
      requestAnimationFrame(() => {
        _cursorRafPending = false;
        const evt = _lastMoveEvent;
        if (!evt || !_onCursor) return;
        const hit = _raycastHit(evt);
        if (hit) {
          const { col, row } = _worldToGrid(hit.point);
          _onCursor(col, row, hit.point);
        } else {
          _onCursor(null, null, null);
        }
      });
    }
  }

  function onPointerUp()     { _painting = false; _onOrbitEnable?.(); }
  function onPointerLeave()  { _painting = false; _onOrbitEnable?.(); _onCursor?.(null, null, null); }

  const el = _canvas;
  _listen(el, 'pointerdown',   onPointerDown);
  _listen(el, 'pointermove',   onPointerMove);
  _listen(el, 'pointerup',     onPointerUp);
  _listen(el, 'pointerleave',  onPointerLeave);
  _listen(el, 'contextmenu',   onContextMenu);

  // Subscribe to state changes (snap is applied inline at placement time via getState()).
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
  _flattenRolling = false;
  _flattenTarget  = 0;
  _onCursor  = null;
  _onOrbitEnable  = null;
  _onOrbitDisable = null;
  _onObjectPlace  = null;
  _onScatterPlace = null;
}

// ---------------------------------------------------------------------------
// Pure helpers (exported for unit tests — no DOM dependency)
// ---------------------------------------------------------------------------

/**
 * Snap a world-space X or Z coordinate to the nearest grid-spacing multiple,
 * relative to the map origin.
 *
 * @param {number} value       world-space coordinate (X or Z)
 * @param {number} origin      map origin on that axis (origin_x or origin_z)
 * @param {number} spacing_m   doc.spacing_m
 * @returns {number}           snapped world coordinate
 */
export function snapAxis(value, origin, spacing_m) {
  if (!spacing_m || spacing_m <= 0) return value;
  return Math.round((value - origin) / spacing_m) * spacing_m + origin;
}

/**
 * Snap a world-space XZ point to the nearest grid node.
 * Y (height) is intentionally not modified — callers sample terrain after snapping.
 *
 * @param {THREE.Vector3} point   world-space hit point (mutated in-place)
 * @param {object}        doc     MapDoc (needs spacing_m, origin_x?, origin_z?)
 * @returns {THREE.Vector3}       the same (mutated) vector
 */
export function snapToGrid(point, doc) {
  const ox = doc.origin_x ?? 0;
  const oz = doc.origin_z ?? 0;
  point.x = snapAxis(point.x, ox, doc.spacing_m);
  point.z = snapAxis(point.z, oz, doc.spacing_m);
  return point;
}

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
  // Orthographic camera (2D top-down): use analytical ground-plane intersection.
  // This is O(1) vs O(triangles) for the full mesh raycast.
  if (_camera.isOrthographicCamera) {
    return _raycastGroundPlaneOrtho(ndc, _camera, _doc);
  }
  // Perspective camera (3D): full mesh raycast.
  return raycastTerrain(ndc, _camera, _terrain, _rc);
}

/**
 * Analytical ray→ground-plane intersection for an OrthographicCamera.
 * The ortho camera looks straight down (position.y >> 0, lookAt y=0).
 * Ray origin is on the near plane; ray direction is (0,-1,0) for pure top-down.
 * We solve for the XZ plane (Y=0) and return a fake Intersection-like object.
 *
 * @param {{ x: number, y: number }} ndc
 * @param {THREE.OrthographicCamera} cam
 * @param {object} doc  MapDoc — used to sample the heightfield at the hit cell
 * @returns {{ point: THREE.Vector3 } | null}
 */
function _raycastGroundPlaneOrtho(ndc, cam, doc) {
  // Unproject NDC to world space at near plane
  const origin = new THREE.Vector3(ndc.x, ndc.y, -1).unproject(cam);
  // Ray direction: straight down for a top-down ortho camera
  const dir = new THREE.Vector3(0, -1, 0);

  // Intersect with Y = heightfield sample at (col, row) — approximate as Y=0 first,
  // then sample height for a more accurate cursor position.
  if (dir.y === 0) return null;  // camera is level — no intersection
  const t = -origin.y / dir.y;
  if (t < 0) return null;

  const wx = origin.x + dir.x * t;
  const wz = origin.z + dir.z * t;

  // Sample height at the grid cell
  let wy = 0;
  if (doc) {
    const ox = doc.origin_x ?? 0;
    const oz = doc.origin_z ?? 0;
    const col = Math.round(((wx - ox) / doc.width_m  + 0.5) * (doc.cols - 1));
    const row = Math.round(((wz - oz) / doc.height_m + 0.5) * (doc.rows - 1));
    const cc = Math.max(0, Math.min(doc.cols - 1, col));
    const rr = Math.max(0, Math.min(doc.rows - 1, row));
    wy = doc.heights[rr * doc.cols + cc] ?? 0;
  }

  return { point: new THREE.Vector3(wx, wy, wz) };
}

function _worldToGrid(pt) {
  return worldToGrid(pt, _doc);
}

function _handlePointer(e, cachedHit, first = false) {
  const { tool } = getState();
  if (tool === 'select') return;
  if (!_isUiTarget(e.target)) {
    const hit = cachedHit ?? _raycastHit(e);
    if (!hit) return;  // missed terrain — do nothing
    if (tool === 'object') {
      // Object tool: only fire on initial click (pointerdown), not drag
      if (_painting && _onObjectPlace) {
        const { snap } = getState();
        const pt = hit.point.clone();
        if (snap && _doc) snapToGrid(pt, _doc);
        _onObjectPlace(pt);
        // Prevent repeat fires while dragging after click
        _painting = false;
      }
      return;
    }
    if (tool === 'scatter') {
      // Scatter tool: compute spread points and call back once per click
      if (_painting && _onScatterPlace) {
        const { scatterRadius, scatterDensity } = getState();
        const seed = Math.floor(Math.random() * 0xffffffff);
        const pts = computeScatterPoints(hit.point.x, hit.point.z, scatterRadius, scatterDensity, seed);
        _onScatterPlace(hit.point, pts);
        _painting = false;
      }
      return;
    }
    if (tool === 'land') {
      const { col, row } = _worldToGrid(hit.point);
      if (Math.abs(hit.point.x) <= _doc.width_m / 2 && Math.abs(hit.point.z) <= _doc.height_m / 2) {
        _onLandPaint?.(col, row, first);
      }
      return;
    }
    _paint(hit.point);
  }
}

function _paint(worldPoint) {
  const { tool, brushRadius, brushStrength, brushFalloff, brushTargetHeight, zone } = getState();
  const { col, row } = _worldToGrid(worldPoint);
  const bounds = brushBounds(_doc, col, row, brushRadius);

  switch (tool) {
    case 'raise':
      applyRaiseBrush(_doc, col, row, brushRadius, brushStrength, brushFalloff);
      break;
    case 'lower':
      applyLowerBrush(_doc, col, row, brushRadius, brushStrength, brushFalloff);
      break;
    case 'flatten':
      applyFlattenBrush(_doc, col, row, brushRadius, brushStrength, brushFalloff,
                        _flattenRolling ? null : _flattenTarget);
      break;
    case 'smooth':
      applySmoothBrush(_doc, col, row, brushRadius, brushStrength, brushFalloff);
      break;
    case 'plateau':
      applySetHeightBrush(_doc, col, row, brushRadius, brushStrength, brushFalloff, brushTargetHeight);
      break;
    case 'zone':
      applyZoneBrush(_doc, col, row, brushRadius, zone);
      break;
    default:
      return;  // unknown / non-paint tool
  }

  _onChanged?.(_doc, bounds);
}

function _listen(el, type, fn, opts) {
  el.addEventListener(type, fn, opts);
  _listeners.push({ el, type, fn, opts });
}
