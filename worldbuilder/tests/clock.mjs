import assert from "node:assert/strict";
import { clock } from "../src/clock.ts";

const young = clock(1.22, 1200);
assert.equal(young.age - young.solid, 20e6);
assert.equal(young.date(1), 1.2e9);
assert.equal(clock(1.2, 1200).position(1.2e9), 1);
const atlas = clock(4.54);
assert.deepEqual(atlas.marks, [4.54e9, 4.44e9, 1e6, 1e5, 1e4, 1000, 100, 0]);
for (const age of [0, 0.02, 0.1, 0.1005, 0.4, 4.54, 10, 30]) {
  const c = clock(age);
  let last = Infinity;
  for (let i = 0; i <= 7000; i++) {
    const x = i / 1000,
      b = c.date(x);
    assert.ok(Number.isFinite(b) && b <= last && b >= 0);
    if (b > 0) assert.ok(Math.abs(c.position(b) - x) < 1e-8);
    last = b;
  }
  assert.equal(last, 0);
  assert.equal(c.date(0), age * 1e9);
  if (!c.solid) continue;
  for (let j = 1; j < 7; j++) {
    // Second order left and right derivatives on the physical axis.
    const h = 1e-5;
    const derivative = (d) =>
      (-3 * c.date(j) + 4 * c.date(j + d) - c.date(j + 2 * d)) / (2 * d);
    const left = derivative(-h),
      right = derivative(h);
    assert.ok(left < 0 && right < 0 && Math.abs(left / right - 1) < 0.00001);
  }
}
console.log(
  "Clock monotonicity, inverse and continuous rates passed for eight ages",
);
