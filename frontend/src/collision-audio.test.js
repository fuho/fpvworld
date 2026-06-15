import { describe, it, expect, beforeEach } from 'vitest';

// collision-audio runs in the Node environment (no AudioContext).  The module
// guards every Web Audio call behind `typeof window === 'undefined'` so all
// public functions are safe to call without a browser.  We test:
//   • impactGain() pure-math scaling
//   • triggerImpact() doesn't throw at 0 or high velocity
//   • isCollisionEnabled() starts true
//   • setCollisionMasterMuted() is accepted without throwing
import {
  triggerImpact,
  impactGain,
  isCollisionEnabled,
  setCollisionMasterMuted,
  enableCollisionAudio,
  disableCollisionAudio,
} from './collision-audio.js';

describe('collision-audio', () => {
  beforeEach(() => {
    // Reset to known baseline.
    enableCollisionAudio();
    setCollisionMasterMuted(false);
  });

  // ---------------------------------------------------------------- impactGain

  it('impactGain returns 0 for 0 velocity', () => {
    expect(impactGain(0)).toBe(0);
  });

  it('impactGain returns 1 for 20 m/s (full scale)', () => {
    expect(impactGain(20)).toBe(1);
  });

  it('impactGain clamps above 20 m/s to 1', () => {
    expect(impactGain(100)).toBe(1);
  });

  it('gain scaling: light hit (2 m/s) is quieter than hard hit (20 m/s)', () => {
    const light = impactGain(2);
    const heavy = impactGain(20);
    expect(light).toBeLessThan(heavy);
  });

  it('impactGain is monotonically increasing', () => {
    const g5 = impactGain(5);
    const g10 = impactGain(10);
    const g15 = impactGain(15);
    expect(g5).toBeLessThan(g10);
    expect(g10).toBeLessThan(g15);
  });

  it('impactGain handles NaN / Infinity gracefully (returns 0)', () => {
    // Both NaN and Infinity are non-finite; the guard maps them to 0.
    expect(impactGain(NaN)).toBe(0);
    expect(impactGain(Infinity)).toBe(0);
  });

  // ---------------------------------------------------------------- triggerImpact

  it('triggerImpact does not throw at 0 velocity', () => {
    expect(() => triggerImpact(0)).not.toThrow();
  });

  it('triggerImpact does not throw at 20 m/s velocity', () => {
    expect(() => triggerImpact(20)).not.toThrow();
  });

  it('triggerImpact does not throw when called multiple times', () => {
    expect(() => {
      triggerImpact(5);
      triggerImpact(10);
      triggerImpact(0);
    }).not.toThrow();
  });

  // ---------------------------------------------------------------- enable/disable

  it('isCollisionEnabled returns true by default', () => {
    expect(isCollisionEnabled()).toBe(true);
  });

  it('disableCollisionAudio makes isCollisionEnabled return false', () => {
    disableCollisionAudio();
    expect(isCollisionEnabled()).toBe(false);
  });

  it('enableCollisionAudio restores enabled state', () => {
    disableCollisionAudio();
    enableCollisionAudio();
    expect(isCollisionEnabled()).toBe(true);
  });

  // ---------------------------------------------------------------- master mute

  it('setCollisionMasterMuted(true) does not throw', () => {
    expect(() => setCollisionMasterMuted(true)).not.toThrow();
  });

  it('setCollisionMasterMuted(false) does not throw', () => {
    expect(() => setCollisionMasterMuted(false)).not.toThrow();
  });

  it('triggerImpact does not throw while master-muted', () => {
    setCollisionMasterMuted(true);
    expect(() => triggerImpact(15)).not.toThrow();
  });
});
