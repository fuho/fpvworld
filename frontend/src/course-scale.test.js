// Tests for course-scale.js — the tiny-whoop course scaling + min-opening clamp
// math. This is the only non-trivial new logic: spacing/extent shrink linearly,
// but gate openings must clamp UP to a flyable micro minimum rather than
// collapsing toward zero (docs/research/race-design.md §4.2).

import { describe, it, expect } from 'vitest';
import {
  COURSE_SCALE,
  MIN_GATE_OPENING_RADIUS_M,
  MIN_GATE_TUBE_RADIUS_M,
  scaleGate,
  scaleCourseGates,
  courseCentroid,
} from './course-scale.js';

const gate = (center, radius_m = 1.5, tube_radius_m = 0.08, yaw_rad = 0.7) =>
  ({ center, yaw_rad, radius_m, tube_radius_m });

describe('COURSE_SCALE', () => {
  it('full is 1.0 and tiny is the 1:4 reduction', () => {
    expect(COURSE_SCALE.FULL).toBe(1.0);
    expect(COURSE_SCALE.TINY).toBe(0.25);
  });
});

describe('scaleGate — spacing/extent', () => {
  it('shrinks the center toward the origin anchor by the scale factor', () => {
    const g = scaleGate(gate([40, -20, 8]), 0.25);
    expect(g.center).toEqual([10, -5, 2]);
  });

  it('shrinks the center toward a non-origin anchor (course pulls in on itself)', () => {
    // Point 4 m from anchor → 1 m from anchor at 0.25, on every axis.
    const g = scaleGate(gate([14, 4, 9]), 0.25, [10, 0, 5]);
    expect(g.center[0]).toBeCloseTo(11, 9); // 10 + (14-10)*0.25
    expect(g.center[1]).toBeCloseTo(1, 9);  // 0  + (4-0)*0.25
    expect(g.center[2]).toBeCloseTo(6, 9);  // 5  + (9-5)*0.25
  });

  it('preserves yaw (a uniform scale about a point does not rotate)', () => {
    const g = scaleGate(gate([5, 5, 3], 1.5, 0.08, 1.234), 0.25);
    expect(g.yaw_rad).toBe(1.234);
  });

  it('is identity on center at scale 1.0', () => {
    const g = scaleGate(gate([7, -3, 2]), 1.0);
    expect(g.center).toEqual([7, -3, 2]);
  });

  it('never mutates the input gate', () => {
    const src = gate([8, 8, 8]);
    const snapshot = JSON.parse(JSON.stringify(src));
    scaleGate(src, 0.25);
    expect(src).toEqual(snapshot);
  });
});

describe('scaleGate — opening clamp', () => {
  it('clamps a naively-shrunk opening UP to the micro minimum', () => {
    // 1.5 m * 0.25 = 0.375 m radius — already above min — but a small 0.9 gate
    // would drop to 0.225, still above min. Use a tighter case: radius 0.5.
    const g = scaleGate(gate([0, 0, 3], 0.5, 0.06), 0.25);
    // 0.5 * 0.25 = 0.125 < MIN → clamps to MIN.
    expect(g.radius_m).toBe(MIN_GATE_OPENING_RADIUS_M);
  });

  it('floors the tube radius so the ring stays visible at tiny scale', () => {
    const g = scaleGate(gate([0, 0, 3], 1.5, 0.06), 0.25);
    // 0.06 * 0.25 = 0.015 < MIN_TUBE → clamps up.
    expect(g.tube_radius_m).toBe(MIN_GATE_TUBE_RADIUS_M);
  });

  it('does not clamp when the scaled opening is still above the minimum', () => {
    // 2.5 m large gate * 0.25 = 0.625 m radius, comfortably above min.
    const g = scaleGate(gate([0, 0, 3], 2.5, 0.12), 0.25);
    expect(g.radius_m).toBeCloseTo(0.625, 9);
    expect(g.radius_m).toBeGreaterThan(MIN_GATE_OPENING_RADIUS_M);
  });

  it('leaves full-scale gates untouched (clamps are below 5" sizes)', () => {
    const g = scaleGate(gate([0, 0, 3], 1.5, 0.08), 1.0);
    expect(g.radius_m).toBe(1.5);
    expect(g.tube_radius_m).toBe(0.08);
  });

  it('keeps tiny openings flyable: clamped radius gives a >=0.40 m diameter', () => {
    const g = scaleGate(gate([0, 0, 3], 0.9, 0.06), 0.25); // small gate
    // 0.9*0.25 = 0.225 > min, so no clamp; but check the floor invariant holds.
    expect(g.radius_m).toBeGreaterThanOrEqual(MIN_GATE_OPENING_RADIUS_M);
    expect(2 * g.radius_m).toBeGreaterThanOrEqual(2 * MIN_GATE_OPENING_RADIUS_M);
  });
});

describe('scaleCourseGates', () => {
  it('scales every gate and returns a new array', () => {
    const src = [gate([40, 0, 4]), gate([-40, 0, 4])];
    const out = scaleCourseGates(src, 0.25);
    expect(out).toHaveLength(2);
    expect(out[0].center).toEqual([10, 0, 1]);
    expect(out[1].center).toEqual([-10, 0, 1]);
    expect(out).not.toBe(src);
    expect(out[0]).not.toBe(src[0]);
  });

  it('returns [] for a non-array input', () => {
    expect(scaleCourseGates(null, 0.25)).toEqual([]);
    expect(scaleCourseGates(undefined, 0.25)).toEqual([]);
  });

  it('tightens spacing by the scale factor', () => {
    // Two gates 40 m apart at full scale → 10 m apart at 0.25.
    const out = scaleCourseGates([gate([20, 0, 3]), gate([-20, 0, 3])], 0.25, [0, 0, 0]);
    const dx = out[0].center[0] - out[1].center[0];
    expect(dx).toBeCloseTo(10, 9); // was 40
  });
});

describe('courseCentroid', () => {
  it('averages gate centers', () => {
    const c = courseCentroid([gate([0, 0, 0]), gate([10, 20, 30])]);
    expect(c).toEqual([5, 10, 15]);
  });

  it('returns [0,0,0] for empty/invalid input', () => {
    expect(courseCentroid([])).toEqual([0, 0, 0]);
    expect(courseCentroid(null)).toEqual([0, 0, 0]);
  });

  it('used as anchor, keeps the scaled course centered where it was', () => {
    const src = [gate([14, 0, 3]), gate([-14, 0, 3]), gate([0, 16, 3])];
    const anchor = courseCentroid(src);
    const out = scaleCourseGates(src, 0.25, anchor);
    const outCentroid = courseCentroid(out);
    // Centroid is invariant under a uniform scale about the centroid itself.
    expect(outCentroid[0]).toBeCloseTo(anchor[0], 9);
    expect(outCentroid[1]).toBeCloseTo(anchor[1], 9);
    expect(outCentroid[2]).toBeCloseTo(anchor[2], 9);
  });
});

// ---------------------------------------------------------------------------
// Scale-safety of gate type / side / tag (gate-shapes feature): scaling a
// course must carry the semantic fields through so a tiny course keeps its
// flags-as-turn-markers and shaped/round gates.
// ---------------------------------------------------------------------------

describe('scaleGate preserves type/side/tag', () => {
  it('keeps a flag turn marker (type + side) through scaling', () => {
    const flag = { center: [4, 4, 4], yaw_rad: 0.3, radius_m: 1.5, tube_radius_m: 0.08, type: 'flag', side: 'right' };
    const out = scaleGate(flag, COURSE_SCALE.TINY);
    expect(out.type).toBe('flag');
    expect(out.side).toBe('right');
  });

  it('keeps a round gate type and a tag through scaling', () => {
    const g = { center: [4, 4, 4], yaw_rad: 0, radius_m: 1.5, tube_radius_m: 0.08, type: 'round', tag: 'dive' };
    const out = scaleGate(g, COURSE_SCALE.TINY);
    expect(out.type).toBe('round');
    expect(out.tag).toBe('dive');
  });

  it('leaves a legacy gate (no type) without inventing one', () => {
    const g = { center: [4, 4, 4], yaw_rad: 0, radius_m: 1.5, tube_radius_m: 0.08 };
    const out = scaleGate(g, COURSE_SCALE.TINY);
    expect('type' in out).toBe(false);
  });
});
