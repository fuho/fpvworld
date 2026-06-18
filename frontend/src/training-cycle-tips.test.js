import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cycleTips, applyTipsToEl } from './training.js';

describe('cycleTips', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('no-op for empty tips array', () => {
    const el = { textContent: '' };
    const cleanup = cycleTips([], el);
    expect(typeof cleanup).toBe('function');
    expect(() => cleanup()).not.toThrow();
  });

  it('no-op for single tip', () => {
    const el = { textContent: '' };
    cycleTips(['tip1'], el);
    vi.advanceTimersByTime(6000);
    expect(el.textContent).toBe('');
  });

  it('cycles to tip[1] after first tick', () => {
    const el = { textContent: 'a' };
    cycleTips(['a', 'b', 'c'], el);
    vi.advanceTimersByTime(6000);
    expect(el.textContent).toBe('b');
  });

  it('wraps around after reaching last tip', () => {
    const el = { textContent: 'a' };
    cycleTips(['a', 'b', 'c'], el);
    vi.advanceTimersByTime(6000); // 0→1 'b'
    vi.advanceTimersByTime(6000); // 1→2 'c'
    vi.advanceTimersByTime(6000); // 2→0 'a'
    vi.advanceTimersByTime(6000); // 0→1 'b'
    expect(el.textContent).toBe('b');
  });

  it('cleanup stops cycling', () => {
    const el = { textContent: '' };
    const cleanup = cycleTips(['a', 'b', 'c'], el);
    vi.advanceTimersByTime(6000);
    expect(el.textContent).toBe('b');
    cleanup();
    vi.advanceTimersByTime(6000);
    expect(el.textContent).toBe('b');
  });

  it('respects custom interval duration', () => {
    const el = { textContent: 'a' };
    cycleTips(['a', 'b', 'c'], el, 500);
    vi.advanceTimersByTime(499);
    expect(el.textContent).toBe('a');
    vi.advanceTimersByTime(1);
    expect(el.textContent).toBe('b');
  });

  it('skips DOM update if element is detached (isConnected=false)', () => {
    const el = { textContent: 'a', isConnected: false };
    cycleTips(['a', 'b', 'c'], el);
    vi.advanceTimersByTime(6000);
    expect(el.textContent).toBe('a');
  });

  // DRY refactor: _buildOverlay formerly duplicated the tip-cycle logic inline.
  // It now delegates to cycleTips(), so the cleanup fn stored in _tipInterval
  // is a function (not a raw interval id). Verify the contract here:
  it('returns a callable cleanup function (not a raw interval id)', () => {
    const el = { textContent: '' };
    const cleanup = cycleTips(['a', 'b', 'c'], el);
    expect(typeof cleanup).toBe('function');
    // Cleanup must be safely callable multiple times (idempotent clearInterval).
    expect(() => { cleanup(); cleanup(); }).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// applyTipsToEl — null-guard for missing #tr-tips element
// ---------------------------------------------------------------------------
// These tests cover the defensive guard added to _buildOverlay: if the overlay
// template ever lacks a #tr-tips element, applyTipsToEl (and therefore
// _buildOverlay) must not throw.

describe('applyTipsToEl', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('does not throw when tipsEl is null (element not found in overlay)', () => {
    // This is the regression test for the training-tipsEl-null-guard fix.
    // Before the fix, _buildOverlay would crash with
    //   TypeError: Cannot set properties of null (setting 'textContent')
    // when #tr-tips was absent from the overlay element.
    expect(() => applyTipsToEl(null, ['tip one', 'tip two'])).not.toThrow();
  });

  it('returns a no-op cleanup when tipsEl is null', () => {
    const cleanup = applyTipsToEl(null, ['tip one']);
    expect(typeof cleanup).toBe('function');
    expect(() => cleanup()).not.toThrow();
  });

  it('returns a no-op cleanup when tips array is empty', () => {
    const el = { textContent: '' };
    const cleanup = applyTipsToEl(el, []);
    expect(typeof cleanup).toBe('function');
    expect(el.textContent).toBe(''); // unchanged
  });

  it('sets first tip text when tipsEl and tips are both valid', () => {
    const el = { textContent: '' };
    applyTipsToEl(el, ['hello', 'world']);
    expect(el.textContent).toBe('hello');
  });

  it('starts cycling when multiple tips and valid tipsEl provided', () => {
    const el = { textContent: '' };
    applyTipsToEl(el, ['a', 'b', 'c']);
    vi.advanceTimersByTime(6000);
    expect(el.textContent).toBe('b');
  });
});
