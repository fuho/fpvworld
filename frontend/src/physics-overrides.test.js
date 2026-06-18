import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { getPhysicsOverride, getPhysicsOverrides } from './physics-overrides.js';

// Tests use globalThis so they work in both browser (window) and Node (vitest
// runs in Node environment — see vite.config.js: environment: 'node').
describe('physics-overrides', () => {
  let originalOverride;

  beforeEach(() => {
    originalOverride = globalThis.fpvPhysicsOverride;
    delete globalThis.fpvPhysicsOverride;
  });

  afterEach(() => {
    if (originalOverride === undefined) {
      delete globalThis.fpvPhysicsOverride;
    } else {
      globalThis.fpvPhysicsOverride = originalOverride;
    }
  });

  describe('getPhysicsOverride', () => {
    it('returns null when fpvPhysicsOverride is not set', () => {
      expect(getPhysicsOverride('angularDamping')).toBeNull();
    });

    it('returns null when fpvPhysicsOverride is null', () => {
      globalThis.fpvPhysicsOverride = null;
      expect(getPhysicsOverride('angularDamping')).toBeNull();
    });

    it('returns null when fpvPhysicsOverride is undefined', () => {
      globalThis.fpvPhysicsOverride = undefined;
      expect(getPhysicsOverride('angularDamping')).toBeNull();
    });

    it('returns null when fpvPhysicsOverride is a non-object (string)', () => {
      globalThis.fpvPhysicsOverride = 'bad value';
      expect(getPhysicsOverride('angularDamping')).toBeNull();
    });

    it('returns null when fpvPhysicsOverride is a non-object (number)', () => {
      globalThis.fpvPhysicsOverride = 42;
      expect(getPhysicsOverride('angularDamping')).toBeNull();
    });

    it('returns null when the key is not present in the override object', () => {
      globalThis.fpvPhysicsOverride = { someOtherKey: 0.05 };
      expect(getPhysicsOverride('angularDamping')).toBeNull();
    });

    it('returns the value when angularDamping is set', () => {
      globalThis.fpvPhysicsOverride = { angularDamping: 0.04 };
      expect(getPhysicsOverride('angularDamping')).toBe(0.04);
    });

    it('returns the correct value for other keys', () => {
      globalThis.fpvPhysicsOverride = { angularDamping: 0.03, motorResponse: 0.015 };
      expect(getPhysicsOverride('motorResponse')).toBe(0.015);
    });

    it('returns 0 (not null) when the value is explicitly 0', () => {
      globalThis.fpvPhysicsOverride = { angularDamping: 0 };
      expect(getPhysicsOverride('angularDamping')).toBe(0);
    });

    it('returns false (not null) when the value is explicitly false', () => {
      globalThis.fpvPhysicsOverride = { angularDamping: false };
      expect(getPhysicsOverride('angularDamping')).toBe(false);
    });
  });

  describe('getPhysicsOverrides', () => {
    it('returns null when fpvPhysicsOverride is not set', () => {
      expect(getPhysicsOverrides()).toBeNull();
    });

    it('returns null when fpvPhysicsOverride is null', () => {
      globalThis.fpvPhysicsOverride = null;
      expect(getPhysicsOverrides()).toBeNull();
    });

    it('returns null when fpvPhysicsOverride is a non-object', () => {
      globalThis.fpvPhysicsOverride = 'oops';
      expect(getPhysicsOverrides()).toBeNull();
    });

    it('returns the override object when set', () => {
      const overrides = { angularDamping: 0.04 };
      globalThis.fpvPhysicsOverride = overrides;
      expect(getPhysicsOverrides()).toBe(overrides);
    });

    it('returns the full object with multiple keys', () => {
      const overrides = { angularDamping: 0.03, motorResponse: 0.015 };
      globalThis.fpvPhysicsOverride = overrides;
      expect(getPhysicsOverrides()).toEqual({ angularDamping: 0.03, motorResponse: 0.015 });
    });
  });
});
