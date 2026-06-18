/**
 * training-viz.test.js — Tests for pure training-viz helper functions.
 * These helpers extract drill session data needed for 3D visualization.
 */

import { describe, it, expect } from 'vitest';
import {
  getWaypointPositions,
  getActiveWaypointIndex,
  getWaypointCaptureRadius,
  isInSpeedBurst,
  getSpeedBurstTargetMs,
} from './training-viz.js';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const WAYPOINT_SESSION = {
  stage: {
    evalType: 'waypoint_run',
    params: {
      waypoints: [
        { x: 10, y: 0, z: 2.5 },
        { x: -10, y: 10, z: 2.5 },
        { x: 0, y: -10, z: 2.5 },
        { x: 5, y: 5, z: 2.5 },
      ],
      captureRadiusM: 3.0,
      timeLimitMs: 60000,
    },
  },
  progress: { elapsedMs: 5000, waypointIndex: 2 },
};

const SPEED_SESSION = {
  stage: {
    evalType: 'speed_burst',
    params: { minSpeedMs: 8.0, holdDurationMs: 3000, timeLimitMs: 30000 },
  },
  progress: { elapsedMs: 0 },
};

const HOVER_SESSION = {
  stage: {
    evalType: 'hover_hold',
    params: { targetPos: { x: 0, y: 0, z: 1.5 }, hoverRadiusM: 1.0, holdDurationMs: 5000 },
  },
  progress: {},
};

// ---------------------------------------------------------------------------
// getWaypointPositions
// ---------------------------------------------------------------------------

describe('getWaypointPositions', () => {
  it('returns [] for null session', () => {
    expect(getWaypointPositions(null)).toEqual([]);
  });

  it('returns [] for non-waypoint drill (hover)', () => {
    expect(getWaypointPositions(HOVER_SESSION)).toEqual([]);
  });

  it('returns [] for non-waypoint drill (speed_burst)', () => {
    expect(getWaypointPositions(SPEED_SESSION)).toEqual([]);
  });

  it('returns the waypoints array for a waypoint_run session', () => {
    const result = getWaypointPositions(WAYPOINT_SESSION);
    expect(result).toHaveLength(4);
    expect(result[0]).toEqual({ x: 10, y: 0, z: 2.5 });
    expect(result[3]).toEqual({ x: 5, y: 5, z: 2.5 });
  });

  it('returns [] if params.waypoints is absent', () => {
    const session = { stage: { evalType: 'waypoint_run', params: {} } };
    expect(getWaypointPositions(session)).toEqual([]);
  });

  it('returns [] if params.waypoints is not an array', () => {
    const session = { stage: { evalType: 'waypoint_run', params: { waypoints: null } } };
    expect(getWaypointPositions(session)).toEqual([]);
  });

  it('returns [] if params is absent', () => {
    const session = { stage: { evalType: 'waypoint_run' } };
    expect(getWaypointPositions(session)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// getActiveWaypointIndex
// ---------------------------------------------------------------------------

describe('getActiveWaypointIndex', () => {
  it('returns 0 for null session', () => {
    expect(getActiveWaypointIndex(null)).toBe(0);
  });

  it('returns progress.waypointIndex when present', () => {
    expect(getActiveWaypointIndex(WAYPOINT_SESSION)).toBe(2);
  });

  it('returns 0 when progress is absent', () => {
    const session = { stage: WAYPOINT_SESSION.stage };
    expect(getActiveWaypointIndex(session)).toBe(0);
  });

  it('returns 0 when waypointIndex is absent from progress', () => {
    const session = { stage: WAYPOINT_SESSION.stage, progress: {} };
    expect(getActiveWaypointIndex(session)).toBe(0);
  });

  it('returns 0 for first waypoint', () => {
    const session = { ...WAYPOINT_SESSION, progress: { waypointIndex: 0 } };
    expect(getActiveWaypointIndex(session)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// getWaypointCaptureRadius
// ---------------------------------------------------------------------------

describe('getWaypointCaptureRadius', () => {
  it('returns 3.0 fallback for null session', () => {
    expect(getWaypointCaptureRadius(null)).toBe(3.0);
  });

  it('returns params.captureRadiusM when present', () => {
    expect(getWaypointCaptureRadius(WAYPOINT_SESSION)).toBe(3.0);
  });

  it('returns custom captureRadiusM (3.5) for figure-eight drill', () => {
    const session = {
      stage: { evalType: 'waypoint_run', params: { captureRadiusM: 3.5, waypoints: [] } },
    };
    expect(getWaypointCaptureRadius(session)).toBe(3.5);
  });

  it('returns 3.0 fallback when params.captureRadiusM is absent', () => {
    const session = { stage: { evalType: 'waypoint_run', params: {} } };
    expect(getWaypointCaptureRadius(session)).toBe(3.0);
  });

  it('returns 3.0 fallback when params is absent', () => {
    const session = { stage: { evalType: 'waypoint_run' } };
    expect(getWaypointCaptureRadius(session)).toBe(3.0);
  });
});

// ---------------------------------------------------------------------------
// isInSpeedBurst
// ---------------------------------------------------------------------------

describe('isInSpeedBurst', () => {
  it('returns false for null session', () => {
    expect(isInSpeedBurst(null, 10)).toBe(false);
  });

  it('returns false for non-speed_burst drill', () => {
    expect(isInSpeedBurst(WAYPOINT_SESSION, 15)).toBe(false);
    expect(isInSpeedBurst(HOVER_SESSION, 15)).toBe(false);
  });

  it('returns true when airspeed meets minSpeedMs threshold (exactly)', () => {
    expect(isInSpeedBurst(SPEED_SESSION, 8.0)).toBe(true);
  });

  it('returns true when airspeed exceeds minSpeedMs threshold', () => {
    expect(isInSpeedBurst(SPEED_SESSION, 12.5)).toBe(true);
  });

  it('returns false when airspeed is below minSpeedMs threshold', () => {
    expect(isInSpeedBurst(SPEED_SESSION, 7.9)).toBe(false);
  });

  it('returns false when airspeedMs is not a number', () => {
    expect(isInSpeedBurst(SPEED_SESSION, NaN)).toBe(false);
    expect(isInSpeedBurst(SPEED_SESSION, null)).toBe(false);
    expect(isInSpeedBurst(SPEED_SESSION, undefined)).toBe(false);
  });

  it('returns false when airspeed is 0', () => {
    expect(isInSpeedBurst(SPEED_SESSION, 0)).toBe(false);
  });

  it('uses Infinity threshold fallback when minSpeedMs is absent', () => {
    const session = { stage: { evalType: 'speed_burst', params: {} } };
    expect(isInSpeedBurst(session, 999)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// getSpeedBurstTargetMs
// ---------------------------------------------------------------------------

describe('getSpeedBurstTargetMs', () => {
  it('returns null for null session', () => {
    expect(getSpeedBurstTargetMs(null)).toBeNull();
  });

  it('returns null for non-speed_burst drill', () => {
    expect(getSpeedBurstTargetMs(WAYPOINT_SESSION)).toBeNull();
    expect(getSpeedBurstTargetMs(HOVER_SESSION)).toBeNull();
  });

  it('returns minSpeedMs (8.0) for speed_burst session', () => {
    expect(getSpeedBurstTargetMs(SPEED_SESSION)).toBe(8.0);
  });

  it('returns null when params.minSpeedMs is absent', () => {
    const session = { stage: { evalType: 'speed_burst', params: {} } };
    expect(getSpeedBurstTargetMs(session)).toBeNull();
  });

  it('returns null when params is absent', () => {
    const session = { stage: { evalType: 'speed_burst' } };
    expect(getSpeedBurstTargetMs(session)).toBeNull();
  });
});
