// step-response-view.test.js
//
// Adversarial regression tests for the step-response / tracking analysis panel.
// Two real defects relative to its sibling spectral-view.js:
//
//   1. toggleStepResponseView() overwrote `context` unconditionally, so a
//      no-argument toggle (the natural "close" idiom) wiped the previously-good
//      getFrames() source; reopening then showed "No recorded session" even
//      though frames existed.  spectral-view.js guards against exactly this.
//
//   2. ensurePanel() did `document.getElementById('right-stack').appendChild(...)`
//      with no null guard, throwing if the host container is absent.
//      spectral-view.js falls back to document.body.
//
// The panel is DOM-heavy, so we install a minimal querySelector-capable
// document/window/canvas stub (matching the debug-view.test.js idiom) and drive
// the public toggle.

import { describe, it, expect, beforeEach, vi } from 'vitest';

// window-chrome.js is the panel-frame chrome (drag/resize/persistence). It is
// irrelevant to the logic under test and its registerWindow() needs a far
// richer DOM than we stub here, so mock it out to no-ops.
vi.mock('./window-chrome.js', () => ({
  registerWindow: vi.fn(),
  openWindow: vi.fn(),
  closeWindow: vi.fn(),
}));

// --- minimal DOM stub with working querySelector/querySelectorAll -------------
function makeEl(tag) {
  const el = {
    tagName: String(tag).toUpperCase(),
    id: '',
    innerHTML: '',
    className: '',
    dataset: {},
    style: {},
    width: 0,
    height: 0,
    _children: [],
    appendChild: vi.fn(function (c) { el._children.push(c); return c; }),
    addEventListener: vi.fn(),
    // The panels only ever query for a single canvas (#srv-canvas) or the
    // metrics div (#srv-metrics). Return a fresh stub element for any query so
    // render() can run; querySelectorAll returns [] (no tabs needed for logic).
    querySelector: vi.fn((sel) => {
      if (sel === '#srv-canvas') return makeCanvas();
      return makeEl('div');
    }),
    querySelectorAll: vi.fn(() => []),
    getContext: vi.fn(() => makeCtx()),
  };
  Object.defineProperty(el, 'textContent', {
    set(v) { this.innerHTML = String(v); },
    get() { return this.innerHTML; },
    configurable: true,
  });
  return el;
}

function makeCanvas() {
  const c = makeEl('canvas');
  c.getContext = vi.fn(() => makeCtx());
  return c;
}

// A no-op 2D context: every method is a function, every property readable.
function makeCtx() {
  return new Proxy({}, {
    get(_t, p) {
      if (p === 'measureText') return () => ({ width: 10 });
      if (p === 'canvas') return { width: 0, height: 0 };
      return () => {};
    },
    set() { return true; },
  });
}

function installDom({ withStack = true } = {}) {
  global.window = { devicePixelRatio: 1 };
  const stack = withStack ? makeEl('div') : null;
  const body = makeEl('body');
  global.document = {
    createElement: vi.fn(makeEl),
    getElementById: vi.fn((id) => {
      if (id === 'right-stack') return stack;
      return null;
    }),
    body,
  };
  return { stack, body };
}

// A few well-formed frames (no detectable steps needed — render must just run).
function mkFrames(n = 50) {
  const f = [];
  for (let i = 0; i < n; i++) {
    f.push({
      time_s: i * 0.001,
      setpoint: [0, 0, 0],
      gyro: [Math.sin(i * 0.1), 0, 0],
      axis_d: [0, 0, 0],
    });
  }
  return f;
}

describe('toggleStepResponseView — context retention', () => {
  beforeEach(() => {
    installDom();
    vi.resetModules();
  });

  it('reopening after an argument-less close keeps the frame source', async () => {
    const mod = await import('./step-response-view.js');
    const { toggleStepResponseView } = mod;
    const getFrames = vi.fn(() => mkFrames());

    // Open with a real context.
    toggleStepResponseView({ getFrames });
    expect(getFrames).toHaveBeenCalled();
    const callsAfterOpen = getFrames.mock.calls.length;

    // Close via an argument-less toggle (the natural close idiom).
    toggleStepResponseView();

    // Reopen with no context (e.g. a bare hotkey). Frames must still load.
    getFrames.mockClear();
    toggleStepResponseView();

    // Bug: context was clobbered to undefined on the close call, so getFrames
    // is never consulted on reopen and the panel renders "No recorded session".
    expect(getFrames).toHaveBeenCalled();
    expect(callsAfterOpen).toBeGreaterThan(0);
  });
});

describe('ensurePanel — missing host container', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('does not throw when #right-stack is absent', async () => {
    installDom({ withStack: false });
    const mod = await import('./step-response-view.js');
    const { toggleStepResponseView } = mod;
    expect(() =>
      toggleStepResponseView({ getFrames: () => mkFrames() })
    ).not.toThrow();
  });
});
