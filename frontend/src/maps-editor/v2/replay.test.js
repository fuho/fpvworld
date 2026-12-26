// Run the checked-in browser generator as well as native Rust unit tests.
import { it, expect, beforeAll } from 'vitest';
import { readFile } from 'node:fs/promises';
import init, { Genesis } from '../../../../rust/pkg/fpv_physics.js';
import { defaults, keyForBake, readRecipe, attachGrid } from './recipe.js';
import { districts } from './districts.js';
import { scenic } from './course.js';
import { preflight } from './preflight.js';

beforeAll(async () => {
  await init({
    module_or_path: await readFile(
      new URL('../../../../rust/pkg/fpv_physics_bg.wasm', import.meta.url),
    ),
  });
});

function replay(changes) {
  const r = readRecipe(JSON.stringify({ ...defaults, ...changes })),
    json = keyForBake(r);
  const world = new Genesis(json);
  let b;
  try {
    world.advance(r.age);
    world.finish();
    b = world.settle(json);
    const bake = attachGrid(
      {
        ground: b.graded(),
        water: world.surface(),
        risk: b.risk(),
        reasons: b.reasons(),
        layers: b.layers(),
        plan: JSON.parse(b.layout()),
      },
      r,
    );
    districts(bake, r);
    return bake;
  } finally {
    b?.free();
    world.free();
  }
}
it('Valley 42 → Island 42 catches the original twelve buried centers', () => {
  const gates = scenic(replay({}));
  const island = replay({ frame: 'island' });
  const report = preflight(island, [], { gates });
  expect(report.issues.filter((s) => s === 'center · terrain')).toHaveLength(12);
  expect(report.canRace).toBe(false);
});
it('Valley 42 uses a stable network and parcels when site order is reversed', () => {
  const sites = replay({}).plan.sites;
  expect(sites).toHaveLength(4);
  const settings = { placement: 'manual', sites, agriculture: 1 };
  const forward = replay(settings).plan;
  const backward = replay({ ...settings, sites: sites.slice().reverse() }).plan;
  expect(forward.houses.length).toBeGreaterThan(0);
  expect(forward.services.hubs).toBeGreaterThan(0);
  expect(structuredClone(forward)).toEqual(backward);
});
it.each([2, 4, 8])(
  'Island 1 at %i m spacing leaves a rectangular wilderness undeveloped',
  (spacing) => {
    const bake = replay({
      seed: 1,
      frame: 'island',
      width: 512,
      depth: 256,
      spacing,
      placement: 'wilderness',
    });
    expect(bake.ground.length).toBe((1 + 512 / spacing) * (1 + 256 / spacing));
    expect(bake.plan.sites).toEqual([]);
    expect(bake.plan.houses).toEqual([]);
    expect(bake.plan.roads).toEqual([]);
  },
);

it('excludes disabled features from the browser generator and flight checks', () => {
  const features = { roads: false, water: false, trees: false, cover: false, gates: false };
  const bare = replay({ features });
  expect(bare.plan.roads).toEqual([]);
  expect(bare.plan.houses).toEqual([]);
  expect(bare.plan.rivers).toEqual([]);
  expect(bare.water.every((h, i) => h < bare.ground[i])).toBe(true);
  const gates = scenic(replay({}));
  expect(gates.length).toBeGreaterThan(1);
  expect(preflight(bare, [], { features, gates }).gates).toEqual([]);
});
