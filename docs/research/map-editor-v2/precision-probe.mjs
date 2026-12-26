// Run from the repository root with Node after installing frontend dependencies.
// Read-only. Uses the local browser generator, without a renderer or browser storage.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import init, { Genesis } from '../../../rust/pkg/fpv_physics.js';
import {
  defaults,
  readRecipe,
  keyForBake,
  attachGrid,
  sample,
  atlasSize,
} from '../../../frontend/src/maps-editor/v2/recipe.js';
import { fitGrid } from '../../../frontend/src/maps-editor/v2/sizing.js';
import { fitMap } from '../../../frontend/src/maps-editor/v2/views.js';

const requireFrontend = createRequire(new URL('../../../frontend/package.json', import.meta.url));
const { OrthographicCamera } = requireFrontend('three');
const wasm = await readFile(new URL('../../../rust/pkg/fpv_physics_bg.wasm', import.meta.url));
await init({ module_or_path: wasm });
console.log('WASM SHA256', createHash('sha256').update(wasm).digest('hex'));

function generate(changes) {
  const recipe = readRecipe(JSON.stringify({ ...defaults, ...changes }));
  const json = keyForBake(recipe);
  const world = new Genesis(json);
  let result;
  try {
    for (let i = 0; recipe.features.water && i < recipe.age; i += 4)
      world.advance(Math.min(4, recipe.age - i));
    world.finish();
    result = world.settle(json);
    const plan = JSON.parse(result.layout());
    return attachGrid(
      {
        ground: result.graded(),
        sites: plan.sites.length,
        roads: plan.roads.length,
        houses: plan.houses.length,
        trees: result.trees().length / 6,
        bridges: plan.roads.flatMap((r) => r.bridges).length,
      },
      recipe,
    );
  } finally {
    result?.free();
    world.free();
  }
}

const baseline = generate({});
console.log('Valley 42, fixed 1024 m square, automatic sites');
console.table(
  [1, 2, 4, 8, 16].map((spacing) => {
    const { grid, sites, roads, houses, bridges, trees } =
      spacing === defaults.spacing ? baseline : generate({ spacing });
    return {
      spacing,
      samples: grid.samples,
      estimatedMiB: grid.mib,
      sites,
      roads,
      bridges,
      houses,
      trees,
    };
  }),
);

console.log('Auto spacing and paint at a requested 1 px/m');
console.table(
  [
    [1024, 1024],
    [2048, 1024],
    [4096, 4096],
    [8192, 4096],
  ].map(([width, depth]) => {
    const g = fitGrid(width, depth);
    const a = atlasSize(g, 1);
    return {
      width: g.width,
      depth: g.depth,
      spacing: g.spacing,
      samples: g.samples,
      atlas: a.width + ' × ' + a.depth,
      nominalPxPerM: a.density,
    };
  }),
);

// Isolate the sculpt operation from channel cutting and road grading.
const dry = { features: { water: false }, placement: 'wilderness' };
const before = generate(dry);
console.log('Single Raise, strength 1, falloff 1, dry wilderness, 4 m spacing');
console.table(
  [
    [0, 0, 1],
    [2, 2, 1],
    [2, 2, 2],
    [2, 2, 3],
    [2, 2, 4],
    [2, 2, 8],
  ].map(([x, y, radius]) => {
    const strokes = [{ layer: 'raise', radius, strength: 1, falloff: 1, points: [[x, y]] }];
    const after = generate({ ...dry, strokes });
    const changed = after.ground.reduce((n, z, i) => n + (z !== before.ground[i]), 0);
    const rise = sample(after.ground, x, y) - sample(before.ground, x, y);
    return { x, y, radius, changed, riseAtClickM: +rise.toFixed(4) };
  }),
);

// Ground polyline in analysis.profile uses 100 equal intervals.
// At grid-aligned y, the underlying terrain is piecewise linear between x vertices.
const { grid, ground } = baseline;
const step = grid.width / 100;
const line = Array.from({ length: 101 }, (_, i) => sample(ground, -grid.width / 2 + i * step, 0));
let worst = { errorM: -1 };
for (let i = 0; i < grid.cols; i++) {
  const x = i * grid.spacing - grid.width / 2;
  const u = (x + grid.width / 2) / step;
  const j = Math.min(99, Math.floor(u));
  const shown = line[j] + (u - j) * (line[j + 1] - line[j]);
  const actual = sample(ground, x, 0);
  const errorM = Math.abs(shown - actual);
  if (errorM > worst.errorM) worst = { x, shown, actual, errorM };
}
console.log('Largest profile error on the east-west centerline', worst);

const camera = new OrthographicCamera();
fitMap(camera, grid, 1200 / 800);
console.log('Map, 1200 × 800 CSS pixels');
console.table(
  [1, 4, 12, 16, 60].map((zoom) => {
    const height = (camera.top - camera.bottom) / zoom;
    const mPerPx = height / 800;
    return {
      zoom,
      height,
      mPerPx,
      pxPerPickStep: 0.1 / mPerPx,
      pxPerCell: grid.spacing / mPerPx,
      cellsTall: height / grid.spacing,
    };
  }),
);
