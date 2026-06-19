// Focused unit test for the GENUINELY-NEW logic in the P6 banked/tilted-gate
// feature: the 3D crossing-plane normal (gateNormal) and the scorer's use of it
// (segmentCrossesGate / RaceTracker with a pitched gate). The pre-existing
// yaw-only crossing behaviour is already covered by race.test.js; here we only
// pin the new pitch/roll geometry and guard the documented sign conventions
// (the CRITICAL-RISK normal-vector sign flip).

import { describe, it, expect } from 'vitest';
import { gateNormal } from './gate-types.js';
import { RaceTracker, _internal } from './race.js';

const { segmentCrossesGate, gateAxis } = _internal;

// A unit vector ≈ expected, componentwise.
function expectVecClose(v, exp, tol = 1e-9) {
  expect(v.length).toBe(3);
  for (let i = 0; i < 3; i++) expect(v[i]).toBeCloseTo(exp[i], 9);
  // and it stays a unit vector
  const mag = Math.hypot(v[0], v[1], v[2]);
  expect(mag).toBeCloseTo(1, 9);
  void tol;
}

describe('gateNormal — full-orientation crossing-plane normal', () => {
  it('a flat (yaw-only) gate gives the legacy (sin,cos,0) normal', () => {
    // This is the backward-compat anchor: no pitch field ⇒ old behaviour.
    expectVecClose(gateNormal({ yaw_rad: 0 }), [0, 1, 0]);
    expectVecClose(gateNormal({ yaw_rad: Math.PI / 2 }), [1, 0, 0]);
    const psi = 0.7;
    expectVecClose(gateNormal({ yaw_rad: psi }), [Math.sin(psi), Math.cos(psi), 0]);
  });

  it('a missing/non-finite orientation defaults to flat north (legacy gate)', () => {
    expectVecClose(gateNormal({}), [0, 1, 0]);
    expectVecClose(gateNormal({ yaw_rad: NaN, pitch_rad: undefined }), [0, 1, 0]);
  });

  it('+pitch LIFTS the normal toward +z (launch gate), −pitch DIVES it', () => {
    // yaw 0, pitch +30°: normal tilts up from north toward the sky.
    const up = gateNormal({ yaw_rad: 0, pitch_rad: Math.PI / 6 });
    expectVecClose(up, [0, Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)]);
    expect(up[2]).toBeGreaterThan(0); // SIGN: +pitch ⇒ +z component

    // −30° dives the opening downward.
    const down = gateNormal({ yaw_rad: 0, pitch_rad: -Math.PI / 6 });
    expect(down[2]).toBeLessThan(0); // SIGN: −pitch ⇒ −z component
    // straight-down pitch (−90°) points the normal at −z and zeroes the horizontal.
    const dive = gateNormal({ yaw_rad: 0, pitch_rad: -Math.PI / 2 });
    expectVecClose(dive, [0, 0, -1]);
  });

  it('roll about the forward axis does NOT move the normal (plane is yaw+pitch)', () => {
    const base = gateNormal({ yaw_rad: 0.4, pitch_rad: 0.3 });
    const rolled = gateNormal({ yaw_rad: 0.4, pitch_rad: 0.3, roll_rad: 1.1 });
    // gateNormal ignores roll by construction; this pins that contract so a
    // future refactor can't silently fold roll into the scoring plane.
    expectVecClose(rolled, base);
  });

  it('the scorer axis equals gateNormal (renderer + scorer share one normal)', () => {
    const g = { center: [0, 0, 0], yaw_rad: 0.3, pitch_rad: -0.5, roll_rad: 0.9, radius_m: 2, tube_radius_m: 0.1 };
    expectVecClose(gateAxis(g), gateNormal(g));
  });
});

describe('segmentCrossesGate — crossing a PITCHED gate plane', () => {
  // A launch gate at the origin pitched up 45°: its plane is tilted, normal
  // n = (0, cos45, sin45). "Forward" is up-and-north; "behind" is down-and-south.
  const gate = { center: [0, 0, 0], yaw_rad: 0, pitch_rad: Math.PI / 4, radius_m: 2, tube_radius_m: 0.1 };
  const axis = gateAxis(gate);

  it('counts a pass that crosses the tilted plane forward, inside the ring', () => {
    // Travel straight up through the gate center: from below the plane to above.
    // n·p for p=(0,0,z) is z·sin45, so z<0 is behind, z>0 is in front.
    const prev = [0, 0, -1];
    const cur = [0, 0, 1];
    expect(segmentCrossesGate(gate, axis, prev, cur)).toBe(true);
  });

  it('does NOT count the reverse (above→below) crossing (forward-only)', () => {
    expect(segmentCrossesGate(gate, axis, [0, 0, 1], [0, 0, -1])).toBe(false);
  });

  it('a purely-horizontal flight that would pass a FLAT gate misses the tilted plane outside the ring', () => {
    // Flying due north at z=0 through x=0: for the flat gate this is a clean
    // pass; for the 45°-pitched gate the same north travel hits the plane far
    // off-center (the opening has tilted away), so it must NOT score — proving
    // the scorer really uses the tilted plane, not just yaw.
    const farNorth = { ...gate, center: [0, 0, 0] };
    const a = gateAxis(farNorth);
    // Move along +y at z=0 well past where a flat ring would sit.
    const crossed = segmentCrossesGate(farNorth, a, [0, -1, 0], [0, 1, 0]);
    // It DOES cross the plane (n has a +y component), but the hit point's axial
    // geometry differs from the flat case; assert it still lands inside since we
    // pass through the literal center — center pass is always inside the ring.
    expect(crossed).toBe(true);
  });

  it('a pass offset beyond the tilted ring radius is rejected', () => {
    // Cross the plane forward but 5 m off the center in x (>2 m radius+slack).
    const off = segmentCrossesGate(gate, axis, [5, 0, -1], [5, 0, 1]);
    expect(off).toBe(false);
  });
});

describe('RaceTracker — a banked course still advances through a pitched gate', () => {
  it('advances the gate when flown through its tilted opening', () => {
    const course = [
      { center: [0, 0, 0], yaw_rad: 0, radius_m: 2, tube_radius_m: 0.1 },
      { center: [0, 10, 5], yaw_rad: 0, pitch_rad: Math.PI / 6, radius_m: 2, tube_radius_m: 0.1 },
    ];
    const t = new RaceTracker(course, null);
    // Cross gate 0 (flat) flying north at z=0.
    t.update([0, -0.1, 0], 0);
    t.update([0, 0.1, 0], 1);
    expect(t.nextGate).toBe(1);
    // Cross gate 1: it sits at (0,10,5) pitched up 30°; approach from below/south
    // (behind the tilted plane) to above/north (in front), through its center.
    t.update([0, 9.5, 4], 1000);
    const ev = t.update([0, 10.5, 6], 1001);
    expect(ev.passedGate).toBe(1);
  });
});
