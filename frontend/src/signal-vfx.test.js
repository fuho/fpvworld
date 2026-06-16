// signal-vfx.test.js
import { describe, it, expect } from 'vitest';
import { initSignalVfx, updateSignalVfx } from './signal-vfx.js';
// The module guards typeof window/document — so calling the functions
// before init just no-ops.

describe('signal-vfx', () => {
  it('initSignalVfx does not throw in Node', () => {
    expect(() => initSignalVfx()).not.toThrow();
  });

  it('updateSignalVfx before init does not throw', () => {
    expect(() => updateSignalVfx(0.1, 'fpv', 0.016)).not.toThrow();
  });

  it('updateSignalVfx with strong signal does not throw', () => {
    expect(() => updateSignalVfx(1.0, 'fpv', 0.016)).not.toThrow();
  });

  it('updateSignalVfx in non-fpv mode does not throw', () => {
    expect(() => updateSignalVfx(0.5, 'global', 0.016)).not.toThrow();
  });

  it('updateSignalVfx with heavy breakup does not throw', () => {
    expect(() => updateSignalVfx(0.1, 'fpv', 0.016)).not.toThrow();
  });

  it('updateSignalVfx with mild static does not throw', () => {
    expect(() => updateSignalVfx(0.2, 'fpv', 0.016)).not.toThrow();
  });

  it('updateSignalVfx with null signal does not throw', () => {
    expect(() => updateSignalVfx(null, 'fpv', 0.016)).not.toThrow();
  });

  it('updateSignalVfx with undefined signal does not throw', () => {
    expect(() => updateSignalVfx(undefined, 'fpv', 0.016)).not.toThrow();
  });

  it('updateSignalVfx with zero dt does not throw', () => {
    expect(() => updateSignalVfx(0.05, 'fpv', 0)).not.toThrow();
  });

  it('updateSignalVfx accumulates time across calls without throwing', () => {
    expect(() => {
      for (let i = 0; i < 60; i++) {
        updateSignalVfx(0.05, 'fpv', 0.016);
      }
    }).not.toThrow();
  });
});
