// spectral-view.test.js
//
// Adversarial regression test for the spectral / PSD panel.
//
// render() called getFramesFn() with no error handling, so a getFrames source
// that throws (e.g. the wasm sim not yet ready when the panel boot-restores)
// crashed the whole render. Its sibling step-response-view.js wraps the same
// call in try/catch and degrades to an empty session; spectral-view now does
// the same.

import { describe, it, expect, beforeEach, vi } from 'vitest';

// window-chrome is panel chrome unrelated to the logic under test and needs a
// far richer DOM than we stub; mock it to no-ops.
vi.mock('./window-chrome.js', () => ({
  registerWindow: vi.fn(),
  openWindow: vi.fn(),
  closeWindow: vi.fn(),
}));

function makeEl(tag) {
  const el = {
    tagName: String(tag).toUpperCase(),
    id: '', innerHTML: '', className: '',
    dataset: {}, style: {}, width: 0, height: 0,
    _children: [],
    appendChild: vi.fn(function (c) { el._children.push(c); return c; }),
    addEventListener: vi.fn(),
    querySelector: vi.fn((sel) => {
      if (sel === '#sv-canvas') return makeCanvas();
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
function installDom() {
  global.window = { devicePixelRatio: 1 };
  const stack = makeEl('div');
  global.document = {
    createElement: vi.fn(makeEl),
    getElementById: vi.fn((id) => (id === 'right-stack' ? stack : null)),
    body: makeEl('body'),
  };
}

describe('toggleSpectralView — getFrames failure resilience', () => {
  beforeEach(() => {
    installDom();
    vi.resetModules();
  });

  it('does not throw when getFrames() throws', async () => {
    const mod = await import('./spectral-view.js');
    const { toggleSpectralView } = mod;
    const getFrames = vi.fn(() => { throw new Error('sim not ready'); });
    expect(() => toggleSpectralView({ getFrames })).not.toThrow();
  });
});
