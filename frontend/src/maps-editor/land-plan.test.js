import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { initSync, WasmSimulation } from '../../../rust/pkg/fpv_physics.js';
import { createMap, fromJSON, toJSON, toTerrainSpec, ZONE } from './map-doc.js';
import { LAND, editorGround, planInfrastructure } from './land-plan.js';
import { applyZoneBrush } from './topdown.js';
import { remapHeightfield } from './map-properties.js';
import { buildRaceCourse } from './send-to-race.js';
import { deserializeCourse } from '../gate-editor.js';
import { buildInfrastructure, validInfrastructure } from '../infrastructure-layout.js';
import { buildCustomWorldLayout } from '../custom-world.js';
import { alderValley } from './alder-valley.js';

initSync({ module: readFileSync(new URL('../../../rust/pkg/fpv_physics_bg.wasm', import.meta.url)) });

function example() {
  const doc = createMap({ width_m: 320, height_m: 200, spacing_m: 2 });
  const brush = { ...doc, zones: doc.landUse };
  applyZoneBrush(brush, 35, 50, 15, LAND.VILLAGE);
  applyZoneBrush(brush, 125, 50, 15, LAND.DEPOT);
  return doc;
}

const links = plan => plan.roads.filter(r => !r.lane);
const samples = plan => plan.roads.flatMap(r => r.dryRuns.flat());
function stripe(doc, field, half, value) {
  for (let i = 0; i < field.length; i++) {
    if (Math.abs((i % doc.cols) - 80) <= half) field[i] = value;
  }
}

describe('painted land use', () => {
  it('keeps terrain surfaces, user objects and gate order independent of planning', () => {
    const doc = example();
    doc.objects.push({ generator: 'race_frame', x: 0, y: 0, z: 4, scale: 1 });
    doc.zones[29] = ZONE.GRAVEL;
    const before = toJSON(doc);
    const a = planInfrastructure(doc, { seed: 424 });
    expect(a).toEqual(planInfrastructure(doc, { seed: 424 }));
    expect(a.sites).not.toEqual(planInfrastructure(doc, { seed: 425 }).sites);
    expect(toJSON(doc)).toEqual(before);
    expect(links(a)).toHaveLength(1);
    expect(samples(a).every(([x, y]) => Math.hypot(x, y) > 12)).toBe(true);
    expect(a.sites.some(s => s.kind === 'house')).toBe(true);
    expect(a.sites.some(s => s.kind === 'container')).toBe(true);
  });

  it('keeps disconnected settlements separate when no safe crossing is possible', () => {
    for (const obstacle of ['reserve', 'sea', 'surface']) {
      const doc = example();
      if (obstacle === 'reserve') stripe(doc, doc.landUse, 0, LAND.RESERVE);
      if (obstacle === 'sea') stripe(doc, doc.heights, 18, -2);
      if (obstacle === 'surface') stripe(doc, doc.zones, 18, ZONE.WATER);
      const plan = planInfrastructure(doc);
      expect(links(plan), obstacle).toHaveLength(0);
      expect(plan.warnings.join(' ')).toMatch(/Disconnected/);
    }
  });

  it('fits cultivated rows to the painted farm and stops at the flooded edge', () => {
    const doc = example();
    const brush = { ...doc, zones: doc.landUse };
    applyZoneBrush(brush, 80, 50, 23, LAND.FARM);
    stripe(doc, doc.heights, 2, -1);
    const plan = planInfrastructure(doc);
    expect(plan.fields.length).toBeGreaterThan(0);
    const ground = editorGround(doc);
    for (const { row: [a, b] } of plan.fields) {
      for (let j = 0; j <= 50; j++) {
        const x = a[0] + j / 50 * (b[0] - a[0]), y = a[1] + j / 50 * (b[1] - a[1]);
        expect(ground(x, y)).toBeGreaterThanOrEqual(0);
        expect(Math.hypot(x, y)).toBeLessThan(47);
      }
    }
  });

  it('skips a flooded village without inventing a road or submerged house', () => {
    const doc = example();
    doc.heights.fill(-1);
    const plan = planInfrastructure(doc);
    expect(plan.hubs).toEqual([]);
    expect(plan.roads).toEqual([]);
    expect(plan.sites).toEqual([]);
    expect(plan.warnings.length).toBeGreaterThan(0);
  });

  it('fits a deck and two connected approaches to a narrow river across seeds', () => {
    const doc = example();
    stripe(doc, doc.heights, 3, -1);
    for (const seed of [0, 42, 71, 991, 65535]) {
      const plan = planInfrastructure(doc, { seed });
      const [road] = links(plan);
      expect(road?.bridges).toHaveLength(1);
      const [b] = road.bridges;
      expect(b.span).toBeLessThan(38);
      expect(b.deckTop).toBeGreaterThan(1.4);
      expect(road.dryRuns[0].at(-1)).toEqual(b.entry);
      expect(road.dryRuns[1][0]).toEqual(b.exit);
      expect(samples(plan).every(([x]) => Math.abs(x) >= 8)).toBe(true);
    }
  });

  it('skirts a basin and keeps slopes and protected airspace clear', () => {
    const doc = example();
    applyZoneBrush({ ...doc, zones: doc.landUse }, 80, 50, 12, LAND.RESERVE);
    for (const style of [0, 0.6, 1]) {
      const plan = planInfrastructure(doc, { style });
      expect(links(plan)).toHaveLength(1);
      expect(samples(plan).every(([x, y]) => Math.hypot(x, y) > 26)).toBe(true);
      expect(plan.power.flat().every(([x, y]) => Math.hypot(x, y) > 24)).toBe(true);
    }
    expect(planInfrastructure(doc, { power: false }).power).toHaveLength(0);
  });

  it('retains old maps, paint and the applied layout through a JSON round trip', () => {
    const doc = example();
    const old = toJSON(createMap());
    expect(old.landUse).toBeUndefined();
    expect(fromJSON(old).landUse.every(n => n === 0)).toBe(true);
    doc.planning = { seed: 816, style: 0.6, power: false, density: 1.25 };
    doc.infrastructure = planInfrastructure(doc);
    const loaded = fromJSON(JSON.parse(JSON.stringify(toJSON(doc))));
    expect(loaded.infrastructure).toEqual(planInfrastructure(loaded));
    expect(loaded.landUse).toEqual(doc.landUse);
    expect(remapHeightfield(doc, 360, 220, 2).newLandUse[50 * 181 + 35]).toBe(LAND.VILLAGE);
    expect(() => fromJSON({ ...old, landUse: [1] })).toThrow(/length/);
    expect(validInfrastructure({ ...loaded.infrastructure, power: [[[1, NaN], [2, 3]]] })).toBe(false);
  });

  it('matches northing and collider placement between preview, Test Fly and a custom race', () => {
    const doc = example();
    for (let r = 0; r < doc.rows; r++) for (let c = 0; c < doc.cols; c++) {
      doc.heights[r * doc.cols + c] = 2 + 0.01 * r + 0.003 * c;
    }
    const ground = editorGround(doc);
    doc.infrastructure = planInfrastructure(doc);
    const preview = buildInfrastructure(doc.infrastructure, ground);
    const sim = new WasmSimulation();
    try {
      sim.set_terrain_from_json(JSON.stringify(toTerrainSpec(doc)));
      for (const [x, y] of [[25, 49], [-33, -59], [0, 0]]) {
        expect(sim.sample_height(x, y)).toBeCloseTo(ground(x, y), 5);
      }
      const { world } = deserializeCourse(JSON.parse(JSON.stringify(buildRaceCourse(doc))));
      const race = buildCustomWorldLayout(world);
      expect(race.placedCount).toBe(doc.infrastructure.sites.length);
      expect(race.colliders.length).toBeGreaterThan(10);
      expect(preview.group.userData.localColliders).toBe(preview.colliders);
      expect(race.colliders.length).toBe(preview.colliders.length);
      expect(sim.set_world_colliders(JSON.stringify(race.colliders))).toBe(race.colliders.length);
      expect(race.acceptGrass(...samples(doc.infrastructure)[0])).toBe(false);
    } finally { sim.free(); }
  });

  it('regenerates the Alder Valley course from its saved paint and settings', () => {
    const doc = alderValley();
    expect(doc.infrastructure.warnings).toEqual([]);
    expect(doc.infrastructure.hubs).toHaveLength(4);
    expect(doc.infrastructure.power.length).toBeGreaterThan(0);
    expect(links(doc.infrastructure).flatMap(r => r.bridges).length).toBeGreaterThan(0);
    expect(planInfrastructure(doc)).toEqual(doc.infrastructure);
    const saved = buildRaceCourse(doc);
    expect(saved.gates).toHaveLength(13);
    expect(saved.world.objects).toHaveLength(0);
    expect(saved.world.surfaces.length).toBe(doc.rows * doc.cols);
  });
});
