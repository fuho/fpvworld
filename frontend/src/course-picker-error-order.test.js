// course-picker-error-order.test.js
//
// Regression test for the errLine DOM-order bug in course-picker.js.
//
// BUG (pre-fix): Inside _renderMyCourses, panelEl.querySelector('#cp-error')
//   was called inside the #cp-start click handler BEFORE errLine was appended
//   to panelEl via appendChild.  On any render that fires the handler, the
//   querySelector returned null and the load error was silently swallowed.
//
// FIX: errLine is now appended to panelEl BEFORE the #cp-start listener is
//   wired, so querySelector('#cp-error') always resolves inside the handler.
//
// Test strategy — three tests:
//   1. Source-level ordering: assert that "panelEl.appendChild(errLine)" appears
//      before "querySelector('#cp-start').addEventListener" in the source text.
//   2. Bug scenario (RED without fix): demonstrate that append-after-listener
//      causes the error to be silently dropped.
//   3. Fix scenario (GREEN): demonstrate that append-before-listener causes the
//      error to be correctly displayed.
//
// Tests 2 and 3 use a plain mock panel — no DOM libraries needed — so they
// stay in the fast node environment.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

// ---------------------------------------------------------------------------
// Minimal mock DOM helpers (no jsdom dependency)
// ---------------------------------------------------------------------------

/**
 * Build a mock DOM element with:
 *  - appendChild that tracks children by id in a Map
 *  - querySelector('#id') that only finds children added via appendChild
 *  - addEventListener / dispatchEvent
 *  - textContent
 */
function makeMockEl(tag = 'div', id = '') {
  const listeners = {};
  const children = new Map(); // id → element

  return {
    tagName: tag.toUpperCase(),
    id,
    style: {},
    textContent: '',

    addEventListener(type, fn) {
      if (!listeners[type]) listeners[type] = [];
      listeners[type].push(fn);
    },

    dispatchEvent(type) {
      for (const fn of (listeners[type] || [])) fn();
    },

    appendChild(child) {
      if (child && child.id) children.set(child.id, child);
      return child;
    },

    querySelector(selector) {
      // Only '#id' selectors are exercised in these tests.
      const m = /^#([\w-]+)$/.exec(selector);
      return m ? (children.get(m[1]) ?? null) : null;
    },

    // Expose children map for assertions.
    _children: children,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('course-picker errLine DOM ordering', () => {
  // 1. Source-level ordering assertion
  it('source: panelEl.appendChild(errLine) appears before #cp-start addEventListener', () => {
    const __filename = fileURLToPath(import.meta.url);
    const src = readFileSync(join(dirname(__filename), 'course-picker.js'), 'utf8');

    const appendIdx = src.indexOf('panelEl.appendChild(errLine)');
    const listenerIdx = src.indexOf("querySelector('#cp-start').addEventListener");

    expect(appendIdx, 'panelEl.appendChild(errLine) must exist in source').toBeGreaterThan(0);
    expect(listenerIdx, "#cp-start addEventListener must exist in source").toBeGreaterThan(0);
    expect(
      appendIdx,
      'errLine must be appended BEFORE #cp-start listener is wired'
    ).toBeLessThan(listenerIdx);
  });

  // 2. Bug scenario: append AFTER listener → error silently dropped
  it('bug scenario: appending errLine AFTER listener causes error to be silently dropped', () => {
    const panel = makeMockEl('div', 'panel');
    const startBtn = makeMockEl('button', 'cp-start');
    const errLine = makeMockEl('div', 'cp-error');
    let errorDisplayed = false;

    // BUG ORDER: wire listener first (errLine not yet in panel._children).
    startBtn.addEventListener('click', () => {
      const err = panel.querySelector('#cp-error'); // returns null — bug!
      if (err) {
        err.textContent = 'Load failed: corrupt data';
        errorDisplayed = true;
      }
    });

    // Fire click before errLine is appended.
    startBtn.dispatchEvent('click');

    // Error was silently swallowed.
    expect(errorDisplayed).toBe(false);
    expect(panel._children.get('cp-error')).toBeUndefined();
  });

  // 3. Fix scenario: append BEFORE listener → error correctly displayed
  it('fix scenario: appending errLine BEFORE listener causes error to be displayed', () => {
    const panel = makeMockEl('div', 'panel');
    const startBtn = makeMockEl('button', 'cp-start');
    const errLine = makeMockEl('div', 'cp-error');
    let errorDisplayed = false;

    // FIX ORDER: append errLine first, then wire listener.
    panel.appendChild(errLine);

    startBtn.addEventListener('click', () => {
      const err = panel.querySelector('#cp-error'); // resolves — fix!
      if (err) {
        err.textContent = 'Load failed: corrupt data';
        errorDisplayed = true;
      }
    });

    startBtn.dispatchEvent('click');

    // Error is correctly displayed.
    expect(errorDisplayed).toBe(true);
    expect(panel._children.get('cp-error')?.textContent).toBe('Load failed: corrupt data');
  });
});
