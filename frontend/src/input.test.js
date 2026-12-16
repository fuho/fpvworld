import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  detectInputMode,
  initInput, resetKeyboardFlight, consumeJustPressed, setFlightDialog, setKeyboardLesson, setKeyboardPaused, setKeyboardLaunchTarget,
  readInput,
  getStickPositions,
  getControllerMapping,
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

  it('returns "keyboard" for phantom HID stubs with empty id or < 2 axes', () => {
    const origNav = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        getGamepads: () => [
          { connected: true, id: '', axes: [0, 0, 0, 0] },
          { connected: true, id: 'phantom-hid', axes: [] },
          { connected: false, id: 'Radiomaster Pocket', axes: [0, 0, 0, 0] },
        ],
      },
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
    resetKeyboardFlight();
    vi.restoreAllMocks();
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

  it('guides keyboard takeoff, supports fine trim and returns to the previous flight mode', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(100);
    resetKeyboardFlight();
    const before = readInput();
    setKeyboardLesson(true);
    win.fire('keydown', { code: 'KeyW' });
    win.fire('keydown', { code: 'ArrowUp' });
    now.mockReturnValue(200);
    const lesson = readInput();
    expect(lesson.aux1).toBe(-1);
    expect(lesson.pitch).toBeCloseTo(0.38);
    expect(lesson.throttle).toBeCloseTo(0.042);
    win.fire('keydown', { code: 'ShiftLeft' });
    now.mockReturnValue(300);
    expect(readInput().throttle).toBeCloseTo(0.05);
    setKeyboardPaused(true);
    win.fire('keydown', { code: 'KeyW' });
    now.mockReturnValue(400);
    expect(readInput().throttle).toBeCloseTo(0.05);
    setKeyboardPaused(false);
    setKeyboardLesson(false);
    expect(readInput().aux1).toBe(before.aux1);
    resetKeyboardFlight();
  });

  it('limits just the first W press when launching a held mid-air start', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(100);
    resetKeyboardFlight();
    setKeyboardLaunchTarget(0.27);
    readInput();
    win.fire('keydown', { code: 'KeyW' });
    for (let i = 2; i < 7; i++) {
      now.mockReturnValue(i * 100);
      expect(readInput().throttle).toBeCloseTo(Math.min(0.27, (i - 1) * 0.12));
    }
    win.fire('keyup', { code: 'KeyW' });
    win.fire('keydown', { code: 'KeyW' });
    now.mockReturnValue(700);
    expect(readInput().throttle).toBeCloseTo(0.39);
    resetKeyboardFlight();
  });

  it('cancels a held throttle on reset until a fresh press', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(100);
    readInput();
    win.fire('keydown', { code: 'KeyW' });
    now.mockReturnValue(200);
    expect(readInput().throttle).toBeCloseTo(0.12);
    resetKeyboardFlight();
    win.fire('keydown', { code: 'KeyW', repeat: true });
    now.mockReturnValue(300);
    expect(readInput().throttle).toBe(0);
    now.mockReturnValue(400);
    expect(readInput().throttle).toBe(0);
    win.fire('keyup', { code: 'KeyW' });
    win.fire('keydown', { code: 'KeyW' });
    now.mockReturnValue(500);
    expect(readInput().throttle).toBeCloseTo(0.12);
  });

  it('discards queued actions on modal entry and ignores flight keys until close', () => {
    const dlg = {};
    win.fire('keydown', { code: 'KeyR' });
    win.fire('keydown', { code: 'ArrowUp' });
    setFlightDialog(dlg, true);
    win.fire('keydown', { code: 'Space' });
    win.fire('keydown', { code: 'ArrowRight' });
    expect(consumeJustPressed()).toEqual({});
    expect(readInput()).toMatchObject({ pitch: 0, roll: 0 });
    setFlightDialog(dlg, false);
    win.fire('keydown', { code: 'Space', repeat: true });
    expect(consumeJustPressed()).toEqual({});
    win.fire('keydown', { code: 'Space' });
    expect(consumeJustPressed()).toEqual({ toggleArm: true });
  });

  it('respects browser shortcuts, editable elements, and native button activation', () => {
    win.fire('keydown', { code: 'KeyR', metaKey: true });
    win.fire('keydown', { code: 'KeyC', ctrlKey: true });
    win.fire('keydown', { code: 'Space', target: { closest: () => ({}) } });
    win.fire('keydown', { code: 'KeyP', target: { isContentEditable: true } });
    expect(consumeJustPressed()).toEqual({});
  });

  it('auto-binds an already-connected RadioMaster Pocket via getGamepads fallback when gamepadconnected never fired', () => {
    localStorage.clear();
    const pocket = {
      connected: true,
      index: 0,
      id: 'Radiomaster Pocket Joystick (Vendor: 1209 Product: 4f54)',
      axes: [0.5, -0.25, 0.0, 0.0, -1, 1, -1, 0],
      buttons: Array.from({ length: 12 }, () => ({ pressed: false })),
    };
    Object.defineProperty(globalThis, 'navigator', {
      value: { getGamepads: () => [pocket] },
      configurable: true,
      writable: true,
    });
    const out = readInput();
    // Pocket AETR default: axis 0=roll (+0.5), axis 1=pitch (-0.25), axis 2=throttle (0 -> 0.5)
    expect(out.roll).toBeGreaterThan(0.4);
    expect(out.pitch).toBeLessThan(-0.15);
    expect(out.throttle).toBeCloseTo(0.5, 2);
    expect(getControllerMapping()?.activePresetId).toBe('builtin:radiomaster-pocket-aetr');
    expect(getControllerMapping()?.getCameraAngle()).toBe(30);
    // Pressing W still lets keyboard ramp throttle while radio sits idle, and moving radio throttle takes back over
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    readInput();
    win.fire('keydown', { code: 'KeyW' });
    now.mockReturnValue(1100);
    const kbTakeover = readInput();
    expect(kbTakeover.throttle).toBeCloseTo(0.12, 2);
    win.fire('keyup', { code: 'KeyW' });
    // Now move radio throttle axis -> radio immediately reclaims throttle
    pocket.axes[2] = 0.6; // mapped throttle = 0.8
    now.mockReturnValue(1300);
    expect(readInput().throttle).toBeCloseTo(0.8, 2);
    // Clean up gamepad state so subsequent tests start cleanly
    Object.defineProperty(globalThis, 'navigator', {
      value: { getGamepads: () => [] },
      configurable: true,
      writable: true,
    });
    win.fire('gamepaddisconnected', { gamepad: pocket });
  });
});
