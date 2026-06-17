/**
 * terrain-mesh-color.test.js — regression tests for the vertex-indexed colour
 * buffer (ISSUES #26 "zone paint draws horizontal stripes").
 *
 * THREE.PlaneGeometry is INDEXED: it has cols × rows vertices, not 6 per cell.
 * The colour attribute must therefore have exactly cols × rows entries and be
 * addressed per vertex. A cell-expanded buffer (the old bug) is read through the
 * index buffer at the wrong offsets and renders as stripes. These tests build a
 * real mesh and assert the colour buffer matches the position buffer and that a
 * painted block comes back as a SOLID region (no stripes).
 */

import { describe, it, expect } from 'vitest';
import { rebuild, updateRegion, getTerrainMesh, zoneColor } from './terrain-mesh.js';
import { createMap } from './map-doc.js';

const stubScene = () => ({ add() {}, remove() {} });
const near = (a, b) => Math.abs(a - b) < 0.01;

describe('terrain-mesh colour buffer (vertex-indexed)', () => {
  it('colour attribute has one entry per vertex (cols × rows), matching positions', () => {
    const doc = createMap({ width_m: 100, height_m: 60 }); // non-square
    rebuild(doc, stubScene());
    const geo = getTerrainMesh().geometry;
    expect(geo.attributes.color.count).toBe(doc.cols * doc.rows);
    expect(geo.attributes.color.count).toBe(geo.attributes.position.count);
  });

  it('a painted zone block is solid (no stripes) through rebuild + updateRegion', () => {
    const doc = createMap({ width_m: 100, height_m: 60 });
    const cols = doc.cols;
    for (let r = 5; r <= 15; r++)
      for (let c = 10; c <= 20; c++)
        doc.zones[r * cols + c] = 2; // WATER
    rebuild(doc, stubScene());
    updateRegion(doc, stubScene(), { colMin: 10, colMax: 20, rowMin: 5, rowMax: 15 });

    const col = getTerrainMesh().geometry.attributes.color;
    const water = zoneColor(2);
    const grass = zoneColor(0);
    const isColor = (r, c, rgb) => {
      const vi = r * cols + c;
      return near(col.getX(vi), rgb[0]) && near(col.getY(vi), rgb[1]) && near(col.getZ(vi), rgb[2]);
    };

    // Every vertex strictly inside the painted block is water…
    for (let r = 6; r <= 15; r++)
      for (let c = 11; c <= 20; c++)
        expect(isColor(r, c, water)).toBe(true);

    // …and untouched terrain stays grass.
    for (let r = 20; r <= 30; r++)
      for (let c = 30; c <= 40; c++)
        expect(isColor(r, c, grass)).toBe(true);
  });
});
