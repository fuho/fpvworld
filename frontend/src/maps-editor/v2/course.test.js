import { expect, it } from 'vitest';
import { legs, optimizeOrder, scenic } from './course.js';
import { defaults, N, readRecipe } from './recipe.js';

it('routes inside a graded bore and between bridge piers', () => {
  const tunnel = { entry: [-120, 0, 10], exit: [-20, 0, 15], length: 100, axis: [1, 0] };
  const bridge = { a: [10, 0], b: [50, 0], top: 6 };
  const ground = new Float32Array(N * N);
  const gates = scenic({
    ground,
    water: ground.map(() => 2),
    plan: { rivers: [], roads: [{ bridges: [bridge] }], tunnels: [tunnel] },
  });
  expect(gates.some((g) => g.center[0] === -70 && Math.abs(g.center[2] - 15.1) < 0.01)).toBe(true);
  expect(
    gates.some((g) => g.center[0] === 20 && g.center[1] === 0 && g.center[2] + g.radius_m < 5.5),
  ).toBe(true);
  expect(readRecipe(JSON.stringify({ ...defaults, gates })).gates).toEqual(gates);
});

it('keeps the deck top and pier caps below flight height in physics space', async () => {
  const { solidBox } = await import('./scenery.js');
  const top = 18.7,
    yaw = 2.356;
  const pier = solidBox(60, 264, top - 1.2, 1.13, 1.6, 6.6, yaw);
  const deck = solidBox(60, 264, top - 0.24, 56, 0.48, 7.6, yaw);
  expect(pier.half).toEqual([0.565, 3.3, 0.8]);
  expect(pier.center[2] + pier.half[2]).toBeLessThan(top);
  expect(deck.center[2] + deck.half[2]).toBeCloseTo(top);
  expect(deck.half[1]).toBe(3.8);
});

it('flags tight hairpins, steep climbs, and long transfers in legs()', () => {
  const g0 = { center: [0, 0, 5], yaw_rad: 0, radius_m: 1.6, tube_radius_m: 0.1, type: 'round' };
  const hairpin = { ...g0, center: [0, 15, 5], yaw_rad: Math.PI };
  const aligned = { ...g0, center: [0, -5, 5], yaw_rad: 0 };
  const steep = { ...g0, center: [0, 5, 20], yaw_rad: 0 };
  const far = { ...g0, center: [0, 205, 20], yaw_rad: 0 };
  const result = legs([g0, hairpin, aligned, steep, far]);
  expect(result).toHaveLength(4);
  expect(result[0].flag).toContain('turn');
  expect(result[2].flag).toContain('steep climb');
  expect(result[3].flag).toContain('long transfer');
});

it('optimizeOrder keeps gate 0 and locked gates fixed, groups feature triples, and is deterministic', () => {
  const ground = new Float32Array(N * N);
  const bake = { ground, water: ground.map(() => -1) };
  const mk = (x, y, yaw = 0, locked = false) => ({
    center: [x, y, 4],
    yaw_rad: yaw,
    radius_m: 1.6,
    tube_radius_m: 0.1,
    type: 'round',
    locked,
  });
  const triple = [mk(40, 20, 0), mk(40, 40, 0), mk(40, 60, 0)];
  const locked = mk(-30, 80, 0, true);
  const gates = [mk(0, 0, 0), mk(80, 80, 0), ...triple, locked, mk(10, 10, 0)];
  const a = optimizeOrder(bake, gates);
  const b = optimizeOrder(bake, gates);
  expect(a).toEqual(b);
  expect(a.gates[0].center).toEqual([0, 0, 4]);
  expect(a.gates[5].center).toEqual([-30, 80, 4]);
  expect(a.after).toBeLessThan(a.before);
  // Feature triple remains contiguous
  const tIdx = a.gates.findIndex((g) => g.center[0] === 40);
  expect(a.gates.slice(tIdx, tIdx + 3).map((g) => g.center[1])).toEqual([20, 40, 60]);
});
