import { describe, it, expect } from 'vitest';
import { buildTestSchedule, sampleSchedule } from './autotune-runner.js';

describe('buildTestSchedule', () => {
  it('runs the pilot routine: 4 punch/cut phases + 3 axis step-programs (5 each)', () => {
    const s = buildTestSchedule();
    // level, punch, cut, punch (4) + yaw(5) + level, punch, level (3) + roll(5) + pitch(5)
    expect(s.phases).toHaveLength(22);
    expect(s.totalS).toBeGreaterThan(0);
  });

  it('deflects only one attitude axis at a time', () => {
    const s = buildTestSchedule({ amplitude: 0.6 });
    for (const p of s.phases) {
      const nonzero = ['roll', 'pitch', 'yaw'].filter(a => p[a] !== 0);
      expect(nonzero.length).toBeLessThanOrEqual(1);
    }
  });

  it('includes both polarities of the configured amplitude on each axis', () => {
    const s = buildTestSchedule({ amplitude: 0.6 });
    for (const axis of ['roll', 'pitch', 'yaw']) {
      const vals = s.phases.map(p => p[axis]);
      expect(vals).toContain(0.6);
      expect(vals).toContain(-0.6);
    }
  });

  it('modulates throttle: hover baseline plus punch and cut segments', () => {
    const s = buildTestSchedule({ hoverThrottle: 0.5, punchThrottle: 0.95, lowThrottle: 0.18 });
    const throttles = s.phases.map(p => p.throttle);
    expect(throttles).toContain(0.95); // punch
    expect(throttles).toContain(0.18); // cut
    expect(throttles).toContain(0.5);  // hover (axis steps + levels)
    // Attitude-step phases are flown at hover throttle, never during a punch/cut.
    for (const p of s.phases) {
      const deflecting = p.roll !== 0 || p.pitch !== 0 || p.yaw !== 0;
      if (deflecting) expect(p.throttle).toBe(0.5);
    }
  });

  it('totalS equals the sum of phase durations', () => {
    const s = buildTestSchedule({ phaseS: 0.3, settleS: 0.5 });
    // 6 settles*0.5 + 16 phases*0.3 = 3.0 + 4.8 = 7.8
    expect(s.totalS).toBeCloseTo(7.8, 5);
  });
});

describe('sampleSchedule', () => {
  const s = buildTestSchedule({ phaseS: 0.3, settleS: 0.5, amplitude: 0.6, hoverThrottle: 0.5, punchThrottle: 0.95 });

  it('is centered at hover throttle during the initial level', () => {
    expect(sampleSchedule(s, 0.1)).toEqual({ roll: 0, pitch: 0, yaw: 0, throttle: 0.5 });
  });

  it('punches throttle (sticks centered) just after the initial level', () => {
    const sample = sampleSchedule(s, 0.5 + 0.15); // settle 0.5, then punch
    expect(sample.throttle).toBe(0.95);
    expect(sample.roll).toBe(0);
  });

  it('returns centered, zero throttle past the end', () => {
    expect(sampleSchedule(s, s.totalS + 1)).toEqual({ roll: 0, pitch: 0, yaw: 0, throttle: 0 });
  });
});
