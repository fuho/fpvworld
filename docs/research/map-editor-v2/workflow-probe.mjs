// Run with Node from the checkout after installing frontend dependencies.
// Uses the same WASM package as Studio. Prints observations, never saves a world.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import init, { Genesis } from '../../../rust/pkg/fpv_physics.js';
import {
  defaults,
  readRecipe,
  keyForBake,
  sample,
} from '../../../frontend/src/maps-editor/v2/recipe.js';
import { scenic } from '../../../frontend/src/maps-editor/v2/course.js';

const wasm = await readFile(
  new URL('../../../rust/pkg/fpv_physics_bg.wasm', import.meta.url),
);
await init({ module_or_path: wasm });
console.log('WASM SHA256', createHash('sha256').update(wasm).digest('hex'));

function generate(changes = {}) {
  const recipe = readRecipe(JSON.stringify({ ...defaults, ...changes }));
  const json = keyForBake(recipe);
  const world = new Genesis(json);
  let bake;
  try {
    for (let i = 0; i < recipe.age; i += 4)
      world.advance(Math.min(4, recipe.age - i));
    world.finish();
    bake = world.settle(json);
    const ground = bake.graded(),
      water = world.surface(),
      original = world.heights();
    // Same dry-bank adjustment as genesis.worker.js
    for (let i = 0; i < water.length; i++) {
      if (water[i] <= original[i])
        water[i] = Math.min(water[i], ground[i] - 0.01);
    }
    return {
      ground,
      water,
      layers: bake.layers(),
      trees: bake.trees().length / 6,
      plan: JSON.parse(bake.layout()),
    };
  } finally {
    bake?.free();
    world.free();
  }
}
function counts(
  name,
  { trees, plan: { sites, houses, roads, rivers, tunnels } },
) {
  return {
    name,
    sites: sites.length,
    houses: houses.length,
    roads: roads.length,
    bridges: roads.flatMap((r) => r.bridges).length,
    tunnels: tunnels.length,
    trees,
    rivers: rivers.length,
  };
}
const valley = generate();
const { sites } = valley.plan;
const gates = scenic(valley);
assert.deepEqual(generate({ sites, gates }), valley);
console.log('Explicit sites and scenic gates reproduce baseline bake');
console.table([
  counts('valley 42', valley),
  counts('reverse sites', generate({ sites: [...sites].reverse() })),
  counts('growth 0', generate({ growth: 0 })),
  counts('rain 0', generate({ rain: 0 })),
  counts('forest 0', generate({ forest: 0 })),
  counts(
    'no-build on all centers',
    generate({
      sites,
      strokes: [
        { layer: 'no-build', radius: 24, points: sites.map((s) => [s.x, s.y]) },
      ],
    }),
  ),
  counts('island 1', generate({ frame: 'island', seed: 1 })),
  counts('continental 42', generate({ frame: 'continental' })),
]);
const suitability = valley.layers.filter((_, i) => i % 8 === 4);
// Default sites are villages centered exactly on grid vertices.
const populations = [5, 25, 50, 100, 150, 200, 220];
console.table(
  populations.map((population) => {
    const result = generate({
      sites: sites.map((s) => ({ ...s, population })),
    });
    const demand = sites.map((s) => {
      const fit = sample(suitability, s.x, s.y);
      return Math.floor(
        population * Math.min(1, defaults.growth * (0.32 + fit)) * 0.22,
      );
    });
    return {
      perSite: population,
      villageHouseDemand: demand.reduce((a, b) => a + b, 0),
      placed: result.plan.houses.length,
      fullyWealthy: result.plan.houses.filter((h) => h.wealth === 1).length,
    };
  }),
);
// This is a center-point screen for open-air gates, not a tunnel or clearance solver.
function submergedOrBuried(world) {
  return gates.flatMap(({ center: [x, y, z] }, i) =>
    z <= Math.max(sample(world.ground, x, y), sample(world.water, x, y))
      ? [i + 1]
      : [],
  );
}
const [x, y] = gates[0].center;
for (const changes of [
  {},
  { strokes: [{ layer: 'raise', radius: 30, points: [[x, y]] }] },
  { frame: 'island', suggest: true },
  { seed: 43 },
  { uplift: 2 },
]) {
  const world = generate({ ...changes, gates });
  console.log(
    JSON.stringify(changes),
    'of',
    gates.length,
    'gates, centers at/below ground or water',
    submergedOrBuried(world),
    'tunnels',
    world.plan.tunnels.length,
  );
}
const distances = gates
  .slice(1)
  .map(({ center: [x, y] }, i) =>
    Math.hypot(x - gates[i].center[0], y - gates[i].center[1]),
  );
console.log(
  'Horizontal distances between successive gates (m)',
  distances.map((d) => Math.round(d)),
);
const middle = valley.plan.roads
  .filter((r) => r.width === 7)
  .flatMap((r) => r.runs.flat())
  .find(([x, y]) => sites.every((s) => Math.hypot(s.x - x, s.y - y) > 150));
if (middle) {
  const masked = generate({
    sites,
    strokes: [{ layer: 'no-build', radius: 24, points: [middle] }],
  });
  console.log(
    'Trunk inside no-build at',
    middle,
    'persists',
    masked.plan.roads.some(
      (r) =>
        r.width === 7 &&
        r.runs.flat().some(([x, y]) => x === middle[0] && y === middle[1]),
    ),
  );
}
