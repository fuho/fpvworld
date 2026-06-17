/**
 * topdown.js — top-down 2D editor mode for the map editor.
 *
 * Exports:
 *   mount(container, doc, scene, onDocChanged)  — set up camera, toolbar, listeners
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
 */

import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Module-scope state
// ---------------------------------------------------------------------------

let _camera    = null;
let _toolbar   = null;
let _listeners = [];  // { el, type, fn } for cleanup

// Active tool state (mutated by toolbar UI)
let _tool      = 'height';   // 'height' | 'water' | 'zone'
let _radius    = 5;
let _strength  = 0.5;
let _zone      = 0;          // ZONE enum value
let _painting  = false;
let _rightDrag = false;      // true when the current drag started with right-click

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
// Mouse → world → grid conversion
// ---------------------------------------------------------------------------

function clientToGrid(clientX, clientY, container, doc) {
  const rect = container.getBoundingClientRect();
  const ndc = {
    x:  ((clientX - rect.left) / rect.width)  * 2 - 1,
    y: -((clientY - rect.top)  / rect.height) * 2 + 1,
  };
  // Unproject from NDC to world (y component irrelevant — camera is top-down)
  const vec = new THREE.Vector3(ndc.x, ndc.y, 0.5).unproject(_camera);
  // Map world X → grid col (grid spans width_m centred at origin)
  const col = Math.round((vec.x / doc.width_m  + 0.5) * (doc.cols - 1));
  // Map world Z → grid row (grid spans height_m centred at origin)
  const row = Math.round((vec.z / doc.height_m + 0.5) * (doc.rows - 1));
  return {
    col: Math.max(0, Math.min(doc.cols - 1, col)),
    row: Math.max(0, Math.min(doc.rows - 1, row)),
  };
}

// ---------------------------------------------------------------------------
// Dirty bounds helper
// ---------------------------------------------------------------------------

function brushBounds(doc, col, row, radius) {
  return {
    colMin: Math.max(0, Math.floor(col - radius)),
    colMax: Math.min(doc.cols - 1, Math.ceil(col + radius)),
    rowMin: Math.max(0, Math.floor(row - radius)),
    rowMax: Math.min(doc.rows - 1, Math.ceil(row + radius)),
  };
}

// ---------------------------------------------------------------------------
// Toolbar builder
// ---------------------------------------------------------------------------

const ZONE_NAMES = ['Grass', 'Sand', 'Water', 'Gravel', 'Rocks'];

function buildToolbar() {
  const bar = document.createElement('div');
  bar.style.cssText = [
    'position:absolute', 'top:8px', 'left:8px', 'z-index:10',
    'display:flex', 'gap:6px', 'align-items:center',
    'background:rgba(0,0,0,0.55)', 'border-radius:6px',
    'padding:6px 10px', 'color:#fff', 'font:13px/1.4 sans-serif',
    'pointer-events:auto',
  ].join(';');

  // Tool buttons
  const tools = [
    { id: 'height', label: 'Height' },
    { id: 'water',  label: 'Water'  },
    { id: 'zone',   label: 'Zone Paint' },
  ];
  const btns = {};
  for (const { id, label } of tools) {
    const btn = document.createElement('button');
    btn.textContent = label;
    btn.dataset.tool = id;
    btn.style.cssText = 'padding:3px 8px;cursor:pointer;border-radius:4px;border:none';
    btn.addEventListener('click', () => {
      _tool = id;
      // Highlight active
      for (const b of Object.values(btns)) b.style.background = '';
      btn.style.background = '#4a8';
    });
    btns[id] = btn;
    bar.appendChild(btn);
  }
  // Set initial highlight
  btns['height'].style.background = '#4a8';

  // Radius slider
  const rLabel = document.createElement('label');
  rLabel.textContent = 'Radius:';
  const rSlider = document.createElement('input');
  rSlider.type = 'range'; rSlider.min = 1; rSlider.max = 20; rSlider.value = 5;
  rSlider.addEventListener('input', () => { _radius = Number(rSlider.value); });
  bar.appendChild(rLabel);
  bar.appendChild(rSlider);

  // Strength slider
  const sLabel = document.createElement('label');
  sLabel.textContent = 'Strength:';
  const sSlider = document.createElement('input');
  sSlider.type = 'range'; sSlider.min = 0.1; sSlider.max = 2.0; sSlider.step = 0.05; sSlider.value = 0.5;
  sSlider.addEventListener('input', () => { _strength = Number(sSlider.value); });
  bar.appendChild(sLabel);
  bar.appendChild(sSlider);

  // Zone selector
  const zLabel = document.createElement('label');
  zLabel.textContent = 'Zone:';
  const zSel = document.createElement('select');
  ZONE_NAMES.forEach((name, i) => {
    const opt = document.createElement('option');
    opt.value = i; opt.textContent = name;
    zSel.appendChild(opt);
  });
  zSel.addEventListener('change', () => { _zone = Number(zSel.value); });
  bar.appendChild(zLabel);
  bar.appendChild(zSel);

  return bar;
}

// ---------------------------------------------------------------------------
// mount / unmount / getCamera
// ---------------------------------------------------------------------------

/**
 * Set up the top-down editor: camera, toolbar, paint listeners.
 *
 * Camera framing uses the larger of width_m / height_m so the full
 * rectangular doc fits in view regardless of aspect ratio.
 *
 * @param {HTMLElement}  container
 * @param {MapDoc}       doc
 * @param {THREE.Scene}  scene
 * @param {Function}     onDocChanged  — called as onDocChanged(doc, dirtyBounds)
 */
export function mount(container, doc, scene, onDocChanged) {
  // ── Camera ───────────────────────────────────────────────────────────────
  const aspect = container.clientWidth / container.clientHeight;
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

  // ── Toolbar ──────────────────────────────────────────────────────────────
  _toolbar = buildToolbar();
  // Ensure container has position context for absolute child
  if (getComputedStyle(container).position === 'static') {
    container.style.position = 'relative';
  }
  container.appendChild(_toolbar);

  // ── Paint helpers ────────────────────────────────────────────────────────
  function paint(clientX, clientY) {
    const { col, row } = clientToGrid(clientX, clientY, container, doc);
    const bounds = brushBounds(doc, col, row, _radius);

    if (_tool === 'height') {
      // Left-click raises, right-click lowers
      const mode = _rightDrag ? 'lower' : 'raise';
      applyHeightBrush(doc, col, row, _radius, _strength, mode);
    } else if (_tool === 'water') {
      applyWaterCarve(doc, col, row, _radius, doc.water_level_m);
    } else if (_tool === 'zone') {
      applyZoneBrush(doc, col, row, _radius, _zone);
    }

    onDocChanged(doc, bounds);
  }

  // ── Mouse listeners ───────────────────────────────────────────────────────
  function onMouseDown(e) {
    _rightDrag = e.button === 2;
    _painting = true;
    paint(e.clientX, e.clientY);
  }
  function onMouseMove(e) {
    if (_painting) paint(e.clientX, e.clientY);
  }
  function onMouseUp() { _painting = false; _rightDrag = false; }
  function onMouseLeave() { _painting = false; _rightDrag = false; }
  function onContextMenu(e) {
    // Suppress the browser context menu so right-drag paints without interruption
    e.preventDefault();
  }

  container.addEventListener('mousedown',   onMouseDown);
  container.addEventListener('mousemove',   onMouseMove);
  container.addEventListener('mouseup',     onMouseUp);
  container.addEventListener('mouseleave',  onMouseLeave);
  container.addEventListener('contextmenu', onContextMenu);

  _listeners = [
    { el: container, type: 'mousedown',   fn: onMouseDown   },
    { el: container, type: 'mousemove',   fn: onMouseMove   },
    { el: container, type: 'mouseup',     fn: onMouseUp     },
    { el: container, type: 'mouseleave',  fn: onMouseLeave  },
    { el: container, type: 'contextmenu', fn: onContextMenu },
  ];
}

/**
 * Remove event listeners and the toolbar injected by mount().
 */
export function unmount(container) {
  for (const { el, type, fn } of _listeners) {
    el.removeEventListener(type, fn);
  }
  _listeners = [];

  if (_toolbar && _toolbar.parentNode === container) {
    container.removeChild(_toolbar);
  }
  _toolbar = null;
  _camera  = null;
  _painting = false;
  _rightDrag = false;
}

/**
 * Returns the OrthographicCamera created by mount().
 */
export function getCamera() {
  return _camera;
}
