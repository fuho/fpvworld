import { describe, it, expect } from 'vitest';
import {
  buildSplinePath,
  curvatureProfile,
  droneLimits,
  speedProfile,
  colorProfile,
  computeRacingLine,
  computeOptimalLapMs,
  coachPoseAt,
} from './racing-line.js';

// A realistic-ish 5" quad config (subset of frontend/drones/*.json). 4 motors,
// ~15.7 N each = ~63 N thrust, 652 g all-up => T/W ~ 9.8 (aggressive racer).
function racerConfig() {
  return {
    name: 'Test Racer',
    frame: { wheelbase_m: 0.245, weight_g: 180 },
    total_mass_g: 652,
    motors: [
      { max_thrust: 15.72 }, { max_thrust: 15.72 },
      { max_thrust: 15.72 }, { max_thrust: 15.72 },
    ],
    drag_coefficient: 1.2,
    drag_areas_m2: [0.005, 0.005, 0.013],
  };
}

// A heavy, low-power cinewhoop: half the thrust, much heavier => low T/W.
function whoopConfig() {
  return {
    name: 'Test Whoop',
    frame: { wheelbase_m: 0.085, weight_g: 60 },
    total_mass_g: 300,
    motors: [{ max_thrust: 2.2 }, { max_thrust: 2.2 }, { max_thrust: 2.2 }, { max_thrust: 2.2 }],
    drag_coefficient: 1.4,
    drag_areas_m2: [0.004, 0.004, 0.008],
  };
}

// Square course: 4 gate centers at the corners of a 20 m square in the ground
// plane (z=0). All turns are 90°, so curvature is high at every gate.
function squareCourse() {
  return [
    { center: [0, 0, 0] },
    { center: [20, 0, 0] },
    { center: [20, 20, 0] },
    { center: [0, 20, 0] },
  ];
}

describe('buildSplinePath', () => {
  it('passes through every gate center (closed loop)', () => {
    const centers = squareCourse().map((g) => g.center);
    const pts = buildSplinePath(centers, 8);
    // With samplesPerSegment=8 and 4 gates, gate i sits at index i*8.
    for (let i = 0; i < 4; i++) {
      const p = pts[i * 8];
      expect(p[0]).toBeCloseTo(centers[i][0], 5);
      expect(p[1]).toBeCloseTo(centers[i][1], 5);
      expect(p[2]).toBeCloseTo(centers[i][2], 5);
    }
  });

  it('produces samplesPerSegment points per gate segment', () => {
    const centers = squareCourse().map((g) => g.center);
    expect(buildSplinePath(centers, 10)).toHaveLength(40);
  });

  it('degenerate input (0 or 1 gate) returns the input unchanged', () => {
    expect(buildSplinePath([])).toEqual([]);
    expect(buildSplinePath([[1, 2, 3]])).toEqual([[1, 2, 3]]);
  });
});

describe('curvatureProfile', () => {
  it('is ~0 on a straight line and large on a tight turn', () => {
    // Straight: 5 colinear points => curvature ~0 in the interior.
    const straight = [[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0], [4, 0, 0]];
    const kStraight = curvatureProfile(straight);
    // Interior point on a straight has near-zero curvature.
    expect(kStraight[2]).toBeLessThan(1e-6);

    // A small right-angle "L": the corner point has high curvature, and a
    // tighter corner has higher curvature than a wider one.
    const tight = [[0, 0, 0], [1, 0, 0], [1, 1, 0]]; // 1 m legs
    const wide = [[0, 0, 0], [4, 0, 0], [4, 4, 0]]; // 4 m legs
    expect(curvatureProfile(tight)[1]).toBeGreaterThan(curvatureProfile(wide)[1]);
  });

  it('curvature of a circle equals 1/radius', () => {
    // Sample a circle of radius R; menger curvature should be ~1/R everywhere.
    const R = 5;
    const n = 64;
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI;
      pts.push([R * Math.cos(a), R * Math.sin(a), 0]);
    }
    const k = curvatureProfile(pts);
    expect(k[0]).toBeCloseTo(1 / R, 2);
  });
});

describe('droneLimits', () => {
  it('derives a high T/W and big accel budget for a powerful racer', () => {
    const lim = droneLimits(racerConfig());
    expect(lim.tw).toBeGreaterThan(5); // ~9.8
    expect(lim.aLat).toBeGreaterThan(5 * 9.81); // many g of lateral grip
    expect(lim.vMax).toBeGreaterThan(20);
    expect(lim.vMax).toBeLessThanOrEqual(90);
  });

  it('a low-power heavy whoop has a much smaller accel budget than a racer', () => {
    const racer = droneLimits(racerConfig());
    const whoop = droneLimits(whoopConfig());
    expect(whoop.tw).toBeLessThan(racer.tw);
    expect(whoop.aLat).toBeLessThan(racer.aLat);
  });

  it('never returns degenerate (zero/NaN) limits even for empty config', () => {
    const lim = droneLimits({});
    expect(lim.aLat).toBeGreaterThan(0);
    expect(lim.aAccel).toBeGreaterThan(0);
    expect(lim.aBrake).toBeGreaterThan(0);
    expect(lim.vMax).toBeGreaterThan(0);
    expect(Number.isFinite(lim.vMax)).toBe(true);
  });
});

describe('speedProfile', () => {
  it('slows into corners and speeds up on the straights', () => {
    const centers = squareCourse().map((g) => g.center);
    const pts = buildSplinePath(centers, 24);
    const kappa = curvatureProfile(pts);
    const limits = droneLimits(racerConfig());
    const { speed } = speedProfile(pts, kappa, limits);

    // Corner indices are multiples of samplesPerSegment (24); midpoints between
    // them sit on the straights.
    const cornerSpeed = speed[24]; // a gate corner
    const straightSpeed = speed[12]; // midway down the first edge
    expect(cornerSpeed).toBeLessThan(straightSpeed);
    // Everything is bounded by vMax and positive.
    for (const v of speed) {
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThanOrEqual(limits.vMax + 1e-6);
    }
  });

  it('respects the braking limit between adjacent points', () => {
    const centers = squareCourse().map((g) => g.center);
    const pts = buildSplinePath(centers, 24);
    const kappa = curvatureProfile(pts);
    const limits = droneLimits(racerConfig());
    const { speed, segLen } = speedProfile(pts, kappa, limits);
    const n = speed.length;
    // Forward accel limit: v_{i+1}^2 - v_i^2 <= 2*aAccel*ds (+ epsilon).
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const dv2 = speed[j] * speed[j] - speed[i] * speed[i];
      expect(dv2).toBeLessThanOrEqual(2 * limits.aAccel * segLen[i] + 1e-3);
    }
  });
});

describe('colorProfile', () => {
  it('marks braking blue, acceleration red, steady-state white-ish', () => {
    const limits = droneLimits(racerConfig());
    // Hand-build a profile: point 0 -> heavy brake into point 1, then accel out.
    // speed goes 30 -> 5 (brake) -> 30 (accel) over equal segments.
    const speed = new Float64Array([30, 5, 30]);
    const segLen = new Float64Array([10, 10, 10]);
    const colors = colorProfile(speed, segLen, limits, 'accel');
    // Point 0 is braking hard (v drops 30->5): blue => low red, high blue.
    expect(colors[0]).toBeLessThan(colors[2]); // R(brake) < B(brake)
    // Point 1 is accelerating hard (5->30): red => high red, low blue.
    expect(colors[3]).toBeGreaterThan(colors[5]); // R(accel) > B(accel)
  });

  it('speed mode maps slow->blue and fast->red', () => {
    const limits = { vMax: 30 };
    const speed = new Float64Array([0, 30]);
    const segLen = new Float64Array([10, 10]);
    const colors = colorProfile(speed, segLen, limits, 'speed');
    expect(colors[0]).toBeLessThan(colors[3]); // R: slow < fast
    expect(colors[2]).toBeGreaterThan(colors[5]); // B: slow > fast
  });
});

describe('computeRacingLine', () => {
  it('returns matched-length position + color arrays for a real course', () => {
    const line = computeRacingLine(squareCourse(), racerConfig(), { samplesPerSegment: 12 });
    expect(line).not.toBeNull();
    expect(line.count).toBe(48); // 4 gates * 12
    expect(line.positions).toHaveLength(48 * 3);
    expect(line.colors).toHaveLength(48 * 3);
    // Colors are valid 0..1 RGB.
    for (const c of line.colors) {
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThanOrEqual(1);
    }
  });

  it('returns null when there are fewer than 2 gates', () => {
    expect(computeRacingLine([{ center: [0, 0, 0] }], racerConfig())).toBeNull();
    expect(computeRacingLine([], racerConfig())).toBeNull();
    expect(computeRacingLine(null, racerConfig())).toBeNull();
  });

  it('a faster drone carries more speed through the same course', () => {
    const racer = computeRacingLine(squareCourse(), racerConfig());
    const whoop = computeRacingLine(squareCourse(), whoopConfig());
    const max = (a) => a.reduce((m, v) => Math.max(m, v), 0);
    expect(max(racer.speed)).toBeGreaterThan(max(whoop.speed));
  });
});

describe('computeOptimalLapMs', () => {
  it('returns 0 for null or degenerate line', () => {
    expect(computeOptimalLapMs(null)).toBe(0);
    expect(computeOptimalLapMs({ count: 1, speed: new Float64Array([10]), segLen: new Float64Array([5]) })).toBe(0);
  });

  it('a faster drone has a shorter optimal lap time than a slow whoop', () => {
    const racer = computeRacingLine(squareCourse(), racerConfig());
    const whoop = computeRacingLine(squareCourse(), whoopConfig());
    expect(computeOptimalLapMs(racer)).toBeLessThan(computeOptimalLapMs(whoop));
  });

  it('lap time equals sum of segment distances / average speeds', () => {
    // Two-point path: one segment with known speed. segLen[0] = 10 m,
    // speed = [5, 5] m/s => time = 10/5 = 2 s = 2000 ms.
    const line = {
      count: 2,
      speed: new Float64Array([5, 5]),
      segLen: new Float64Array([10, 10]), // second seg wraps (closed loop)
    };
    // Both segments are traversed: 10/5 + 10/5 = 4 s => 4000 ms.
    expect(computeOptimalLapMs(line)).toBeCloseTo(4000, 0);
  });

  it('returns a positive finite value for the bundled square course', () => {
    const line = computeRacingLine(squareCourse(), racerConfig());
    const ms = computeOptimalLapMs(line);
    expect(ms).toBeGreaterThan(0);
    expect(Number.isFinite(ms)).toBe(true);
  });
});

describe('coachPoseAt', () => {
  it('returns null for degenerate / null line', () => {
    expect(coachPoseAt(null, 0)).toBeNull();
  });

  it('returns a pose with position and orientation', () => {
    const line = computeRacingLine(squareCourse(), racerConfig());
    const pose = coachPoseAt(line, 0);
    expect(pose).not.toBeNull();
    expect(typeof pose.position.x).toBe('number');
    expect(typeof pose.orientation.w).toBe('number');
    // Orientation is a valid unit quaternion.
    const len = Math.hypot(pose.orientation.x, pose.orientation.y, pose.orientation.z, pose.orientation.w);
    expect(len).toBeCloseTo(1, 5);
  });

  it('wraps past the end of the lap', () => {
    const line = computeRacingLine(squareCourse(), racerConfig());
    const lapS = computeOptimalLapMs(line) / 1000;
    // Pose at t=0 and t=lapS+small should be at approximately the same position
    // (closed loop, so one full lap wraps back to the start).
    const p0 = coachPoseAt(line, 0);
    const p2 = coachPoseAt(line, lapS + 0.001); // just past seam (wrapped)
    const dx = p0.position.x - p2.position.x;
    const dy = p0.position.y - p2.position.y;
    expect(Math.hypot(dx, dy)).toBeLessThan(5); // within 5 m on a 20×20 m course

    // Mid-lap pose should differ substantially from start (the ghost moves).
    const pMid = coachPoseAt(line, lapS * 0.5);
    const dx2 = p0.position.x - pMid.position.x;
    const dy2 = p0.position.y - pMid.position.y;
    expect(Math.hypot(dx2, dy2)).toBeGreaterThan(5); // at least 5 m from start on 20×20 m course
  });

  it('memoises the cumulative-time table (_cumTime) across calls', () => {
    const line = computeRacingLine(squareCourse(), racerConfig());
    expect(line._cumTime).toBeUndefined(); // not yet computed
    coachPoseAt(line, 0);
    expect(line._cumTime).toBeDefined();   // built on first call
    const ref = line._cumTime;
    coachPoseAt(line, 1);
    expect(line._cumTime).toBe(ref);       // same array, not rebuilt
  });
});
