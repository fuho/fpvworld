/**
 * topdown.js — top-down 2D editor mode for the map editor.
 *
 * Exports:
 *   mount(container, doc, scene, onDocChanged)  — set up camera, pan/zoom, listeners
 *   unmount(container)                          — tear down
 *   getCamera()                                 — return the OrthographicCamera
 *
 *   // Pure brush functions (exported for unit tests — no THREE dependency)
 *   applyHeightBrush(doc, col, row, radius, strength, mode)
 *   applyZoneBrush(doc, col, row, radius, zone)
 *   applyWaterCarve(doc, col, row, radius, waterLevel)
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
 * Raise, lower, or flatten terrain in a circular brush.
 *
 * mode: 'raise' | 'lower' | 'flatten'
 * falloff = 1 - (dist/radius)^2, clamped to [0,1]
 *
 * 'flatten' finds the average height inside the brush first, then
 * lerps each cell toward that average proportional to falloff.
 *
 * Uses doc.cols for row-major indexing; clamps col 0…cols-1, row 0…rows-1.
 */
export function applyHeightBrush(doc, col, row, radius, strength, mode) {
  const rSq = radius * radius;
  const cols = doc.cols;
  const rows = doc.rows;
  const colMin = Math.max(0, Math.floor(col - radius));
  const colMax = Math.min(cols - 1, Math.ceil(col + radius));
  const rowMin = Math.max(0, Math.floor(row - radius));
  const rowMax = Math.min(rows - 1, Math.ceil(row + radius));

  // Pre-compute average for flatten mode
  let avg = 0;
  if (mode === 'flatten') {
    let sum = 0, cnt = 0;
    for (let r = rowMin; r <= rowMax; r++) {
      for (let c = colMin; c <= colMax; c++) {
        if (distSq(col, row, c, r) <= rSq) {
          sum += doc.heights[r * cols + c];
          cnt++;
        }
      }
    }
    avg = cnt > 0 ? sum / cnt : 0;
  }

  for (let r = rowMin; r <= rowMax; r++) {
    for (let c = colMin; c <= colMax; c++) {
      const d2 = distSq(col, row, c, r);
      if (d2 > rSq) continue;
      const dist = Math.sqrt(d2);
      // Smooth falloff: 1 at centre, 0 at edge
      const falloff = Math.max(0, 1 - (dist / radius) ** 2);
      const i = r * cols + c;
      if (mode === 'raise') {
        doc.heights[i] += strength * falloff;
      } else if (mode === 'lower') {
        doc.heights[i] -= strength * falloff;
      } else {
        // flatten: lerp toward average
        doc.heights[i] += (avg - doc.heights[i]) * falloff * strength;
      }
    }
  }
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

/**
 * Carve water: push heights below waterLevel for cells within radius.
 */
export function applyWaterCarve(doc, col, row, radius, waterLevel) {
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
        const i = r * cols + c;
        if (doc.heights[i] >= waterLevel) {
          doc.heights[i] = waterLevel - 0.1; // just below surface
        }
      }
    }
  }
}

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
export function mount(container, doc, scene, onDocChanged) {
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

  // ── Pan (middle-mouse or shift+left) ─────────────────────────────────────
  // NOTE: right-drag (button 2) is reserved for "lower terrain" in the height
  // tool (interaction.js), so it must NOT pan here.
  function onMouseDown(e) {
    // Middle-mouse or shift+left = pan
    if (e.button === 1 || (e.button === 0 && e.shiftKey)) {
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

  function onMouseUp(e) {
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
export function unmount(container) {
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
