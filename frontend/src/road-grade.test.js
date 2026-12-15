import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { gradeRoads } from './road-grade.js';
import { createRoadBuilder } from './road-builder.js';
import { makeGroundHSampler } from './world-layout-math.js';
import { ROAD_MAT } from './world-materials.js';
import { gradedMap } from './maps-editor/road-terrain.js';
import { mapDocToWorldPayload } from './maps-editor/send-to-race.js';
import { toTerrainSpec } from './maps-editor/map-doc.js';
import { alderValley } from './maps-editor/alder-valley.js';
import { raceTerrain } from './custom-world.js';

const pts = Array.from({ length: 41 }, (_, i) => [i - 20, 0]);
const road = { dryRuns: [pts], width: 4, bridges: [] };
const slope = {
  width_m: 60, height_m: 40, spacing_m: 2, cols: 31, rows: 21, water_level_m: -30,
  heights: Array.from({ length: 651 }, (_, i) => 2 * Math.floor(i / 31) - 20 + (i % 31) * 0.18),
};

describe('road earthworks', () => {
  it('cuts uphill, fills downhill and preserves terrain beyond the road and in exclusions', () => {
    const original = slope.heights.slice();
    const h = makeGroundHSampler(gradeRoads(slope, [road], { protectedAt: x => x > 16 }));
    const raw = makeGroundHSampler(slope);
    expect(h(0, 2)).toBeCloseTo(h(0, -2));
    expect(h(0, 2)).toBeLessThan(raw(0, 2));
    expect(h(0, -2)).toBeGreaterThan(raw(0, -2));
    expect(h(0, 10)).toEqual(raw(0, 10));
    expect(h(18, 2)).toEqual(raw(18, 2));
    expect(slope.heights).toEqual(original);
  });

  it('keeps both sides of asphalt level with a 1.5% crown even over a steep sidehill', () => {
    const root = new THREE.Group();
    createRoadBuilder({ root, groundH: makeGroundHSampler(slope), colliders: [] }).drawRoad(road, []);
    const pos = root.children.find(m => m.material === ROAD_MAT).geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 3) {
      expect(pos.getY(i)).toEqual(pos.getY(i + 2));
      expect(pos.getY(i + 1) - pos.getY(i)).toBeCloseTo(0.03, 5);
    }
  });

  it('shares Alder preview with export and upgrades old saves in physics row order', () => {
    const doc = alderValley();
    const original = doc.heights.slice();
    const world = mapDocToWorldPayload(doc);
    const preview = toTerrainSpec(gradedMap(doc));
    const legacy = raceTerrain({ ...world, terrain: toTerrainSpec(doc), roadBed: undefined });
    expect(raceTerrain(world)).toBe(world.terrain);
    expect(preview.heights.every((z, i) => Math.abs(z - world.terrain.heights[i]) <= 0.00051 &&
      Math.abs(z - legacy.heights[i]) < 0.00001)).toBe(true);
    expect(doc.heights).toEqual(original);
    expect(preview.heights).not.toEqual(toTerrainSpec(doc).heights);
  });
});
