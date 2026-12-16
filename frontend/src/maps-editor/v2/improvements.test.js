import { fitGrid, describeGrid } from './sizing.js';
import { distantIndices, dirtyTiles } from './detail.js';
import { districts } from './districts.js';
import { it, expect } from 'vitest';
import {
  atlasSize,
  attachGrid,
  defaults,
  readRecipe,
  gridSpec,
  sample,
  flightDoc,
  keyForTerrain,
} from './recipe.js';
import { toTerrainSpec } from '../map-doc.js';
import { census, catchmentMask, estimateCapacity, resize, watershed } from './analysis.js';
import { gateIssue, preflight, resolvedGates } from './preflight.js';
import { canonical } from './projects.js';
import { readSlider } from './controls.js';
const rectangular = { ...defaults, width: 512, depth: 256, spacing: 8 };
function fixture() {
  const grid = gridSpec(rectangular),
    ground = new Float32Array(grid.samples);
  return attachGrid(
    {
      ground,
      water: ground.map(() => -1),
      layers: new Float32Array(grid.samples * 8),
      plan: { tunnels: [], roads: [] },
    },
    rectangular,
  );
}
const gate = { type: 'round', center: [0, 0, 3], radius_m: 1.6, tube_radius_m: 0.1, yaw_rad: 0 };
it('validates revisions, migrates v2 placement and reports indexed staging errors', () => {
  const legacy = { version: 2, seed: 42, sites: [], rain: 0.4 };
  expect(readRecipe(JSON.stringify(legacy))).toMatchObject({
    placement: 'automatic',
    flow: 0.4,
    width: 1024,
  });
  expect(readRecipe(JSON.stringify({ ...defaults, placement: 'manual' })).placement).toBe('manual');
  expect(() => readRecipe(JSON.stringify({ ...defaults, gates: [gate, {}] }))).toThrow('gates[1]');
  expect(() => readRecipe(JSON.stringify({ ...defaults, generator: 999 }))).toThrow('generator');
  expect(canonical({ z: 1, b: [{ z: 1, a: 2 }] })).toEqual({ b: [{ a: 2, z: 1 }], z: 1 });
});
it('keeps rectangle corners and triangle interpolation aligned in both row orders', () => {
  const b = fixture(),
    { cols: n, samples } = b.grid;
  for (const [i, v] of [
    [0, 1],
    [n - 1, 2],
    [samples - n, 3],
    [samples - 1, 4],
    [1, 8],
    [n, 16],
  ])
    b.ground[i] = v;
  b.water.set(b.ground);
  const corners = [
    [-256, 128],
    [256, 128],
    [-256, -128],
    [256, -128],
  ];
  expect(corners.map((p) => sample(b.ground, ...p))).toEqual([1, 2, 3, 4]);
  expect(sample(b.ground, -254, 126)).toBe(6.5);
  expect(sample(b.ground, -250, 122)).toBe(6);
  const spec = toTerrainSpec(flightDoc(b));
  expect([
    spec.heights[0],
    spec.surface_h[n - 1],
    spec.heights.at(-n),
    spec.surface_h.at(-1),
  ]).toEqual([3, 4, 1, 2]);
  expect(gridSpec({ ...defaults, spacing: 2 }).cols).toBe(513);
  expect(gridSpec({ ...defaults, width: 4096, depth: 4096, spacing: 2 }).valid).toBe(false);
});
it('previews anchored cropping and preserves the source', () => {
  const r = {
    ...defaults,
    gates: [gate],
    strokes: [{ layer: 'sand', radius: 1, points: [[3, 497]] }],
  };
  const { next, lost } = resize(r, { depth: 256 }, 'North');
  expect(lost).toEqual(['gate 1']);
  expect(next.strokes[0].points[0]).toEqual([3, 113]);
  expect(gate.center).toEqual([0, 0, 3]);
});
it('rejects rim and approach collisions and recognizes a clear interior under rock', () => {
  const b = fixture(),
    box = { type: 'box', center: [1.71, 0, 3], half: [0.1, 0.2, 0.1], yaw: 0 };
  expect(gateIssue(b, [box], gate)).toContain('rim');
  expect(gateIssue(b, [{ ...box, center: [0, -3, 3] }], gate)).toContain('approach');
  b.ground.fill(20);
  expect(gateIssue(b, [], gate)).toContain('center');
  b.plan.tunnels.push({
    axis: [0, 1],
    entry: [0, -10, 0],
    exit: [0, 10, 0],
    length: 20,
    radius: 4.4,
    clearance: 6.4,
  });
  expect(gateIssue(b, [], gate)).toBeUndefined();
  expect(resolvedGates(b, [{ ...gate, anchor: 'terrain', offset: 3 }])[0].center[2]).toBe(23);
  const r = preflight(b, [], {
    spawn: { x: 50, y: 0, yaw_rad: 0 },
    gates: [gate, { ...gate, center: [40, 0, 3] }],
  });
  expect(r.blocked).toBeUndefined();
  expect(r.canRace).toBe(false);
});
it('reconciles multi-unit demand and the logarithmic range', () => {
  const mix = [...Array(80).fill({ units: 1 }), ...Array(20).fill({ units: 12 })];
  expect(census({ population: 1000 }, mix, defaults)).toMatchObject({
    occupied: 400,
    needed: 422,
    capacity: 760,
    unmet: 240,
    missing: 102,
  });
  expect(
    [0, 250, 500, 750, 1000].map((value) => readSlider({ value, dataset: { key: 'population' } })),
  ).toEqual([1, 10, 100, 1000, 10000]);
});
it('traces upstream area, separates forcing and skips hidden strokes', () => {
  const b = fixture();
  b.receivers = Uint32Array.from(b.ground, (_, i) => (i < b.grid.cols ? i : i - b.grid.cols));
  expect(watershed(b, 0, 0)).toMatchObject({ area: 16.5 * 64, outlet: 'North 32' });
  expect(keyForTerrain(defaults, true)).toBe(keyForTerrain({ ...defaults, flow: 0 }, true));
  expect(keyForTerrain(defaults)).not.toBe(keyForTerrain({ ...defaults, flow: 0 }));
  expect(keyForTerrain(defaults)).toBe(
    keyForTerrain({ ...defaults, strokes: [{ layer: 'raise', hidden: true }] }),
  );
});
it('makes physical paint explicit and verifies a portable course against its world', async () => {
  const { surfaceZones, layoutKey } = await import('./recipe.js');
  const { portable, importFile } = await import('./projects.js');
  const s = { layer: 'gravel', points: [[3, 5]], radius: 4 };
  expect(surfaceZones([s])).toHaveLength(0);
  expect([...surfaceZones([{ ...s, physical: true }])]).toEqual([3, 5, 4, 2]);
  expect(layoutKey({ ...defaults, strokes: [s] })).toBe(layoutKey(defaults));
  expect(layoutKey({ ...defaults, strokes: [{ ...s, clearCover: true }] })).not.toBe(
    layoutKey(defaults),
  );
  const r = { ...defaults, gates: [gate], strokes: [s] };
  const bundle = await portable(r);
  expect(await importFile(JSON.stringify(bundle))).toEqual(r);
  bundle.world.seed = 1;
  await expect(importFile(JSON.stringify(bundle))).rejects.toThrow('checksum');
});

it('measures civic access across a span only while the bridge connects both roads', () => {
  const bake = fixture();
  const a = [-32, 0],
    b = [32, 0];
  const road = {
    runs: [
      [[-56, 0], a],
      [b, [56, 0]],
    ],
    bridges: [{ a, b }],
  };
  const site = { id: 'a', population: 20, x: -56, y: 0, radius: 100, style: 'local' };
  const houses = [-56, -32, 56].map((x, seed) => ({
    seed,
    center: [x, 12],
    access: [
      [x, 8],
      [x, 0],
    ],
    owner: 'a',
  }));
  Object.assign(bake.plan, { sites: [site], houses, roads: [road] });
  districts(bake, defaults);
  expect(houses[2].serviceDistance).toBe(112);
  expect(bake.plan.services.served).toBe(3);
  road.bridges = [];
  districts(bake, defaults);
  expect(bake.plan.services.served).toBe(2);
  expect(houses[2].serviceDistance).toBe(Infinity);
});
it('checks the actual race pad independently from a clear free flight street', () => {
  const b = fixture();
  b.plan.houses = [];
  b.plan.roads = [
    {
      runs: [
        [
          [24, 0],
          [24, 8],
          [24, 16],
          [24, 24],
        ],
      ],
      bridges: [],
    },
  ];
  const low = { type: 'box', center: [0, -6, 0.24], half: [0.3, 0.3, 0.2], yaw: 0 };
  const report = preflight(b, [low], { gates: [gate, { ...gate, center: [0, 26, 3] }] });
  expect(report.issues).toEqual([null, null]);
  expect(report.raceBlocked).toBe('collider');
  expect(report.blocked).toBeUndefined();
  expect(report.canRace).toBe(false);
});
it('stitches a simplified patch to every border sample and keeps wet patches detailed', () => {
  const b = fixture(),
    n = b.grid.cols;
  b.bed = b.ground.slice();
  const far = distantIndices(b, 0, 0, 4);
  expect(far).toHaveLength(48);
  for (let i = 0; i < 5; i++) {
    for (const p of [i, 4 * n + i, i * n, i * n + 4]) expect(far).toContain(p);
  }
  for (let i = 0; i < far.length; i += 3) {
    const [a, c, d] = far.slice(i, i + 3);
    expect(
      ((c % n) - (a % n)) * (Math.floor(d / n) - Math.floor(a / n)) -
        ((d % n) - (a % n)) * (Math.floor(c / n) - Math.floor(a / n)),
    ).toBeLessThan(0);
  }
  b.water[n] = 0.5;
  expect(distantIndices(b, 0, 0, 4)).toHaveLength(96);
  expect(distantIndices(b, 30, 62, 4)).toHaveLength(24);
});
it('clips dirty atlas uploads to the correct edge and inverts the destination row', () => {
  const c = { width: 1024, height: 512 };
  expect(dirtyTiles({ points: [[-255, 127]], radius: 2 }, rectangular, c)).toEqual({
    left: 0,
    top: 0,
    w: 64,
    h: 64,
    dstY: 448,
  });
  expect(dirtyTiles({ points: [[255, -127]], radius: 2 }, rectangular, c)).toEqual({
    left: 960,
    top: 448,
    w: 64,
    h: 64,
    dstY: 0,
  });
});

it('guards watershed cycles, builds catchment mask, and discounts roadless capacity', () => {
  const b = fixture();
  const n = b.grid.cols;
  // Create a deliberate receiver cycle at row 2, cols 10<->11
  b.receivers = Uint32Array.from(b.ground, (_, i) => i);
  b.receivers[n * 2 + 10] = n * 2 + 11;
  b.receivers[n * 2 + 11] = n * 2 + 10;
  b.receivers[n * 2 + 9] = n * 2 + 10;
  const w = watershed(b, (10 - (n - 1) / 2) * 8, ((b.grid.rows - 1) / 2 - 2) * 8);
  expect(w.path.length).toBe(2);
  expect(w.upstream).toContain(n * 2 + 9);
  expect(w.length).toBe(8);
  const mask = catchmentMask(b.grid, w.upstream);
  expect(mask[n * 2 + 9]).toBe(255);
  expect(mask[0]).toBe(0);

  // Broad flat suitable site vs steep/roadless site
  const broad = fixture();
  for (let i = 0; i < broad.grid.samples; i++) broad.layers[i * 8 + 4] = 0.8;
  broad.plan.roads = [
    {
      runs: [
        [
          [-60, 0],
          [60, 0],
        ],
      ],
    },
  ];
  const flatCap = estimateCapacity(broad, { x: 0, y: 0, radius: 100, units: 2 });
  const steep = fixture();
  for (let i = 0; i < steep.grid.samples; i++) {
    const x = (i % steep.grid.cols) * steep.grid.spacing - steep.grid.width / 2;
    steep.layers[i * 8 + 4] = Math.abs(x) < 20 ? 0.8 : 0;
  }
  steep.plan.roads = [
    {
      runs: [
        [
          [-60, 0],
          [60, 0],
        ],
      ],
    },
  ];
  const steepCap = estimateCapacity(steep, { x: 0, y: 0, radius: 100, units: 2 });
  expect(flatCap).toBeGreaterThan(steepCap);
});

it('fits actual work instead of limiting the land area', () => {
  for (const [width, depth, spacing] of [
    [1024, 1024, 4],
    [257, 257, 1],
    [4096, 4096, 8],
    [5000, 5000, 10],
    [8192, 8192, 16],
    [10000, 5000, 10],
  ]) {
    const g = fitGrid(width, depth);
    expect(g).toMatchObject({ width, depth, spacing, valid: true });
    const saved = { ...defaults, width, depth, spacing };
    expect(readRecipe(JSON.stringify(saved))).toEqual(saved);
  }
  expect(fitGrid(4096, 4096, '4')).toMatchObject({ spacing: 4, valid: true });
  expect(fitGrid(4096, 4096, '2')).toMatchObject({ spacing: 8, adjusted: true });
  expect(fitGrid(2560, 2048, '4')).toMatchObject({ spacing: 4, valid: true });
  expect(fitGrid(4097, 2111, '8')).toMatchObject({ width: 4104, depth: 2112, spacing: 8 });
  expect(describeGrid(fitGrid(4097, 2111, '8'), 4097, 2111)).toContain('Rounded up');
  expect(fitGrid(1000000000, 1000000000).error).toBeTruthy();
  expect(fitGrid(0, 512).error).toBeTruthy();
  expect(() => readRecipe(JSON.stringify({ ...defaults, width: 4097 }))).toThrow('terrain grid');
});
it('keeps large paint atlases within texture bounds independently of terrain spacing', () => {
  const size = atlasSize({ width: 10000, depth: 5000 }, 2);
  expect(size).toMatchObject({ width: 4096, depth: 2048 });
  expect(atlasSize(defaults, 2)).toMatchObject({ width: 2048, depth: 2048 });
  expect(
    gridSpec({ ...defaults, width: 8192, depth: 8192, spacing: 16, brushResolution: 2 }).mib,
  ).toBeLessThan(500);
});
