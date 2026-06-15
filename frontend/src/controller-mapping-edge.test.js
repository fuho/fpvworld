// Additional edge-case tests for ControllerMapping (controller-mapping.js).
//
// Complements controller-mapping.test.js: aux pass-through, undersized/garbage
// gamepad payloads, out-of-range setters, persistence + corrupt-storage load,
// hasAxisRole, simultaneous button+axis actions, and exact deadzone rescaling.

import { describe, it, expect, beforeEach } from 'vitest';
import { ControllerMapping } from './controller-mapping.js';

function makeGamepad({ axes = [], buttons = [] } = {}) {
  return { axes, buttons: buttons.map(pressed => ({ pressed })) };
}

function freshMapping(axisCount = 4, buttonCount = 4, id = 'edge-controller') {
  localStorage.clear();
  return new ControllerMapping(id, axisCount, buttonCount);
}

beforeEach(() => {
  localStorage.clear();
});

// ---------------------------------------------------------------------------
// aux channels: pass straight through (no deadzone, no remap)
// ---------------------------------------------------------------------------

describe('getMappedInput — aux channels', () => {
  it('aux1 and aux2 pass through raw, no deadzone applied', () => {
    const m = freshMapping(2, 0);
    m.setAxisRole(0, 'aux1');
    m.setAxisRole(1, 'aux2');
    // A tiny value inside the stick deadzone must still pass through on aux.
    const gp = makeGamepad({ axes: [0.02, -0.6] });
    const input = m.getMappedInput(gp);
    expect(input.aux1).toBeCloseTo(0.02);
    expect(input.aux2).toBeCloseTo(-0.6);
  });

  it('aux respects inversion', () => {
    const m = freshMapping(1, 0);
    m.setAxisRole(0, 'aux1');
    m.setAxisInverted(0, true);
    const gp = makeGamepad({ axes: [0.7] });
    // The 0.7 reading also marks the axis live, so it passes through inverted.
    expect(m.getMappedInput(gp).aux1).toBeCloseTo(-0.7);
  });
});

// ---------------------------------------------------------------------------
// stale-axis liveness gate: a mode switch resting at a stale post-reload 0
// must not silently force Horizon; hold the Acro/airmode default until moved.
// ---------------------------------------------------------------------------

describe('getMappedInput — aux liveness gate', () => {
  it('holds the default (acro/airmode) while a mapped aux axis reads a stale 0', () => {
    const m = freshMapping(2, 0);
    m.setAxisRole(0, 'aux1');
    m.setAxisRole(1, 'aux2');
    const gp = makeGamepad({ axes: [0, 0] });
    const input = m.getMappedInput(gp);
    expect(input.aux1).toBe(1.0); // not 0 → not Horizon
    expect(input.aux2).toBe(1.0);
    expect(m.auxNeedsSync()).toBe(true);
  });

  it('passes the real value through once the switch deflects, and stays live', () => {
    const m = freshMapping(1, 0);
    m.setAxisRole(0, 'aux1');
    // Stale frame first: held at default.
    expect(m.getMappedInput(makeGamepad({ axes: [0] })).aux1).toBe(1.0);
    // Switch flipped to Acro position: now live, passes through.
    expect(m.getMappedInput(makeGamepad({ axes: [1] })).aux1).toBeCloseTo(1);
    // Switch moved to Horizon (0): a live axis keeps reporting its real value.
    expect(m.getMappedInput(makeGamepad({ axes: [0] })).aux1).toBe(0);
    expect(m.auxNeedsSync()).toBe(false);
  });

  it('auxNeedsSync is false when no aux axis is mapped', () => {
    const m = freshMapping(2, 0);
    m.setAxisRole(0, 'throttle');
    m.getMappedInput(makeGamepad({ axes: [0, 0] }));
    expect(m.auxNeedsSync()).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// undersized / garbage gamepad payloads
// ---------------------------------------------------------------------------

describe('getMappedInput — short or sparse axis arrays', () => {
  it('treats a missing axis (fewer axes than axisCount) as 0', () => {
    const m = freshMapping(4, 0);
    m.setAxisRole(0, 'roll');
    m.setAxisRole(3, 'throttle'); // axis index 3 not present in the payload
    const gp = makeGamepad({ axes: [0.5] }); // only one axis reported
    const input = m.getMappedInput(gp);
    expect(input.roll).toBeGreaterThan(0);
    // Missing throttle axis -> val 0 -> remapped to 0.5 (center), never NaN.
    expect(input.throttle).toBeCloseTo(0.5);
    expect(Number.isNaN(input.throttle)).toBe(false);
  });

  it('an unmapped controller (all roles none) yields the neutral input', () => {
    const m = freshMapping(4, 4);
    const gp = makeGamepad({ axes: [0.9, -0.9, 0.5, -0.5] });
    const input = m.getMappedInput(gp);
    expect(input).toMatchObject({ throttle: 0, yaw: 0, pitch: 0, roll: 0, aux1: 0, aux2: 0 });
  });

  it('getStickPositions tolerates a missing axis as 0', () => {
    const m = freshMapping(4, 0);
    m.setAxisRole(0, 'yaw');
    m.setAxisRole(1, 'throttle');
    m.setAxisRole(2, 'roll');
    m.setAxisRole(3, 'pitch');
    const gp = makeGamepad({ axes: [0.3] }); // only yaw present
    const pos = m.getStickPositions(gp);
    expect(pos.left.x).toBeCloseTo(0.3);
    expect(pos.left.y).toBe(0);
    expect(pos.right.x).toBe(0);
    expect(pos.right.y).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// out-of-range setters are no-ops (no crash, no array growth)
// ---------------------------------------------------------------------------

describe('out-of-range setters', () => {
  it('setAxisRole ignores negative and too-large indices', () => {
    const m = freshMapping(2, 0);
    m.setAxisRole(-1, 'yaw');
    m.setAxisRole(5, 'roll');
    expect(m.hasAxisRole('yaw')).toBe(false);
    expect(m.hasAxisRole('roll')).toBe(false);
    expect(m.axes).toHaveLength(2);
  });

  it('setButtonRole ignores out-of-range indices', () => {
    const m = freshMapping(0, 2);
    m.setButtonRole(-1, 'arm');
    m.setButtonRole(9, 'reset');
    expect(m.buttons).toHaveLength(2);
    expect(m.buttons.every(b => b.role === 'none')).toBe(true);
  });

  it('setAxisInverted ignores out-of-range indices', () => {
    const m = freshMapping(2, 0);
    m.setAxisInverted(7, true); // no-op
    expect(m.axes.every(a => a.inverted === false)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// hasAxisRole
// ---------------------------------------------------------------------------

describe('hasAxisRole', () => {
  it('reports true only when some axis carries the role', () => {
    const m = freshMapping(3, 0);
    expect(m.hasAxisRole('throttle')).toBe(false);
    m.setAxisRole(1, 'throttle');
    expect(m.hasAxisRole('throttle')).toBe(true);
    expect(m.hasAxisRole('yaw')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// persistence + corrupt-storage load
// ---------------------------------------------------------------------------

describe('persistence and load resilience', () => {
  it('round-trips axis roles + inversion through localStorage', () => {
    const id = 'persist-1';
    const a = freshMapping(4, 2, id);
    a.setAxisRole(0, 'roll');
    a.setAxisRole(1, 'pitch');
    a.setAxisInverted(1, true);
    a.setButtonRole(0, 'arm');
    a.setCameraAngle(30);

    // A second mapping over the same id reloads what the first saved.
    const b = new ControllerMapping(id, 4, 2);
    expect(b.axes[0].role).toBe('roll');
    expect(b.axes[1].role).toBe('pitch');
    expect(b.axes[1].inverted).toBe(true);
    expect(b.buttons[0].role).toBe('arm');
    expect(b.getCameraAngle()).toBe(30);
  });

  it('survives a corrupt localStorage entry with all defaults', () => {
    const id = 'corrupt-1';
    localStorage.setItem('controller_mapping_' + id, '{not valid json');
    const m = new ControllerMapping(id, 4, 2); // must not throw
    expect(m.axes.every(a => a.role === 'none')).toBe(true);
    expect(m.buttons.every(b => b.role === 'none')).toBe(true);
  });

  it('rejects an unknown role from storage, falling back to none', () => {
    const id = 'badrole-1';
    localStorage.setItem(
      'controller_mapping_' + id,
      JSON.stringify({ axes: [{ role: 'bogusRole', inverted: false }], buttons: [], cameraAngle: 0 }),
    );
    const m = new ControllerMapping(id, 4, 0);
    expect(m.axes[0].role).toBe('none');
  });

  it('ignores extra stored entries beyond the current axis/button count', () => {
    const id = 'overflow-1';
    localStorage.setItem(
      'controller_mapping_' + id,
      JSON.stringify({
        axes: [{ role: 'roll' }, { role: 'pitch' }, { role: 'yaw' }, { role: 'throttle' }],
        buttons: [{ role: 'arm' }, { role: 'reset' }],
        cameraAngle: 0,
      }),
    );
    // Controller only has 2 axes / 1 button now.
    const m = new ControllerMapping(id, 2, 1);
    expect(m.axes).toHaveLength(2);
    expect(m.axes[0].role).toBe('roll');
    expect(m.axes[1].role).toBe('pitch');
    expect(m.buttons).toHaveLength(1);
    expect(m.buttons[0].role).toBe('arm');
  });
});

// ---------------------------------------------------------------------------
// exact deadzone rescale
// ---------------------------------------------------------------------------

describe('deadzone rescale is exact', () => {
  it('rescales so output spans the full range past the 0.05 deadzone', () => {
    const m = freshMapping(1, 0);
    m.setAxisRole(0, 'yaw');
    // Just past full deflection: +1 maps to exactly +1.
    expect(m.getMappedInput(makeGamepad({ axes: [1] })).yaw).toBeCloseTo(1, 10);
    expect(m.getMappedInput(makeGamepad({ axes: [-1] })).yaw).toBeCloseTo(-1, 10);
    // A value of 0.525 => (0.525-0.05)/(1-0.05) = 0.5.
    expect(m.getMappedInput(makeGamepad({ axes: [0.525] })).yaw).toBeCloseTo(0.5, 10);
    // Exactly at the deadzone edge maps to 0 (a < 0.05 is false at 0.05, so
    // 0.05 itself rescales to 0).
    expect(m.getMappedInput(makeGamepad({ axes: [0.05] })).yaw).toBeCloseTo(0, 10);
  });
});

// ---------------------------------------------------------------------------
// cameraAngle axis -> rounded integer angle
// ---------------------------------------------------------------------------

describe('cameraAngle axis rounding', () => {
  it('rounds the mapped angle to the nearest integer degree', () => {
    const m = freshMapping(1, 0);
    m.setAxisRole(0, 'cameraAngle');
    // angle = round(-10 + ((val+1)/2)*60). val = 0.1 => -10 + 0.55*60 = 23.
    m.getMappedInput(makeGamepad({ axes: [0.1] }));
    expect(m.getCameraAngle()).toBe(23);
    expect(Number.isInteger(m.getCameraAngle())).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// simultaneous button + axis actions in one poll
// ---------------------------------------------------------------------------

describe('getButtonActions — combined sources', () => {
  it('fires multiple distinct actions from buttons and axes in one poll', () => {
    const m = freshMapping(2, 2);
    m.setButtonRole(0, 'arm');
    m.setAxisRole(0, 'pause');
    // prime both.
    m.getButtonActions(makeGamepad({ axes: [0, 0], buttons: [false, false] }));
    const actions = m.getButtonActions(
      makeGamepad({ axes: [1, 0], buttons: [true, false] }),
    );
    expect(actions.toggleArm).toBe(true);
    expect(actions.togglePause).toBe(true);
  });

  it('two buttons pressed on the same poll both fire', () => {
    const m = freshMapping(0, 2);
    m.setButtonRole(0, 'arm');
    m.setButtonRole(1, 'reset');
    m.getButtonActions(makeGamepad({ axes: [], buttons: [false, false] }));
    const actions = m.getButtonActions(makeGamepad({ axes: [], buttons: [true, true] }));
    expect(actions.toggleArm).toBe(true);
    expect(actions.reset).toBe(true);
  });

  it('returns an empty object for a null gamepad', () => {
    const m = freshMapping(2, 2);
    m.setButtonRole(0, 'arm');
    expect(m.getButtonActions(null)).toEqual({});
  });
});
