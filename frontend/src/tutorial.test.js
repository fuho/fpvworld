import { describe, it, expect, beforeEach } from 'vitest';
import {
  buildTutorialSteps,
  clampStep,
  stepProgress,
  hasSeenTutorial,
  markTutorialSeen,
} from './tutorial.js';

describe('buildTutorialSteps', () => {
  it('covers the onboarding beats in order', () => {
    const ids = buildTutorialSteps().map((s) => s.id);
    expect(ids).toEqual(['welcome', 'connect', 'arm', 'throttle', 'modes', 'panels', 'go']);
  });

  it('every step has a title and at least one body line', () => {
    for (const step of buildTutorialSteps()) {
      expect(typeof step.title).toBe('string');
      expect(step.title.length).toBeGreaterThan(0);
      expect(Array.isArray(step.body)).toBe(true);
      expect(step.body.length).toBeGreaterThan(0);
    }
  });

  it('names the arm key on the arm step', () => {
    const arm = buildTutorialSteps().find((s) => s.id === 'arm');
    const text = [...arm.body, ...(arm.keys || []).map((k) => `${k.label} ${k.desc}`)].join(' ');
    expect(text).toContain('Space');
    expect(text.toLowerCase()).toContain('arm');
  });

  it('explains the flight modes on aux1', () => {
    const modes = buildTutorialSteps().find((s) => s.id === 'modes');
    const text = modes.body.join(' ');
    expect(text).toContain('aux1');
    expect(text).toContain('Acro');
    expect(text).toContain('Angle');
    expect(text).toContain('Horizon');
  });

  it('lists where the panels live with their real keys', () => {
    const panels = buildTutorialSteps().find((s) => s.id === 'panels');
    const labels = panels.keys.map((k) => k.label);
    // Real bindings from input.js: T tuning, C config, O autotune, N drones, K sun.
    expect(labels).toEqual(expect.arrayContaining(['T', 'C', 'O', 'N', 'K']));
  });

  it('uses the labels it is given (no invented keys)', () => {
    const steps = buildTutorialSteps({
      arm: 'ZZ', reopen: 'YY', pitchRoll: 'PR', yaw: 'YA',
      throttleUp: 'TU', throttleDown: 'TD', flightMode: 'FM', airmode: 'AM',
      reset: 'RS', camera: 'CM', drones: 'DR', tuning: 'TN', config: 'CF',
      autotune: 'AT', droneManager: 'DM', sun: 'SU',
    });
    const all = JSON.stringify(steps);
    expect(all).toContain('ZZ'); // arm label threaded through
    expect(all).toContain('YY'); // reopen label threaded through
    expect(all).not.toContain('Space'); // default never leaks when overridden
  });
});

describe('clampStep', () => {
  it('clamps below, inside, and above the range', () => {
    expect(clampStep(-3, 5)).toBe(0);
    expect(clampStep(2, 5)).toBe(2);
    expect(clampStep(99, 5)).toBe(4);
  });

  it('pins to 0 for an empty list', () => {
    expect(clampStep(4, 0)).toBe(0);
  });
});

describe('stepProgress', () => {
  it('reports a 1-based position and endpoints', () => {
    expect(stepProgress(0, 4)).toMatchObject({ current: 1, total: 4, isFirst: true, isLast: false, fraction: 0 });
    expect(stepProgress(3, 4)).toMatchObject({ current: 4, total: 4, isFirst: false, isLast: true, fraction: 1 });
  });

  it('interpolates the fraction across the middle', () => {
    expect(stepProgress(1, 5).fraction).toBeCloseTo(0.25, 6);
    expect(stepProgress(2, 5).fraction).toBeCloseTo(0.5, 6);
  });

  it('clamps an out-of-range index before reporting', () => {
    expect(stepProgress(50, 3)).toMatchObject({ current: 3, isLast: true });
  });

  it('a single-step guide is both first and last with fraction 1', () => {
    expect(stepProgress(0, 1)).toMatchObject({ isFirst: true, isLast: true, fraction: 1 });
  });

  it('an empty guide is inert', () => {
    expect(stepProgress(0, 0)).toMatchObject({ current: 0, total: 0, isFirst: true, isLast: true });
  });
});

describe('seen flag', () => {
  let store;
  let storage;
  beforeEach(() => {
    store = {};
    storage = {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = v; },
    };
  });

  it('is unseen until marked, then seen', () => {
    expect(hasSeenTutorial(storage)).toBe(false);
    markTutorialSeen(storage);
    expect(hasSeenTutorial(storage)).toBe(true);
  });

  it('never throws when storage is unavailable', () => {
    const broken = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
    };
    expect(() => markTutorialSeen(broken)).not.toThrow();
    expect(hasSeenTutorial(broken)).toBe(false); // treats a throw as unseen
  });
});
