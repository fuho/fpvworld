/**
 * Tests for built-in controller defaults (RadioMaster Pocket) and custom
 * controller mapping preset CRUD (controller-presets.js + controller-mapping.js).
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  PRESETS_STORAGE_KEY,
  BUILTIN_CONTROLLER_PRESETS,
  defaultPresetForController,
  sanitizePresetPayload,
  listPresets,
  getPreset,
  loadCustomPresets,
  createCustomPreset,
  updateCustomPreset,
  renameCustomPreset,
  deleteCustomPreset,
} from './controller-presets.js';
import {
  ControllerMapping,
  AXIS_ROLES,
  BUTTON_ROLES,
  formatAxisLiveState,
} from './controller-mapping.js';

function makeGamepad({ axes = [], buttons = [] } = {}) {
  return {
    axes,
    buttons: buttons.map((pressed) => ({ pressed })),
  };
}

const ROLE_GUARDS = { validAxisRoles: AXIS_ROLES, validButtonRoles: BUTTON_ROLES };

beforeEach(() => {
  localStorage.clear();
});

// ---------------------------------------------------------------------------
// Built-in RadioMaster Pocket default & matching
// ---------------------------------------------------------------------------

describe('defaultPresetForController', () => {
  it('matches standard browser HID IDs for RadioMaster Pocket', () => {
    const ids = [
      'Radiomaster Pocket Joystick (Vendor: 1209 Product: 4f54)',
      'RadioMaster Pocket',
      'RADIOMASTER  POCKET EdgeTX',
    ];
    for (const id of ids) {
      const preset = defaultPresetForController(id);
      expect(preset).not.toBeNull();
      expect(preset.id).toBe('builtin:radiomaster-pocket-aetr');
      expect(preset.builtin).toBe(true);
    }
  });

  it('auto-matches RadioMaster Boxer/TX16S, DJI FPV, Xbox, and PlayStation controllers', () => {
    expect(defaultPresetForController('RadioMaster Boxer EdgeTX')?.id).toBe('builtin:radiomaster-boxer-aetr');
    expect(defaultPresetForController('DJI FPV Remote Controller 2')?.id).toBe('builtin:dji-fpv-controller');
    expect(defaultPresetForController('Xbox Wireless Controller')?.id).toBe('builtin:xbox-gamepad');
    expect(defaultPresetForController('DualSense Wireless Controller (Vendor: 054c)')?.id).toBe('builtin:playstation-gamepad');
  });

  it('uses centered throttle mode for spring-centered gamepads (0% at rest, 100% full up)', () => {
    const m = new ControllerMapping('Xbox Wireless Controller', 4, 16);
    expect(m.throttleMode).toBe('centered');
    // Left stick centered (raw=0) -> 0% throttle (safe idle for arming!)
    expect(m.getMappedInput(makeGamepad({ axes: [0, 0, 0, 0] })).throttle).toBe(0);
    // Left stick pushed full up (raw=-1, inverted -> val=+1) -> 100% throttle
    expect(m.getMappedInput(makeGamepad({ axes: [0, -1, 0, 0] })).throttle).toBeCloseTo(1, 5);
    // Left stick pulled down (raw=+1, inverted -> val=-1) -> still 0% idle
    expect(m.getMappedInput(makeGamepad({ axes: [0, 1, 0, 0] })).throttle).toBe(0);
  });

  it('returns null for unknown controllers or non-string inputs', () => {
    expect(defaultPresetForController('test-controller')).toBeNull();
    expect(defaultPresetForController('Unknown Custom HID Device')).toBeNull();
    expect(defaultPresetForController('')).toBeNull();
    expect(defaultPresetForController(null)).toBeNull();
  });

  it('uses only valid AXIS_ROLES and BUTTON_ROLES across all built-in presets', () => {
    for (const preset of BUILTIN_CONTROLLER_PRESETS) {
      expect(preset.id.startsWith('builtin:')).toBe(true);
      expect(preset.builtin).toBe(true);
      for (const a of preset.axes) {
        expect(AXIS_ROLES).toContain(a.role);
        expect(typeof a.inverted).toBe('boolean');
      }
      for (const b of preset.buttons) {
        expect(BUTTON_ROLES).toContain(b.role);
      }
      expect(preset.cameraAngle).toBeGreaterThanOrEqual(-10);
      expect(preset.cameraAngle).toBeLessThanOrEqual(50);
    }
  });
});

// ---------------------------------------------------------------------------
// Auto-application on ControllerMapping first connect
// ---------------------------------------------------------------------------

describe('ControllerMapping auto-default for RadioMaster Pocket', () => {
  const POCKET_ID = 'Radiomaster Pocket Joystick (Vendor: 1209 Product: 4f54)';

  it('auto-applies AETR stick + switch mapping when no saved mapping exists', () => {
    const m = new ControllerMapping(POCKET_ID, 8, 24);
    expect(m.activePresetId).toBe('builtin:radiomaster-pocket-aetr');
    expect(m.axes.map((a) => a.role)).toEqual([
      'roll',
      'pitch',
      'throttle',
      'yaw',
      'arm',
      'aux1',
      'turtleMode',
      'cameraAngle',
    ]);
    expect(m.buttons[0].role).toBe('reset');
    expect(m.buttons[1].role).toBe('switchCamera');
    expect(m.buttons[2].role).toBe('none');
    expect(m.cameraAngle).toBe(30);
  });

  it('leaves unknown controllers unmapped by default', () => {
    const m = new ControllerMapping('Generic USB Gamepad', 8, 12);
    expect(m.activePresetId).toBeNull();
    expect(m.axes.every((a) => a.role === 'none')).toBe(true);
    expect(m.buttons.every((b) => b.role === 'none')).toBe(true);
  });

  it('respects an existing saved localStorage mapping instead of overwriting it', () => {
    const m1 = new ControllerMapping(POCKET_ID, 8, 24);
    m1.setAxisRole(0, 'throttle');
    m1.setAxisRole(2, 'roll');
    m1.setCameraAngle(20);

    const m2 = new ControllerMapping(POCKET_ID, 8, 24);
    expect(m2.axes[0].role).toBe('throttle');
    expect(m2.axes[2].role).toBe('roll');
    expect(m2.cameraAngle).toBe(20);
  });

  it('handles controllers with fewer axes/buttons than the preset without throwing', () => {
    const m = new ControllerMapping(POCKET_ID, 4, 1);
    expect(m.axes.map((a) => a.role)).toEqual(['roll', 'pitch', 'throttle', 'yaw']);
    expect(m.buttons.map((b) => b.role)).toEqual(['reset']);
  });

  it('holds default 30° cameraAngle when CH8 dial is unmoved/unmixed at 0', () => {
    const m = new ControllerMapping(POCKET_ID, 8, 24);
    // All axes resting at 0 (e.g., CH8 unmixed on a fresh EdgeTX model)
    const resting = makeGamepad({ axes: [0, 0, -1, 0, -1, 0, -1, 0] });
    const out1 = m.getMappedInput(resting);
    expect(out1.cameraAngle).toBe(30);
    expect(m.cameraAngle).toBe(30);

    // Once S1 dial moves off zero, axisLive[7] engages and cameraAngle tracks it
    const moved = makeGamepad({ axes: [0, 0, -1, 0, -1, 0, -1, 0.5] });
    const out2 = m.getMappedInput(moved);
    expect(out2.cameraAngle).toBe(35); // -10 + ((0.5 + 1) / 2) * 60 = 35

    // Returning S1 dial to 0 now genuinely sets midpoint (20°)
    const centered = makeGamepad({ axes: [0, 0, -1, 0, -1, 0, -1, 0] });
    const out3 = m.getMappedInput(centered);
    expect(out3.cameraAngle).toBe(20);
  });

  it('resetToDefault restores Pocket default and clears unknown controllers', () => {
    const pocket = new ControllerMapping(POCKET_ID, 8, 24);
    pocket.clearAll();
    expect(pocket.axes.every((a) => a.role === 'none')).toBe(true);
    expect(pocket.activePresetId).toBeNull();

    const restored = pocket.resetToDefault();
    expect(restored?.id).toBe('builtin:radiomaster-pocket-aetr');
    expect(pocket.activePresetId).toBe('builtin:radiomaster-pocket-aetr');
    expect(pocket.axes[0].role).toBe('roll');
    expect(pocket.axes[2].role).toBe('throttle');

    const unknown = new ControllerMapping('Other Radio', 6, 4);
    unknown.setAxisRole(0, 'roll');
    const noneDef = unknown.resetToDefault();
    expect(noneDef).toBeNull();
    expect(unknown.axes[0].role).toBe('none');
  });

  it('applyPreset updates axes, buttons, cameraAngle, activePresetId, and persists', () => {
    const m = new ControllerMapping(POCKET_ID, 8, 24);
    const taer = getPreset('builtin:radiomaster-pocket-taer', undefined, ROLE_GUARDS);
    expect(m.applyPreset(taer)).toBe(true);
    expect(m.activePresetId).toBe('builtin:radiomaster-pocket-taer');
    expect(m.axes.slice(0, 4).map((a) => a.role)).toEqual(['throttle', 'roll', 'pitch', 'yaw']);

    // Reloading restores the applied preset and activePresetId
    const reloaded = new ControllerMapping(POCKET_ID, 8, 24);
    expect(reloaded.activePresetId).toBe('builtin:radiomaster-pocket-taer');
    expect(reloaded.axes[0].role).toBe('throttle');
  });
});

// ---------------------------------------------------------------------------
// Custom preset CRUD
// ---------------------------------------------------------------------------

describe('custom preset CRUD', () => {
  const sampleData = {
    axes: [
      { role: 'roll', inverted: false },
      { role: 'pitch', inverted: true },
      { role: 'throttle', inverted: false },
      { role: 'yaw', inverted: false },
    ],
    buttons: [
      { role: 'arm' },
      { role: 'reset' },
    ],
    cameraAngle: 25,
  };

  it('lists built-in presets initially and stores custom presets under controller_mapping_ prefix', () => {
    expect(PRESETS_STORAGE_KEY.startsWith('controller_mapping_')).toBe(true);
    const initial = listPresets(undefined, ROLE_GUARDS);
    expect(initial.length).toBe(BUILTIN_CONTROLLER_PRESETS.length);
    expect(initial.every((p) => p.builtin)).toBe(true);
  });

  it('creates, reads, updates, renames, and deletes a custom preset', () => {
    // CREATE
    const created = createCustomPreset('  Freestyle 5-inch  ', sampleData, undefined, ROLE_GUARDS);
    expect(created.ok).toBe(true);
    expect(created.preset.id.startsWith('custom:')).toBe(true);
    expect(created.preset.name).toBe('Freestyle 5-inch');
    expect(created.preset.builtin).toBe(false);
    expect(created.preset.axes[1]).toEqual({ role: 'pitch', inverted: true });
    expect(created.preset.cameraAngle).toBe(25);

    // READ
    const fetched = getPreset(created.preset.id, undefined, ROLE_GUARDS);
    expect(fetched).toMatchObject({
      id: created.preset.id,
      name: 'Freestyle 5-inch',
      cameraAngle: 25,
    });
    expect(listPresets(undefined, ROLE_GUARDS).length).toBe(BUILTIN_CONTROLLER_PRESETS.length + 1);

    // UPDATE
    const updatedData = {
      ...sampleData,
      cameraAngle: 40,
      buttons: [{ role: 'switchCamera' }],
    };
    const updated = updateCustomPreset(created.preset.id, updatedData, undefined, ROLE_GUARDS);
    expect(updated.ok).toBe(true);
    expect(updated.preset.cameraAngle).toBe(40);
    expect(updated.preset.buttons).toEqual([{ role: 'switchCamera' }]);
    expect(getPreset(created.preset.id, undefined, ROLE_GUARDS).cameraAngle).toBe(40);

    // RENAME
    const renamed = renameCustomPreset(created.preset.id, 'TinyWhoop Indoor', undefined, ROLE_GUARDS);
    expect(renamed.ok).toBe(true);
    expect(renamed.preset.name).toBe('TinyWhoop Indoor');
    expect(getPreset(created.preset.id, undefined, ROLE_GUARDS).name).toBe('TinyWhoop Indoor');

    // DELETE
    const deleted = deleteCustomPreset(created.preset.id, undefined, ROLE_GUARDS);
    expect(deleted.ok).toBe(true);
    expect(getPreset(created.preset.id, undefined, ROLE_GUARDS)).toBeNull();
    expect(loadCustomPresets(undefined, ROLE_GUARDS)).toEqual([]);
  });

  it('rejects empty names and case-insensitive duplicate names on create and rename', () => {
    expect(createCustomPreset('   ', sampleData, undefined, ROLE_GUARDS).ok).toBe(false);
    expect(createCustomPreset('RadioMaster Pocket (AETR)', sampleData, undefined, ROLE_GUARDS).ok).toBe(false);
    expect(createCustomPreset('radiomaster pocket (aetr)', sampleData, undefined, ROLE_GUARDS).ok).toBe(false);

    const a = createCustomPreset('Race Day', sampleData, undefined, ROLE_GUARDS);
    const b = createCustomPreset('Cinematic', sampleData, undefined, ROLE_GUARDS);
    expect(a.ok && b.ok).toBe(true);

    expect(createCustomPreset('race day', sampleData, undefined, ROLE_GUARDS).ok).toBe(false);
    expect(renameCustomPreset(b.preset.id, 'RACE DAY', undefined, ROLE_GUARDS).ok).toBe(false);
    expect(renameCustomPreset(b.preset.id, '', undefined, ROLE_GUARDS).ok).toBe(false);
    // Renaming to own name (different casing) is allowed
    const recase = renameCustomPreset(b.preset.id, 'CINEMATIC', undefined, ROLE_GUARDS);
    expect(recase.ok).toBe(true);
    expect(recase.preset.name).toBe('CINEMATIC');
  });

  it('protects built-in presets from update, rename, and delete', () => {
    const builtinId = BUILTIN_CONTROLLER_PRESETS[0].id;
    expect(updateCustomPreset(builtinId, sampleData, undefined, ROLE_GUARDS).ok).toBe(false);
    expect(renameCustomPreset(builtinId, 'Hacked', undefined, ROLE_GUARDS).ok).toBe(false);
    expect(deleteCustomPreset(builtinId, undefined, ROLE_GUARDS).ok).toBe(false);
  });

  it('rejects operations on missing custom preset IDs', () => {
    expect(updateCustomPreset('custom:nonexistent', sampleData, undefined, ROLE_GUARDS).ok).toBe(false);
    expect(renameCustomPreset('custom:nonexistent', 'New', undefined, ROLE_GUARDS).ok).toBe(false);
    expect(deleteCustomPreset('custom:nonexistent', undefined, ROLE_GUARDS).ok).toBe(false);
  });

  it('sanitizes invalid roles and out-of-range camera angles, and survives corrupt JSON', () => {
    const clean = sanitizePresetPayload({
      axes: [{ role: 'notARole', inverted: 1 }, { role: 'roll', inverted: 0 }],
      buttons: [{ role: 'bogus' }, { role: 'reset' }],
      cameraAngle: 999,
    }, ROLE_GUARDS);
    expect(clean.axes).toEqual([
      { role: 'none', inverted: true },
      { role: 'roll', inverted: false },
    ]);
    expect(clean.buttons).toEqual([
      { role: 'none' },
      { role: 'reset' },
    ]);
    expect(clean.cameraAngle).toBe(50);

    localStorage.setItem(PRESETS_STORAGE_KEY, '{not valid json');
    expect(loadCustomPresets(undefined, ROLE_GUARDS)).toEqual([]);
  });
});

describe('formatAxisLiveState switch badges', () => {
  it('formats 2-pos arm, 3-pos aux1 flight modes, airmode, turtle, and camera angle', () => {
    expect(formatAxisLiveState('arm', 1).text).toBe('ARMED');
    expect(formatAxisLiveState('arm', -1).text).toBe('SAFE');
    expect(formatAxisLiveState('aux1', -1).text).toBe('ANGLE');
    expect(formatAxisLiveState('aux1', 0).text).toBe('HORIZ');
    expect(formatAxisLiveState('aux1', 1).text).toBe('ACRO');
    expect(formatAxisLiveState('aux2', 0.8).text).toBe('AIR+');
    expect(formatAxisLiveState('turtleMode', 0.9).text).toBe('FLIP');
    expect(formatAxisLiveState('cameraAngle', 0).text).toBe('20°');
    expect(formatAxisLiveState('roll', 0.5)).toBeNull();
  });
});
