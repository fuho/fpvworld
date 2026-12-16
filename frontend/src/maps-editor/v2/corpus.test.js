import { afterAll, beforeAll, expect, it } from 'vitest';
import { readFile, writeFile } from 'node:fs/promises';
import init, { Genesis } from '../../../../rust/pkg/fpv_physics.js';
import { attachGrid, defaults, keyForBake, readRecipe } from './recipe.js';
import { districts } from './districts.js';
import { scenic } from './course.js';
import { preflight } from './preflight.js';

const summary = [];

beforeAll(async () => {
  await init({
    module_or_path: await readFile(
      new URL('../../../../rust/pkg/fpv_physics_bg.wasm', import.meta.url),
    ),
  });
});

afterAll(async () => {
  if (process.env.CORPUS_OUT) {
    await writeFile(process.env.CORPUS_OUT, JSON.stringify(summary, null, 2) + '\n');
  }
});

function fnvHash(arrays, text) {
  let h = 2166136261;
  for (const arr of arrays) {
    const view = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
    for (let i = 0; i < view.length; i += 17) h = Math.imul(h ^ view[i], 16777619);
  }
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0).toString(16);
}

function runCase(changes) {
  const r = readRecipe(JSON.stringify({ ...defaults, ...changes }));
  const json = keyForBake(r);
  const t0 = performance.now();
  const world = new Genesis(json);
  let b;
  try {
    world.advance(r.age);
    world.finish();
    b = world.settle(json);
    const ground = b.graded();
    const water = world.surface();
    const risk = b.risk();
    const reasons = b.reasons();
    const layers = b.layers();
    const trees = b.trees();
    const cover = b.cover();
    const layoutJson = b.layout();
    const plan = JSON.parse(layoutJson);
    const bake = attachGrid({ ground, water, risk, reasons, layers, plan }, r);
    districts(bake, r);
    const ms = Math.round((performance.now() - t0) * 100) / 100;
    const arrayBytes = [ground, water, risk, reasons, layers, trees, cover].reduce(
      (sum, a) => sum + a.byteLength,
      0,
    );
    const gates = scenic(bake);
    const report = preflight(bake, [], { gates });
    const conflicts = report.issues.filter(Boolean).length;
    const firstConflict = report.issues.find(Boolean) ?? null;
    const finite =
      ground.every(Number.isFinite) &&
      water.every(Number.isFinite) &&
      layers.every(Number.isFinite);
    const bridges = plan.roads.reduce((n, road) => n + road.bridges.length, 0);
    return {
      finite,
      ms,
      arrayBytes,
      houses: plan.houses.length,
      roads: plan.roads.length,
      bridges,
      tunnels: plan.tunnels.length,
      culverts: plan.culverts?.length ?? 0,
      walls: plan.walls?.length ?? 0,
      conflicts,
      firstConflict,
      hash: fnvHash([ground, water], layoutJson),
      bake,
    };
  } finally {
    b?.free();
    world.free();
  }
}

const cases = [];
for (const seed of process.env.CORPUS_FULL ? [1, 7, 42, 1234] : [1, 7, 42]) {
  for (const frame of ['valley', 'island', 'continental']) {
    cases.push({ name: `${frame}-${seed}`, edits: 'none', changes: { seed, frame } });
  }
}
cases.push({
  name: 'rect-2048x1024-8m-42',
  edits: 'none',
  changes: { seed: 42, frame: 'valley', width: 2048, depth: 1024, spacing: 8 },
});
if (process.env.CORPUS_FULL) {
  cases.push({
    name: 'dense-512x512-2m-42',
    edits: 'none',
    changes: { seed: 42, frame: 'valley', width: 512, depth: 512, spacing: 2 },
  });
}

it.each(cases)('corpus $name stays finite, deterministic, and within invariants', (entry) => {
  const first = runCase(entry.changes);
  const label = `seed=${entry.changes.seed} frame=${entry.changes.frame} edits=${entry.edits} firstConflict=${first.firstConflict}`;
  expect(first.finite, label).toBe(true);
  if (first.roads > 0) expect(first.bake.plan.sites.length, label).toBeGreaterThan(0);
  for (const road of first.bake.plan.roads) {
    for (const br of road.bridges) {
      const mx = (br.a[0] + br.b[0]) * 0.5;
      const my = (br.a[1] + br.b[1]) * 0.5;
      expect(br.top, label).toBeGreaterThan(first.bake.sea ?? -999);
      expect(Number.isFinite(mx + my), label).toBe(true);
    }
  }
  const second = runCase(entry.changes);
  expect(second.hash, `non-deterministic ${label}`).toBe(first.hash);
  summary.push({
    name: entry.name,
    seed: entry.changes.seed,
    frame: entry.changes.frame,
    edits: entry.edits,
    ms: first.ms,
    arrayBytes: first.arrayBytes,
    houses: first.houses,
    roads: first.roads,
    bridges: first.bridges,
    tunnels: first.tunnels,
    culverts: first.culverts,
    walls: first.walls,
    conflicts: first.conflicts,
    firstConflict: first.firstConflict,
    hash: first.hash,
  });
});

it('corpus edit sequence (sculpt + no-build + reversed sites) is deterministic', () => {
  const base = runCase({ seed: 42, frame: 'valley' });
  const sites = base.bake.plan.sites.slice().reverse();
  const changes = {
    seed: 42,
    frame: 'valley',
    placement: 'manual',
    sites,
    strokes: [
      { layer: 'raise', radius: 24, points: [[0, 0]], strength: 1, falloff: 1 },
      { layer: 'no-build', radius: 30, points: [[40, 40]] },
    ],
  };
  const a = runCase(changes);
  const b = runCase(changes);
  const label = `seed=42 frame=valley edits=sculpt+no-build+reverse firstConflict=${a.firstConflict}`;
  expect(a.finite, label).toBe(true);
  expect(a.hash, label).toBe(b.hash);
  summary.push({
    name: 'valley-42-edits',
    seed: 42,
    frame: 'valley',
    edits: 'sculpt+no-build+reverse',
    ms: a.ms,
    arrayBytes: a.arrayBytes,
    houses: a.houses,
    roads: a.roads,
    bridges: a.bridges,
    tunnels: a.tunnels,
    culverts: a.culverts,
    walls: a.walls,
    conflicts: a.conflicts,
    firstConflict: a.firstConflict,
    hash: a.hash,
  });
});
