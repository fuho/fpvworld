/**
 * map-properties.test.js — Unit tests for remapHeightfield logic.
 */

import { describe, it, expect } from 'vitest';
import { remapHeightfield } from './map-properties.js';

// Helper: build a minimal MapDoc-like object with given dimensions and a flat
// heightfield of all zeros, then optionally set individual cell values.
function makeDoc(width_m, height_m, spacing_m, heights = null, zones = null) {
  const cols = Math.round(width_m / spacing_m) + 1;
  const rows = Math.round(height_m / spacing_m) + 1;
  const h = heights ?? new Float32Array(cols * rows);
  const z = zones   ?? new Uint8Array(cols * rows);
  return { width_m, height_m, spacing_m, cols, rows, heights: h, zones: z };
}

// ---------------------------------------------------------------------------

describe('remapHeightfield', () => {
  it('shrinks cols when width halves (512×512 → 256×512, spacing=2)', () => {
    const doc = makeDoc(512, 512, 2);
    // original: cols=257 rows=257
    expect(doc.cols).toBe(257);
    expect(doc.rows).toBe(257);

    const { newCols, newRows } = remapHeightfield(doc, 256, 512, 2);
    expect(newCols).toBe(129);   // Math.round(256/2)+1 = 128+1 = 129
    expect(newRows).toBe(257);   // height_m unchanged
  });

  it('produces correct non-square grid: 400×200 spacing=2 → cols=201 rows=101', () => {
    const doc = makeDoc(400, 200, 2);
    const { newCols, newRows } = remapHeightfield(doc, 400, 200, 2);
    expect(newCols).toBe(201);   // Math.round(400/2)+1
    expect(newRows).toBe(101);   // Math.round(200/2)+1
  });

  it('preserves height at col=5 row=5 when resizing to a larger grid', () => {
    const doc = makeDoc(64, 64, 2);
    // doc.cols = Math.round(64/2)+1 = 33, doc.rows = 33
    const sentinel = 7.42;
    doc.heights[5 * doc.cols + 5] = sentinel;  // row=5, col=5

    const { newCols, newRows, newHeights } = remapHeightfield(doc, 128, 128, 2);
    // new grid: 65×65 — old cells all fit inside
    expect(newCols).toBe(65);
    expect(newRows).toBe(65);
    expect(newHeights[5 * newCols + 5]).toBeCloseTo(sentinel);
  });

  it('zero-fills new area when growing from 64×64 to 128×128', () => {
    const doc = makeDoc(64, 64, 2);
    // Fill old data with a constant
    doc.heights.fill(3);

    const { newCols, newRows, newHeights } = remapHeightfield(doc, 128, 128, 2);
    // Old region (33×33): should be 3
    expect(newHeights[0]).toBe(3);
    // New area outside old grid: should be 0
    const newOnlyIdx = (newRows - 1) * newCols + (newCols - 1);
    expect(newHeights[newOnlyIdx]).toBe(0);
  });

  it('shrinks from 64×64 to 32×32 — old heights outside boundary are absent', () => {
    const doc = makeDoc(64, 64, 2);
    // doc.cols = 33, doc.rows = 33
    // Put a value at col=32, row=32 (last cell in old grid)
    doc.heights[32 * doc.cols + 32] = 99;

    const { newCols, newRows, newHeights } = remapHeightfield(doc, 32, 32, 2);
    // new grid: Math.round(32/2)+1 = 17 × 17
    expect(newCols).toBe(17);
    expect(newRows).toBe(17);
    // The total size of new grid is only 17*17 = 289 — old value at 32,32 is gone
    expect(newHeights.length).toBe(17 * 17);
    // None of the new heights should be 99
    expect(Array.from(newHeights).some(v => v === 99)).toBe(false);
  });
});
