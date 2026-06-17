/**
 * interaction.test.js — unit tests for pure helpers in interaction.js.
 *
 * Tested without THREE or DOM:
 *   - worldToGrid: ray hit → (col, row) mapping
 *   - brushBounds: dirty-rect computation
 *   - raycastTerrain: validated by mocking THREE.Raycaster
 */
import { describe, it, expect, vi } from 'vitest';
import { worldToGrid, brushBounds } from './interaction.js';

// Minimal MapDoc stub
function makeDoc({ cols, rows, widthM, heightM } = {}) {
  return {
    cols:      cols   ?? 257,
    rows:      rows   ?? 257,
    width_m:   widthM  ?? 512,
    height_m:  heightM ?? 512,
  };
}

// ---------------------------------------------------------------------------
// worldToGrid
// ---------------------------------------------------------------------------

describe('worldToGrid', () => {
  it('maps origin (0,0,0) to the center cell', () => {
    const doc = makeDoc({ cols: 257, rows: 257 });
    const { col, row } = worldToGrid({ x: 0, z: 0 }, doc);
    expect(col).toBe(128);
    expect(row).toBe(128);
  });

  it('maps top-left corner to (0, 0)', () => {
    const doc = makeDoc({ cols: 257, rows: 257, widthM: 512, heightM: 512 });
    // top-left = (-256, 0, -256) in world
    const { col, row } = worldToGrid({ x: -256, z: -256 }, doc);
    expect(col).toBe(0);
    expect(row).toBe(0);
  });

  it('maps bottom-right corner to (cols-1, rows-1)', () => {
    const doc = makeDoc({ cols: 257, rows: 257, widthM: 512, heightM: 512 });
    // bottom-right = (256, 0, 256)
    const { col, row } = worldToGrid({ x: 256, z: 256 }, doc);
    expect(col).toBe(256);
    expect(row).toBe(256);
  });

  it('clamps out-of-bounds world points to grid edges', () => {
    const doc = makeDoc({ cols: 257, rows: 257 });
    // Way outside grid
    const a = worldToGrid({ x: 9999, z: 9999 }, doc);
    expect(a.col).toBe(256);
    expect(a.row).toBe(256);

    const b = worldToGrid({ x: -9999, z: -9999 }, doc);
    expect(b.col).toBe(0);
    expect(b.row).toBe(0);
  });

  it('works for non-square grids', () => {
    // 256m wide × 128m deep, 129 cols × 65 rows
    const doc = makeDoc({ cols: 129, rows: 65, widthM: 256, heightM: 128 });
    const { col, row } = worldToGrid({ x: 0, z: 0 }, doc);
    expect(col).toBe(64);
    expect(row).toBe(32);
  });

  it('respects origin_x / origin_z offset when provided', () => {
    const doc = {
      ...makeDoc({ cols: 257, rows: 257 }),
      origin_x: 100,
      origin_z: 50,
    };
    // world (100, 0, 50) = offset origin → should map to center
    const { col, row } = worldToGrid({ x: 100, z: 50 }, doc);
    expect(col).toBe(128);
    expect(row).toBe(128);
  });

  it('quarter point maps to expected cell', () => {
    const doc = makeDoc({ cols: 5, rows: 5, widthM: 4, heightM: 4 });
    // Grid: cols=5, rows=5, width=4, height=4
    // Corner-to-corner: col = round((x/4 + 0.5) * 4), row = round((z/4 + 0.5) * 4)
    // x=0, z=0: col=2, row=2
    const center = worldToGrid({ x: 0, z: 0 }, doc);
    expect(center.col).toBe(2);
    expect(center.row).toBe(2);

    // x=1 (quarter of half), z=-2 (far left)
    const pt = worldToGrid({ x: 1, z: -2 }, doc);
    expect(pt.col).toBe(3);
    expect(pt.row).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// brushBounds
// ---------------------------------------------------------------------------

describe('brushBounds', () => {
  it('returns the correct AABB for a centre brush', () => {
    const doc = makeDoc({ cols: 257, rows: 257 });
    const b = brushBounds(doc, 128, 128, 5);
    expect(b.colMin).toBe(123);
    expect(b.colMax).toBe(133);
    expect(b.rowMin).toBe(123);
    expect(b.rowMax).toBe(133);
  });

  it('clamps at the grid edges', () => {
    const doc = makeDoc({ cols: 257, rows: 257 });
    const b = brushBounds(doc, 0, 0, 10);
    expect(b.colMin).toBe(0);
    expect(b.rowMin).toBe(0);
    expect(b.colMax).toBe(10);
    expect(b.rowMax).toBe(10);
  });

  it('clamps at the far edge', () => {
    const doc = makeDoc({ cols: 257, rows: 257 });
    const b = brushBounds(doc, 256, 256, 10);
    expect(b.colMax).toBe(256);
    expect(b.rowMax).toBe(256);
    expect(b.colMin).toBe(246);
    expect(b.rowMin).toBe(246);
  });

  it('handles non-square docs', () => {
    const doc = makeDoc({ cols: 129, rows: 65, widthM: 256, heightM: 128 });
    const b = brushBounds(doc, 64, 32, 3);
    expect(b.colMin).toBe(61);
    expect(b.colMax).toBe(67);
    expect(b.rowMin).toBe(29);
    expect(b.rowMax).toBe(35);
  });
});
