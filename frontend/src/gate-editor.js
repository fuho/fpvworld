// In-sim gate / course editor (I key, or a mapped TX switch via the
import { getRuntime } from './app-runtime.js';
// `gateEditor` role). Add, move, delete and reorder race gates, then save the
// arrangement as a named course in localStorage or export/import it as JSON.
//
// Keep a snapshot of the venue for Reset. Edits replace both the visual
// course and its physics gates through the onEdit callback. Gate data uses
// the physics frame.
//   { center: [x, y, z], yaw_rad, radius_m, tube_radius_m }
// — the exact shape get_gates() returns and renderer.addGates() consumes, so a
// loaded default track round-trips through the editor untouched.
//
// The pure course-data helpers below take/return plain objects and never touch
// the DOM, the renderer or the clock, so they are unit-tested in isolation
// (gate-editor.test.js). The panel + key/role wiring lives at the bottom.

import { registerWindow, openWindow, closeWindow } from './window-chrome.js';
import { GATE_TYPES, DEFAULT_GATE_TYPE, isTurnMarker, normalizeSide } from './gate-types.js';

// ---------------------------------------------------------------------------
// Pure course-data model (unit-tested — no DOM, no renderer, no globals)
// ---------------------------------------------------------------------------

export const STORAGE_KEY = 'fpvsim_courses';
export const SCHEMA_VERSION = 1;

// Gate presets mirror the three sizes the default track uses (world.rs):
// small 0.9/0.06, medium 1.5/0.08, large 2.5/0.12 (radius / tube radius, m).
export const GATE_SIZES = {
  small: { radius_m: 0.9, tube_radius_m: 0.06 },
  medium: { radius_m: 1.5, tube_radius_m: 0.08 },
  large: { radius_m: 2.5, tube_radius_m: 0.12 },
};

// A fresh gate at a position, sized by preset (defaults to medium). Yaw faces
// north (0 rad) until the pilot aims it or recomputeYaws() points it at the
// next gate. `type` defaults to the canonical fly-through square; pass 'flag' /
// 'pylon' (with `side`) for a turn marker. Returns a plain object — callers own
// placement into a course.
export function makeGate(center, size = 'medium', yaw_rad = 0, type = DEFAULT_GATE_TYPE, side) {
  const s = GATE_SIZES[size] || GATE_SIZES.medium;
  const t = GATE_TYPES[type] ? type : DEFAULT_GATE_TYPE;
  const gate = {
    center: [center[0], center[1], center[2]],
    yaw_rad,
    radius_m: s.radius_m,
    tube_radius_m: s.tube_radius_m,
    type: t,
  };
  if (isTurnMarker(gate)) gate.side = normalizeSide(side);
  return gate;
}

// Deep-ish copy of a gate list so editor edits never mutate a caller's array
// (e.g. the live get_gates() result or a stored course). Preserves the gate
// type + (for turn markers) the side + any orientation tag.
export function cloneGates(gates) {
  return gates.map((g) => {
    const out = {
      center: [g.center[0], g.center[1], g.center[2]],
      yaw_rad: g.yaw_rad,
      radius_m: g.radius_m,
      tube_radius_m: g.tube_radius_m,
    };
    if (g.type !== undefined) out.type = g.type;
    if (g.side !== undefined) out.side = g.side;
    if (g.tag !== undefined) out.tag = g.tag;
    // Banked/tilted orientation (P6): only carried when non-zero so legacy
    // yaw-only courses round-trip byte-identically.
    if (Number.isFinite(g.roll_rad) && g.roll_rad !== 0) out.roll_rad = g.roll_rad;
    if (Number.isFinite(g.pitch_rad) && g.pitch_rad !== 0) out.pitch_rad = g.pitch_rad;
    return out;
  });
}

// Append a gate, returning a new list (immutable helpers keep undo trivial and
// the tests pure).
export function addGate(gates, gate) {
  return [...gates, gate];
}

// Remove the gate at index; out-of-range index returns the list unchanged.
export function deleteGate(gates, index) {
  if (index < 0 || index >= gates.length) return gates;
  return gates.filter((_, i) => i !== index);
}

// Replace the gate at index with a patched copy (partial fields merged).
// Out-of-range index returns the list unchanged.
export function updateGate(gates, index, patch) {
  if (index < 0 || index >= gates.length) return gates;
  return gates.map((g, i) => (i === index ? { ...g, ...patch } : g));
}

// Translate the gate at index by a physics-frame delta [dx, dy, dz].
export function moveGate(gates, index, delta) {
  if (index < 0 || index >= gates.length) return gates;
  const g = gates[index];
  const center = [g.center[0] + delta[0], g.center[1] + delta[1], g.center[2] + delta[2]];
  return updateGate(gates, index, { center });
}

// Reorder: move the gate at `from` to sit at `to` (course order). Clamps both
// indices; a no-op move returns the list unchanged.
export function reorderGate(gates, from, to) {
  if (from < 0 || from >= gates.length) return gates;
  const clampedTo = Math.max(0, Math.min(to, gates.length - 1));
  if (from === clampedTo) return gates;
  const next = gates.slice();
  const [g] = next.splice(from, 1);
  next.splice(clampedTo, 0, g);
  return next;
}

// Point each gate's yaw at the next gate (the convention world.rs uses when it
// builds the default track). Last gate keeps the previous gate's heading so a
// finish gate still faces sensibly; a single gate is left untouched. Returns a
// new list. atan2(east, north) — physics yaw is measured about +z from north.
export function recomputeYaws(gates) {
  if (gates.length < 2) return cloneGates(gates);
  const out = cloneGates(gates);
  for (let i = 0; i < out.length - 1; i++) {
    const a = out[i].center;
    const b = out[i + 1].center;
    out[i].yaw_rad = Math.atan2(b[0] - a[0], b[1] - a[1]);
  }
  out[out.length - 1].yaw_rad = out[out.length - 2].yaw_rad;
  return out;
}

// ---------------------------------------------------------------------------
// Named-course (de)serialization + storage (pure; storage takes an injectable
// store so tests run without a real localStorage)
// ---------------------------------------------------------------------------

// Wrap a gate list into the on-disk/export envelope (versioned so future
// schema changes can migrate). Name is trimmed; gates are cloned defensively.
export function serializeCourse(name, gates) {
  return {
    schema: SCHEMA_VERSION,
    name: String(name || '').trim(),
    gates: cloneGates(gates),
  };
}

// Validate + extract a gate list from a parsed course envelope (import/load).
// Throws on anything that wouldn't render: wrong schema, missing/!array gates,
// or a gate whose center isn't three finite numbers. Returns { name, gates }.
export function deserializeCourse(obj) {
  if (!obj || typeof obj !== 'object') throw new Error('Course is not an object');
  if (obj.schema !== SCHEMA_VERSION) throw new Error(`Unsupported course schema: ${obj.schema}`);
  if (!Array.isArray(obj.gates)) throw new Error('Course has no gates array');
  const gates = obj.gates.map((g, i) => {
    const c = g && g.center;
    if (!Array.isArray(c) || c.length !== 3 || !c.every((n) => Number.isFinite(n))) {
      throw new Error(`Gate ${i} has an invalid center`);
    }
    const out = {
      center: [c[0], c[1], c[2]],
      yaw_rad: Number.isFinite(g.yaw_rad) ? g.yaw_rad : 0,
      radius_m: Number.isFinite(g.radius_m) ? g.radius_m : GATE_SIZES.medium.radius_m,
      tube_radius_m: Number.isFinite(g.tube_radius_m) ? g.tube_radius_m : GATE_SIZES.medium.tube_radius_m,
      // Unknown/missing types fall back to the canonical fly-through square, so
      // a pre-type-feature course (no `type` field) loads unchanged.
      type: GATE_TYPES[g.type] ? g.type : DEFAULT_GATE_TYPE,
    };
    // Turn markers carry a normalized pass-side; fly-through gates never do.
    if (isTurnMarker(out)) out.side = normalizeSide(g.side);
    if (typeof g.tag === 'string') out.tag = g.tag;
    // Banked/tilted orientation (P6); only kept when non-zero so a pre-P6 course
    // (no roll/pitch fields) deserializes to the identical flat gate.
    if (Number.isFinite(g.roll_rad) && g.roll_rad !== 0) out.roll_rad = g.roll_rad;
    if (Number.isFinite(g.pitch_rad) && g.pitch_rad !== 0) out.pitch_rad = g.pitch_rad;
    return out;
  });
  const out = { name: String(obj.name || '').trim(), gates };
  if (obj.world && typeof obj.world === 'object') out.world = obj.world;
  return out;
}

// Read the full { name -> course } map from a store (localStorage-shaped:
// getItem). Corrupt or missing JSON yields an empty map rather than throwing,
// so a bad blob never bricks the editor.
export function loadCourses(store) {
  try {
    const raw = store.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    // Must be a plain { name -> course } map. A JSON array (or any other
    // non-plain object) passes `typeof === 'object'` but would leak out as an
    // array — render() would then list its indices as course names and a later
    // saveCourse() would lose the course on JSON.stringify. Reject those.
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

// Save a named course into the store's map, returning the updated map. An empty
// name is rejected (throws) so the UI can surface it; saving over an existing
// name overwrites it.
export function saveCourse(store, name, gates) {
  const clean = String(name || '').trim();
  if (!clean) throw new Error('Course name is required');
  const courses = loadCourses(store);
  courses[clean] = serializeCourse(clean, gates);
  store.setItem(STORAGE_KEY, JSON.stringify(courses));
  return courses;
}

// Delete a named course from the store, returning the updated map.
export function deleteCourse(store, name) {
  const courses = loadCourses(store);
  delete courses[name];
  store.setItem(STORAGE_KEY, JSON.stringify(courses));
  return courses;
}

/**
 * Encode a course to a base64 share string.
 * Uses the same serializeCourse envelope so it round-trips through deserializeCourse.
 * Works in both browser (btoa) and Node (Buffer) environments.
 */
export function courseToShareString(name, gates) {
  const envelope = serializeCourse(name, gates);
  const json = JSON.stringify(envelope);
  // Browser: btoa; Node (tests): Buffer.from
  if (typeof btoa === 'function') {
    return btoa(unescape(encodeURIComponent(json)));
  }
  return Buffer.from(json, 'utf8').toString('base64');
}

/**
 * Decode a base64 share string back to { name, gates }.
 * Throws (propagated from deserializeCourse) on malformed or wrong-schema input.
 */
export function courseFromShareString(str) {
  let json;
  try {
    if (typeof atob === 'function') {
      json = decodeURIComponent(escape(atob(str.trim())));
    } else {
      json = Buffer.from(str.trim(), 'base64').toString('utf8');
    }
  } catch {
    throw new Error('Invalid share string (not valid base64)');
  }
  let obj;
  try {
    obj = JSON.parse(json);
  } catch {
    throw new Error('Invalid share string (not valid JSON after decode)');
  }
  return deserializeCourse(obj);
}

// ---------------------------------------------------------------------------
// Panel UI + key/role wiring (browser-only; not exercised by the unit tests)
// ---------------------------------------------------------------------------

let panelEl = null;
let visible = false;
let ctx = null; // { sim, renderer }
let gates = []; // the live working course (physics-frame gate list)
let selected = -1; // index into gates, or -1

// Spawn offset ahead of the active drone so a new gate lands in view rather
// than on top of the camera (physics frame: +y is north / forward-ish).
const SPAWN_AHEAD_M = 8;
const NUDGE_M = 1; // arrow-button translate step
const YAW_STEP_RAD = Math.PI / 12; // 15° per rotate click
const TILT_STEP_RAD = Math.PI / 12; // 15° per roll/pitch (bank/dive) click

export function initGateEditor(sim, renderer, onEdit) {
  ctx = { sim, renderer, onEdit };
  // Seed the working course from whatever the world shipped with so the editor
  // opens on the real track; the renderer already drew it at boot.
  try {
    gates = cloneGates(sim.get_gates());
  } catch {
    gates = [];
  }
  ctx.originalGates = cloneGates(gates);
}

// Push the working course to the scene (single source of truth → render).
function syncScene() {
  if (!ctx) return;
  if (ctx.onEdit) ctx.onEdit(gates);
  else ctx.renderer.setGates(gates);
  highlightSelection();
}

// Tint the selected gate so the pilot can see which one the controls act on.
// Gate frames are now emissive LED materials (gate-mesh-factory.js): the selected
// gate glows bright green; a de-selected gate is restored to its LED accent
// colour (stashed on userData.accentColor by the factory) so the iconic glow
// survives a selection cycle. Falls back to the legacy red if no accent stash.
function highlightSelection() {
  if (!ctx) return;
  const SELECT_COLOR = 0x44ff88;
  const meshes = ctx.renderer.getGateMeshes();
  meshes.forEach((m, i) => {
    const mat = m.material;
    if (!mat || !mat.color) return;
    const accent = m.userData?.accentColor ?? 0xff4444;
    const tint = i === selected ? SELECT_COLOR : accent;
    mat.color.setHex(tint);
    // Drive the emissive term too so the LED glow tracks the tint (no-op on the
    // legacy non-emissive materials, which simply lack `.emissive`).
    if (mat.emissive) mat.emissive.setHex(tint);
  });
}

// Best-effort active-drone position (physics frame) for spawn placement.
function spawnCenter() {
  try {
    const id = getRuntime('fpvSim') && getRuntime('fpvRenderer') ? ctx.renderer.activeDroneId : 0;
    const st = ctx.sim.get_drone_state(id);
    if (st && st.position) {
      return [st.position[0], st.position[1] + SPAWN_AHEAD_M, st.position[2]];
    }
  } catch {
    // fall through to a sensible default
  }
  return [0, SPAWN_AHEAD_M, 3];
}

function applyAndRender() {
  syncScene();
  render();
}

export function toggleGateEditor(sim, renderer) {
  if (!ctx) initGateEditor(sim, renderer);
  visible = !visible;
  if (!visible) {
    closeWindow('gate-editor-panel');
    return;
  }
  if (!panelEl) buildPanel();
  registerWindow(panelEl, {
    id: 'gate-editor-panel', title: 'Gate editor', defaultSize: { width: 260 },
    onClose: () => { visible = false; selected = -1; highlightSelection(); },
  });
  openWindow('gate-editor-panel');
  render();
}

function buildPanel() {
  panelEl = document.createElement('div');
  panelEl.id = 'gate-editor-panel';
  Object.assign(panelEl.style, {
    position: 'absolute',
    top: '70px',
    right: '12px',
    width: '260px',
    maxHeight: '70vh',
    overflowY: 'auto',
    padding: '10px 12px',
    background: 'rgba(20, 20, 40, 0.92)',
    border: '1px solid #2a2a4a',
    borderRadius: '6px',
    font: '12px monospace',
    color: '#cfe3ff',
    zIndex: 30,
    pointerEvents: 'auto',
  });
  const overlay = document.getElementById('ui-overlay') || document.body;
  overlay.appendChild(panelEl);
}

// Shared button styling (matches sun-panel.js / tuning-panel.js look).
function styleButtons(root) {
  for (const b of root.querySelectorAll('button')) {
    Object.assign(b.style, {
      background: '#22224a',
      color: '#cfe3ff',
      border: '1px solid #3a3a6a',
      borderRadius: '4px',
      margin: '2px',
      padding: '2px 8px',
      cursor: 'pointer',
      font: 'inherit',
    });
  }
  for (const i of root.querySelectorAll('input, select')) {
    Object.assign(i.style, {
      background: '#101030',
      color: '#cfe3ff',
      border: '1px solid #3a3a6a',
      borderRadius: '4px',
      font: 'inherit',
    });
  }
}

// Attribute- and text-safe HTML escape (course names come from user input and
// imported JSON, and are interpolated into both an attribute and element text
// below, so quotes must be escaped too — the textContent trick used elsewhere
// leaves `"` intact and would break the dropdown / allow markup injection).
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function render() {
  if (!panelEl) return;
  const store = window.localStorage;
  const courses = loadCourses(store);
  const courseNames = Object.keys(courses).sort();

  const rows = gates.map((g, i) => {
    const sel = i === selected;
    const pos = `${g.center[0].toFixed(1)}, ${g.center[1].toFixed(1)}, ${g.center[2].toFixed(1)}`;
    return `<div class="ge-row" data-i="${i}" style="display:flex;align-items:center;gap:4px;padding:2px 0;${sel ? 'background:#1c3a28;border-radius:4px;' : ''}">
      <span style="flex:1;cursor:pointer" class="ge-pick" data-i="${i}">#${i + 1} ${pos}</span>
      <button class="ge-up" data-i="${i}" title="Move earlier">↑</button>
      <button class="ge-down" data-i="${i}" title="Move later">↓</button>
      <button class="ge-del" data-i="${i}" title="Delete">✕</button>
    </div>`;
  }).join('') || '<div style="opacity:0.6">No gates — Add one.</div>';

  panelEl.innerHTML = `
    <div style="font-weight:bold;margin-bottom:6px">GATE EDITOR — ${gates.length} gate${gates.length === 1 ? '' : 's'}</div>
    <div class="ge-row" style="display:flex;gap:4px;margin-bottom:6px">
      <button id="ge-add">+ Add gate</button>
      <select id="ge-size">
        <option value="small">small</option>
        <option value="medium" selected>medium</option>
        <option value="large">large</option>
      </select>
    </div>
    <div id="ge-list" style="margin-bottom:6px">${rows}</div>
    <div id="ge-edit" style="margin-bottom:6px"></div>
    <hr style="border-color:#2a2a4a">
    <div class="ge-row" style="display:flex;gap:4px;margin-bottom:4px">
      <button id="ge-yaws" title="Point each gate at the next">Auto-yaw</button>
      <button id="ge-reset" title="Reload world's default track">Reset track</button>
    </div>
    <div class="ge-row" style="display:flex;gap:4px;margin-bottom:4px">
      <input id="ge-name" placeholder="course name" style="flex:1" value="${courseNames.length ? '' : ''}">
      <button id="ge-save">Save</button>
    </div>
    <div class="ge-row" style="display:flex;gap:4px;margin-bottom:4px">
      <select id="ge-courses" style="flex:1">
        <option value="">— load course —</option>
        ${courseNames.map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('')}
      </select>
      <button id="ge-load">Load</button>
      <button id="ge-delcourse" title="Delete saved course">✕</button>
    </div>
    <div class="ge-row" style="display:flex;gap:4px">
      <button id="ge-export">Export JSON</button>
      <button id="ge-import">Import JSON</button>
      <input id="ge-file" type="file" accept="application/json" style="display:none">
    </div>
    <div class="ge-row" style="display:flex;gap:4px">
      <button id="ge-copy-str">Copy share string</button>
      <button id="ge-paste-str">Paste share string</button>
    </div>
  `;
  renderEditRow();
  styleButtons(panelEl);
  wireEvents();
}

// Per-gate fine controls (nudge / rotate / size), only when one is selected.
function renderEditRow() {
  const box = panelEl.querySelector('#ge-edit');
  if (selected < 0 || selected >= gates.length) {
    box.innerHTML = '<div style="opacity:0.6">Pick a gate to nudge / rotate.</div>';
    return;
  }
  box.innerHTML = `
    <div style="margin:4px 0">Gate #${selected + 1}</div>
    <div style="display:flex;gap:2px;flex-wrap:wrap">
      <button class="ge-nudge" data-d="x-">E-</button>
      <button class="ge-nudge" data-d="x+">E+</button>
      <button class="ge-nudge" data-d="y-">N-</button>
      <button class="ge-nudge" data-d="y+">N+</button>
      <button class="ge-nudge" data-d="z-">Down</button>
      <button class="ge-nudge" data-d="z+">Up</button>
      <button class="ge-rot" data-d="-" title="Yaw left">⟲</button>
      <button class="ge-rot" data-d="+" title="Yaw right">⟳</button>
      <button class="ge-roll" data-d="-" title="Bank left (roll)">Roll-</button>
      <button class="ge-roll" data-d="+" title="Bank right (roll)">Roll+</button>
      <button class="ge-pitch" data-d="-" title="Dive (tilt opening down)">Dive</button>
      <button class="ge-pitch" data-d="+" title="Launch (tilt opening up)">Launch</button>
    </div>`;
}

function wireEvents() {
  const $ = (sel) => panelEl.querySelector(sel);
  const all = (sel) => panelEl.querySelectorAll(sel);
  const store = window.localStorage;

  $('#ge-add').addEventListener('click', () => {
    const size = $('#ge-size').value;
    gates = addGate(gates, makeGate(spawnCenter(), size));
    selected = gates.length - 1;
    applyAndRender();
  });

  for (const el of all('.ge-pick')) {
    el.addEventListener('click', () => { selected = Number(el.dataset.i); highlightSelection(); render(); });
  }
  for (const el of all('.ge-up')) {
    el.addEventListener('click', () => {
      const i = Number(el.dataset.i);
      gates = reorderGate(gates, i, i - 1);
      selected = Math.max(0, i - 1);
      applyAndRender();
    });
  }
  for (const el of all('.ge-down')) {
    el.addEventListener('click', () => {
      const i = Number(el.dataset.i);
      gates = reorderGate(gates, i, i + 1);
      selected = Math.min(gates.length - 1, i + 1);
      applyAndRender();
    });
  }
  for (const el of all('.ge-del')) {
    el.addEventListener('click', () => {
      const i = Number(el.dataset.i);
      gates = deleteGate(gates, i);
      if (selected >= gates.length) selected = gates.length - 1;
      applyAndRender();
    });
  }
  for (const el of all('.ge-nudge')) {
    el.addEventListener('click', () => {
      const map = {
        'x-': [-NUDGE_M, 0, 0], 'x+': [NUDGE_M, 0, 0],
        'y-': [0, -NUDGE_M, 0], 'y+': [0, NUDGE_M, 0],
        'z-': [0, 0, -NUDGE_M], 'z+': [0, 0, NUDGE_M],
      };
      gates = moveGate(gates, selected, map[el.dataset.d]);
      applyAndRender();
    });
  }
  for (const el of all('.ge-rot')) {
    el.addEventListener('click', () => {
      const g = gates[selected];
      const yaw = g.yaw_rad + (el.dataset.d === '+' ? YAW_STEP_RAD : -YAW_STEP_RAD);
      gates = updateGate(gates, selected, { yaw_rad: yaw });
      applyAndRender();
    });
  }
  for (const el of all('.ge-roll')) {
    el.addEventListener('click', () => {
      const g = gates[selected];
      const step = el.dataset.d === '+' ? TILT_STEP_RAD : -TILT_STEP_RAD;
      const roll_rad = (Number.isFinite(g.roll_rad) ? g.roll_rad : 0) + step;
      gates = updateGate(gates, selected, { roll_rad });
      applyAndRender();
    });
  }
  for (const el of all('.ge-pitch')) {
    el.addEventListener('click', () => {
      const g = gates[selected];
      const step = el.dataset.d === '+' ? TILT_STEP_RAD : -TILT_STEP_RAD;
      const pitch_rad = (Number.isFinite(g.pitch_rad) ? g.pitch_rad : 0) + step;
      gates = updateGate(gates, selected, { pitch_rad });
      applyAndRender();
    });
  }

  $('#ge-yaws').addEventListener('click', () => { gates = recomputeYaws(gates); applyAndRender(); });
  $('#ge-reset').addEventListener('click', () => {
    gates = cloneGates(ctx.originalGates);
    selected = -1;
    applyAndRender();
  });

  $('#ge-save').addEventListener('click', () => {
    const name = $('#ge-name').value;
    try { saveCourse(store, name, gates); render(); } catch (e) { alert(e.message); }
  });
  $('#ge-load').addEventListener('click', () => {
    const name = $('#ge-courses').value;
    if (!name) return;
    const courses = loadCourses(store);
    try {
      const { gates: g } = deserializeCourse(courses[name]);
      gates = g; selected = -1; applyAndRender();
    } catch (e) { alert(`Load failed: ${e.message}`); }
  });
  $('#ge-delcourse').addEventListener('click', () => {
    const name = $('#ge-courses').value;
    if (name) { deleteCourse(store, name); render(); }
  });

  $('#ge-export').addEventListener('click', () => {
    const name = $('#ge-name').value || 'course';
    const blob = new Blob([JSON.stringify(serializeCourse(name, gates), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `fpvsim_course_${name.replace(/\s+/g, '_')}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  });
  $('#ge-import').addEventListener('click', () => $('#ge-file').click());
  $('#ge-file').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const { name, gates: g } = deserializeCourse(JSON.parse(reader.result));
        gates = g; selected = -1;
        if (name) panelEl.querySelector('#ge-name').value = name;
        applyAndRender();
      } catch (err) { alert(`Import failed: ${err.message}`); }
    };
    reader.readAsText(file);
  });

  $('#ge-copy-str').addEventListener('click', () => {
    const name = $('#ge-name').value || 'course';
    try {
      const str = courseToShareString(name, gates);
      navigator.clipboard.writeText(str).catch(() => {
        prompt('Copy this share string:', str);
      });
    } catch (e) { alert(`Copy failed: ${e.message}`); }
  });

  $('#ge-paste-str').addEventListener('click', async () => {
    let str;
    try {
      str = await navigator.clipboard.readText();
    } catch {
      str = prompt('Paste share string here:') || '';
    }
    if (!str) return;
    try {
      const { name: n, gates: g } = courseFromShareString(str);
      gates = g; selected = -1;
      if (n && panelEl) panelEl.querySelector('#ge-name').value = n;
      applyAndRender();
    } catch (err) { alert(`Import failed: ${err.message}`); }
  });
}
