import { describe, expect, it, vi } from 'vitest';
import { ControllerMapping } from './controller-mapping.js';
import { createCustomPreset, getPreset } from './controller-presets.js';
import { beginCapture, sampleCapture, calibrationDraft, conflictFor, readAxis } from './radio-calibration.js';

const pad = (axes, pressed = false) => ({ axes, buttons: [{ pressed }] });
const choice = (role, index, range) => ({ role, index, source: 'axes', range });
const mapping = () => new ControllerMapping('test-stick-range', 6, 1);

describe('radio setup', () => {
  it('ignores jitter, measures a directed sweep and preserves centre trim', () => {
    const capture = beginCapture(pad([0, 0.06]));
    expect(sampleCapture(capture, pad([-0.07, 0.02]), 'yaw')).toBeNull();
    expect(sampleCapture(capture, pad([0.04, -0.91]), 'yaw')).toBeNull();
    const result = sampleCapture(capture, pad([0.01, 0.88]), 'yaw');
    expect(result).toEqual({ role: 'yaw', source: 'axes', index: 1, inverted: true, range: [-0.91, 0.06, 0.88] });
    expect(readAxis(result, -0.91)).toBeCloseTo(1);
    expect(readAxis(result, 0.06)).toBeCloseTo(0);
    expect(readAxis(result, 0.47)).toBeCloseTo(-0.5);
    expect(readAxis(result, 1)).toBe(-1);
  });

  it('flags simultaneous axes rather than picking a channel arbitrarily', () => {
    const capture = beginCapture(pad([-1, 0]));
    sampleCapture(capture, pad([-1, -0.79]), 'throttle');
    expect(sampleCapture(capture, pad([1, 0.92]), 'throttle').error).toMatch(/Multiple/);
  });

  it('learns throttle polarity and maps available travel to zero through full power', () => {
    const capture = beginCapture(pad([0.88]));
    const throttle = sampleCapture(capture, pad([-0.81]), 'throttle');
    expect(throttle.inverted).toBe(true);
    expect(readAxis(throttle, 0.88)).toBe(-1);
    expect(readAxis(throttle, 0.035)).toBeCloseTo(0);
    expect(readAxis(throttle, -0.81)).toBe(1);
  });

  it('waits for new switch movement or a fresh press', () => {
    const start = pad([-1], true);
    const capture = beginCapture(start);
    expect(sampleCapture(capture, start, 'arm')).toBeNull();
    expect(sampleCapture(capture, pad([1], true), 'arm')).toMatchObject({ source: 'axes', index: 0 });
    expect(sampleCapture(capture, pad([-1], false), 'arm')).toBeNull();
    expect(sampleCapture(capture, start, 'arm')).toMatchObject({ source: 'buttons', index: 0 });
  });

  it('allows a TAER swap in draft without writing storage or disturbing AUX and camera channels', () => {
    localStorage.clear();
    const live = new ControllerMapping('Radiomaster Pocket Joystick', 8, 8);
    const base = live.exportData();
    const save = vi.spyOn(live, 'save');
    const choices = [choice('throttle', 0), choice('yaw', 3), choice('pitch', 2), choice('roll', 1)];
    expect(conflictFor(choices, choice('arm', 0))).toBe('throttle');
    expect(() => calibrationDraft(base, [...choices, choice('arm', 0)])).toThrow();
    const draft = calibrationDraft(base, choices);
    expect(draft.axes.slice(0,4).map(a => a.role)).toEqual(['throttle', 'roll', 'pitch', 'yaw']);
    expect(draft.axes.slice(4)).toEqual(base.axes.slice(4));
    expect(draft.buttons).toEqual(base.buttons);
    expect(live.exportData()).toEqual(base);
    expect(save).not.toHaveBeenCalled();
    live.applyPreset(draft);
    expect(save).toHaveBeenCalledTimes(1);
    expect(live.activePresetId).toBeNull();
  });

  it('keeps normalized throttle and reversed sticks in presets, flight and stick display', () => {
    localStorage.clear();
    const live = mapping();
    live.applyPreset(calibrationDraft(live.exportData(), [
      choice('throttle', 2, [-0.76, 0, 0.76]),
      { ...choice('pitch', 0, [-0.84, 0.08, 0.95]), inverted: true },
    ]));
    const saved = createCustomPreset('Measured', live.exportData());
    expect(saved.ok).toBe(true);
    expect(getPreset(saved.preset.id).axes).toEqual(live.exportData().axes);
    const loaded = mapping();
    const idle = pad([-0.85, 0, -0.76]);
    expect(loaded.getMappedInput(idle)).toMatchObject({ throttle: 0, pitch: 1 });
    expect(loaded.getStickPositions(idle)).toMatchObject({ left: { y: -1 }, right: { y: 1 } });
    loaded.setAxisRole(1, 'throttle');
    expect(loaded.axes[2].role).toBe('none');
    expect(loaded.getMappedInput(idle).throttle).toBeCloseTo(0.5);
  });

  it('ignores invalid ranges and primes held buttons after a remap', () => {
    localStorage.clear();
    const live = mapping();
    live.applyPreset({ axes: [{ role: 'throttle', range: [1, 1, 1] }], buttons: [{ role: 'arm' }] });
    expect(live.axes[0]).not.toHaveProperty('range');
    expect(live.getButtonActions(pad([-1], true))).toEqual({});
    live.getButtonActions(pad([-1], false));
    expect(live.getButtonActions(pad([-1], true))).toEqual({ toggleArm: true });
  });
});
