import { describe, it, expect } from 'vitest';
import {
  EvalType,
  DRILL_STAGES,
  isInsideHoverBox,
  evaluateHoverHold,
  evaluateGatePass,
  evaluateSpeedBurst,
  evaluateYawSpin,
  evaluateWaypointRun,
  evaluateDrillObjective,
} from './training-eval.js';

// ---------------------------------------------------------------------------
// EvalType constants
// ---------------------------------------------------------------------------
describe('EvalType', () => {
  it('has all 5 keys', () => {
    const keys = Object.keys(EvalType);
    expect(keys).toHaveLength(5);
  });

  it('has correct string values', () => {
    expect(EvalType.HOVER_HOLD).toBe('hover_hold');
    expect(EvalType.GATE_PASS).toBe('gate_pass');
    expect(EvalType.SPEED_BURST).toBe('speed_burst');
    expect(EvalType.YAW_SPIN).toBe('yaw_spin');
    expect(EvalType.WAYPOINT_RUN).toBe('waypoint_run');
  });

  it('all values are non-empty strings', () => {
    for (const v of Object.values(EvalType)) {
      expect(typeof v).toBe('string');
      expect(v.length).toBeGreaterThan(0);
    }
  });
});

// ---------------------------------------------------------------------------
// DRILL_STAGES
// ---------------------------------------------------------------------------
describe('DRILL_STAGES', () => {
  it('has at least one stage', () => {
    expect(DRILL_STAGES.length).toBeGreaterThan(0);
  });

  it('every stage has required fields', () => {
    for (const stage of DRILL_STAGES) {
      expect(stage).toHaveProperty('id');
      expect(stage).toHaveProperty('title');
      expect(stage).toHaveProperty('brief');
      expect(stage).toHaveProperty('evalType');
      expect(stage).toHaveProperty('params');
      expect(stage).toHaveProperty('tips');
    }
  });

  it('every stage evalType is a valid EvalType constant', () => {
    const validTypes = new Set(Object.values(EvalType));
    for (const stage of DRILL_STAGES) {
      expect(validTypes.has(stage.evalType)).toBe(true);
    }
  });

  it('stage IDs are unique', () => {
    const ids = DRILL_STAGES.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('every stage has tips as a non-empty array', () => {
    for (const stage of DRILL_STAGES) {
      expect(Array.isArray(stage.tips)).toBe(true);
      expect(stage.tips.length).toBeGreaterThan(0);
    }
  });

  it('all HOVER_HOLD stages have boxHalfM, holdDurationMs, timeLimitMs', () => {
    for (const stage of DRILL_STAGES.filter((s) => s.evalType === EvalType.HOVER_HOLD)) {
      expect(stage.params).toHaveProperty('boxHalfM');
      expect(stage.params).toHaveProperty('holdDurationMs');
      expect(stage.params).toHaveProperty('timeLimitMs');
    }
  });

  // ---------------------------------------------------------------------------
  // BUG-4 sizing regressions: hover-hold boxes and Gate Sprint config
  // ---------------------------------------------------------------------------

  it('hover_hold_1 has the takeoff clearance below its target box', () => {
    const stage = DRILL_STAGES.find((s) => s.id === 'hover_hold_1');
    expect(stage).toBeTruthy();
    expect(stage.params.boxHalfM).toEqual({ x: 3.0, y: 3.0, z: 1.25 });
    expect(stage.params.targetAltM - stage.params.boxHalfM.z).toBeGreaterThan(0.5);
  });

  it('hover_hold_2 has the correct target box half-extents (1.6, 1.6, 1.0)', () => {
    const stage = DRILL_STAGES.find((s) => s.id === 'hover_hold_2');
    expect(stage).toBeTruthy();
    expect(stage.params.boxHalfM).toEqual({ x: 1.6, y: 1.6, z: 1.0 });
  });

  it('gate_pass_1 requiredGates is above 5', () => {
    const stage = DRILL_STAGES.find((s) => s.id === 'gate_pass_1');
    expect(stage).toBeTruthy();
    expect(stage.params.requiredGates).toBeGreaterThan(5);
  });

  it('gate_pass_1 timeLimitMs is above 30000', () => {
    const stage = DRILL_STAGES.find((s) => s.id === 'gate_pass_1');
    expect(stage).toBeTruthy();
    expect(stage.params.timeLimitMs).toBeGreaterThan(30000);
  });

  it('gate_pass_1 requiredGates does not exceed the 14 default world gates', () => {
    // The default_track() in rust/src/world.rs bakes 14 gates (WAYPOINTS array).
    // The Gate Sprint drill feeds those gates through _drillRace at runtime;
    // setting requiredGates > 14 makes the drill uncompletable.
    const WORLD_DEFAULT_GATE_COUNT = 14;
    const stage = DRILL_STAGES.find((s) => s.id === 'gate_pass_1');
    expect(stage).toBeTruthy();
    expect(stage.params.requiredGates).toBeLessThanOrEqual(WORLD_DEFAULT_GATE_COUNT);
  });

  it('gate_pass_1 timeLimitMs gives reasonable time per gate (>= 4s each)', () => {
    const stage = DRILL_STAGES.find((s) => s.id === 'gate_pass_1');
    expect(stage).toBeTruthy();
    const msPerGate = stage.params.timeLimitMs / stage.params.requiredGates;
    expect(msPerGate).toBeGreaterThanOrEqual(4000);
  });
});

// ---------------------------------------------------------------------------
// isInsideHoverBox
// ---------------------------------------------------------------------------
describe('isInsideHoverBox', () => {
  const box = { cx: 0, cy: 0, cz: 2, hx: 1.5, hy: 1.5, hz: 1.0 };

  it('returns true for position exactly at center', () => {
    expect(isInsideHoverBox({ x: 0, y: 0, z: 2 }, box)).toBe(true);
  });

  it('returns true for position at half-extent boundary (on edge)', () => {
    expect(isInsideHoverBox({ x: 1.5, y: 0, z: 2 }, box)).toBe(true);
    expect(isInsideHoverBox({ x: 0, y: 1.5, z: 2 }, box)).toBe(true);
    expect(isInsideHoverBox({ x: 0, y: 0, z: 3 }, box)).toBe(true);   // z edge
  });

  it('returns false when just outside on X axis', () => {
    expect(isInsideHoverBox({ x: 1.51, y: 0, z: 2 }, box)).toBe(false);
  });

  it('returns false when just outside on Y axis', () => {
    expect(isInsideHoverBox({ x: 0, y: 1.51, z: 2 }, box)).toBe(false);
  });

  it('returns false when just outside on Z axis', () => {
    expect(isInsideHoverBox({ x: 0, y: 0, z: 3.01 }, box)).toBe(false);
    expect(isInsideHoverBox({ x: 0, y: 0, z: 0.99 }, box)).toBe(false);
  });

  it('returns false for null pos or null box', () => {
    expect(isInsideHoverBox(null, box)).toBe(false);
    expect(isInsideHoverBox({ x: 0, y: 0, z: 2 }, null)).toBe(false);
  });

  it('handles asymmetric half-extents', () => {
    const asymBox = { cx: 5, cy: 5, cz: 5, hx: 2, hy: 0.5, hz: 10 };
    expect(isInsideHoverBox({ x: 7, y: 5.5, z: 15 }, asymBox)).toBe(true);
    expect(isInsideHoverBox({ x: 5, y: 5.51, z: 5 }, asymBox)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// evaluateHoverHold
// ---------------------------------------------------------------------------
describe('evaluateHoverHold', () => {
  const params = { holdDurationMs: 5000, timeLimitMs: 60000, decayFactor: 0.5 };

  it('accumulates holdMs while on-target', () => {
    const progress = {};
    const result = evaluateHoverHold({ onTarget: true, crashed: false }, params, progress, 100);
    expect(result.status).toBe('active');
    expect(result.holdMs).toBe(100);
    expect(result.inBand).toBe(true);
  });

  it('bleeds holdMs at decayFactor while off-target', () => {
    const progress = { holdMs: 1000, elapsedMs: 0 };
    const result = evaluateHoverHold({ onTarget: false, crashed: false }, params, progress, 200);
    // Should lose 200 * 0.5 = 100 ms
    expect(result.holdMs).toBe(900);
    expect(result.inBand).toBe(false);
  });

  it('holdMs does not go below 0 when off-target', () => {
    const progress = { holdMs: 10, elapsedMs: 0 };
    const result = evaluateHoverHold({ onTarget: false, crashed: false }, params, progress, 2000);
    expect(result.holdMs).toBe(0);
  });

  it('returns status pass when holdMs reaches holdDurationMs', () => {
    const progress = { holdMs: 4950, elapsedMs: 0 };
    const result = evaluateHoverHold({ onTarget: true, crashed: false }, params, progress, 100);
    expect(result.status).toBe('pass');
    expect(result.fraction).toBe(1);
  });

  it('returns status fail when elapsed exceeds timeLimitMs', () => {
    const progress = { holdMs: 0, elapsedMs: 59950 };
    const result = evaluateHoverHold({ onTarget: true, crashed: false }, params, progress, 100);
    expect(result.status).toBe('fail');
  });

  it('returns status fail immediately on crash', () => {
    const progress = { holdMs: 3000, elapsedMs: 1000 };
    const result = evaluateHoverHold({ onTarget: true, crashed: true }, params, progress, 16);
    expect(result.status).toBe('fail');
  });

  it('fraction is clamped between 0 and 1', () => {
    const progress = { holdMs: 0, elapsedMs: 0 };
    const result = evaluateHoverHold({ onTarget: false, crashed: false }, params, progress, 50);
    expect(result.fraction).toBeGreaterThanOrEqual(0);
    expect(result.fraction).toBeLessThanOrEqual(1);
  });
});

// ---------------------------------------------------------------------------
// evaluateGatePass
// ---------------------------------------------------------------------------
describe('evaluateGatePass', () => {
  const params = { requiredGates: 5, timeLimitMs: 30000 };

  it('starts with gatesPassed at 0 and status active', () => {
    const progress = {};
    const result = evaluateGatePass({ crashed: false }, params, progress, 16);
    expect(result.status).toBe('active');
    expect(result.gatesPassed).toBe(0);
    expect(result.requiredGates).toBe(5);
  });

  it('increments gatesPassed when gatesPassedThisFrame > 0', () => {
    const progress = { gatesPassed: 2, elapsedMs: 5000 };
    const result = evaluateGatePass({ crashed: false, gatesPassedThisFrame: 1 }, params, progress, 16);
    expect(result.gatesPassed).toBe(3);
    expect(result.status).toBe('active');
  });

  it('returns pass when requiredGates is reached', () => {
    const progress = { gatesPassed: 4, elapsedMs: 10000 };
    const result = evaluateGatePass({ crashed: false, gatesPassedThisFrame: 1 }, params, progress, 16);
    expect(result.status).toBe('pass');
    expect(result.fraction).toBe(1);
  });

  it('returns fail when time limit exceeded', () => {
    const progress = { gatesPassed: 3, elapsedMs: 29990 };
    const result = evaluateGatePass({ crashed: false, gatesPassedThisFrame: 0 }, params, progress, 20);
    expect(result.status).toBe('fail');
  });

  it('returns fail on crash', () => {
    const progress = { gatesPassed: 2, elapsedMs: 5000 };
    const result = evaluateGatePass({ crashed: true, gatesPassedThisFrame: 1 }, params, progress, 16);
    expect(result.status).toBe('fail');
  });

  it('fraction reflects partial progress', () => {
    const progress = { gatesPassed: 2, elapsedMs: 1000 };
    const result = evaluateGatePass({ crashed: false, gatesPassedThisFrame: 0 }, params, progress, 16);
    expect(result.fraction).toBeCloseTo(2 / 5);
  });
});

// ---------------------------------------------------------------------------
// evaluateSpeedBurst
// ---------------------------------------------------------------------------
describe('evaluateSpeedBurst', () => {
  const params = { minSpeedMs: 8.0, holdDurationMs: 3000, timeLimitMs: 30000 };

  it('accumulates holdMs while above min speed', () => {
    const progress = {};
    const result = evaluateSpeedBurst({ crashed: false, airspeedMs: 10 }, params, progress, 500);
    expect(result.inBurst).toBe(true);
    expect(result.holdMs).toBe(500);
    expect(result.status).toBe('active');
  });

  it('does not accumulate holdMs when below min speed', () => {
    const progress = {};
    const result = evaluateSpeedBurst({ crashed: false, airspeedMs: 5 }, params, progress, 500);
    expect(result.inBurst).toBe(false);
    expect(result.holdMs).toBe(0);
  });

  it('returns pass when holdMs reaches holdDurationMs', () => {
    const progress = { holdMs: 2990, elapsedMs: 5000 };
    const result = evaluateSpeedBurst({ crashed: false, airspeedMs: 10 }, params, progress, 100);
    expect(result.status).toBe('pass');
    expect(result.fraction).toBe(1);
  });

  it('returns fail on time limit', () => {
    const progress = { holdMs: 1000, elapsedMs: 29990 };
    const result = evaluateSpeedBurst({ crashed: false, airspeedMs: 10 }, params, progress, 20);
    expect(result.status).toBe('fail');
  });

  it('returns fail on crash', () => {
    const progress = { holdMs: 1000, elapsedMs: 1000 };
    const result = evaluateSpeedBurst({ crashed: true, airspeedMs: 12 }, params, progress, 16);
    expect(result.status).toBe('fail');
    expect(result.inBurst).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// evaluateYawSpin
// ---------------------------------------------------------------------------
describe('evaluateYawSpin', () => {
  const params = {
    requiredRotations: 2,
    penaltyDegPerMs: 90 / 1000,
    timeLimitMs: 45000,
  };

  it('accumulates degrees while on-target', () => {
    const progress = {};
    // 360 deg/s for 1000 ms = 360 degrees
    const result = evaluateYawSpin(
      { onTarget: true, yawRateDegSec: 360, crashed: false },
      params, progress, 1000,
    );
    expect(result.accumulatedDeg).toBeCloseTo(360);
    expect(result.status).toBe('active');
  });

  it('drains accumulated degrees while off-target', () => {
    const progress = { accumulatedDeg: 400, elapsedMs: 0 };
    const result = evaluateYawSpin(
      { onTarget: false, yawRateDegSec: 360, crashed: false },
      params, progress, 1000,
    );
    // penalty: 90 deg/s * 1s = 90 degrees drained
    expect(result.accumulatedDeg).toBeCloseTo(310);
  });

  it('returns pass when required rotations completed', () => {
    // 2 rotations = 720 degrees
    const progress = { accumulatedDeg: 710, elapsedMs: 1000 };
    const result = evaluateYawSpin(
      { onTarget: true, yawRateDegSec: 360, crashed: false },
      params, progress, 100,
    );
    // Adds 360 * 0.1 = 36 degrees → total 746 >= 720
    expect(result.status).toBe('pass');
    expect(result.fraction).toBe(1);
  });

  it('returns fail on time limit', () => {
    const progress = { accumulatedDeg: 200, elapsedMs: 44990 };
    const result = evaluateYawSpin(
      { onTarget: true, yawRateDegSec: 200, crashed: false },
      params, progress, 20,
    );
    expect(result.status).toBe('fail');
  });

  it('returns fail on crash', () => {
    const progress = { accumulatedDeg: 400, elapsedMs: 5000 };
    const result = evaluateYawSpin(
      { onTarget: true, yawRateDegSec: 300, crashed: true },
      params, progress, 16,
    );
    expect(result.status).toBe('fail');
  });

  it('uses absolute value of yaw rate', () => {
    const progress = {};
    const result = evaluateYawSpin(
      { onTarget: true, yawRateDegSec: -360, crashed: false },
      params, progress, 500,
    );
    // abs(-360) * 0.5s = 180
    expect(result.accumulatedDeg).toBeCloseTo(180);
  });

  it('requiredDeg in result equals rotations * 360', () => {
    const progress = {};
    const result = evaluateYawSpin(
      { onTarget: true, yawRateDegSec: 0, crashed: false },
      params, progress, 16,
    );
    expect(result.requiredDeg).toBe(720);
  });
});

// ---------------------------------------------------------------------------
// evaluateWaypointRun
// ---------------------------------------------------------------------------
describe('evaluateWaypointRun', () => {
  const waypoints = [
    { x: 10, y: 0, z: 2 },
    { x: -10, y: 0, z: 2 },
    { x: 0, y: 10, z: 2 },
  ];
  const params = { waypoints, captureRadiusM: 3.0, timeLimitMs: 60000 };

  it('starts at waypointIndex 0, status active', () => {
    const progress = {};
    const result = evaluateWaypointRun(
      { crashed: false, position: { x: 100, y: 100, z: 100 } },
      params, progress, 16,
    );
    expect(result.status).toBe('active');
    expect(result.waypointIndex).toBe(0);
    expect(result.totalWaypoints).toBe(3);
  });

  it('captures waypoint when within captureRadiusM', () => {
    const progress = { waypointIndex: 0, elapsedMs: 0 };
    const result = evaluateWaypointRun(
      { crashed: false, position: { x: 10, y: 0, z: 2 } }, // exactly on wp 0
      params, progress, 16,
    );
    expect(result.waypointIndex).toBe(1); // advanced to next
  });

  it('does not capture out-of-order waypoint', () => {
    // Position near waypoint 1, but waypointIndex is still 0 (need to hit wp 0 first)
    const progress = { waypointIndex: 0, elapsedMs: 0 };
    const result = evaluateWaypointRun(
      { crashed: false, position: { x: -10, y: 0, z: 2 } }, // wp 1 position
      params, progress, 16,
    );
    // Should advance because distance to wp0 (index 0 at x:10) is 20m > 3m,
    // but distance to this point (wp1 at x:-10) is 0 — however index is still 0
    // so it checks wp0 first; position is 20m from wp0 → no capture
    expect(result.waypointIndex).toBe(0);
  });

  it('returns pass when all waypoints are captured', () => {
    const progress = { waypointIndex: 2, elapsedMs: 5000 };
    const result = evaluateWaypointRun(
      { crashed: false, position: { x: 0, y: 10, z: 2 } }, // exactly at last wp
      params, progress, 16,
    );
    expect(result.status).toBe('pass');
    expect(result.fraction).toBe(1);
  });

  it('returns fail on time limit', () => {
    const progress = { waypointIndex: 1, elapsedMs: 59990 };
    const result = evaluateWaypointRun(
      { crashed: false, position: { x: 100, y: 100, z: 100 } },
      params, progress, 20,
    );
    expect(result.status).toBe('fail');
  });

  it('returns fail on crash', () => {
    const progress = { waypointIndex: 1, elapsedMs: 5000 };
    const result = evaluateWaypointRun(
      { crashed: true, position: { x: 0, y: 0, z: 2 } },
      params, progress, 16,
    );
    expect(result.status).toBe('fail');
  });
});

// ---------------------------------------------------------------------------
// evaluateDrillObjective (dispatch)
// ---------------------------------------------------------------------------
describe('evaluateDrillObjective', () => {
  it('dispatches HOVER_HOLD to evaluateHoverHold', () => {
    const params = { holdDurationMs: 5000, timeLimitMs: 60000, decayFactor: 0.5 };
    const progress = {};
    const result = evaluateDrillObjective(
      EvalType.HOVER_HOLD,
      { onTarget: true, crashed: false },
      params, progress, 100,
    );
    expect(result).toHaveProperty('holdMs');
    expect(result).toHaveProperty('inBand');
  });

  it('dispatches GATE_PASS to evaluateGatePass', () => {
    const params = { requiredGates: 5, timeLimitMs: 30000 };
    const progress = {};
    const result = evaluateDrillObjective(
      EvalType.GATE_PASS,
      { crashed: false, gatesPassedThisFrame: 0 },
      params, progress, 16,
    );
    expect(result).toHaveProperty('gatesPassed');
    expect(result).toHaveProperty('requiredGates');
  });

  it('dispatches SPEED_BURST to evaluateSpeedBurst', () => {
    const params = { minSpeedMs: 8, holdDurationMs: 3000, timeLimitMs: 30000 };
    const progress = {};
    const result = evaluateDrillObjective(
      EvalType.SPEED_BURST,
      { crashed: false, airspeedMs: 10 },
      params, progress, 100,
    );
    expect(result).toHaveProperty('inBurst');
  });

  it('dispatches YAW_SPIN to evaluateYawSpin', () => {
    const params = { requiredRotations: 1, penaltyDegPerMs: 0.09, timeLimitMs: 30000 };
    const progress = {};
    const result = evaluateDrillObjective(
      EvalType.YAW_SPIN,
      { onTarget: true, yawRateDegSec: 180, crashed: false },
      params, progress, 100,
    );
    expect(result).toHaveProperty('accumulatedDeg');
    expect(result).toHaveProperty('requiredDeg');
  });

  it('dispatches WAYPOINT_RUN to evaluateWaypointRun', () => {
    const params = {
      waypoints: [{ x: 0, y: 0, z: 2 }],
      captureRadiusM: 3,
      timeLimitMs: 60000,
    };
    const progress = {};
    const result = evaluateDrillObjective(
      EvalType.WAYPOINT_RUN,
      { crashed: false, position: { x: 100, y: 100, z: 100 } },
      params, progress, 16,
    );
    expect(result).toHaveProperty('waypointIndex');
    expect(result).toHaveProperty('totalWaypoints');
  });

  it('returns safe default for unknown evalType', () => {
    const result = evaluateDrillObjective('unknown_type', {}, {}, {}, 16);
    expect(result.status).toBe('active');
    expect(result.fraction).toBe(0);
  });

  it('unknown type returns unchanged progress structure', () => {
    const progress = {};
    const result = evaluateDrillObjective('mystery_drill', {}, {}, progress, 16);
    // progress object should not be mutated in a meaningful way
    expect(result.status).toBe('active');
    expect(result.holdMs).toBe(0);
    expect(result.elapsedMs).toBe(0);
  });
});
