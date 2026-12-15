/**
 * controller-presets.js
 *
 * Built-in controller mapping defaults (including RadioMaster Pocket) and
 * localStorage-backed CRUD for user-defined custom presets.
 *
 * Pure data + storage helpers (no DOM dependency) so tests and the Controller
 * panel share one canonical preset store.
 *
 * Storage key uses the `controller_mapping_` prefix so settings-panel.js
 * automatically includes custom presets in Settings Export / Import / Reset.
 */

import { copyRange } from './radio-calibration.js';

export const PRESETS_STORAGE_KEY = 'controller_mapping_presets';
const MAX_PRESET_NAME_LEN = 48;

// ---------------------------------------------------------------------------
// Built-in controller presets (read-only)
// ---------------------------------------------------------------------------

/**
 * Built-in presets in EdgeTX Classic USB Joystick channel order:
 *   CH1–CH8 -> Axis 0..7
 *   CH9+    -> Btn 0+
 *
 * `match` (optional RegExp) enables automatic default selection on first
 * connect when the controller has no saved mapping in localStorage yet.
 */
export const BUILTIN_CONTROLLER_PRESETS = Object.freeze([
  Object.freeze({
    id: 'builtin:radiomaster-pocket-aetr',
    name: 'RadioMaster Pocket (AETR)',
    builtin: true,
    match: /radiomaster\s+pocket/i,
    cameraAngle: 30,
    axes: Object.freeze([
      Object.freeze({ role: 'roll', inverted: false }),        // CH1 Ail (Right X)
      Object.freeze({ role: 'pitch', inverted: false }),       // CH2 Ele (Right Y)
      Object.freeze({ role: 'throttle', inverted: false }),    // CH3 Thr (Left Y)
      Object.freeze({ role: 'yaw', inverted: false }),         // CH4 Rud (Left X)
      Object.freeze({ role: 'arm', inverted: false }),         // CH5 SA (2-pos button)
      Object.freeze({ role: 'aux1', inverted: false }),        // CH6 SB (3-pos flight mode)
      Object.freeze({ role: 'turtleMode', inverted: false }),  // CH7 SC (3-pos toggle)
      Object.freeze({ role: 'cameraAngle', inverted: false }), // CH8 S1 (rotary pot, axisLive-gated)
    ]),
    buttons: Object.freeze([
      Object.freeze({ role: 'reset' }),        // CH9 SE (momentary rear button)
      Object.freeze({ role: 'switchCamera' }), // CH10 SD (2-pos button)
    ]),
  }),
  Object.freeze({
    id: 'builtin:radiomaster-pocket-taer',
    name: 'RadioMaster Pocket (TAER)',
    builtin: true,
    cameraAngle: 30,
    axes: Object.freeze([
      Object.freeze({ role: 'throttle', inverted: false }),    // CH1 Thr (Left Y)
      Object.freeze({ role: 'roll', inverted: false }),        // CH2 Ail (Right X)
      Object.freeze({ role: 'pitch', inverted: false }),       // CH3 Ele (Right Y)
      Object.freeze({ role: 'yaw', inverted: false }),         // CH4 Rud (Left X)
      Object.freeze({ role: 'arm', inverted: false }),         // CH5 SA
      Object.freeze({ role: 'aux1', inverted: false }),        // CH6 SB
      Object.freeze({ role: 'turtleMode', inverted: false }),  // CH7 SC
      Object.freeze({ role: 'cameraAngle', inverted: false }), // CH8 S1
    ]),
    buttons: Object.freeze([
      Object.freeze({ role: 'reset' }),        // CH9 SE
      Object.freeze({ role: 'switchCamera' }), // CH10 SD
    ]),
  }),
  Object.freeze({
    id: 'builtin:edgetx-generic-aetr',
    name: 'EdgeTX / OpenTX (AETR)',
    builtin: true,
    cameraAngle: 30,
    axes: Object.freeze([
      Object.freeze({ role: 'roll', inverted: false }),
      Object.freeze({ role: 'pitch', inverted: false }),
      Object.freeze({ role: 'throttle', inverted: false }),
      Object.freeze({ role: 'yaw', inverted: false }),
      Object.freeze({ role: 'arm', inverted: false }),
      Object.freeze({ role: 'aux1', inverted: false }),
      Object.freeze({ role: 'aux2', inverted: false }),
      Object.freeze({ role: 'reset', inverted: false }),
    ]),
    buttons: Object.freeze([
      Object.freeze({ role: 'switchCamera' }),
    ]),
  }),
]);

/**
 * Find the built-in default preset for a browser Gamepad.id string, or null if
 * no built-in auto-match applies.
 */
export function defaultPresetForController(controllerId) {
  if (typeof controllerId !== 'string' || !controllerId) return null;
  return BUILTIN_CONTROLLER_PRESETS.find((p) => p.match && p.match.test(controllerId)) || null;
}

// ---------------------------------------------------------------------------
// Sanitization + storage helpers
// ---------------------------------------------------------------------------

function clampCameraAngle(angle) {
  if (typeof angle !== 'number' || !Number.isFinite(angle)) return 30;
  return Math.max(-10, Math.min(50, Math.round(angle)));
}

export function sanitizePresetPayload(data, { validAxisRoles = null, validButtonRoles = null } = {}) {
  const axes = Array.isArray(data?.axes)
    ? data.axes.map((a) => ({
      role: typeof a?.role === 'string' && (!validAxisRoles || validAxisRoles.includes(a.role))
        ? a.role
        : 'none',
      inverted: !!a?.inverted,
      ...copyRange(a),
    }))
    : [];
  const buttons = Array.isArray(data?.buttons)
    ? data.buttons.map((b) => ({
      role: typeof b?.role === 'string' && (!validButtonRoles || validButtonRoles.includes(b.role))
        ? b.role
        : 'none',
    }))
    : [];
  return {
    axes,
    buttons,
    cameraAngle: clampCameraAngle(data?.cameraAngle),
  };
}

function normalizeName(raw) {
  return String(raw ?? '').trim().replace(/\s+/g, ' ').slice(0, MAX_PRESET_NAME_LEN);
}

function slugify(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'preset';
}

function getStorage(storage) {
  if (storage !== undefined) return storage;
  return typeof localStorage !== 'undefined' ? localStorage : null;
}

export function loadCustomPresets(storage, roleGuards) {
  const store = getStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(PRESETS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set();
    const out = [];
    for (const entry of parsed) {
      if (!entry || typeof entry.id !== 'string' || !entry.id.startsWith('custom:')) continue;
      if (seen.has(entry.id)) continue;
      const name = normalizeName(entry.name);
      if (!name) continue;
      seen.add(entry.id);
      const clean = sanitizePresetPayload(entry, roleGuards);
      out.push({
        id: entry.id,
        name,
        builtin: false,
        ...clean,
      });
    }
    return out;
  } catch (_) {
    return [];
  }
}

function persistCustomPresets(presets, storage) {
  const store = getStorage(storage);
  if (!store) return { ok: false, error: 'Storage unavailable' };
  try {
    const serializable = presets.map(({ id, name, axes, buttons, cameraAngle }) => ({
      id, name, axes, buttons, cameraAngle,
    }));
    store.setItem(PRESETS_STORAGE_KEY, JSON.stringify(serializable));
    return { ok: true };
  } catch (_) {
    return { ok: false, error: 'Failed to save presets (storage unavailable)' };
  }
}

function clonePreset(p) {
  return {
    id: p.id,
    name: p.name,
    builtin: !!p.builtin,
    cameraAngle: p.cameraAngle,
    axes: p.axes.map((a) => ({ role: a.role, inverted: !!a.inverted, ...copyRange(a) })),
    buttons: p.buttons.map((b) => ({ role: b.role })),
  };
}

// ---------------------------------------------------------------------------
// Public CRUD API
// ---------------------------------------------------------------------------

/** Return all presets (built-in first, then user custom presets). */
export function listPresets(storage, roleGuards) {
  const custom = loadCustomPresets(storage, roleGuards);
  return [
    ...BUILTIN_CONTROLLER_PRESETS.map(clonePreset),
    ...custom.map(clonePreset),
  ];
}

/** Look up a single built-in or custom preset by id. */
export function getPreset(id, storage, roleGuards) {
  if (!id) return null;
  const builtin = BUILTIN_CONTROLLER_PRESETS.find((p) => p.id === id);
  if (builtin) return clonePreset(builtin);
  const custom = loadCustomPresets(storage, roleGuards).find((p) => p.id === id);
  return custom ? clonePreset(custom) : null;
}

/** Create and persist a new custom preset. Rejects blank or duplicate names. */
export function createCustomPreset(rawName, data, storage, roleGuards) {
  const name = normalizeName(rawName);
  if (!name) return { ok: false, error: 'Preset name is required' };
  const all = listPresets(storage, roleGuards);
  if (all.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
    return { ok: false, error: `A preset named "${name}" already exists` };
  }
  const existing = loadCustomPresets(storage, roleGuards);
  const existingIds = new Set(existing.map((p) => p.id));
  const baseSlug = slugify(name);
  let id = `custom:${baseSlug}`;
  let suffix = 2;
  while (existingIds.has(id)) {
    id = `custom:${baseSlug}-${suffix++}`;
  }
  const clean = sanitizePresetPayload(data, roleGuards);
  const preset = { id, name, builtin: false, ...clean };
  const saved = persistCustomPresets([...existing, preset], storage);
  if (!saved.ok) return saved;
  return { ok: true, preset: clonePreset(preset) };
}

/** Overwrite an existing custom preset's mapping (and optionally rename it). */
export function updateCustomPreset(id, data, storage, roleGuards) {
  if (!id || !id.startsWith('custom:')) {
    return { ok: false, error: 'Built-in presets cannot be modified' };
  }
  const existing = loadCustomPresets(storage, roleGuards);
  const idx = existing.findIndex((p) => p.id === id);
  if (idx === -1) return { ok: false, error: 'Preset not found' };

  let name = existing[idx].name;
  if (data && data.name !== undefined) {
    const nextName = normalizeName(data.name);
    if (!nextName) return { ok: false, error: 'Preset name is required' };
    const conflict = listPresets(storage, roleGuards).some(
      (p) => p.id !== id && p.name.toLowerCase() === nextName.toLowerCase(),
    );
    if (conflict) return { ok: false, error: `A preset named "${nextName}" already exists` };
    name = nextName;
  }

  const clean = sanitizePresetPayload(data, roleGuards);
  const updated = { id, name, builtin: false, ...clean };
  const next = existing.slice();
  next[idx] = updated;
  const saved = persistCustomPresets(next, storage);
  if (!saved.ok) return saved;
  return { ok: true, preset: clonePreset(updated) };
}

/** Rename an existing custom preset without altering its axis/button mapping. */
export function renameCustomPreset(id, rawNewName, storage, roleGuards) {
  if (!id || !id.startsWith('custom:')) {
    return { ok: false, error: 'Built-in presets cannot be renamed' };
  }
  const existing = loadCustomPresets(storage, roleGuards);
  const target = existing.find((p) => p.id === id);
  if (!target) return { ok: false, error: 'Preset not found' };
  return updateCustomPreset(id, { ...target, name: rawNewName }, storage, roleGuards);
}

/** Delete an existing custom preset. Built-in presets are protected. */
export function deleteCustomPreset(id, storage, roleGuards) {
  if (!id || !id.startsWith('custom:')) {
    return { ok: false, error: 'Built-in presets cannot be deleted' };
  }
  const existing = loadCustomPresets(storage, roleGuards);
  const next = existing.filter((p) => p.id !== id);
  if (next.length === existing.length) return { ok: false, error: 'Preset not found' };
  const saved = persistCustomPresets(next, storage);
  if (!saved.ok) return saved;
  return { ok: true };
}
