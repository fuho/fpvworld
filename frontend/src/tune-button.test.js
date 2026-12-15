/**
 * tune-button.test.js
 *
 * Regression test for the in-flight Tune HUD button.
 *
 * Key contract verified:
 *   Clicking the button calls triggerAction('toggleAutotune') — the REAL
 *   dispatch path, not a fake window.fpvActions flag.
 *
 * Runs in the Node (not jsdom) environment: DOM is simulated with a minimal
 * element factory, consistent with the pattern used in autotune-panel.dom.test.js.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

// ---------------------------------------------------------------------------
// Minimal DOM shim (same pattern as other dom tests in this project)
// ---------------------------------------------------------------------------
function makeEl(tag) {
  const listeners = {};
  const classes = new Set();
  const children = [];
  const el = {
    tagName: String(tag).toUpperCase(),
    id: '',
    className: '',
    title: '',
    textContent: '',
    _attrs: {},
    setAttribute(k, v) { this._attrs[k] = v; },
    getAttribute(k) { return this._attrs[k] ?? null; },
    addEventListener(event, fn) {
      listeners[event] = listeners[event] || [];
      listeners[event].push(fn);
    },
    _dispatchEvent(event) {
      (listeners[event] || []).forEach((fn) => fn());
    },
    classList: {
      toggle(cls, force) {
        if (force === undefined) {
          classes.has(cls) ? classes.delete(cls) : classes.add(cls);
        } else if (force) {
          classes.add(cls);
        } else {
          classes.delete(cls);
        }
      },
      contains(cls) { return classes.has(cls); },
      add(cls) { classes.add(cls); },
      remove(cls) { classes.delete(cls); },
    },
    appendChild(child) { children.push(child); return child; },
    _children: children,
  };
  return el;
}

// ---------------------------------------------------------------------------
// Mock dependencies
// ---------------------------------------------------------------------------
const mockTriggerAction = vi.fn();
vi.mock('./input.js', () => ({ triggerAction: mockTriggerAction }));

const mockIsWindowOpen = vi.fn(() => false);
vi.mock('./window-chrome.js', () => ({ isWindowOpen: mockIsWindowOpen }));

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------
describe('tune-button', () => {
  let overlayEl;
  let initTuneButton, updateTuneButton, _getTuneButtonEl, _resetTuneButton;

  beforeEach(async () => {
    // Reset module state between tests by using the exported reset helper
    // (re-import a fresh module handle each test via vi.resetModules).
    vi.resetModules();
    mockTriggerAction.mockReset();
    mockIsWindowOpen.mockReset().mockReturnValue(false);

    // Provide a minimal document.getElementById implementation
    overlayEl = makeEl('div');
    overlayEl.id = 'ui-overlay';
    global.document = {
      getElementById(id) { return id === 'ui-overlay' ? overlayEl : null; },
      createElement(tag) { return makeEl(tag); },
    };

    // Re-import after resetting modules to get a fresh module instance
    ({ initTuneButton, updateTuneButton, _getTuneButtonEl, _resetTuneButton } =
      await import('./tune-button.js'));
  });

  // -------------------------------------------------------------------------
  it('initTuneButton appends a button to #ui-overlay', () => {
    initTuneButton();
    expect(overlayEl._children).toHaveLength(1);
    const btn = overlayEl._children[0];
    expect(btn.tagName).toBe('BUTTON');
    expect(btn.id).toBe('tune-btn');
  });

  // -------------------------------------------------------------------------
  it('clicking the button calls triggerAction with "toggleAutotune"', () => {
    initTuneButton();
    const btn = _getTuneButtonEl();
    expect(btn).not.toBeNull();

    btn._dispatchEvent('click');

    expect(mockTriggerAction).toHaveBeenCalledTimes(1);
    expect(mockTriggerAction).toHaveBeenCalledWith('toggleAutotune');
  });

  // -------------------------------------------------------------------------
  it('does NOT call triggerAction without a click', () => {
    initTuneButton();
    expect(mockTriggerAction).not.toHaveBeenCalled();
  });

  // -------------------------------------------------------------------------
  it('multiple clicks each dispatch toggleAutotune once', () => {
    initTuneButton();
    const btn = _getTuneButtonEl();

    btn._dispatchEvent('click');
    btn._dispatchEvent('click');
    btn._dispatchEvent('click');

    expect(mockTriggerAction).toHaveBeenCalledTimes(3);
    expect(mockTriggerAction).toHaveBeenNthCalledWith(1, 'toggleAutotune');
    expect(mockTriggerAction).toHaveBeenNthCalledWith(2, 'toggleAutotune');
    expect(mockTriggerAction).toHaveBeenNthCalledWith(3, 'toggleAutotune');
  });

  // -------------------------------------------------------------------------
  it('initTuneButton is idempotent — calling twice mounts only one button', () => {
    initTuneButton();
    initTuneButton();
    expect(overlayEl._children).toHaveLength(1);
  });

  // -------------------------------------------------------------------------
  it('updateTuneButton adds tune-btn--active when panel is open', () => {
    initTuneButton();
    mockIsWindowOpen.mockReturnValue(true);
    updateTuneButton();
    expect(_getTuneButtonEl().classList.contains('tune-btn--active')).toBe(true);
  });

  // -------------------------------------------------------------------------
  it('updateTuneButton removes tune-btn--active when panel is closed', () => {
    initTuneButton();
    // First make it active…
    mockIsWindowOpen.mockReturnValue(true);
    updateTuneButton();
    // …then close the panel and update again.
    mockIsWindowOpen.mockReturnValue(false);
    updateTuneButton();
    expect(_getTuneButtonEl().classList.contains('tune-btn--active')).toBe(false);
  });

  // -------------------------------------------------------------------------
  it('updateTuneButton queries isWindowOpen for autotune-panel', () => {
    initTuneButton();
    updateTuneButton();
    expect(mockIsWindowOpen).toHaveBeenCalledWith('autotune-panel');
  });

  // -------------------------------------------------------------------------
  it('initTuneButton is a no-op when #ui-overlay is absent', () => {
    global.document = {
      getElementById() { return null; },
      createElement(tag) { return makeEl(tag); },
    };
    // Should not throw; button remains null
    expect(() => initTuneButton()).not.toThrow();
    expect(_getTuneButtonEl()).toBeNull();
  });
});
