// gate-collision-mode.js — Virtual (pass-through holographic) vs Physical
// (solid tube frame) gate collision preference.
//
// Three modes:
//   - 'auto' (default): Beginner courses & free-fly practice loops use virtual
//     pass-through gates so skimming a rim does not end the run; Intermediate,
//     Advanced, and Technical courses use solid physical gate frames.
//   - 'virtual': Every race gate is holographic / pass-through (still scored).
//   - 'physical': Every race gate has solid frame collisions in Rust physics.
//
// Pure & storage-injected so unit tests run cleanly in Node without a DOM.

export const LS_KEY_GATE_COLLISION = 'fpvsim.gateCollisionMode';

export const GATE_COLLISION_MODES = ['auto', 'virtual', 'physical'];

export const GATE_COLLISION_OPTIONS = [
  { id: 'auto',     label: 'Auto (Virtual on Beginner, Solid on Intermediate+)' },
  { id: 'virtual',  label: 'Virtual (Pass-through on all courses)' },
  { id: 'physical', label: 'Physical (Solid frame collisions on all courses)' },
];

function getStorage(storage) {
  if (storage !== undefined) return storage;
  return typeof localStorage !== 'undefined' ? localStorage : null;
}

export function normalizeGateCollisionMode(raw) {
  const s = String(raw || '').toLowerCase().trim();
  return GATE_COLLISION_MODES.includes(s) ? s : 'auto';
}

export function loadGateCollisionMode(storage) {
  const s = getStorage(storage);
  if (!s) return 'auto';
  try {
    return normalizeGateCollisionMode(s.getItem(LS_KEY_GATE_COLLISION));
  } catch {
    return 'auto';
  }
}

export function saveGateCollisionMode(mode, storage) {
  const norm = normalizeGateCollisionMode(mode);
  const s = getStorage(storage);
  if (s) {
    try { s.setItem(LS_KEY_GATE_COLLISION, norm); } catch { /* quota */ }
  }
  return norm;
}

/**
 * Decide whether the active course's gates should be virtual (pass-through)
 * rather than physically collidable.
 *
 * @param {'auto'|'virtual'|'physical'} mode
 * @param {string|null|undefined} category — 'beginner'|'intermediate'|'advanced'|'technical'|'freefly'
 * @returns {boolean}
 */
export function areGatesVirtual(mode, category = null) {
  const m = normalizeGateCollisionMode(mode);
  if (m === 'virtual') return true;
  if (m === 'physical') return false;
  const cat = String(category || '').toLowerCase().trim();
  // In 'auto' mode, Beginner courses and casual free-fly tracks use virtual gates;
  // Intermediate, Advanced, Technical, and custom race courses use solid frames.
  return cat === 'beginner' || cat === 'freefly';
}
