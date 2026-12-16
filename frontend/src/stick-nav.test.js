import { describe, it, expect, vi } from 'vitest';
import {
  StickNavController,
  readMenuStickAxes,
  LONG_HOLD_MS,
  REPEAT_DELAY_MS,
  REPEAT_INTERVAL_MS,
} from './stick-nav.js';

describe('readMenuStickAxes', () => {
  it('reads calibrated pitch/roll from controllerMapping and D-pad fallback', () => {
    const mapping = { getMappedInput: () => ({ pitch: 0.85, roll: -0.4 }) };
    expect(readMenuStickAxes({ axes: [0, 0], buttons: [] }, mapping)).toEqual({ pitch: 0.85, roll: -0.4 });

    const dpadButtons = Array.from({ length: 16 }, (_, i) => ({ pressed: i === 15 }));
    expect(readMenuStickAxes({ axes: [0, 0], buttons: dpadButtons }, null)).toEqual({ pitch: 0, roll: 1 });
  });
});

describe('StickNavController', () => {
  it('applies Schmitt-trigger hysteresis so stick bounce never double-triggers', () => {
    const onMove = vi.fn();
    const nav = new StickNavController({ onMove });

    nav.step(0.8, 0, 16); // crosses ENGAGE (0.60) -> triggers once
    expect(onMove).toHaveBeenCalledTimes(1);
    expect(onMove).toHaveBeenLastCalledWith(-1);

    // Drops to 0.40 (still above RELEASE 0.25) then bounces back to 0.75 -> must NOT re-trigger!
    nav.step(0.40, 0, 16);
    nav.step(0.75, 0, 16);
    expect(onMove).toHaveBeenCalledTimes(1);

    // Returns to center (< 0.25) -> re-arms!
    nav.step(0.10, 0, 16);
    nav.step(-0.80, 0, 16);
    expect(onMove).toHaveBeenCalledTimes(2);
    expect(onMove).toHaveBeenLastCalledWith(1);
  });

  it('auto-repeats vertical navigation when held', () => {
    const onMove = vi.fn();
    const nav = new StickNavController({ onMove });
    nav.step(-0.9, 0, 16);
    expect(onMove).toHaveBeenCalledTimes(1);

    // Advance past REPEAT_DELAY_MS + 2 intervals
    const total = REPEAT_DELAY_MS + REPEAT_INTERVAL_MS * 2 + 20;
    for (let t = 0; t < total; t += 20) nav.step(-0.9, 0, 20);
    expect(onMove.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  it('distinguishes short right/left tap from long-hold confirm/exit with live progress', () => {
    const onRight = vi.fn();
    const onLeft = vi.fn();
    const onLongRight = vi.fn();
    const onLongLeft = vi.fn();
    const progress = [];
    const nav = new StickNavController({
      onRight,
      onLeft,
      onLongRight,
      onLongLeft,
      onHoldProgress: (p) => progress.push(p),
    });

    // Short right tap (~100 ms) -> fires onRight, never onLongRight
    nav.step(0, 0.85, 50);
    nav.step(0, 0.85, 50);
    nav.step(0, 0.0, 16);
    expect(onRight).toHaveBeenCalledTimes(1);
    expect(onLongRight).not.toHaveBeenCalled();

    // Long right hold (>= LONG_HOLD_MS) -> emits progress and fires onLongRight once
    for (let t = 0; t <= LONG_HOLD_MS + 40; t += 50) nav.step(0, 0.9, 50);
    expect(onLongRight).toHaveBeenCalledTimes(1);
    expect(progress.some((p) => p.dir === 'right' && p.progress > 0.4)).toBe(true);
    // Releasing after long-hold must NOT also fire short onRight!
    nav.step(0, 0.0, 16);
    expect(onRight).toHaveBeenCalledTimes(1);

    // Long left hold -> fires onLongLeft once
    for (let t = 0; t <= LONG_HOLD_MS + 40; t += 50) nav.step(0, -0.9, 50);
    expect(onLongLeft).toHaveBeenCalledTimes(1);
    expect(onLeft).not.toHaveBeenCalled();
  });

  it('steps continuously on sliders without firing long-hold exit/confirm', () => {
    const onRight = vi.fn();
    const onLongRight = vi.fn();
    const nav = new StickNavController({
      onRight,
      onLongRight,
      isSliderFocused: () => true,
    });
    for (let t = 0; t <= LONG_HOLD_MS + 100; t += 40) nav.step(0, 0.9, 40);
    expect(onLongRight).not.toHaveBeenCalled();
    expect(onRight.mock.calls.length).toBeGreaterThanOrEqual(4);
  });
});
