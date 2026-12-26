import { expect, it } from 'vitest';
import * as T from 'three';
import { defaults, limits, readRecipe, keyForTerrain, surfaceZones } from './recipe.js';
import { parameters, tools } from './parameters.js';
import { TerrainControls, dragAction } from './navigation.js';
import { waters } from './water.js';
import { brushFootprint, brushSampleKind } from './footprint.js';
import { findArrival, arrivalInput } from '../../truck-arrival.js';

it('documents every slider using its actual bounds and reset', () => {
  for (const [key, bounds] of Object.entries({ ...limits, ...tools })) {
    const p = parameters[key];
    expect(p, key).toBeDefined();
    expect(p.bounds).toEqual(bounds);
    expect(p.initial).toBeGreaterThanOrEqual(bounds[0]);
    expect(p.initial).toBeLessThanOrEqual(bounds[1]);
    expect(p.help).toContain(p.hint);
    expect(p.docs.length).toBeGreaterThan(25);
  }
  expect(() => readRecipe(JSON.stringify({ ...defaults, site_density: 0 }))).toThrow();
  for (const key of ['basin_east', 'basin_north', 'basin_size']) {
    expect(keyForTerrain({ ...defaults, [key]: 2 })).not.toBe(keyForTerrain(defaults));
  }
  expect(keyForTerrain({ ...defaults, settlement_seed: 7 })).toBe(keyForTerrain(defaults));
});
it.each([true, false])(
  'keeps grabbed off-center terrain under cursor during zoom, pan and orbit (map=%s)',
  (map) => {
    const c = map
      ? new T.OrthographicCamera(-50, 50, 50, -50, 0.01, 500)
      : new T.PerspectiveCamera(60, 1, 0.01, 500);
    c.position.set(0, 40, 40);
    const ctrl = Object.assign(Object.create(TerrainControls.prototype), {
      object: c,
      canvas: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 400, height: 400 }) },
      target: new T.Vector3(),
      minZoom: 0.5,
      maxZoom: 10,
      minDistance: 1,
      maxDistance: 300,
      maxPolarAngle: 1.55,
    });
    ctrl.update();
    ctrl.pivot = new T.Vector3(11, 7, -4);
    const read = () => {
      const p = ctrl.pivot.clone().project(c);
      return new T.Vector2((p.x + 1) * 200, (1 - p.y) * 200);
    };
    const original = read();
    ctrl.zoom(0.57, ctrl.pivot);
    expect(read().distanceTo(original)).toBeLessThan(0.001);
    const moved = original.add(new T.Vector2(35, 52));
    const altitude = c.position.y;
    ctrl.pan(moved, ctrl.pivot);
    expect(c.position.y).toBeCloseTo(altitude);
    ctrl.orbit(32, 16);
    expect(read().distanceTo(moved)).toBeLessThan(0.001);
  },
);
it('uses one water surface even where two reaches and standing water meet', () => {
  const grid = { width: 4, depth: 4, cols: 3, rows: 3, spacing: 2 };
  const rivers = [
    [
      [0, 2, 1, 1],
      [0, 0, 1, 2],
    ],
    [
      [-2, 0, 1, 1],
      [0, 0, 1, 2],
    ],
  ];
  const { lake } = waters(
    {
      grid,
      plan: { rivers },
      water: new Float32Array(9).fill(1),
      ground: new Float32Array(9),
      lakes: new Float32Array(9).fill(1),
    },
    { frame: 'valley' },
  );
  const geo = lake.children.at(-1).geometry;
  expect(geo.attributes.position.count).toBe(9);
  expect(geo.index.count).toBe(24);
  expect(geo.attributes.stream.getY(4)).toBeGreaterThan(0);
  expect(geo.attributes.stream.getZ(4)).toBeGreaterThan(0);
  geo.dispose();
});
it('starts the truck off-screen, prefers roads, falls back on dry ground and rejects submerged routes', () => {
  const c = new T.PerspectiveCamera(55, 1, 0.1, 300);
  c.position.set(0, 3, 0);
  const sim = { sample_height: () => 0, sample_water: () => -1 };
  const roads = [{ width: 7, runs: [Array.from({ length: 13 }, (_, i) => [i * 3 - 18, 15])] }];
  const find = () =>
    findArrival({ x: 0, y: 0 }, c, { width_m: 256, height_m: 256 }, roads, [], sim);
  const route = find();
  expect(route.road).toBe(true);
  expect(Math.abs(new T.Vector3(route.start[0], 1, -route.start[1]).project(c).x)).toBeGreaterThan(
    1,
  );
  expect(
    arrivalInput(
      route,
      { position: route.start, yaw_rad: route.yaw, forward_speed_m_s: 0 },
      0.016,
    )[0],
  ).toBeGreaterThan(0);
  expect(arrivalInput(route, { position: route.end, yaw_rad: route.yaw }, 0.016)).toBeNull();
  roads.length = 0;
  expect(find().road).toBe(false);
  sim.sample_water = () => 1;
  expect(find()).toBeUndefined();
});
it('preserves road grip and lets explicit traction paint override a junction', () => {
  const road = (width, surface) => ({ width, spec: { surface }, runs: [[[0, 0]]] });
  expect([
    ...surfaceZones(
      [{ physical: true, layer: 'mud', radius: 2, points: [[0, 0]] }],
      [road(8, 'asphalt'), road(4, 'gravel')],
    ),
  ]).toEqual([0, 0, 2, 2, 0, 0, 4, 1, 0, 0, 2, 4]);
});

it.each([
  ['Maps', 'pan', 'orbit', 'pan'],
  ['Trackpad', 'orbit', 'orbit', 'pan'],
  ['Blender', 'orbit', 'orbit', 'pan'],
  ['CAD', 'pan', 'pan', 'orbit'],
])(
  'supports %s navigation with and without a middle button',
  (preset, primary, middle, shifted) => {
    const action = (button, shiftKey = false, altKey = false, navigate = true) =>
      dragAction(preset, { button, shiftKey, altKey }, navigate);
    expect(action(0)).toBe(primary);
    expect(action(1)).toBe(middle);
    expect(action(1, true)).toBe(shifted);
    expect(action(0, true)).toBe(shifted);
    expect(action(0, false, false, false)).toBeUndefined();
    expect(action(0, false, true, false)).toBe('orbit');
    expect(action(2, false, false, false)).toBe('pan');
  },
);

it('classifies and previews effective brush sample footprints before commit', () => {
  const grid = { width: 1024, depth: 1024, spacing: 4, cols: 257, rows: 257 };

  // 1. Cell-center dab with radius <= spacing / sqrt(2) hits 0 vertices.
  const cellCenter = brushFootprint(grid, 2, 2, 2.5, { layer: 'raise', strength: 1, falloff: 1 });
  expect(cellCenter.kind).toBe('sculpt');
  expect(cellCenter.covered).toBe(0);
  expect(cellCenter.zeroCoverage).toBe(true);
  expect(cellCenter.label).toContain('0 grid samples');
  expect(cellCenter.label).toContain(String(cellCenter.minGuaranteedRadiusM));

  // 2. Exact-vertex dab with small radius covers 1 vertex at full weight.
  const exactVertex = brushFootprint(grid, 0, 0, 2, { layer: 'raise', strength: 1, falloff: 1 });
  expect(exactVertex.covered).toBe(1);
  expect(exactVertex.zeroCoverage).toBe(false);
  expect(exactVertex.maxWeight).toBeCloseTo(1, 6);
  expect(exactVertex.peakDeltaM).toBeCloseTo(6, 6);
  expect(exactVertex.nominalPeakM).toBeCloseTo(6, 6);

  // 3. Near-edge dab shows attenuated peak vs nominal peak.
  const nearEdge = brushFootprint(grid, 2, 2, 3, { layer: 'raise', strength: 1, falloff: 1 });
  expect(nearEdge.covered).toBeGreaterThan(0);
  expect(nearEdge.peakDeltaM).toBeLessThan(0.2);
  expect(nearEdge.nominalPeakM).toBeCloseTo(6, 6);
  expect(nearEdge.label).toContain('nominal +6.00 m');

  // 4. Standard 18 m brush on 4 m grid covers many vertices.
  const stdBrush = brushFootprint(grid, 10, -14, 18, { layer: 'forest', strength: 0.8, falloff: 1 });
  expect(stdBrush.kind).toBe('mask');
  expect(stdBrush.covered).toBeGreaterThan(50);
  expect(stdBrush.zeroCoverage).toBe(false);

  // 5. Color-atlas-only paint never flags 0 grid samples; physical traction paint does sample grid.
  expect(brushSampleKind('meadow', { physical: false, clearCover: false })).toBe('paint');
  expect(brushSampleKind('mud', { physical: true, clearCover: false })).toBe('mask');
  const paintAtlas = brushFootprint(grid, 2, 2, 1, { layer: 'meadow', physical: false });
  expect(paintAtlas.kind).toBe('paint');
  expect(paintAtlas.zeroCoverage).toBe(false);
});
