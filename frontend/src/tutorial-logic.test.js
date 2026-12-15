// Characterization tests for tutorial-logic.js — pure helpers extracted from
// tutorial.js. These tests import directly from tutorial-logic.js to prove the
// module is self-contained (no DOM, no Three.js, no browser globals needed).
import { describe, it, expect, beforeEach } from 'vitest';
import {
  TUTORIAL_SEEN_KEY,
  DEFAULT_TUTORIAL_KEYS,
  buildTutorialSteps,
  clampStep,
  stepProgress,
  hasSeenTutorial,
  markTutorialSeen,
} from './tutorial-logic.js';

// ---------------------------------------------------------------------------
// Module-level constants
// ---------------------------------------------------------------------------

describe('TUTORIAL_SEEN_KEY', () => {
  it('is the expected localStorage key string', () => {
    expect(TUTORIAL_SEEN_KEY).toBe('fpv_tutorial_seen');
  });
});

describe('DEFAULT_TUTORIAL_KEYS', () => {
  it('has the expected set of action names', () => {
    const keys = Object.keys(DEFAULT_TUTORIAL_KEYS);
    expect(keys).toContain('arm');
    expect(keys).toContain('throttleUp');
    expect(keys).toContain('throttleDown');
    expect(keys).toContain('pitchRoll');
    expect(keys).toContain('yaw');
    expect(keys).toContain('flightMode');
    expect(keys).toContain('airmode');
    expect(keys).toContain('reset');
    expect(keys).toContain('camera');
    expect(keys).toContain('drones');
    expect(keys).toContain('menu');
  });

  it('arm key defaults to Space', () => {
    expect(DEFAULT_TUTORIAL_KEYS.arm).toBe('Space');
  });
});

// ---------------------------------------------------------------------------
// buildTutorialSteps — step shape and content
// ---------------------------------------------------------------------------

describe('buildTutorialSteps (via tutorial-logic)', () => {
  it('returns exactly 7 steps in the specified order', () => {
    const ids = buildTutorialSteps().map((s) => s.id);
    expect(ids).toEqual(['welcome', 'connect', 'arm', 'throttle', 'modes', 'panels', 'go']);
  });

  it('every step has a non-empty title and at least one body line', () => {
    for (const step of buildTutorialSteps()) {
      expect(typeof step.title).toBe('string');
      expect(step.title.length).toBeGreaterThan(0);
      expect(Array.isArray(step.body)).toBe(true);
      expect(step.body.length).toBeGreaterThan(0);
    }
  });

  it('steps with keys have label+desc on each entry', () => {
    for (const step of buildTutorialSteps()) {
      for (const k of (step.keys || [])) {
        expect(typeof k.label).toBe('string');
        expect(k.label.length).toBeGreaterThan(0);
        expect(typeof k.desc).toBe('string');
        expect(k.desc.length).toBeGreaterThan(0);
      }
    }
  });

  it('arm step references the arm key in body and keys chip', () => {
    const arm = buildTutorialSteps().find((s) => s.id === 'arm');
    const text = [...arm.body, ...(arm.keys || []).map((k) => `${k.label} ${k.desc}`)].join(' ');
    expect(text).toContain('Space');
    expect(text.toLowerCase()).toContain('arm');
  });

  it('modes step covers Acro, Angle, Horizon, aux1, and aux2', () => {
    const modes = buildTutorialSteps().find((s) => s.id === 'modes');
    const text = modes.body.join(' ');
    expect(text).toContain('aux1');
    expect(text).toContain('aux2');
    expect(text).toContain('Acro');
    expect(text).toContain('Angle');
    expect(text).toContain('Horizon');
  });

  it('panels step mentions tuning and the menu', () => {
    const panels = buildTutorialSteps().find((s) => s.id === 'panels');
    const text = panels.body.join(' ').toLowerCase();
    expect(text).toContain('tuning');
    expect(text).toContain('menu');
  });

  it('honours injected key overrides and never leaks defaults', () => {
    const custom = {
      arm: 'ZZ', menu: 'YY', pitchRoll: 'PR', yaw: 'YA',
      throttleUp: 'TU', throttleDown: 'TD', flightMode: 'FM', airmode: 'AM',
      reset: 'RS', camera: 'CM', drones: 'DR',
    };
    const all = JSON.stringify(buildTutorialSteps(custom));
    expect(all).toContain('ZZ');
    expect(all).toContain('YY');
    expect(all).not.toContain('Space'); // default arm key must not leak
  });

  it('welcome step has no keys chip list', () => {
    const welcome = buildTutorialSteps().find((s) => s.id === 'welcome');
    expect(welcome.keys).toBeUndefined();
  });

  it('go (final) step has no keys chip list', () => {
    const go = buildTutorialSteps().find((s) => s.id === 'go');
    expect(go.keys).toBeUndefined();
  });

  it('connect step throttle chip interpolates both up and down keys', () => {
    const connect = buildTutorialSteps().find((s) => s.id === 'connect');
    const throttleChip = (connect.keys || []).find((k) => k.desc.includes('Throttle'));
    expect(throttleChip).toBeDefined();
    expect(throttleChip.label).toContain('W');
    expect(throttleChip.label).toContain('S');
  });
});

// ---------------------------------------------------------------------------
// clampStep
// ---------------------------------------------------------------------------

describe('clampStep (via tutorial-logic)', () => {
  it('returns 0 for an empty list regardless of index', () => {
    expect(clampStep(0, 0)).toBe(0);
    expect(clampStep(5, 0)).toBe(0);
    expect(clampStep(-1, 0)).toBe(0);
  });

  it('clamps negative index to 0', () => {
    expect(clampStep(-1, 5)).toBe(0);
    expect(clampStep(-100, 3)).toBe(0);
  });

  it('passes through a valid mid-range index unchanged', () => {
    expect(clampStep(2, 5)).toBe(2);
    expect(clampStep(0, 1)).toBe(0);
  });

  it('clamps an index equal to count to count-1', () => {
    expect(clampStep(5, 5)).toBe(4);
  });

  it('clamps a large over-range index to count-1', () => {
    expect(clampStep(99, 3)).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// stepProgress
// ---------------------------------------------------------------------------

describe('stepProgress (via tutorial-logic)', () => {
  it('first step: current=1, isFirst=true, isLast=false, fraction=0', () => {
    expect(stepProgress(0, 4)).toMatchObject({
      current: 1, total: 4, isFirst: true, isLast: false, fraction: 0,
    });
  });

  it('last step: isLast=true, fraction=1', () => {
    expect(stepProgress(3, 4)).toMatchObject({
      current: 4, total: 4, isFirst: false, isLast: true, fraction: 1,
    });
  });

  it('interpolates fraction linearly across middle steps', () => {
    expect(stepProgress(1, 5).fraction).toBeCloseTo(0.25, 6);
    expect(stepProgress(2, 5).fraction).toBeCloseTo(0.5, 6);
    expect(stepProgress(3, 5).fraction).toBeCloseTo(0.75, 6);
  });

  it('a single-step guide is simultaneously first and last with fraction=1', () => {
    expect(stepProgress(0, 1)).toMatchObject({ isFirst: true, isLast: true, fraction: 1 });
  });

  it('an empty guide (count=0) is inert: current=0, isFirst=true, isLast=true', () => {
    expect(stepProgress(0, 0)).toMatchObject({ current: 0, total: 0, isFirst: true, isLast: true });
  });

  it('clamps an over-range index before reporting', () => {
    expect(stepProgress(50, 3)).toMatchObject({ current: 3, isLast: true });
  });

  it('clamps a negative index to the first step', () => {
    expect(stepProgress(-5, 4)).toMatchObject({ current: 1, isFirst: true });
  });
});

// ---------------------------------------------------------------------------
// hasSeenTutorial / markTutorialSeen
// ---------------------------------------------------------------------------

describe('hasSeenTutorial / markTutorialSeen (via tutorial-logic)', () => {
  let store;
  let storage;

  beforeEach(() => {
    store = {};
    storage = {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = v; },
    };
  });

  it('is unseen until marked', () => {
    expect(hasSeenTutorial(storage)).toBe(false);
  });

  it('is seen after markTutorialSeen is called', () => {
    markTutorialSeen(storage);
    expect(hasSeenTutorial(storage)).toBe(true);
  });

  it('uses TUTORIAL_SEEN_KEY as the storage key', () => {
    markTutorialSeen(storage);
    expect(store[TUTORIAL_SEEN_KEY]).toBeDefined();
  });

  it('treats a pre-existing truthy value as seen', () => {
    store[TUTORIAL_SEEN_KEY] = '1';
    expect(hasSeenTutorial(storage)).toBe(true);
  });

  it('treats null / missing key as unseen', () => {
    storage.getItem = () => null;
    expect(hasSeenTutorial(storage)).toBe(false);
  });

  it('never throws when getItem throws (treats as unseen)', () => {
    const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => {} };
    expect(() => hasSeenTutorial(broken)).not.toThrow();
    expect(hasSeenTutorial(broken)).toBe(false);
  });

  it('never throws when setItem throws', () => {
    const broken = { getItem: () => null, setItem: () => { throw new Error('blocked'); } };
    expect(() => markTutorialSeen(broken)).not.toThrow();
  });

  it('works with null storage (graceful no-op)', () => {
    expect(() => markTutorialSeen(null)).not.toThrow();
    expect(hasSeenTutorial(null)).toBe(false);
  });
});
