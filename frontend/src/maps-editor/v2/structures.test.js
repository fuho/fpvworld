import { expect, it } from 'vitest';
import { bridgePlan, foundationPlan } from './structures.js';

it('selects slab for short bridges with zero piers', () => {
  const plan = bridgePlan(
    { a: [-5, 0], b: [5, 0], top: 8 },
    () => 2,
    () => 4,
  );
  expect(plan.type).toBe('slab');
  expect(plan.piers).toEqual([]);
});

it('keeps piers clear of the deepest channel point on medium and long spans', () => {
  const sampleGround = (x) => (Math.abs(x) < 3 ? 0 : 3);
  const sampleWater = () => 4;
  const med = bridgePlan({ a: [-14, 0], b: [14, 0], top: 9 }, sampleGround, sampleWater);
  expect(med.type).toBe('beam');
  for (const u of med.piers) expect(Math.abs(u)).toBeGreaterThanOrEqual(3.5);

  const long = bridgePlan({ a: [-30, 0], b: [30, 0], top: 10 }, sampleGround, sampleWater);
  expect(long.type).toBe('truss');
  expect(long.piers.length).toBeGreaterThan(0);
  for (const u of long.piers) expect(Math.abs(u)).toBeGreaterThanOrEqual(3.5);
});

it('builds simple, stepped, and split-level foundations based on slope exposure', () => {
  const flat = Array(25).fill(10);
  expect(foundationPlan(flat, 10.4, 8, 6).mode).toBe('simple');

  // Slope descending along u from 10.2 to 8.4 (1.8 m exposure)
  const sloped = [];
  for (let a = 0; a < 5; a++) for (let b = 0; b < 5; b++) sloped.push(10.2 - a * 0.45);
  const stepped = foundationPlan(sloped, 10.2, 9, 6);
  expect(stepped.mode).toBe('stepped');
  expect(stepped.blocks.length).toBeGreaterThanOrEqual(2);
  for (const blk of stepped.blocks) {
    expect(blk.top - (blk.bottom + 0.55)).toBeLessThanOrEqual(1.25);
  }

  // Steep slope (3.0 m exposure)
  const steep = [];
  for (let a = 0; a < 5; a++) for (let b = 0; b < 5; b++) steep.push(10.2 - a * 0.75);
  const split = foundationPlan(steep, 10.2, 9, 6);
  expect(split.mode).toBe('split');
  expect(split.lowerStory).toBeTruthy();
});
