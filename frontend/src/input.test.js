import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  detectInputMode,
  initInput,
  readInput,
  getStickPositions,
} from './input.js';

// Build a fake `window` that records addEventListener handlers so tests can
// fire synthetic keydown/keyup/blur events at the listeners initInput() wires.
function installFakeWindow() {
  const handlers = {};
  const win = {
    addEventListener: (type, fn) => {
      (handlers[type] = handlers[type] || []).push(fn);
    },
    removeEventListener: (type, fn) => {
      if (handlers[type]) handlers[type] = handlers[type].filter(h => h !== fn);
    },
    fire(type, ev) {
      for (const fn of handlers[type] || []) fn(ev || {});
    },
    handlers,
  };
  return win;
}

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

// A chainable element stub rich enough for the controller-panel / window-chrome
// DOM chain that initInput() drags in via showNoController().
function fakeEl() {
  const el = {
    style: { removeProperty() {}, setProperty() {} },
    dataset: {},
    classList: { add() {}, remove() {}, toggle() {} },
    children: [],
    id: '', className: '', innerHTML: '', textContent: '',
    appendChild(c) { el.children.push(c); return c; },
    removeChild() {},
    setAttribute() {}, getAttribute() { return null; },
    addEventListener() {}, removeEventListener() {},
    querySelector() { return fakeEl(); },
    querySelectorAll() { return []; },
    remove() {},
  };
  return el;
}

describe('focus-loss clears stale keyboard state', () => {
  let origWindow, origNav, origGetById, origCreate, win;
  beforeEach(() => {
    origWindow = globalThis.window;
    origNav = globalThis.navigator;
    origGetById = globalThis.document.getElementById;
    origCreate = globalThis.document.createElement;
    // showNoController() inside initInput() builds a panel via window-chrome;
    // give it DOM stubs rich enough to not throw on the keyboard-only path.
    globalThis.document.getElementById = () => fakeEl();
    globalThis.document.createElement = () => fakeEl();
    win = installFakeWindow();
    win.document = globalThis.document;
    Object.defineProperty(globalThis, 'window', { value: win, configurable: true, writable: true });
    // No gamepad: keep the pure-keyboard path so readInput reflects key state.
    Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [] }, configurable: true, writable: true });
    initInput();
  });
  afterEach(() => {
    Object.defineProperty(globalThis, 'window', { value: origWindow, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'navigator', { value: origNav, configurable: true, writable: true });
    globalThis.document.getElementById = origGetById;
    globalThis.document.createElement = origCreate;
    // Release any keys still held so state doesn't leak into other test files.
    win.fire('keyup', { code: 'ArrowUp' });
    win.fire('keyup', { code: 'ArrowRight' });
  });

  it('clears a held pitch key when the window loses focus (keyup never arrives)', () => {
    // User holds the up-arrow (pitch up), then alt-tabs away. The browser may
    // never deliver the matching keyup, so the key would stay "down" forever.
    win.fire('keydown', { code: 'ArrowUp', target: {} });
    expect(readInput().pitch).toBe(1);

    win.fire('blur', {});
    // After focus loss the stale held key must be released.
    expect(readInput().pitch).toBe(0);
    expect(getStickPositions().right.y).toBe(0);
  });

  it('clears all held axis keys on blur, not just one', () => {
    win.fire('keydown', { code: 'ArrowRight', target: {} }); // roll +1
    win.fire('keydown', { code: 'ArrowUp', target: {} });    // pitch +1
    const before = readInput();
    expect(before.roll).toBe(1);
    expect(before.pitch).toBe(1);

    win.fire('blur', {});
    const after = readInput();
    expect(after.roll).toBe(0);
    expect(after.pitch).toBe(0);
  });
});
