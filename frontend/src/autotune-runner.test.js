import { describe, it, expect } from 'vitest';
import { buildTestSchedule, sampleSchedule } from './autotune-runner.js';

describe('buildTestSchedule', () => {
  it('produces 5 phases per axis (settle, +, 0, -, 0) for 3 axes', () => {
    const s = buildTestSchedule();
    expect(s.phases).toHaveLength(15);
    expect(s.totalS).toBeGreaterThan(0);
  });

  it('deflects only one axis at a time', () => {
    const s = buildTestSchedule({ amplitude: 0.6 });
    for (const p of s.phases) {
      const nonzero = ['roll', 'pitch', 'yaw'].filter(a => p[a] !== 0);
      expect(nonzero.length).toBeLessThanOrEqual(1);
    }
  });

  it('includes both polarities of the configured amplitude', () => {
    const s = buildTestSchedule({ amplitude: 0.6 });
    const rolls = s.phases.map(p => p.roll);
    expect(rolls).toContain(0.6);
    expect(rolls).toContain(-0.6);
  });

  it('totalS equals the sum of phase durations', () => {
    const s = buildTestSchedule({ phaseS: 0.3, settleS: 0.5 });
    // 3 axes * (settle + 4*phase) = 3*(0.5 + 1.2) = 5.1
    expect(s.totalS).toBeCloseTo(5.1, 5);
  });
});

describe('sampleSchedule', () => {
  const s = buildTestSchedule({ phaseS: 0.3, settleS: 0.5, amplitude: 0.6 });

  it('is centered during the initial settle', () => {
    expect(sampleSchedule(s, 0.1)).toEqual({ roll: 0, pitch: 0, yaw: 0 });
  });

  it('deflects roll positive in the first step phase', () => {
    expect(sampleSchedule(s, 0.5 + 0.15).roll).toBe(0.6); // just after settle
  });

  it('deflects roll negative in the third step phase', () => {
    // settle .5, +amp .3, center .3, -amp starts at 1.1
    expect(sampleSchedule(s, 1.1 + 0.15).roll).toBe(-0.6);
  });

  it('returns centered sticks past the end', () => {
    expect(sampleSchedule(s, s.totalS + 1)).toEqual({ roll: 0, pitch: 0, yaw: 0 });
  });
});
