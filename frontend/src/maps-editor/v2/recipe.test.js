import { it, expect } from 'vitest';
import { defaults, readRecipe, keyForTerrain, sample, flightDoc, N } from './recipe.js';
import { toTerrainSpec } from '../map-doc.js';
it('saves only controls and strokes and rejects out of bounds data', () => {
  const r = { ...defaults, strokes: [{ layer: 'sand', radius: 8, points: [[3, 5]] }] };
  expect(readRecipe(JSON.stringify(r))).toEqual(r);
  for (const bad of [
    { version: 1 },
    { age: 9.1 },
    { strokes: [{ layer: 'sand', radius: 5, points: [[513, 0]] }] },
    { sites: [{}] },
  ])
    expect(() => readRecipe(JSON.stringify({ ...defaults, ...bad }))).toThrow();
});
it('keeps geology cached across growth, paint and site changes', () => {
  const key = keyForTerrain(defaults);
  expect(
    keyForTerrain({
      ...defaults,
      growth: 0,
      sites: [{ x: 2 }],
      strokes: [{ layer: 'forest' }, { layer: 'rock' }],
    }),
  ).toBe(key);
  for (const change of [{ seed: 77 }, { rain: 2 }, { strokes: [{ layer: 'lower' }] }])
    expect(keyForTerrain({ ...defaults, ...change })).not.toBe(key);
});
it('transfers matched water and ground rows and follows the mesh diagonal', () => {
  const ground = new Float32Array(N * N),
    water = ground.slice();
  ground[1] = 8;
  water[1] = 9;
  expect(sample(ground, -510, 510)).toBe(4);
  const spec = toTerrainSpec(flightDoc({ ground, water }));
  expect(spec.heights.at(1 - N)).toBe(8);
  expect(spec.surface_h.at(1 - N)).toBe(9);
});
it('rejects unknown settlement controls and oversized recipes before the worker', () => {
  const site = { x: -12, y: 14, kind: 'harbor', population: 65, speed: 1, locked: true };
  const read = (changes) =>
    readRecipe(JSON.stringify({ ...defaults, sites: [{ ...site, ...changes }] }));
  expect(read({}).sites[0]).toMatchObject({ style: 'local', reuse: 0.55, radius: 130 });
  for (const bad of [
    { x: 901 },
    { style: 'missing' },
    { kind: 'bad' },
    { radius: 0 },
    { reuse: 1.2 },
    { speed: -1 },
  ]) {
    expect(() => read(bad)).toThrow();
  }
  expect(() => readRecipe(JSON.stringify({ ...defaults, sites: Array(13).fill(site) }))).toThrow();
});

it('round trips compact race gates and rejects malformed geometry', () => {
  const gate = {
    center: [2, 3, 7],
    yaw_rad: 1.2,
    radius_m: 1.2,
    tube_radius_m: 0.095,
    type: 'round',
  };
  const read = (gates) => readRecipe(JSON.stringify({ ...defaults, gates }));
  expect(read([gate]).gates).toEqual([gate]);
  for (const bad of [
    { center: [0, 1] },
    { center: [515, 4, 0] },
    { yaw_rad: null },
    { radius_m: -1 },
    { tube_radius_m: 50 },
  ])
    expect(() => read([{ ...gate, ...bad }])).toThrow();
  expect(() => read(Array(129).fill(gate))).toThrow();
});
