import { expect, it } from 'vitest';
import { scenic } from './course.js';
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
