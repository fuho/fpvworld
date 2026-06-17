/**
 * topdown.test.js — unit tests for the pure brush helpers in topdown.js.
 *
 * No THREE.js dependency — only tests functions that operate on doc data.
 *
 * Updated for non-square schema: uses width_m/height_m/cols instead of size_m/samples.
 */

import { describe, it, expect } from 'vitest';
import { applyHeightBrush, applyZoneBrush, applyWaterCarve } from './topdown.js';
import { createMap } from './map-doc.js';

// ---------------------------------------------------------------------------
// applyHeightBrush
// ---------------------------------------------------------------------------

describe('applyHeightBrush — raise', () => {
  it('increases height at the brush centre', () => {
    // 5×5 m square, spacing=1 → cols=rows=6; use centre cell (2,2)
    const doc = createMap({ width_m: 5, height_m: 5, spacing_m: 1 });
    const midCol = 2, midRow = 2;
    const before = doc.heights[midRow * doc.cols + midCol];
    applyHeightBrush(doc, midCol, midRow, 1, 0.5, 'raise');
    const after = doc.heights[midRow * doc.cols + midCol];
    expect(after).toBeGreaterThan(before);
  });

  it('does not touch cells outside the radius', () => {
    const doc = createMap({ width_m: 5, height_m: 5, spacing_m: 1 }); // cols=6
    // Brush at (0,0) radius 0.4 — only cell (0,0) should change
    applyHeightBrush(doc, 0, 0, 0.4, 1.0, 'raise');
    // cell (1,0) is at distance 1 > 0.4
    expect(doc.heights[0 * doc.cols + 1]).toBe(0);
  });

  it('lower mode decreases height', () => {
    const doc = createMap({ width_m: 5, height_m: 5, spacing_m: 1 });
    doc.heights[2 * doc.cols + 2] = 5.0;
    applyHeightBrush(doc, 2, 2, 1, 0.5, 'lower');
    expect(doc.heights[2 * doc.cols + 2]).toBeLessThan(5.0);
  });

  it('flatten mode moves height toward average', () => {
    const doc = createMap({ width_m: 5, height_m: 5, spacing_m: 1 }); // cols=6
    // Set one cell high so the average is above zero
    const i00 = 0 * doc.cols + 0;
    const i01 = 0 * doc.cols + 1;
    doc.heights[i00] = 10;
    doc.heights[i01] = 0;
    // Brush at (0,0) radius 1.5 catches both cells
    applyHeightBrush(doc, 0, 0, 1.5, 1.0, 'flatten');
    // i01 was 0; after flatten it should move toward avg (closer to 10 end)
    expect(doc.heights[i01]).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// applyZoneBrush
// ---------------------------------------------------------------------------

describe('applyZoneBrush', () => {
  it('sets zone at centre cell', () => {
    const doc = createMap({ width_m: 5, height_m: 5, spacing_m: 1 }); // cols=6
    applyZoneBrush(doc, 2, 2, 1, 3); // zone 3 = GRAVEL
    expect(doc.zones[2 * doc.cols + 2]).toBe(3);
  });

  it('does not change cells outside radius', () => {
    const doc = createMap({ width_m: 5, height_m: 5, spacing_m: 1 });
    applyZoneBrush(doc, 0, 0, 0.4, 2); // zone 2 = WATER, tiny brush
    // cell at (2,0) is well outside
    expect(doc.zones[0 * doc.cols + 2]).toBe(0); // still GRASS
  });

  it('paints all cells within radius', () => {
    const doc = createMap({ width_m: 5, height_m: 5, spacing_m: 1 }); // cols=6
    // Brush at (3,3) radius 1 — should hit (3,3) at minimum
    applyZoneBrush(doc, 3, 3, 1, 1); // zone 1 = SAND
    expect(doc.zones[3 * doc.cols + 3]).toBe(1);
    // Immediate neighbours at distance 1 (on axes) are also within radius
    expect(doc.zones[3 * doc.cols + 4]).toBe(1); // col+1
    expect(doc.zones[4 * doc.cols + 3]).toBe(1); // row+1
  });
});

// ---------------------------------------------------------------------------
// Right-drag lowers (regression: was hardcoded 'raise')
// ---------------------------------------------------------------------------

describe('applyHeightBrush — right-drag lower regression', () => {
  it('lower mode reduces height (right-drag path)', () => {
    // Verify 'lower' actually DECREASES height — the original bug hardcoded 'raise'
    const doc = createMap({ width_m: 5, height_m: 5, spacing_m: 1 });
    doc.heights[2 * doc.cols + 2] = 10.0;
    const before = doc.heights[2 * doc.cols + 2];
    applyHeightBrush(doc, 2, 2, 1, 0.5, 'lower');
    const after = doc.heights[2 * doc.cols + 2];
    expect(after).toBeLessThan(before);
  });

  it('raise mode still increases height (left-drag path unaffected)', () => {
    const doc = createMap({ width_m: 5, height_m: 5, spacing_m: 1 });
    const before = doc.heights[2 * doc.cols + 2];
    applyHeightBrush(doc, 2, 2, 1, 0.5, 'raise');
    const after = doc.heights[2 * doc.cols + 2];
    expect(after).toBeGreaterThan(before);
  });
});

// ---------------------------------------------------------------------------
// applyWaterCarve
// ---------------------------------------------------------------------------

describe('applyWaterCarve', () => {
  it('pushes terrain below water level', () => {
    const doc = createMap({ width_m: 5, height_m: 5, spacing_m: 1, water_level_m: 2 });
    // Raise the centre cell above water
    doc.heights[2 * doc.cols + 2] = 5.0;
    applyWaterCarve(doc, 2, 2, 1, doc.water_level_m);
    expect(doc.heights[2 * doc.cols + 2]).toBeLessThan(doc.water_level_m);
  });

  it('does not affect cells already below water level', () => {
    const doc = createMap({ width_m: 5, height_m: 5, spacing_m: 1, water_level_m: 2 });
    doc.heights[2 * doc.cols + 2] = -3.0; // already submerged
    applyWaterCarve(doc, 2, 2, 1, doc.water_level_m);
    // Should remain unchanged (still < waterLevel, so condition is false)
    expect(doc.heights[2 * doc.cols + 2]).toBe(-3.0);
  });

  it('leaves cells outside radius untouched', () => {
    const doc = createMap({ width_m: 5, height_m: 5, spacing_m: 1, water_level_m: 2 });
    doc.heights[5 * doc.cols + 5] = 10.0;
    applyWaterCarve(doc, 0, 0, 0.4, doc.water_level_m);
    expect(doc.heights[5 * doc.cols + 5]).toBe(10.0);
  });
});

// ---------------------------------------------------------------------------
// Non-square brush behavior
// ---------------------------------------------------------------------------

describe('brushes on non-square doc', () => {
  it('applyHeightBrush works on a non-square doc (cols≠rows)', () => {
    // width=20, height=10, spacing=2 → cols=11, rows=6
    const doc = createMap({ width_m: 20, height_m: 10, spacing_m: 2 });
    // Paint at (5,3) radius=1
    applyHeightBrush(doc, 5, 3, 1, 1.0, 'raise');
    // Centre should be raised
    expect(doc.heights[3 * doc.cols + 5]).toBeGreaterThan(0);
    // Far corner should be untouched
    expect(doc.heights[0 * doc.cols + 0]).toBe(0);
  });

  it('applyZoneBrush respects col bounds on wide doc', () => {
    // cols=11, rows=6
    const doc = createMap({ width_m: 20, height_m: 10, spacing_m: 2 });
    // Paint at last column (10) — should not write out-of-bounds
    expect(() => applyZoneBrush(doc, 10, 5, 1, 1)).not.toThrow();
    expect(doc.zones[5 * doc.cols + 10]).toBe(1);
  });
});
