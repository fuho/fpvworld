import { describe, it, expect, vi } from 'vitest';
import { onUiRefresh, emitUiRefresh } from './ui-bus.js';

describe('ui-bus', () => {
  it('calls every subscriber on emit', () => {
    const a = vi.fn();
    const b = vi.fn();
    const offA = onUiRefresh(a);
    const offB = onUiRefresh(b);
    emitUiRefresh();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    offA();
    offB();
  });

  it('stops calling a listener after it unsubscribes', () => {
    const fn = vi.fn();
    const off = onUiRefresh(fn);
    emitUiRefresh();
    off();
    emitUiRefresh();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('a throwing listener does not block the others', () => {
    const boom = onUiRefresh(() => { throw new Error('stale panel'); });
    const ok = vi.fn();
    const offOk = onUiRefresh(ok);
    expect(() => emitUiRefresh()).not.toThrow();
    expect(ok).toHaveBeenCalledTimes(1);
    boom();
    offOk();
  });
});
