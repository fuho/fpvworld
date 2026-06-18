/**
 * editor-toast.test.js — unit tests for the showEditorToast helper.
 *
 * The module must import cleanly in Node (no top-level DOM access).
 * All DOM interaction happens inside the function, so we supply a minimal
 * document+body stub and restore it after each test.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { showEditorToast } from './editor-toast.js';

// ---------------------------------------------------------------------------
// DOM stub helpers
// ---------------------------------------------------------------------------

function makeBodyStub() {
  const children = [];
  return {
    _children: children,
    appendChild(child) {
      children.push(child);
      // Give the child a parentNode reference so removeChild can work.
      child.parentNode = this;
    },
    removeChild(child) {
      const idx = children.indexOf(child);
      if (idx !== -1) children.splice(idx, 1);
      child.parentNode = null;
    },
  };
}

function makeElementStub(tag) {
  return {
    tagName: tag.toUpperCase(),
    style: { cssText: '' },
    textContent: '',
    parentNode: null,
  };
}

let originalDocument;
let bodyStub;

beforeEach(() => {
  originalDocument = global.document;
  bodyStub = makeBodyStub();

  global.document = {
    createElement: vi.fn(tag => makeElementStub(tag)),
    body: bodyStub,
  };

  vi.useFakeTimers();
});

afterEach(() => {
  global.document = originalDocument;
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('showEditorToast', () => {
  it('returns null when document is undefined', () => {
    global.document = undefined;
    const result = showEditorToast('hello');
    expect(result).toBeNull();
  });

  it('returns null when document.body is missing', () => {
    global.document = { createElement: vi.fn(tag => makeElementStub(tag)) };
    const result = showEditorToast('hello');
    expect(result).toBeNull();
  });

  it('creates a div element with the provided message', () => {
    showEditorToast('Map saved');
    expect(global.document.createElement).toHaveBeenCalledWith('div');
  });

  it('appends the toast element to document.body', () => {
    showEditorToast('Map saved');
    expect(bodyStub._children).toHaveLength(1);
    expect(bodyStub._children[0].textContent).toBe('Map saved');
  });

  it('returns the toast element', () => {
    const toast = showEditorToast('Map saved');
    expect(toast).not.toBeNull();
    expect(toast.textContent).toBe('Map saved');
  });

  it('sets style.cssText on the returned element', () => {
    const toast = showEditorToast('Map saved');
    expect(toast.style.cssText).toContain('position:fixed');
    expect(toast.style.cssText).toContain('z-index:999');
  });

  it('auto-removes the element after the default 2000 ms', () => {
    showEditorToast('Map saved');
    expect(bodyStub._children).toHaveLength(1);

    vi.advanceTimersByTime(1999);
    expect(bodyStub._children).toHaveLength(1);  // still present

    vi.advanceTimersByTime(1);                    // now at exactly 2000 ms
    expect(bodyStub._children).toHaveLength(0);  // removed
  });

  it('respects a custom duration option', () => {
    showEditorToast('Export done', { duration: 500 });
    expect(bodyStub._children).toHaveLength(1);

    vi.advanceTimersByTime(499);
    expect(bodyStub._children).toHaveLength(1);

    vi.advanceTimersByTime(1);
    expect(bodyStub._children).toHaveLength(0);
  });

  it('supports multiple concurrent toasts', () => {
    showEditorToast('First');
    showEditorToast('Second');
    expect(bodyStub._children).toHaveLength(2);
    expect(bodyStub._children[0].textContent).toBe('First');
    expect(bodyStub._children[1].textContent).toBe('Second');

    vi.advanceTimersByTime(2000);
    expect(bodyStub._children).toHaveLength(0);
  });
});
