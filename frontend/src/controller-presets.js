/**
 * controller-presets.js
 *
 * Built-in controller mapping defaults for the 5 most common FPV & gaming
 * controllers (RadioMaster Pocket, RadioMaster Boxer/TX16S, DJI FPV Controller,
 * Xbox / Standard Gamepad, PlayStation DualSense / DualShock) plus localStorage
 * CRUD for user-defined custom presets.
 *
 * Pure data + storage helpers (no DOM dependency) so tests, the interactive
 * visual controller diagram, and the Controller panel share one canonical store.
 */

import { copyRange } from './radio-calibration.js';

export const PRESETS_STORAGE_KEY = 'controller_mapping_presets';
const MAX_PRESET_NAME_LEN = 48;

export const THROTTLE_MODES = Object.freeze({ FULL: 'full', CENTERED: 'centered' });

export function normalizeThrottleMode(raw) {
  return raw === THROTTLE_MODES.CENTERED ? THROTTLE_MODES.CENTERED : THROTTLE_MODES.FULL;
}

// ---------------------------------------------------------------------------
// Built-in controller presets (read-only)
// ---------------------------------------------------------------------------

/**
 * Built-in presets in EdgeTX Classic USB Joystick channel order (FPV radios)
 * or W3C Standard Gamepad layout (Xbox / PlayStation):
 *   FPV Radios: CH1–CH8 -> Axis 0..7, CH9+ -> Btn 0+
 *   Gamepads:   Axes 0/1 = Left Stick (X/Y, Y inverted), Axes 2/3 = Right Stick
 *               Buttons: 0=A/Cross, 1=B/Circle, 2=X/Square, 3=Y/Tri, 4=LB/L1, 5=RB/R1
 *
 * `match` (optional RegExp) enables automatic default selection on first
 * connect when the controller has no saved mapping in localStorage yet.
 */
export const BUILTIN_CONTROLLER_PRESETS = Object.freeze([
  Object.freeze({
    id: 'builtin:radiomaster-pocket-aetr',
    name: 'RadioMaster Pocket (AETR)',
    shortName: 'RadioMaster Pocket',
    shape: 'pocket',
    kind: 'radio',
    throttleMode: 'full',
    summary: 'Compact EdgeTX FPV radio · Non-centering throttle gimbal',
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
    shortName: 'Pocket (TAER)',
    shape: 'pocket',
    kind: 'radio',
    throttleMode: 'full',
    summary: 'Compact EdgeTX FPV radio · TAER channel order',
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
    id: 'builtin:radiomaster-boxer-aetr',
    name: 'RadioMaster Boxer / TX16S (AETR)',
    shortName: 'Boxer / TX16S',
    shape: 'boxer',
    kind: 'radio',
    throttleMode: 'full',
    summary: 'Full-size EdgeTX radio · 4 shoulder toggles + rotary tilt',
    builtin: true,
    match: /radiomaster\s+(boxer|tx16s|zorro|gx12)|tx16s|edgetx/i,
    cameraAngle: 30,
    axes: Object.freeze([
      Object.freeze({ role: 'roll', inverted: false }),        // CH1 Ail
      Object.freeze({ role: 'pitch', inverted: false }),       // CH2 Ele
      Object.freeze({ role: 'throttle', inverted: false }),    // CH3 Thr
      Object.freeze({ role: 'yaw', inverted: false }),         // CH4 Rud
      Object.freeze({ role: 'arm', inverted: false }),         // CH5 SA (Arm)
      Object.freeze({ role: 'aux1', inverted: false }),        // CH6 SB (Flight Mode 3-pos)
      Object.freeze({ role: 'turtleMode', inverted: false }),  // CH7 SC (Turtle)
      Object.freeze({ role: 'cameraAngle', inverted: false }), // CH8 S1 (Camera tilt pot)
    ]),
    buttons: Object.freeze([
      Object.freeze({ role: 'reset' }),        // CH9 SD / SH momentary
      Object.freeze({ role: 'switchCamera' }), // CH10 SF
      Object.freeze({ role: 'coursePicker' }), // CH11 6-pos / extra button
    ]),
  }),
  Object.freeze({
    id: 'builtin:dji-fpv-controller',
    name: 'DJI FPV Controller 2 / 3',
    shortName: 'DJI FPV 2 / 3',
    shape: 'dji',
    kind: 'radio',
    throttleMode: 'full',
    summary: 'DJI USB-C FPV controller · Mode 2 gimbals + N/S/M switch',
    builtin: true,
    match: /\bdji\b/i,
    cameraAngle: 25,
    axes: Object.freeze([
      Object.freeze({ role: 'roll', inverted: false }),        // Right X
      Object.freeze({ role: 'pitch', inverted: false }),       // Right Y
      Object.freeze({ role: 'throttle', inverted: false }),    // Left Y
      Object.freeze({ role: 'yaw', inverted: false }),         // Left X
      Object.freeze({ role: 'aux1', inverted: false }),        // Flight Mode switch (N/S/M)
      Object.freeze({ role: 'cameraAngle', inverted: false }), // Gimbal dial
    ]),
    buttons: Object.freeze([
      Object.freeze({ role: 'arm' }),          // Start / Stop button
      Object.freeze({ role: 'reset' }),        // C1 / Pause button
      Object.freeze({ role: 'switchCamera' }), // Record / Shutter button
      Object.freeze({ role: 'turtleMode' }),   // C2 button
    ]),
  }),
  Object.freeze({
    id: 'builtin:xbox-gamepad',
    name: 'Xbox / Standard Gamepad',
    shortName: 'Xbox Gamepad',
    shape: 'xbox',
    kind: 'gamepad',
    throttleMode: 'centered',
    summary: 'Spring-centered thumbsticks · Center stick = 0% idle throttle',
    builtin: true,
    match: /xbox|xinput|045e|standard gamepad/i,
    cameraAngle: 25,
    axes: Object.freeze([
      Object.freeze({ role: 'yaw', inverted: false }),      // Axis 0: Left Stick X
      Object.freeze({ role: 'throttle', inverted: true }),  // Axis 1: Left Stick Y (up = -1 -> +1)
      Object.freeze({ role: 'roll', inverted: false }),     // Axis 2: Right Stick X
      Object.freeze({ role: 'pitch', inverted: true }),     // Axis 3: Right Stick Y (up = -1 -> +1)
    ]),
    buttons: Object.freeze([
      Object.freeze({ role: 'switchCamera' }), // Btn 0: A
      Object.freeze({ role: 'coursePicker' }), // Btn 1: B
      Object.freeze({ role: 'turtleMode' }),   // Btn 2: X
      Object.freeze({ role: 'flightMode' }),   // Btn 3: Y (cycle Acro/Angle/Horizon)
      Object.freeze({ role: 'arm' }),          // Btn 4: LB (Arm / Disarm)
      Object.freeze({ role: 'reset' }),        // Btn 5: RB (Reset quad)
    ]),
  }),
  Object.freeze({
    id: 'builtin:playstation-gamepad',
    name: 'PlayStation DualSense / DualShock',
    shortName: 'DualSense / PS',
    shape: 'playstation',
    kind: 'gamepad',
    throttleMode: 'centered',
    summary: 'Spring-centered symmetrical sticks · Center stick = 0% idle throttle',
    builtin: true,
    match: /dualsense|dualshock|playstation|wireless controller|054c/i,
    cameraAngle: 25,
    axes: Object.freeze([
      Object.freeze({ role: 'yaw', inverted: false }),      // Axis 0: Left Stick X
      Object.freeze({ role: 'throttle', inverted: true }),  // Axis 1: Left Stick Y (up = -1 -> +1)
      Object.freeze({ role: 'roll', inverted: false }),     // Axis 2: Right Stick X
      Object.freeze({ role: 'pitch', inverted: true }),     // Axis 3: Right Stick Y (up = -1 -> +1)
    ]),
    buttons: Object.freeze([
      Object.freeze({ role: 'switchCamera' }), // Btn 0: Cross (×)
      Object.freeze({ role: 'coursePicker' }), // Btn 1: Circle (○)
      Object.freeze({ role: 'turtleMode' }),   // Btn 2: Square (□)
      Object.freeze({ role: 'flightMode' }),   // Btn 3: Triangle (△)
      Object.freeze({ role: 'arm' }),          // Btn 4: L1 (Arm / Disarm)
      Object.freeze({ role: 'reset' }),        // Btn 5: R1 (Reset quad)
    ]),
  }),
  Object.freeze({
    id: 'builtin:edgetx-generic-aetr',
    name: 'EdgeTX / OpenTX (AETR)',
    shortName: 'EdgeTX Generic',
    shape: 'boxer',
    kind: 'radio',
    throttleMode: 'full',
    summary: 'Generic OpenTX / EdgeTX USB joystick',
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

/** Primary 5 featured controllers shown in the visual controller picker. */
export const FEATURED_CONTROLLER_PRESET_IDS = Object.freeze([
  'builtin:radiomaster-pocket-aetr',
  'builtin:radiomaster-boxer-aetr',
  'builtin:dji-fpv-controller',
  'builtin:xbox-gamepad',
  'builtin:playstation-gamepad',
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
    throttleMode: normalizeThrottleMode(data?.throttleMode),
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
    const serializable = presets.map(({ id, name, axes, buttons, cameraAngle, throttleMode }) => ({
      id, name, axes, buttons, cameraAngle, throttleMode: normalizeThrottleMode(throttleMode),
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
    shortName: p.shortName || p.name,
    shape: p.shape || 'pocket',
    kind: p.kind || 'radio',
    summary: p.summary || '',
    builtin: !!p.builtin,
    cameraAngle: p.cameraAngle,
    throttleMode: normalizeThrottleMode(p.throttleMode),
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
