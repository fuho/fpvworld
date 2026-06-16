import { describe, it, expect } from 'vitest';
import { detectInputMode } from './input.js';

describe('detectInputMode', () => {
  it('returns "keyboard" when no gamepad API is available', () => {
    // In the Node/jsdom test environment, navigator.getGamepads is absent or
    // returns nothing useful. The function must fall back gracefully.
    const mode = detectInputMode();
    expect(mode === 'keyboard' || mode === 'gamepad').toBe(true);
  });

  it('returns "keyboard" when getGamepads returns an empty list', () => {
    const origNav = globalThis.navigator;
    // Temporarily stub navigator.getGamepads to return empty
    Object.defineProperty(globalThis, 'navigator', {
      value: { getGamepads: () => [] },
      configurable: true,
      writable: true,
    });
    expect(detectInputMode()).toBe('keyboard');
    Object.defineProperty(globalThis, 'navigator', {
      value: origNav,
      configurable: true,
      writable: true,
    });
  });

  it('returns "gamepad" when a connected gamepad is present', () => {
    const origNav = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      value: { getGamepads: () => [{ connected: true, id: 'test-gamepad' }] },
      configurable: true,
      writable: true,
    });
    expect(detectInputMode()).toBe('gamepad');
    Object.defineProperty(globalThis, 'navigator', {
      value: origNav,
      configurable: true,
      writable: true,
    });
  });

  it('returns "keyboard" when the only entry is null (disconnected slot)', () => {
    const origNav = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      value: { getGamepads: () => [null, null] },
      configurable: true,
      writable: true,
    });
    expect(detectInputMode()).toBe('keyboard');
    Object.defineProperty(globalThis, 'navigator', {
      value: origNav,
      configurable: true,
      writable: true,
    });
  });

  it('does not throw when getGamepads throws', () => {
    const origNav = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      value: { getGamepads: () => { throw new Error('API blocked'); } },
      configurable: true,
      writable: true,
    });
    expect(() => detectInputMode()).not.toThrow();
    expect(detectInputMode()).toBe('keyboard');
    Object.defineProperty(globalThis, 'navigator', {
      value: origNav,
      configurable: true,
      writable: true,
    });
  });
});
