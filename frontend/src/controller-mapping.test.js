/**
 * Tests for ControllerMapping (controller-mapping.js).
 * All tests run in Node environment with stubbed localStorage/document.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  ControllerMapping,
  ROLE_ACTIONS,
  AXIS_ROLES,
  BUTTON_ROLES,
  CAMERA_ANGLE_PRESETS,
} from './controller-mapping.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeGamepad({ axes = [], buttons = [] } = {}) {
  return {
    axes,
    buttons: buttons.map(pressed => ({ pressed })),
  };
}

function freshMapping(axisCount = 4, buttonCount = 4) {
  localStorage.clear();
  return new ControllerMapping('test-controller', axisCount, buttonCount);
}

// ---------------------------------------------------------------------------
// ROLE_ACTIONS lookup (Task 1 data structure)
// ---------------------------------------------------------------------------

describe('ROLE_ACTIONS lookup table', () => {
  it('maps arm → toggleArm', () => {
    expect(ROLE_ACTIONS.arm).toBe('toggleArm');
  });

  it('maps reset → reset', () => {
    expect(ROLE_ACTIONS.reset).toBe('reset');
  });

  it('maps switchCamera → switchCamera', () => {
    expect(ROLE_ACTIONS.switchCamera).toBe('switchCamera');
  });

  it('maps turtleMode → toggleTurtleMode, assignable to buttons and axis switches', () => {
    expect(ROLE_ACTIONS.turtleMode).toBe('toggleTurtleMode');
    expect(BUTTON_ROLES).toContain('turtleMode');
    expect(AXIS_ROLES).toContain('turtleMode');
  });

  it('maps pause → togglePause', () => {
    expect(ROLE_ACTIONS.pause).toBe('togglePause');
  });

  it('maps selectDrone1 → selectDrone0', () => {
    expect(ROLE_ACTIONS.selectDrone1).toBe('selectDrone0');
  });

  it('maps selectDrone2 → selectDrone1', () => {
    expect(ROLE_ACTIONS.selectDrone2).toBe('selectDrone1');
  });

  it('maps selectDrone3 → selectDrone2', () => {
    expect(ROLE_ACTIONS.selectDrone3).toBe('selectDrone2');
  });

  it('maps cameraAnglePresetUp → cameraAnglePresetUp', () => {
    expect(ROLE_ACTIONS.cameraAnglePresetUp).toBe('cameraAnglePresetUp');
  });

  it('maps cameraAnglePresetDown → cameraAnglePresetDown', () => {
    expect(ROLE_ACTIONS.cameraAnglePresetDown).toBe('cameraAnglePresetDown');
  });
});

// ---------------------------------------------------------------------------
// ROLE_ACTIONS completeness — 6 sprint-feature roles
// ---------------------------------------------------------------------------

describe('ROLE_ACTIONS completeness — view panels & modes', () => {
  const expectedRoles = [
    ['photoMode', 'togglePhotoMode'],
    ['renderQuality', 'toggleRenderQuality'],
    ['stepResponseView', 'toggleStepResponseView'],
    ['spectralView', 'toggleSpectralView'],
    ['coursePicker', 'openCoursePicker'],
    ['replayPanel', 'toggleReplayPanel'],
  ];

  for (const [role, action] of expectedRoles) {
    it(`ROLE_ACTIONS.${role} === '${action}'`, () => {
      expect(ROLE_ACTIONS[role]).toBe(action);
    });

    it(`${role} is present in BUTTON_ROLES`, () => {
      expect(BUTTON_ROLES).toContain(role);
    });

    it(`${role} is present in AXIS_ROLES`, () => {
      expect(AXIS_ROLES).toContain(role);
    });
  }
});

// ---------------------------------------------------------------------------
// Role set/save/load round-trip
// ---------------------------------------------------------------------------

describe('role set + save + load round-trip', () => {
  beforeEach(() => { localStorage.clear(); });

  it('saves and restores a valid axis role', () => {
    const m1 = new ControllerMapping('ctrl', 4, 4);
    m1.setAxisRole(0, 'throttle');
    const m2 = new ControllerMapping('ctrl', 4, 4);
    expect(m2.axes[0].role).toBe('throttle');
  });

  it('saves and restores axis inversion', () => {
    const m1 = new ControllerMapping('ctrl', 4, 4);
    m1.setAxisInverted(2, true);
    const m2 = new ControllerMapping('ctrl', 4, 4);
    expect(m2.axes[2].inverted).toBe(true);
  });

  it('saves and restores a valid button role', () => {
    const m1 = new ControllerMapping('ctrl', 4, 4);
    m1.setButtonRole(1, 'arm');
    const m2 = new ControllerMapping('ctrl', 4, 4);
    expect(m2.buttons[1].role).toBe('arm');
  });

  it('saves and restores cameraAngle', () => {
    const m1 = new ControllerMapping('ctrl', 4, 4);
    m1.setCameraAngle(20);
    const m2 = new ControllerMapping('ctrl', 4, 4);
    expect(m2.cameraAngle).toBe(20);
  });

  it('ignores unknown axis roles on load, defaults to none', () => {
    localStorage.setItem('controller_mapping_ctrl', JSON.stringify({
      axes: [{ role: 'unknownRole', inverted: false }],
      buttons: [],
    }));
    const m = new ControllerMapping('ctrl', 4, 4);
    expect(m.axes[0].role).toBe('none');
  });

  it('ignores unknown button roles on load, defaults to none', () => {
    localStorage.setItem('controller_mapping_ctrl', JSON.stringify({
      axes: [],
      buttons: [{ role: 'fireMissiles' }],
    }));
    const m = new ControllerMapping('ctrl', 4, 4);
    expect(m.buttons[0].role).toBe('none');
  });

  it('handles corrupted JSON gracefully, keeps defaults', () => {
    localStorage.setItem('controller_mapping_ctrl', '{bad json!!!}');
    const m = new ControllerMapping('ctrl', 4, 4);
    expect(m.axes[0].role).toBe('none');
    expect(m.cameraAngle).toBe(30);
  });

  it('handles missing localStorage entry, keeps defaults', () => {
    const m = new ControllerMapping('ctrl-new', 4, 4);
    expect(m.axes[0].role).toBe('none');
    expect(m.buttons[0].role).toBe('none');
  });
});

// ---------------------------------------------------------------------------
// getMappedInput — deadzone, throttle, inversion, cameraAngle axis
// ---------------------------------------------------------------------------

describe('getMappedInput', () => {
  it('returns zeroed input when no gamepad', () => {
    const m = freshMapping();
    const input = m.getMappedInput(null);
    expect(input.throttle).toBe(0);
    expect(input.yaw).toBe(0);
    expect(input.pitch).toBe(0);
    expect(input.roll).toBe(0);
  });

  it('applies deadzone to yaw: value inside deadzone → 0', () => {
    const m = freshMapping(2, 0);
    m.setAxisRole(0, 'yaw');
    const gp = makeGamepad({ axes: [0.03, 0] });
    const input = m.getMappedInput(gp);
    expect(input.yaw).toBe(0);
  });

  it('applies deadzone to yaw: value outside deadzone is rescaled and non-zero', () => {
    const m = freshMapping(2, 0);
    m.setAxisRole(0, 'yaw');
    const gp = makeGamepad({ axes: [0.5, 0] });
    const input = m.getMappedInput(gp);
    expect(input.yaw).toBeGreaterThan(0);
    expect(input.yaw).toBeLessThanOrEqual(1);
  });

  it('applies deadzone to pitch', () => {
    const m = freshMapping(2, 0);
    m.setAxisRole(0, 'pitch');
    const gp = makeGamepad({ axes: [0.04, 0] });
    const input = m.getMappedInput(gp);
    expect(input.pitch).toBe(0);
  });

  it('applies deadzone to roll', () => {
    const m = freshMapping(2, 0);
    m.setAxisRole(0, 'roll');
    const gp = makeGamepad({ axes: [-0.04, 0] });
    const input = m.getMappedInput(gp);
    expect(input.roll).toBe(0);
  });

  it('does NOT apply deadzone to throttle — value passes through as linear remap', () => {
    const m = freshMapping(2, 0);
    m.setAxisRole(0, 'throttle');
    // axis -1 → throttle 0; axis +1 → throttle 1; axis 0 → throttle 0.5
    const gp0 = makeGamepad({ axes: [-1, 0] });
    expect(m.getMappedInput(gp0).throttle).toBeCloseTo(0);
    const gp1 = makeGamepad({ axes: [1, 0] });
    expect(m.getMappedInput(gp1).throttle).toBeCloseTo(1);
    const gpM = makeGamepad({ axes: [0.03, 0] }); // inside yaw deadzone but throttle ignores it
    // 0.03 → (0.03+1)/2 = 0.515, not 0
    expect(m.getMappedInput(gpM).throttle).toBeCloseTo(0.515);
  });

  it('respects axis inversion for yaw', () => {
    const m = freshMapping(2, 0);
    m.setAxisRole(0, 'yaw');
    m.setAxisInverted(0, true);
    const gp = makeGamepad({ axes: [0.8, 0] });
    const input = m.getMappedInput(gp);
    expect(input.yaw).toBeLessThan(0);
  });

  it('cameraAngle axis drives stored angle in range [-10, 50]', () => {
    const m = freshMapping(2, 0);
    m.setAxisRole(0, 'cameraAngle');
    // axis -1 → angle -10
    const gpMin = makeGamepad({ axes: [-1, 0] });
    m.getMappedInput(gpMin);
    expect(m.getCameraAngle()).toBe(-10);
    // axis +1 → angle 50
    const gpMax = makeGamepad({ axes: [1, 0] });
    m.getMappedInput(gpMax);
    expect(m.getCameraAngle()).toBe(50);
    // axis 0 → angle 20
    const gpMid = makeGamepad({ axes: [0, 0] });
    m.getMappedInput(gpMid);
    expect(m.getCameraAngle()).toBe(20);
  });
});

// ---------------------------------------------------------------------------
// getStickPositions
// ---------------------------------------------------------------------------

describe('getStickPositions', () => {
  it('returns zeros when no gamepad', () => {
    const m = freshMapping();
    const pos = m.getStickPositions(null);
    expect(pos.left.x).toBe(0);
    expect(pos.left.y).toBe(0);
    expect(pos.right.x).toBe(0);
    expect(pos.right.y).toBe(0);
  });

  it('maps yaw → left.x, throttle → left.y, roll → right.x, pitch → right.y', () => {
    const m = freshMapping(4, 0);
    m.setAxisRole(0, 'yaw');
    m.setAxisRole(1, 'throttle');
    m.setAxisRole(2, 'roll');
    m.setAxisRole(3, 'pitch');
    const gp = makeGamepad({ axes: [0.3, 0.7, -0.4, 0.9] });
    const pos = m.getStickPositions(gp);
    expect(pos.left.x).toBeCloseTo(0.3);
    expect(pos.left.y).toBeCloseTo(0.7);
    expect(pos.right.x).toBeCloseTo(-0.4);
    expect(pos.right.y).toBeCloseTo(0.9);
  });

  it('respects inversion in getStickPositions', () => {
    const m = freshMapping(2, 0);
    m.setAxisRole(0, 'yaw');
    m.setAxisInverted(0, true);
    const gp = makeGamepad({ axes: [0.5, 0] });
    const pos = m.getStickPositions(gp);
    expect(pos.left.x).toBeCloseTo(-0.5);
  });
});

// ---------------------------------------------------------------------------
// Camera angle presets
// ---------------------------------------------------------------------------

describe('cameraAnglePreset', () => {
  it('presetUp advances to the next preset from a preset value', () => {
    const m = freshMapping();
    m.setCameraAngle(0);
    m.cameraAnglePresetUp();
    expect(m.getCameraAngle()).toBe(10);
  });

  it('presetDown goes to the previous preset from a preset value', () => {
    const m = freshMapping();
    m.setCameraAngle(10);
    m.cameraAnglePresetDown();
    expect(m.getCameraAngle()).toBe(0);
  });

  it('presetUp from off-preset value moves to next higher preset', () => {
    const m = freshMapping();
    m.setCameraAngle(15);
    m.cameraAnglePresetUp();
    expect(m.getCameraAngle()).toBe(20);
  });

  it('presetDown from off-preset value moves to next lower preset', () => {
    const m = freshMapping();
    m.setCameraAngle(15);
    m.cameraAnglePresetDown();
    expect(m.getCameraAngle()).toBe(10);
  });

  it('presetUp does nothing when already at highest preset', () => {
    const m = freshMapping();
    m.setCameraAngle(50);
    m.cameraAnglePresetUp();
    expect(m.getCameraAngle()).toBe(50);
  });

  it('presetDown does nothing when already at lowest preset', () => {
    const m = freshMapping();
    m.setCameraAngle(-10);
    m.cameraAnglePresetDown();
    expect(m.getCameraAngle()).toBe(-10);
  });

  it('setCameraAngle clamps below -10', () => {
    const m = freshMapping();
    m.setCameraAngle(-50);
    expect(m.getCameraAngle()).toBe(-10);
  });

  it('setCameraAngle clamps above 50', () => {
    const m = freshMapping();
    m.setCameraAngle(100);
    expect(m.getCameraAngle()).toBe(50);
  });
});

// ---------------------------------------------------------------------------
// getButtonActions — button rising-edge
// ---------------------------------------------------------------------------

describe('getButtonActions — button rising edge', () => {
  it('fires action on rising edge (false → true)', () => {
    const m = freshMapping(0, 4);
    m.setButtonRole(0, 'arm');
    // first poll: not pressed
    m.getButtonActions(makeGamepad({ axes: [], buttons: [false, false, false, false] }));
    // second poll: pressed
    const actions = m.getButtonActions(makeGamepad({ axes: [], buttons: [true, false, false, false] }));
    expect(actions.toggleArm).toBe(true);
  });

  it('does NOT fire when button stays pressed (true → true)', () => {
    const m = freshMapping(0, 4);
    m.setButtonRole(0, 'arm');
    m.getButtonActions(makeGamepad({ axes: [], buttons: [true, false, false, false] }));
    const actions = m.getButtonActions(makeGamepad({ axes: [], buttons: [true, false, false, false] }));
    expect(actions.toggleArm).toBeUndefined();
  });

  it('does NOT fire on falling edge (true → false)', () => {
    const m = freshMapping(0, 4);
    m.setButtonRole(0, 'arm');
    m.getButtonActions(makeGamepad({ axes: [], buttons: [true, false, false, false] }));
    m.getButtonActions(makeGamepad({ axes: [], buttons: [true, false, false, false] }));
    const actions = m.getButtonActions(makeGamepad({ axes: [], buttons: [false, false, false, false] }));
    expect(actions.toggleArm).toBeUndefined();
  });

  it('fires once per press — second press fires again', () => {
    const m = freshMapping(0, 4);
    m.setButtonRole(0, 'reset');
    m.getButtonActions(makeGamepad({ axes: [], buttons: [false, false, false, false] }));
    m.getButtonActions(makeGamepad({ axes: [], buttons: [true, false, false, false] }));
    m.getButtonActions(makeGamepad({ axes: [], buttons: [false, false, false, false] }));
    const actions = m.getButtonActions(makeGamepad({ axes: [], buttons: [true, false, false, false] }));
    expect(actions.reset).toBe(true);
  });

  it('button role none does not produce any action', () => {
    const m = freshMapping(0, 4);
    // role defaults to 'none'
    m.getButtonActions(makeGamepad({ axes: [], buttons: [false, false, false, false] }));
    const actions = m.getButtonActions(makeGamepad({ axes: [], buttons: [true, false, false, false] }));
    expect(Object.keys(actions).length).toBe(0);
  });

  it('all roles map to correct action flags via button', () => {
    const roleToAction = [
      ['arm', 'toggleArm'],
      ['reset', 'reset'],
      ['switchCamera', 'switchCamera'],
      ['pause', 'togglePause'],
      ['selectDrone1', 'selectDrone0'],
      ['selectDrone2', 'selectDrone1'],
      ['selectDrone3', 'selectDrone2'],
      ['cameraAnglePresetUp', 'cameraAnglePresetUp'],
      ['cameraAnglePresetDown', 'cameraAnglePresetDown'],
    ];
    for (const [role, actionFlag] of roleToAction) {
      const m = freshMapping(0, 1);
      m.setButtonRole(0, role);
      m.getButtonActions(makeGamepad({ axes: [], buttons: [false] }));
      const actions = m.getButtonActions(makeGamepad({ axes: [], buttons: [true] }));
      expect(actions[actionFlag]).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// getButtonActions — axis-as-button
// ---------------------------------------------------------------------------

describe('getButtonActions — axis-as-button', () => {
  function makeMappingWithAxisRole(role, inverted = false) {
    const m = new ControllerMapping('ctrl-axis', 2, 0);
    localStorage.clear();
    m.setAxisRole(0, role);
    m.setAxisInverted(0, inverted);
    m.axisButtonsPrimed = false; // ensure fresh priming state
    return m;
  }

  it('first poll primes without firing even when axis is at +1', () => {
    const m = makeMappingWithAxisRole('arm');
    const actions = m.getButtonActions(makeGamepad({ axes: [1, 0], buttons: [] }));
    expect(actions.toggleArm).toBeUndefined();
    expect(m.axisButtonsPrimed).toBe(true);
  });

  it('first poll primes without firing even when axis is at -1', () => {
    const m = makeMappingWithAxisRole('pause');
    const actions = m.getButtonActions(makeGamepad({ axes: [-1, 0], buttons: [] }));
    expect(actions.togglePause).toBeUndefined();
  });

  it('-1 → +1 flip fires after priming', () => {
    const m = makeMappingWithAxisRole('arm');
    m.getButtonActions(makeGamepad({ axes: [-1, 0], buttons: [] })); // prime
    const actions = m.getButtonActions(makeGamepad({ axes: [1, 0], buttons: [] }));
    expect(actions.toggleArm).toBe(true);
  });

  it('+1 → -1 flip fires after priming', () => {
    const m = makeMappingWithAxisRole('reset');
    m.getButtonActions(makeGamepad({ axes: [1, 0], buttons: [] })); // prime
    const actions = m.getButtonActions(makeGamepad({ axes: [-1, 0], buttons: [] }));
    expect(actions.reset).toBe(true);
  });

  it('±1 → 0 (release to center) does NOT fire', () => {
    const m = makeMappingWithAxisRole('arm');
    m.getButtonActions(makeGamepad({ axes: [1, 0], buttons: [] })); // prime at +1
    const actions = m.getButtonActions(makeGamepad({ axes: [0, 0], buttons: [] }));
    expect(actions.toggleArm).toBeUndefined();
  });

  it('0 → +1 fires after priming', () => {
    const m = makeMappingWithAxisRole('switchCamera');
    m.getButtonActions(makeGamepad({ axes: [0, 0], buttons: [] })); // prime at 0
    const actions = m.getButtonActions(makeGamepad({ axes: [1, 0], buttons: [] }));
    expect(actions.switchCamera).toBe(true);
  });

  it('0 → -1 fires after priming', () => {
    const m = makeMappingWithAxisRole('pause');
    m.getButtonActions(makeGamepad({ axes: [0, 0], buttons: [] })); // prime at 0
    const actions = m.getButtonActions(makeGamepad({ axes: [-1, 0], buttons: [] }));
    expect(actions.togglePause).toBe(true);
  });

  it('values inside threshold (|val| <= 0.5) never fire', () => {
    const m = makeMappingWithAxisRole('arm');
    m.getButtonActions(makeGamepad({ axes: [0, 0], buttons: [] })); // prime at 0
    // 0.49 is below threshold
    const actions = m.getButtonActions(makeGamepad({ axes: [0.49, 0], buttons: [] }));
    expect(actions.toggleArm).toBeUndefined();
  });

  it('values exactly at threshold (0.5) do not fire (threshold is exclusive)', () => {
    const m = makeMappingWithAxisRole('arm');
    m.getButtonActions(makeGamepad({ axes: [0, 0], buttons: [] })); // prime at 0
    const actions = m.getButtonActions(makeGamepad({ axes: [0.5, 0], buttons: [] }));
    // 0.5 > 0.5 is false, so it stays at discretized 0
    expect(actions.toggleArm).toBeUndefined();
  });

  it('inverted axis: -0.8 (uninverted would be -1, after inversion +1 → fires)', () => {
    const m = makeMappingWithAxisRole('arm', true);
    m.getButtonActions(makeGamepad({ axes: [0, 0], buttons: [] })); // prime at 0
    // raw = -0.8, inverted → +0.8, discretized → +1
    const actions = m.getButtonActions(makeGamepad({ axes: [-0.8, 0], buttons: [] }));
    expect(actions.toggleArm).toBe(true);
  });

  it('does not fire again when position stays at same discretized value', () => {
    const m = makeMappingWithAxisRole('reset');
    m.getButtonActions(makeGamepad({ axes: [0, 0], buttons: [] })); // prime
    m.getButtonActions(makeGamepad({ axes: [0.8, 0], buttons: [] })); // → +1, fires
    // stay at +1 with different raw value, still discretizes to +1
    const actions = m.getButtonActions(makeGamepad({ axes: [0.9, 0], buttons: [] }));
    expect(actions.reset).toBeUndefined();
  });

  it('each BUTTON_ROLES entry maps to its action flag via axis-as-button', () => {
    const roleToAction = Object.entries(ROLE_ACTIONS);
    for (const [role, actionFlag] of roleToAction) {
      if (!AXIS_ROLES.includes(role)) continue; // only roles valid on an axis
      const m = new ControllerMapping('ctrl-r', 1, 0);
      localStorage.clear();
      m.setAxisRole(0, role);
      m.axisButtonsPrimed = false;
      m.getButtonActions(makeGamepad({ axes: [0], buttons: [] })); // prime at 0
      const actions = m.getButtonActions(makeGamepad({ axes: [1], buttons: [] }));
      expect(actions[actionFlag]).toBe(true);
    }
  });
});
