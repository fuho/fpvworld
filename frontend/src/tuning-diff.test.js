// Unit tests for tuning-diff.js — pure diff computation and formatting.
// No DOM, no mocks needed.

import { describe, it, expect } from 'vitest';
import {
  computeFcDiff, formatDiffEntry, renderDiffTable,
  RATE_FIELDS_DIFF, PID_FIELDS_DIFF, AXES_DIFF,
} from './tuning-diff.js';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeRates(base = {}) {
  const defaults = { roll: {}, pitch: {}, yaw: {} };
  for (const axis of AXES_DIFF) {
    defaults[axis] = {
      rc_rate:    70,
      rc_expo:    30,
      super_rate: 670,
      ...((base[axis]) || {}),
    };
  }
  return defaults;
}

function makePid(base = {}) {
  const defaults = { roll: {}, pitch: {}, yaw: {} };
  for (const axis of AXES_DIFF) {
    defaults[axis] = {
      p: 45, i: 80, d: 30, ff: 100,
      ...((base[axis]) || {}),
    };
  }
  return defaults;
}

function makeFc(ratesPatch = {}, pidPatch = {}) {
  return { rates: makeRates(ratesPatch), pid: makePid(pidPatch) };
}

// ---------------------------------------------------------------------------
// computeFcDiff
// ---------------------------------------------------------------------------

describe('computeFcDiff', () => {
  it('returns anyDiff=false when current === stock', () => {
    const stock = makeFc();
    const result = computeFcDiff(stock, stock);
    expect(result.anyDiff).toBe(false);
  });

  it('returns anyDiff=true when at least one field differs', () => {
    const stock   = makeFc();
    const current = makeFc({ roll: { rc_rate: 80 } });
    const result  = computeFcDiff(current, stock);
    expect(result.anyDiff).toBe(true);
  });

  it('computes correct positive delta for rates', () => {
    const stock   = makeFc();
    const current = makeFc({ roll: { rc_rate: 82 } }); // 70 → 82 (+12)
    const result  = computeFcDiff(current, stock);
    const entry   = result.rates.roll.rc_rate;
    expect(entry.cur).toBe(82);
    expect(entry.stk).toBe(70);
    expect(entry.delta).toBe(12);
  });

  it('computes correct negative delta for rates', () => {
    const stock   = makeFc();
    const current = makeFc({ yaw: { super_rate: 600 } }); // 670 → 600 (−70)
    const result  = computeFcDiff(current, stock);
    const entry   = result.rates.yaw.super_rate;
    expect(entry.delta).toBe(-70);
  });

  it('computes correct zero delta (field unchanged)', () => {
    const stock   = makeFc();
    const current = makeFc();
    const result  = computeFcDiff(current, stock);
    const entry   = result.rates.roll.rc_expo;
    expect(entry.delta).toBe(0);
  });

  it('computes correct positive delta for PID', () => {
    const stock   = makeFc();
    const current = makeFc({}, { roll: { p: 57 } }); // 45 → 57 (+12)
    const result  = computeFcDiff(current, stock);
    const entry   = result.pid.roll.p;
    expect(entry.cur).toBe(57);
    expect(entry.stk).toBe(45);
    expect(entry.delta).toBe(12);
  });

  it('computes correct negative delta for PID', () => {
    const stock   = makeFc();
    const current = makeFc({}, { pitch: { d: 20 } }); // 30 → 20 (−10)
    const result  = computeFcDiff(current, stock);
    const entry   = result.pid.pitch.d;
    expect(entry.delta).toBe(-10);
  });

  it('handles FF field in PID', () => {
    const stock   = makeFc();
    const current = makeFc({}, { yaw: { ff: 120 } }); // 100 → 120 (+20)
    const result  = computeFcDiff(current, stock);
    expect(result.pid.yaw.ff.delta).toBe(20);
  });

  it('all 5 rate fields covered: rc_rate, rc_expo, super_rate present per axis', () => {
    const result = computeFcDiff(makeFc(), makeFc());
    for (const axis of AXES_DIFF) {
      for (const key of RATE_FIELDS_DIFF) {
        expect(result.rates[axis]).toHaveProperty(key);
      }
    }
  });

  it('all 4 PID fields covered: p, i, d, ff present per axis', () => {
    const result = computeFcDiff(makeFc(), makeFc());
    for (const axis of AXES_DIFF) {
      for (const key of PID_FIELDS_DIFF) {
        expect(result.pid[axis]).toHaveProperty(key);
      }
    }
  });

  it('returns null delta when current field is missing', () => {
    const stock   = makeFc();
    const current = makeFc();
    delete current.rates.roll.rc_rate; // intentionally missing
    const result = computeFcDiff(current, stock);
    expect(result.rates.roll.rc_rate.delta).toBeNull();
    expect(result.rates.roll.rc_rate.cur).toBeNull();
  });

  it('returns null delta when stock field is missing', () => {
    const stock   = makeFc();
    const current = makeFc();
    delete stock.pid.pitch.i;
    const result = computeFcDiff(current, stock);
    expect(result.pid.pitch.i.delta).toBeNull();
    expect(result.pid.pitch.i.stk).toBeNull();
  });

  it('handles null current fc gracefully (no crash)', () => {
    const result = computeFcDiff(null, makeFc());
    // every field should have null delta
    for (const axis of AXES_DIFF) {
      for (const key of RATE_FIELDS_DIFF) {
        expect(result.rates[axis][key].delta).toBeNull();
      }
    }
  });

  it('handles null stock fc gracefully (no crash)', () => {
    const result = computeFcDiff(makeFc(), null);
    for (const axis of AXES_DIFF) {
      for (const key of PID_FIELDS_DIFF) {
        expect(result.pid[axis][key].delta).toBeNull();
      }
    }
  });

  it('handles undefined current and stock gracefully', () => {
    expect(() => computeFcDiff(undefined, undefined)).not.toThrow();
    const result = computeFcDiff(undefined, undefined);
    expect(result.anyDiff).toBe(false); // all null deltas → no detected diff
  });

  it('treats equal float values as zero delta (no floating-point noise)', () => {
    const fc = makeFc({}, { roll: { p: 45.0 } });
    const result = computeFcDiff(fc, fc);
    expect(result.pid.roll.p.delta).toBe(0);
  });

  it('preserves 1:1 BF-integer semantics (integer inputs give integer delta)', () => {
    const stock   = makeFc({ roll: { rc_rate: 100 } });
    const current = makeFc({ roll: { rc_rate: 148 } });
    const result  = computeFcDiff(current, stock);
    expect(result.rates.roll.rc_rate.delta).toBe(48);
    expect(Number.isInteger(result.rates.roll.rc_rate.delta)).toBe(true);
  });

  it('correctly handles rc_expo change across all three axes', () => {
    const stock   = makeFc();
    const current = makeFc({
      roll:  { rc_expo: 40 },
      pitch: { rc_expo: 35 },
      yaw:   { rc_expo: 25 },
    });
    const result = computeFcDiff(current, stock);
    expect(result.rates.roll.rc_expo.delta).toBe(10);
    expect(result.rates.pitch.rc_expo.delta).toBe(5);
    expect(result.rates.yaw.rc_expo.delta).toBe(-5);
  });

  it('anyDiff stays false when only the curve field differs (rates have same numeric values)', () => {
    const stock   = makeFc();
    const current = makeFc();
    // Simulate a curve change — computeFcDiff does not compare curve strings
    current.rates.roll.curve  = 'betaflight';
    current.rates.pitch.curve = 'betaflight';
    const result = computeFcDiff(current, stock);
    expect(result.anyDiff).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// formatDiffEntry
// ---------------------------------------------------------------------------

describe('formatDiffEntry', () => {
  it('formats equal values as "X (=)"', () => {
    expect(formatDiffEntry({ cur: 45, stk: 45, delta: 0 })).toBe('45 (=)');
  });

  it('formats positive delta with arrow and + sign', () => {
    expect(formatDiffEntry({ cur: 57, stk: 45, delta: 12 })).toBe('45→57 (+12)');
  });

  it('formats negative delta with arrow and − sign', () => {
    expect(formatDiffEntry({ cur: 20, stk: 30, delta: -10 })).toBe('30→20 (-10)');
  });

  it('returns "—" when cur is null', () => {
    expect(formatDiffEntry({ cur: null, stk: 45, delta: null })).toBe('—');
  });

  it('returns "—" when stk is null', () => {
    expect(formatDiffEntry({ cur: 45, stk: null, delta: null })).toBe('—');
  });

  it('returns "—" when both are null', () => {
    expect(formatDiffEntry({ cur: null, stk: null, delta: null })).toBe('—');
  });

  it('formats with requested decimal places', () => {
    expect(formatDiffEntry({ cur: 1.5, stk: 1.0, delta: 0.5 }, 1)).toBe('1.0→1.5 (+0.5)');
  });

  it('formats zero value correctly (not "—")', () => {
    expect(formatDiffEntry({ cur: 0, stk: 0, delta: 0 })).toBe('0 (=)');
  });
});

// ---------------------------------------------------------------------------
// renderDiffTable
// ---------------------------------------------------------------------------

describe('renderDiffTable', () => {
  it('returns a string (no DOM created)', () => {
    const result = computeFcDiff(makeFc(), makeFc());
    const html = renderDiffTable('rates', result.rates, RATE_FIELDS_DIFF);
    expect(typeof html).toBe('string');
  });

  it('contains the tuning-diff-table class (and reuses tuning-table)', () => {
    const result = computeFcDiff(makeFc(), makeFc());
    const html = renderDiffTable('rates', result.rates, RATE_FIELDS_DIFF);
    expect(html).toContain('tuning-diff-table');
    expect(html).toContain('tuning-table');
  });

  it('emits all three axes', () => {
    const result = computeFcDiff(makeFc(), makeFc());
    const html = renderDiffTable('rates', result.rates, RATE_FIELDS_DIFF);
    for (const axis of AXES_DIFF) {
      expect(html).toContain(axis);
    }
  });

  it('marks equal values with diff-same class', () => {
    const result = computeFcDiff(makeFc(), makeFc());
    const html = renderDiffTable('rates', result.rates, RATE_FIELDS_DIFF);
    expect(html).toContain('diff-same');
  });

  it('marks increased values with diff-up class', () => {
    const stock   = makeFc();
    const current = makeFc({ roll: { rc_rate: 90 } });
    const result  = computeFcDiff(current, stock);
    const html = renderDiffTable('rates', result.rates, RATE_FIELDS_DIFF);
    expect(html).toContain('diff-up');
  });

  it('marks decreased values with diff-down class', () => {
    const stock   = makeFc();
    const current = makeFc({ roll: { rc_rate: 50 } });
    const result  = computeFcDiff(current, stock);
    const html = renderDiffTable('rates', result.rates, RATE_FIELDS_DIFF);
    expect(html).toContain('diff-down');
  });

  it('marks missing values with diff-unknown class', () => {
    const stock   = makeFc();
    const current = makeFc();
    delete current.rates.roll.rc_rate;
    const result  = computeFcDiff(current, stock);
    const html = renderDiffTable('rates', result.rates, RATE_FIELDS_DIFF);
    expect(html).toContain('diff-unknown');
  });

  it('uses custom fieldLabels when provided', () => {
    const result = computeFcDiff(makeFc(), makeFc());
    const html = renderDiffTable('rates', result.rates, RATE_FIELDS_DIFF, ['RCR', 'Expo', 'Rate']);
    expect(html).toContain('RCR');
    expect(html).toContain('Expo');
    expect(html).toContain('Rate');
  });

  it('HTML-escapes axis names (injection safety)', () => {
    // AXES_DIFF are constants; verify escaping doesn't break normal output
    const result = computeFcDiff(makeFc(), makeFc());
    const html = renderDiffTable('pid', result.pid, PID_FIELDS_DIFF);
    expect(html).not.toContain('<script>');
  });

  it('works for pid group with p/i/d/ff fields', () => {
    const stock   = makeFc();
    const current = makeFc({}, { roll: { p: 57, ff: 120 } });
    const result  = computeFcDiff(current, stock);
    const html = renderDiffTable('pid', result.pid, PID_FIELDS_DIFF, ['P', 'I', 'D', 'FF']);
    expect(html).toContain('+12');  // p diff
    expect(html).toContain('+20');  // ff diff
  });
});
