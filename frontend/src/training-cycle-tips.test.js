import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cycleTips } from './training.js';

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
