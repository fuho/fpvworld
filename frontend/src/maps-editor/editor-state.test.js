/**
 * editor-state.test.js — unit tests for the editor state store.
 */
import { describe, it, expect, beforeEach } from 'vitest';

// Re-import fresh module state for each test by resetting via setState
// (we can't truly reset module singletons in Vitest without dynamic imports,
// so we use setState to put state back before each test).
import { getState, setState, subscribe } from './editor-state.js';

describe('editor-state', () => {
  // Reset to known defaults before each test
  beforeEach(() => {
    setState({
      tool: 'raise',
      brushRadius: 5,
      brushStrength: 0.3,
      brushFalloff: 2.0,
      brushTargetHeight: 0,
      zone: 0,
      mode: '2d',
      snap: false,
    });
  });

  it('getState returns a shallow copy with default values', () => {
    const s = getState();
    expect(s.tool).toBe('raise');
    expect(s.brushRadius).toBe(5);
    expect(s.brushStrength).toBe(0.3);
    expect(s.brushFalloff).toBe(2.0);
    expect(s.brushTargetHeight).toBe(0);
    expect(s.zone).toBe(0);
    expect(s.mode).toBe('2d');
    expect(s.snap).toBe(false);
  });

  it('getState returns a copy, not the live object', () => {
    const s = getState();
    s.tool = 'zone';
    expect(getState().tool).toBe('raise');
  });

  it('setState merges a partial patch', () => {
    setState({ tool: 'zone', brushRadius: 10 });
    const s = getState();
    expect(s.tool).toBe('zone');
    expect(s.brushRadius).toBe(10);
    // unchanged fields stay
    expect(s.brushStrength).toBe(0.3);
  });

  it('setState notifies subscribers with new state', () => {
    const calls = [];
    const unsub = subscribe(s => calls.push({ ...s }));
    setState({ tool: 'plateau' });
    expect(calls.length).toBe(1);
    expect(calls[0].tool).toBe('plateau');
    unsub();
  });

  it('setState does NOT notify when nothing changed', () => {
    const calls = [];
    const unsub = subscribe(() => calls.push(1));
    setState({ tool: 'raise' }); // same value
    expect(calls.length).toBe(0);
    unsub();
  });

  it('subscribe returns an unsubscribe function', () => {
    const calls = [];
    const unsub = subscribe(() => calls.push(1));
    unsub();
    setState({ tool: 'select' });
    expect(calls.length).toBe(0);
  });

  it('multiple subscribers all receive the event', () => {
    const a = [], b = [];
    const u1 = subscribe(s => a.push(s.tool));
    const u2 = subscribe(s => b.push(s.tool));
    setState({ tool: 'object' });
    expect(a).toEqual(['object']);
    expect(b).toEqual(['object']);
    u1(); u2();
  });

  it('mode can be toggled between 2d and 3d', () => {
    setState({ mode: '3d' });
    expect(getState().mode).toBe('3d');
    setState({ mode: '2d' });
    expect(getState().mode).toBe('2d');
  });

  it('snap can be toggled', () => {
    setState({ snap: true });
    expect(getState().snap).toBe(true);
    setState({ snap: false });
    expect(getState().snap).toBe(false);
  });

  it('brushStrength and brushRadius update independently', () => {
    setState({ brushStrength: 1.5 });
    expect(getState().brushStrength).toBe(1.5);
    expect(getState().brushRadius).toBe(5); // unchanged

    setState({ brushRadius: 12 });
    expect(getState().brushRadius).toBe(12);
    expect(getState().brushStrength).toBe(1.5); // unchanged
  });
});
