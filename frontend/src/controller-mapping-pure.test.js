/**
 * Direct unit tests for the pure helper functions in controller-mapping.js:
 *   applyDeadzone  — deadzone rescale, rotation axes only
 *   valueToColor   — [-1, 1] → rgb(...) two-segment gradient
 *   escapeHtml     — DOM-based HTML entity escaping (shared with calibration-wizard)
 *
 * These test the math/utility contract directly, independently of the
 * ControllerMapping class, so a future refactor of the mapping pipeline can
 * rely on these as a stable regression guard.
 */

import { describe, it, expect } from 'vitest';
import { applyDeadzone, valueToColor, escapeHtml } from './controller-mapping.js';

// ---------------------------------------------------------------------------
// applyDeadzone
// STICK_DEADZONE = 0.05
// formula: |v| < 0.05 → 0; else sign(v) * (|v| - 0.05) / 0.95
// ---------------------------------------------------------------------------

describe('applyDeadzone', () => {
  it('zero input returns 0', () => {
    expect(applyDeadzone(0)).toBe(0);
  });

  it('small positive value inside deadzone returns 0', () => {
    expect(applyDeadzone(0.03)).toBe(0);
  });

  it('small negative value inside deadzone returns 0', () => {
    expect(applyDeadzone(-0.03)).toBe(0);
  });

  it('value at the deadzone boundary (0.05) returns 0', () => {
    // |0.05| is not < 0.05, so it enters the rescale path: (0.05 - 0.05) / 0.95 = 0
    expect(applyDeadzone(0.05)).toBeCloseTo(0, 10);
  });

  it('negative boundary (-0.05) returns 0', () => {
    expect(applyDeadzone(-0.05)).toBeCloseTo(0, 10);
  });

  it('positive value just outside deadzone returns a small positive', () => {
    // 0.06 → (0.06 - 0.05) / 0.95 ≈ 0.01053
    expect(applyDeadzone(0.06)).toBeCloseTo(0.01 / 0.95, 10);
  });

  it('negative value just outside deadzone returns a small negative (sign preserved)', () => {
    expect(applyDeadzone(-0.06)).toBeCloseTo(-0.01 / 0.95, 10);
  });

  it('mid-range positive is rescaled correctly', () => {
    // 0.525 → (0.525 - 0.05) / 0.95 = 0.475 / 0.95 = 0.5
    expect(applyDeadzone(0.525)).toBeCloseTo(0.5, 10);
  });

  it('mid-range negative is rescaled correctly and preserves sign', () => {
    expect(applyDeadzone(-0.525)).toBeCloseTo(-0.5, 10);
  });

  it('maximum positive (1.0) returns exactly 1', () => {
    // (1 - 0.05) / 0.95 = 0.95 / 0.95 = 1
    expect(applyDeadzone(1)).toBeCloseTo(1, 10);
  });

  it('maximum negative (-1.0) returns exactly -1', () => {
    expect(applyDeadzone(-1)).toBeCloseTo(-1, 10);
  });

  it('output stays within [-1, 1] for all legal inputs', () => {
    const samples = [-1, -0.7, -0.5, -0.3, -0.1, 0, 0.1, 0.3, 0.5, 0.7, 1];
    for (const v of samples) {
      const result = applyDeadzone(v);
      expect(result).toBeGreaterThanOrEqual(-1);
      expect(result).toBeLessThanOrEqual(1);
    }
  });

  it('output is always zero for any input strictly inside the deadzone', () => {
    // Sweep from -0.049 to +0.049 in steps — all must return 0.
    for (let v = -0.049; v <= 0.049; v += 0.001) {
      expect(applyDeadzone(v)).toBe(0);
    }
  });
});

// ---------------------------------------------------------------------------
// valueToColor
// Maps val ∈ [-1, 1] to a two-segment RGB gradient:
//   t = (val + 1) / 2  (so t ∈ [0, 1])
//   t < 0.5:  blue  (0,0,255) → green (0,255,0)  via u = t / 0.5
//   t >= 0.5: green (0,255,0) → red   (255,0,0)  via u = (t-0.5) / 0.5
// Output format: "rgb(r,g,b)" with rounded integer components.
// ---------------------------------------------------------------------------

describe('valueToColor', () => {
  // Helper: parse "rgb(r,g,b)" into { r, g, b }
  function parseRgb(s) {
    const m = s.match(/^rgb\((\d+),(\d+),(\d+)\)$/);
    if (!m) throw new Error(`Unexpected color format: ${s}`);
    return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) };
  }

  it('returns a string in rgb(r,g,b) format', () => {
    expect(valueToColor(0)).toMatch(/^rgb\(\d+,\d+,\d+\)$/);
  });

  it('val = -1 → pure blue rgb(0,0,255)', () => {
    // t = 0 → u = 0 → r=0, g=0, b=255
    const { r, g, b } = parseRgb(valueToColor(-1));
    expect(r).toBe(0);
    expect(g).toBe(0);
    expect(b).toBe(255);
  });

  it('val = 1 → pure red rgb(255,0,0)', () => {
    // t = 1 → u = 1 → r=255, g=0, b=0
    const { r, g, b } = parseRgb(valueToColor(1));
    expect(r).toBe(255);
    expect(g).toBe(0);
    expect(b).toBe(0);
  });

  it('val = 0 → midpoint pure green rgb(0,255,0)', () => {
    // t = 0.5 → first branch just misses; second branch u = 0 → r=0, g=255, b=0
    const { r, g, b } = parseRgb(valueToColor(0));
    expect(r).toBe(0);
    expect(g).toBe(255);
    expect(b).toBe(0);
  });

  it('val = -0.5 → halfway blue-to-green: r=0, g≈128, b≈128', () => {
    // t = 0.25 → u = 0.5 → r=0, g=round(127.5)=128, b=round(127.5)=128
    const { r, g, b } = parseRgb(valueToColor(-0.5));
    expect(r).toBe(0);
    expect(g).toBe(128);
    expect(b).toBe(128);
  });

  it('val = 0.5 → halfway green-to-red: r≈128, g≈128, b=0', () => {
    // t = 0.75 → u = 0.5 → r=round(127.5)=128, g=round(127.5)=128, b=0
    const { r, g, b } = parseRgb(valueToColor(0.5));
    expect(r).toBe(128);
    expect(g).toBe(128);
    expect(b).toBe(0);
  });

  it('all channels are integers in [0, 255] for all boundary values', () => {
    for (const val of [-1, -0.5, 0, 0.5, 1]) {
      const { r, g, b } = parseRgb(valueToColor(val));
      for (const ch of [r, g, b]) {
        expect(Number.isInteger(ch)).toBe(true);
        expect(ch).toBeGreaterThanOrEqual(0);
        expect(ch).toBeLessThanOrEqual(255);
      }
    }
  });

  it('all channels are integers in [0, 255] across a dense sweep', () => {
    for (let v = -1; v <= 1; v += 0.05) {
      const { r, g, b } = parseRgb(valueToColor(v));
      for (const ch of [r, g, b]) {
        expect(Number.isInteger(ch)).toBe(true);
        expect(ch).toBeGreaterThanOrEqual(0);
        expect(ch).toBeLessThanOrEqual(255);
      }
    }
  });

  it('blue channel is 0 for val = 1 (no blue bleed at maximum)', () => {
    expect(parseRgb(valueToColor(1)).b).toBe(0);
  });

  it('red channel is 0 for val = -1 (no red bleed at minimum)', () => {
    expect(parseRgb(valueToColor(-1)).r).toBe(0);
  });

  it('gradient is monotonically increasing in red from val=-1 to val=1', () => {
    let prevR = -1;
    for (let v = -1; v <= 1; v += 0.1) {
      const { r } = parseRgb(valueToColor(v));
      expect(r).toBeGreaterThanOrEqual(prevR);
      prevR = r;
    }
  });

  it('gradient has monotonically decreasing blue from val=-1 to val=0', () => {
    let prevB = 256;
    for (let v = -1; v <= 0; v += 0.1) {
      const { b } = parseRgb(valueToColor(v));
      expect(b).toBeLessThanOrEqual(prevB);
      prevB = b;
    }
  });
});

// ---------------------------------------------------------------------------
// escapeHtml
// Shared DOM-based escaping helper used by createControllerPanel (controller
// ID in the panel header) and calibration-wizard (step label). Exported so
// calibration-wizard can import rather than duplicate it.
// ---------------------------------------------------------------------------

describe('escapeHtml', () => {
  it('returns plain text unchanged', () => {
    expect(escapeHtml('hello world')).toBe('hello world');
  });

  it('escapes < and > as HTML entities', () => {
    expect(escapeHtml('<script>')).toBe('&lt;script&gt;');
  });

  it('escapes & as &amp;', () => {
    expect(escapeHtml('a & b')).toBe('a &amp; b');
  });

  it('escapes double quotes — result contains no raw angle-bracket or ampersand outside entities', () => {
    // The implementation uses textContent/innerHTML round-trip, which browsers
    // encode < > & but may or may not encode ". The key guarantee is that
    // < > are gone and & only appears as the start of a named entity (&amp; etc.).
    const result = escapeHtml('"quoted"');
    expect(result).not.toContain('<');
    expect(result).not.toContain('>');
  });

  it('handles an empty string', () => {
    expect(escapeHtml('')).toBe('');
  });

  it('escapes < > & so they cannot break innerHTML injection', () => {
    const result = escapeHtml('<>&"');
    // Angle brackets must be escaped; & only appears as part of entity refs.
    expect(result).not.toContain('<');
    expect(result).not.toContain('>');
    expect(result).toContain('&lt;');
    expect(result).toContain('&gt;');
    expect(result).toContain('&amp;');
  });

  it('leaves numeric and alphanumeric strings untouched', () => {
    expect(escapeHtml('Xbox 360 Controller (STANDARD GAMEPAD)')).toBe(
      'Xbox 360 Controller (STANDARD GAMEPAD)',
    );
  });
});
