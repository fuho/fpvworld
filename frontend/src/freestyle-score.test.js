import { describe, it, expect } from 'vitest';
import { createFreestyleScorer, TRICK_DEFS } from './freestyle-score.js';

// Helper: build a minimal drone state. angular_velocity axes: x=pitch, y=roll, z=yaw.
function state({ roll = 0, pitch = 0, vz = 0, vx = 0, alt = 50, crashed = false } = {}) {
  return {
    position: { x: 0, y: 0, z: alt },
    linear_velocity: { x: vx, y: 0, z: vz },
    angular_velocity: { x: pitch, y: roll, z: 0 },
    crashed,
  };
}

// Feed a constant body rate for `seconds`, stepping at `dt`, starting at t0 ms.
function spin(scorer, opts, seconds, t0 = 0, dt = 0.02) {
  const events = [];
  let t = t0;
  for (let elapsed = 0; elapsed < seconds; elapsed += dt) {
    t += dt * 1000;
    events.push(...scorer.update(state(opts), dt, t));
  }
  return events;
}

describe('freestyle trick detector', () => {
  it('detects a full roll from sustained roll rate', () => {
    const s = createFreestyleScorer();
    // 2π rad over 1s needs ~6.28 rad/s; run 2π rad worth.
    const ev = spin(s, { roll: Math.PI }, 2.1); // π rad/s * ~2s ≈ 2π
    const rolls = ev.filter((e) => e.type === 'roll');
    expect(rolls.length).toBeGreaterThanOrEqual(1);
    expect(s.getTrickCounts().roll).toBeGreaterThanOrEqual(1);
  });

  it('detects a full flip from sustained pitch rate', () => {
    const s = createFreestyleScorer();
    const ev = spin(s, { pitch: Math.PI }, 2.1);
    expect(ev.filter((e) => e.type === 'flip').length).toBeGreaterThanOrEqual(1);
  });

  it('keeps a flat moving flip distinct from a loop and tracks terrain-relative proximity', () => {
    const s = createFreestyleScorer({ groundAlt: (st) => st.position.z - 10 });
    const ev = spin(s, { pitch: Math.PI, vx: 12, alt: 25 }, 2.1);
    expect(ev.map(e => e.type)).toEqual(['flip']);
    expect(s.getTrickCounts().power_loop).toBe(0);
    // Low pass at 11.5 m over a 10 m hill (AGL = 1.5 m) builds proximity progress
    s.update(state({ vx: 12, alt: 11.5 }), 0.4, 3000);
    expect(s.getProximityProgress()).toBeCloseTo(0.5, 2);
  });

  it('rejects a chaotic tumble (sign-reversing rate never banks a clean turn)', () => {
    const s = createFreestyleScorer();
    // Alternate roll direction every frame: accumulates near zero, resets on reversal.
    let t = 0;
    let sign = 1;
    for (let i = 0; i < 300; i++) {
      t += 20;
      sign = -sign;
      s.update(state({ roll: sign * 4 }), 0.02, t);
    }
    expect(s.getTrickCounts().roll).toBe(0);
  });

  it('rejects a roll polluted by heavy cross-axis (flat-spin tumble)', () => {
    const s = createFreestyleScorer();
    // Roll AND pitch spinning together → cross-axis exceeds the limit, no clean roll.
    const ev = spin(s, { roll: Math.PI, pitch: Math.PI }, 2.1);
    // Both axes hit 2π but each rejects the other as a tumble.
    expect(ev.filter((e) => e.type === 'roll').length).toBe(0);
  });

  it('scores a dive recovery (steep descent then level-off after a real drop)', () => {
    const s = createFreestyleScorer();
    let t = 0;
    const ev = [];
    // Dive: -12 m/s for 1s losing ~12 m of altitude.
    let alt = 60;
    for (let i = 0; i < 50; i++) {
      t += 20; alt -= 12 * 0.02;
      ev.push(...s.update(state({ vz: -12, alt }), 0.02, t));
    }
    // Recover: vz back to ~0.
    for (let i = 0; i < 10; i++) {
      t += 20;
      ev.push(...s.update(state({ vz: 0, alt }), 0.02, t));
    }
    expect(ev.filter((e) => e.type === 'dive_drop').length).toBe(1);
  });

  it('does not score a dive that hits the ground before recovering', () => {
    const s = createFreestyleScorer();
    let t = 0;
    const ev = [];
    let alt = 10;
    for (let i = 0; i < 60; i++) {
      t += 20; alt = Math.max(0.1, alt - 12 * 0.02);
      ev.push(...s.update(state({ vz: -12, alt }), 0.02, t));
    }
    expect(ev.filter((e) => e.type === 'dive_drop').length).toBe(0);
  });

  it('scores a sustained low pass (fast + low) but not a slow low hover', () => {
    const fast = createFreestyleScorer();
    expect(spin(fast, { alt: 2, vx: 15 }, 1.0).filter((e) => e.type === 'proximity_skim').length)
      .toBeGreaterThanOrEqual(1);

    const slow = createFreestyleScorer();
    expect(spin(slow, { alt: 2, vx: 2 }, 1.5).filter((e) => e.type === 'proximity_skim').length)
      .toBe(0);
  });

  it('applies a combo multiplier to back-to-back tricks', () => {
    const s = createFreestyleScorer();
    // First roll → x1, second roll within the combo window → x2.
    const ev = spin(s, { roll: Math.PI }, 4.3);
    const rolls = ev.filter((e) => e.type === 'roll');
    expect(rolls.length).toBeGreaterThanOrEqual(2);
    expect(rolls[1].multiplier).toBeGreaterThan(rolls[0].multiplier);
    expect(rolls[1].points).toBe(TRICK_DEFS.roll.points * rolls[1].multiplier);
  });

  it('a crash voids in-flight rotation and breaks the combo', () => {
    const s = createFreestyleScorer();
    spin(s, { roll: Math.PI }, 1.0); // partway through a roll
    s.update(state({ crashed: true }), 0.02, 2000);
    // Resume rolling: should need a fresh full turn, combo reset to start over.
    const before = s.getTrickCounts().roll;
    spin(s, { roll: Math.PI }, 2.1, 3000);
    expect(s.getTrickCounts().roll).toBe(before + 1);
  });

  it('reset clears score and counts', () => {
    const s = createFreestyleScorer();
    spin(s, { roll: Math.PI }, 2.1);
    expect(s.getScore()).toBeGreaterThan(0);
    s.reset();
    expect(s.getScore()).toBe(0);
    expect(s.getRunSummary().totalTricks).toBe(0);
  });
});

describe('clean lines and combos', () => {
  it('does not turn a rising hillside into extra dive height', () => {
    let terrain = 0;
    const s = createFreestyleScorer({ groundHeightAt: () => terrain });
    s.update(state({ vz: -9, alt: 20 }), 0.02, 0);
    terrain = 10;
    expect(s.update(state({ vz: 0, alt: 18 }), 0.02, 200)).toEqual([]);
  });

  it('requires a clean recovery above the ground', () => {
    const s = createFreestyleScorer();
    s.update(state({ vz: -12, alt: 10 }), 0.02, 0);
    expect(s.update(state({ vz: 0, alt: 0.1 }), 0.02, 900)).toEqual([]);
  });

  it('scores one continuous skim once, then rearms after leaving the surface', () => {
    const s = createFreestyleScorer();
    expect(spin(s, { alt: 1, vx: 10 }, 4)).toHaveLength(1);
    spin(s, { alt: 6, vx: 10 }, 0.4, 4000);
    expect(spin(s, { alt: 2, vx: 10 }, 0.9, 4400)).toHaveLength(1);
    expect(s.getRunSummary().counts.proximity_skim).toBe(2);
  });

  it('ignores disarmed motion and expires the multiplier on the HUD without another trick', () => {
    const s = createFreestyleScorer();
    spin(s, { roll: 4 * Math.PI }, 1.1);
    expect(s.getCombo()).toBe(2);
    s.update(state(), 0.1, 6000);
    expect(s.getMultiplier()).toBe(1);
    expect(s.getState(6000).comboRemaining).toBe(0);
    s.update({ ...state({ roll: 6 * Math.PI }), armed: false }, 0.5, 6500);
    expect(s.getTrickCounts().roll).toBe(2);
  });

  it('is invariant to quaternion sign and rejects an attitude that never actually rotates', () => {
    const s = createFreestyleScorer();
    for (let i = 0; i < 80; i++) {
      const frame = state({ roll: Math.PI * 4 });
      frame.orientation = { x: 0, y: 0, z: 0, w: i % 2 ? 1 : -1 };
      s.update(frame, 0.02, i * 20);
    }
    expect(s.getScore()).toBe(0);
  });
});
