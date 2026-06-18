/**
 * topdown.js — top-down 2D editor mode for the map editor.
 *
 * Exports:
 *   mount(container, doc, scene, onDocChanged)  — set up camera, pan/zoom, listeners
 *   unmount(container)                          — tear down
 *   getCamera()                                 — return the OrthographicCamera
 *
 *   // Pure brush functions (exported for unit tests — no THREE dependency)
 *   falloff(dist, radius, p)                              — shared brush falloff
 *   applyRaiseBrush(doc, col, row, radius, strength, p)
 *   applyLowerBrush(doc, col, row, radius, strength, p)
 *   applyFlattenBrush(doc, col, row, radius, strength, p, target)
 *   applySmoothBrush(doc, col, row, radius, strength, p)
 *   applySetHeightBrush(doc, col, row, radius, strength, p, targetHeight)
 *   applyZoneBrush(doc, col, row, radius, zone)
 *   applyHeightBrush(doc, col, row, radius, strength, mode)   — legacy (raise/lower/flatten)
 *
 * Non-square aware: uses doc.cols × doc.rows with independent
 * doc.width_m (X/east) and doc.height_m (Z/north).
 *
 * Changes vs. original:
 *   - No longer injects a floating toolbar (that lived in buildToolbar).
 *     Tool state is owned by editor-state.js; painting is driven by interaction.js.
 *   - Adds orthographic zoom (wheel) and pan (middle-mouse or shift+left-drag).
 *   - Restores saved camera state via camera-memory.js on mount.
 *   - Saves camera state on unmount.
 */

import * as THREE from 'three';
import { apply2d, save2d } from './camera-memory.js';
import { getState } from './editor-state.js';

// ---------------------------------------------------------------------------
// Module-scope state
// ---------------------------------------------------------------------------

let _camera    = null;
let _listeners = [];  // { el, type, fn, opts? } for cleanup
let _panning   = false;
let _panLast   = { x: 0, y: 0 };

// ---------------------------------------------------------------------------
// Pure brush helpers (NO THREE — safe to unit-test in jsdom)
// ---------------------------------------------------------------------------

/**
 * Squared distance between two grid points (col/row space).
 */
function distSq(c0, r0, c1, r1) {
  return (c0 - c1) ** 2 + (r0 - r1) ** 2;
}

/**
 * Shared brush falloff: 1 at the centre, 0 at the edge, clamped to [0,1].
 *
 * `p` is the sharpness exponent (editor-state.brushFalloff):
 *   p = 1  → linear cone
 *   p = 2  → smooth dome (default)
 *   p = 4  → near-gaussian hard stamp
 *
 * @param {number} dist    distance from brush centre (grid cells)
 * @param {number} radius  brush radius (grid cells)
 * @param {number} [p=2]   falloff exponent
 * @returns {number} falloff weight in [0,1]
 */
export function falloff(dist, radius, p = 2) {
  if (radius <= 0) return dist <= 0 ? 1 : 0;
  return Math.max(0, 1 - (dist / radius) ** p);
}

/**
 * Compute the clamped bounding box of a brush in grid space.
 */
function _bounds(doc, col, row, radius) {
  return {
    colMin: Math.max(0, Math.floor(col - radius)),
    colMax: Math.min(doc.cols - 1, Math.ceil(col + radius)),
    rowMin: Math.max(0, Math.floor(row - radius)),
    rowMax: Math.min(doc.rows - 1, Math.ceil(row + radius)),
  };
}

/**
 * Visit every cell inside the circular brush, applying `fn(currentHeight, falloff)`
 * and writing the result back in place. Shared core for raise/lower/flatten/set-height.
 *
 * NOT used by Smooth (which needs order-independent reads — see applySmoothBrush).
 */
function _stamp(doc, col, row, radius, p, fn) {
  const cols = doc.cols;
  const rSq = radius * radius;
  const { colMin, colMax, rowMin, rowMax } = _bounds(doc, col, row, radius);
  for (let r = rowMin; r <= rowMax; r++) {
    for (let c = colMin; c <= colMax; c++) {
      const d2 = distSq(col, row, c, r);
      if (d2 > rSq) continue;
      const i = r * cols + c;
      doc.heights[i] = fn(doc.heights[i], falloff(Math.sqrt(d2), radius, p));
    }
  }
}

/** Raise terrain: h += strength · falloff. */
export function applyRaiseBrush(doc, col, row, radius, strength, p = 2) {
  _stamp(doc, col, row, radius, p, (h, fo) => h + strength * fo);
}

/** Lower terrain: h -= strength · falloff. */
export function applyLowerBrush(doc, col, row, radius, strength, p = 2) {
  _stamp(doc, col, row, radius, p, (h, fo) => h - strength * fo);
}

/**
 * Flatten: lerp each cell toward a target height.
 *
 * @param {number|null} [target=null]  absolute target height. When null, the
 *   brush-average is computed once (rolling-average / Shift mode); otherwise the
 *   caller-supplied target is used (first-sample mode, frozen at stroke start).
 *
 * strength acts as the lerp rate and is clamped to [0,1] so the result cannot
 * overshoot the target.
 */
export function applyFlattenBrush(doc, col, row, radius, strength, p = 2, target = null) {
  const s = Math.min(1, strength);
  let t = target;
  if (t == null) {
    // Rolling brush-average (Shift mode).
    const cols = doc.cols;
    const rSq = radius * radius;
    const { colMin, colMax, rowMin, rowMax } = _bounds(doc, col, row, radius);
    let sum = 0, cnt = 0;
    for (let r = rowMin; r <= rowMax; r++) {
      for (let c = colMin; c <= colMax; c++) {
        if (distSq(col, row, c, r) <= rSq) { sum += doc.heights[r * cols + c]; cnt++; }
      }
    }
    t = cnt > 0 ? sum / cnt : 0;
  }
  _stamp(doc, col, row, radius, p, (h, fo) => h + (t - h) * s * fo);
}

/**
 * Set-Height / Plateau: lerp each cell toward an absolute target height.
 * Replaces the old water-carve (water = this brush with targetHeight = water_level_m).
 * Bidirectional: raises or lowers toward the target. strength clamped to [0,1].
 */
export function applySetHeightBrush(doc, col, row, radius, strength, p = 2, targetHeight = 0) {
  const s = Math.min(1, strength);
  _stamp(doc, col, row, radius, p, (h, fo) => h + (targetHeight - h) * s * fo);
}

/**
 * Smooth: Laplacian relaxation — pull each cell toward the average of its 4
 * grid neighbours (clamped to self at the map edge).
 *
 * Reads are taken from the pre-stamp heightfield and writes are deferred to the
 * end, so the result is order-independent (no directional smearing). strength
 * is clamped to [0,1].
 */
export function applySmoothBrush(doc, col, row, radius, strength, p = 2) {
  const cols = doc.cols, rows = doc.rows;
  const rSq = radius * radius;
  const s = Math.min(1, strength);
  const { colMin, colMax, rowMin, rowMax } = _bounds(doc, col, row, radius);
  const idxs = [];
  const vals = [];
  for (let r = rowMin; r <= rowMax; r++) {
    for (let c = colMin; c <= colMax; c++) {
      const d2 = distSq(col, row, c, r);
      if (d2 > rSq) continue;
      const i = r * cols + c;
      const h = doc.heights[i];
      const hL = c > 0        ? doc.heights[i - 1]    : h;
      const hR = c < cols - 1 ? doc.heights[i + 1]    : h;
      const hU = r > 0        ? doc.heights[i - cols] : h;
      const hD = r < rows - 1 ? doc.heights[i + cols] : h;
      const avg = (hL + hR + hU + hD) / 4;
      idxs.push(i);
      vals.push(h + (avg - h) * s * falloff(Math.sqrt(d2), radius, p));
    }
  }
  for (let k = 0; k < idxs.length; k++) doc.heights[idxs[k]] = vals[k];
}

/**
 * Legacy combined brush kept for back-compat (raise/lower/flatten with p=2).
 * New code should call the discrete brushes above. mode: 'raise'|'lower'|'flatten'.
 */
export function applyHeightBrush(doc, col, row, radius, strength, mode) {
  if (mode === 'lower')        applyLowerBrush(doc, col, row, radius, strength, 2);
  else if (mode === 'flatten') applyFlattenBrush(doc, col, row, radius, strength, 2, null);
  else                         applyRaiseBrush(doc, col, row, radius, strength, 2);
}

/**
 * Paint all cells within radius to zone (binary, no falloff).
 */
export function applyZoneBrush(doc, col, row, radius, zone) {
  const rSq = radius * radius;
  const cols = doc.cols;
  const rows = doc.rows;
  const colMin = Math.max(0, Math.floor(col - radius));
  const colMax = Math.min(cols - 1, Math.ceil(col + radius));
  const rowMin = Math.max(0, Math.floor(row - radius));
  const rowMax = Math.min(rows - 1, Math.ceil(row + radius));

  for (let r = rowMin; r <= rowMax; r++) {
    for (let c = colMin; c <= colMax; c++) {
      if (distSq(col, row, c, r) <= rSq) {
        doc.zones[r * cols + c] = zone;
      }
    }
  }
}

// NOTE: applyWaterCarve has been retired. Water is now a preset of the Plateau
// brush (applySetHeightBrush with targetHeight = doc.water_level_m). See
// interaction.js and the sculpt-tool design in the sprint ledger.

// ---------------------------------------------------------------------------
// mount / unmount / getCamera
// ---------------------------------------------------------------------------

/**
 * Set up the top-down editor: orthographic camera with pan + zoom.
 * Does NOT inject any toolbar — that is now tool-rail.js.
 * Restores last saved camera position via camera-memory.js if available.
 *
 * @param {HTMLElement}  container
 * @param {MapDoc}       doc
 * @param {THREE.Scene}  scene    (unused here, kept for API parity)
 * @param {Function}     onDocChanged  — not used here; painting is via interaction.js
 */
export function mount(container, doc, _scene, _onDocChanged) {
  // ── Camera ───────────────────────────────────────────────────────────────
  const w = container.clientWidth  || window.innerWidth;
  const h = container.clientHeight || window.innerHeight;
  const aspect = w / h;
  // Frame the larger dimension with a 10% margin
  const halfW = (doc.width_m  / 2) * 1.1;
  const halfH = (doc.height_m / 2) * 1.1;
  _camera = new THREE.OrthographicCamera(
    -halfW * aspect,  halfW * aspect,
     halfH,          -halfH,
    0.1, 5000,
  );
  _camera.position.set(0, 1000, 0);
  _camera.lookAt(0, 0, 0);

  // Restore saved camera position (if we've been here before)
  apply2d(_camera);

  // Ensure container has position context for absolute children
  if (getComputedStyle(container).position === 'static') {
    container.style.position = 'relative';
  }

  // ── Wheel zoom (zoom toward cursor) ─────────────────────────────────────
  function onWheel(e) {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 1.12 : 0.89;

    // Convert cursor position to world space (before zoom)
    const rect = container.getBoundingClientRect();
    const ndcX =  ((e.clientX - rect.left)  / rect.width)  * 2 - 1;
    const ndcY = -((e.clientY - rect.top)   / rect.height) * 2 + 1;

    // World point under the cursor
    const viewW = _camera.right - _camera.left;
    const viewH = _camera.top   - _camera.bottom;
    const wx = _camera.position.x + ndcX * (viewW / 2);
    const wz = _camera.position.z - ndcY * (viewH / 2);

    // Scale the frustum
    _camera.left   *= factor;
    _camera.right  *= factor;
    _camera.top    *= factor;
    _camera.bottom *= factor;

    // After zoom, the same NDC maps to a different world point.
    // Shift the camera so the world point stays under the cursor.
    const newViewW = _camera.right - _camera.left;
    const newViewH = _camera.top   - _camera.bottom;
    const wx2 = _camera.position.x + ndcX * (newViewW / 2);
    const wz2 = _camera.position.z - ndcY * (newViewH / 2);

    _camera.position.x += wx - wx2;
    _camera.position.z += wz - wz2;
    _camera.lookAt(_camera.position.x, 0, _camera.position.z);

    _camera.updateProjectionMatrix();
  }

  // ── Pan (middle-mouse always; shift+left only when NOT sculpting) ─────────
  // Right-drag (button 2) never pans (and no longer sculpts — buttons only).
  // Shift+left is reserved as a brush modifier for paint tools (e.g. Flatten
  // rolling-average), so it only pans when a non-paint tool (select/object)
  // is active. Middle-mouse pans regardless of tool.
  function onMouseDown(e) {
    const { tool } = getState();
    const isPaintTool = tool !== 'select' && tool !== 'object';
    const shiftPan = e.button === 0 && e.shiftKey && !isPaintTool;
    if (e.button === 1 || shiftPan) {
      _panning = true;
      _panLast = { x: e.clientX, y: e.clientY };
      e.preventDefault();
    }
  }

  function onMouseMove(e) {
    if (!_panning) return;
    const dx = e.clientX - _panLast.x;
    const dy = e.clientY - _panLast.y;
    _panLast = { x: e.clientX, y: e.clientY };

    // How many world units per pixel?
    const viewW = _camera.right - _camera.left;
    const viewH = _camera.top   - _camera.bottom;
    const rect  = container.getBoundingClientRect();
    const wxPx  = viewW / rect.width;
    const wyPx  = viewH / rect.height;

    // Pan: left/right moves X, up/down moves Z (camera looks down from y=1000)
    _camera.position.x -= dx * wxPx;
    _camera.position.z += dy * wyPx;
    _camera.lookAt(_camera.position.x, 0, _camera.position.z);
  }

  function onMouseUp(_e) {
    if (_panning) {
      _panning = false;
    }
  }

  function onMouseLeave() { _panning = false; }

  function onContextMenu(e) { e.preventDefault(); }

  const el = container;
  _addListener(el, 'wheel',       onWheel,      { passive: false });
  _addListener(el, 'mousedown',   onMouseDown);
  _addListener(el, 'mousemove',   onMouseMove);
  _addListener(el, 'mouseup',     onMouseUp);
  _addListener(el, 'mouseleave',  onMouseLeave);
  _addListener(el, 'contextmenu', onContextMenu);
}

/**
 * Remove event listeners installed by mount() and save camera state.
 * @param {HTMLElement} container
 */
export function unmount(_container) {
  // Persist camera state for the next mount
  save2d(_camera);

  for (const { el, type, fn, opts } of _listeners) {
    el.removeEventListener(type, fn, opts);
  }
  _listeners = [];
  _camera    = null;
  _panning   = false;
}

/**
 * Returns the OrthographicCamera created by mount(), or null.
 */
export function getCamera() {
  return _camera;
}

// ---------------------------------------------------------------------------
// Private
// ---------------------------------------------------------------------------

function _addListener(el, type, fn, opts) {
  el.addEventListener(type, fn, opts);
  _listeners.push({ el, type, fn, opts });
}
