import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createLivingWorldBuilding,
  createLivingWorldBridge,
  createLivingWorldRiver,
  createLivingWorldRoad,
  createLivingWorldPlaza,
  LIVING_WORLD_PARAMS,
} from './living-world.js';
import { generatorFn } from '../maps-editor/palette.js';
import { buildLivingWorldFromMapDoc, TOWN_LAYOUT_PARAMS } from '../living-world-loader.js';
import { buildCustomWorldLayout } from '../custom-world.js';

function allCollidersFinite(colliders) {
  for (const c of colliders) {
    if (c.center && !c.center.every(Number.isFinite)) return false;
    if (c.half && !c.half.every((v) => Number.isFinite(v) && v > 0)) return false;
    if (c.a && !c.a.every(Number.isFinite)) return false;
    if (c.b && !c.b.every(Number.isFinite)) return false;
    if (c.radius !== undefined && !(Number.isFinite(c.radius) && c.radius > 0)) return false;
  }
  return true;
}

describe('Living World generators & town layout (Gate B.5)', () => {
  it('registers all 5 living-world generators in palette.js', () => {
    expect(generatorFn('living_world_building')).toBe(createLivingWorldBuilding);
    expect(generatorFn('living_world_bridge')).toBe(createLivingWorldBridge);
    expect(generatorFn('living_world_river')).toBe(createLivingWorldRiver);
    expect(generatorFn('living_world_road')).toBe(createLivingWorldRoad);
    expect(generatorFn('living_world_plaza')).toBe(createLivingWorldPlaza);
  });

  it('builds a solid intact building deterministically and grounds sloped foundation skirt', () => {
    const params = {
      system: 1,
      floors: 3,
      rock_id: 8,
      width_m: 12,
      depth_m: 14,
      wwr_pct: 20,
      ruin_stage: 0,
      groundAt: (lx) => (lx < 0 ? -2.5 : 0.4),
    };
    const a = createLivingWorldBuilding(7, params);
    const b = createLivingWorldBuilding(7, params);
    expect(a.colliders).toEqual(b.colliders);
    expect(a.colliders.length).toBe(1);
    expect(allCollidersFinite(a.colliders)).toBe(true);

    let minY = Infinity;
    a.group.traverse((o) => {
      if (o.isMesh) {
        o.geometry.computeBoundingBox();
        minY = Math.min(minY, o.position.y + o.geometry.boundingBox.min.y);
      }
    });
    expect(minY).toBeLessThanOrEqual(-2.5 - LIVING_WORLD_PARAMS.foundationEmbedM + 1e-3);
  });

  it('builds a fly-through vaulted arcade for wide multi-story buildings with arcade/seed', () => {
    const asset = createLivingWorldBuilding(3, {
      system: 3,
      floors: 4,
      rock_id: 3,
      width_m: 18,
      depth_m: 14,
      wwr_pct: 24,
      ruin_stage: 0,
      arcade: true,
    });
    expect(asset.colliders.length).toBe(3);
    expect(allCollidersFinite(asset.colliders)).toBe(true);
    const centerBlocked = asset.colliders.some((c) => {
      const [cx, , cz] = c.center;
      const [hx, , hz] = c.half;
      return Math.abs(cx) < hx && 1.5 > cz - hz && 1.5 < cz + hz;
    });
    expect(centerBlocked).toBe(false);
  });

  it('builds a hollow 4-wall flyable ruin when ruin_stage >= 2', () => {
    const asset = createLivingWorldBuilding(11, {
      system: 2,
      floors: 3,
      rock_id: 0,
      width_m: 14,
      depth_m: 14,
      ruin_stage: 2,
    });
    expect(asset.colliders.length).toBe(6);
    expect(allCollidersFinite(asset.colliders)).toBe(true);
    const doorwayBlocked = asset.colliders.some((c) => {
      const [cx, cy, cz] = c.center;
      const [hx, hy, hz] = c.half;
      return Math.abs(cx) < hx && Math.abs(cy - 6.8) < hy && 1.5 > cz - hz && 1.5 < cz + hz;
    });
    expect(doorwayBlocked).toBe(false);
  });

  it('builds a perpendicular masonry arch bridge with grounded piers and clear fly-under bays', () => {
    const spanM = 160;
    const clearanceM = 6.5;
    const bridge = createLivingWorldBridge(1, {
      kind: 'MasonryArch',
      span_m: spanM,
      clearance_m: clearanceM,
      groundAt: (lx) => (Math.abs(lx) < 30 ? -7.5 : -2.5),
    });
    const expectedBays = Math.round(spanM / LIVING_WORLD_PARAMS.bridgePierSpacingM);
    expect(bridge.colliders.length).toBe(3 + expectedBays + 1);
    expect(allCollidersFinite(bridge.colliders)).toBe(true);

    const bayMidX = -spanM * 0.5 + (0.5 / expectedBays) * spanM;
    const blocked = bridge.colliders.some((c) => {
      const [cx, , cz] = c.center;
      const [hx, , hz] = c.half;
      return Math.abs(bayMidX - cx) < hx && -3.0 > cz - hz && -3.0 < cz + hz;
    });
    expect(blocked).toBe(false);
  });

  it('lays out datum-normalized valley, sloped river, perpendicular bridge, plaza, ruins & spaced buildings', () => {
    const fixturePath = path.resolve(process.cwd(), 'public/living-world/atlas-living-city-mapdoc-v2.json');
    const raw = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
    const world = buildLivingWorldFromMapDoc(raw);

    // 1. Datum normalized near 0 so horizon plane sits below valley floor.
    expect(world.terrain.water_level_m).toBeLessThan(0);
    expect(Math.min(...world.terrain.heights)).toBeGreaterThanOrEqual(-3.5);
    expect(Math.max(...world.terrain.heights)).toBeLessThan(90.0);

    // 2. River, roads, plaza, bridge, pier, ruins all present.
    expect(world.objects.some((o) => o.generator === 'living_world_river')).toBe(true);
    expect(world.objects.some((o) => o.generator === 'living_world_plaza')).toBe(true);
    expect(world.objects.filter((o) => o.generator === 'living_world_road').length).toBeGreaterThanOrEqual(4);
    const bridge = world.objects.find((o) => o.generator === 'living_world_bridge');
    expect(bridge).toBeTruthy();

    // 3. Bridge is strictly perpendicular to the river principal axis.
    const angleDiff = Math.abs(Math.abs(bridge.yaw - world._meta.riverAngleRad) - Math.PI * 0.5);
    expect(angleDiff).toBeLessThan(0.05);

    // 4. Positive inter-building gaps, zero buildings inside plaza, and >= 2 hollow ruins.
    const bldgs = world.objects.filter((o) => o.generator === 'living_world_building');
    expect(bldgs.length).toBeGreaterThanOrEqual(45);
    const ruins = bldgs.filter((b) => (b.params.ruin_stage ?? 0) >= 2);
    expect(ruins.length).toBeGreaterThanOrEqual(2);

    const { plaza } = world._meta;
    for (const b of bldgs) {
      const dx = b.x - plaza.x;
      const dy = b.y - plaza.y;
      const lx = dx * plaza.tx + dy * plaza.ty;
      const ly = dx * plaza.nx + dy * plaza.ny;
      const insidePlaza = Math.abs(lx) < plaza.widthM * 0.5 && Math.abs(ly) < plaza.depthM * 0.5;
      expect(insidePlaza).toBe(false);
    }

    let minGap = Infinity;
    for (let i = 0; i < bldgs.length; i++) {
      const a = bldgs[i];
      const ra = 0.5 * Math.hypot(a.params.width_m, a.params.depth_m);
      for (let j = i + 1; j < bldgs.length; j++) {
        const b = bldgs[j];
        const rb = 0.5 * Math.hypot(b.params.width_m, b.params.depth_m);
        const gap = Math.hypot(a.x - b.x, a.y - b.y) - (ra + rb) * 0.90;
        if (gap < minGap) minGap = gap;
      }
    }
    expect(minGap).toBeGreaterThanOrEqual(TOWN_LAYOUT_PARAMS.minBuildingGapM - 0.1);

    // 5. Full runtime buildCustomWorldLayout succeeds with all finite colliders.
    const layout = buildCustomWorldLayout(world, world.terrain);
    expect(layout.placedCount).toBeGreaterThanOrEqual(bldgs.length + 6);
    expect(layout.colliders.length).toBeGreaterThan(50);
    expect(allCollidersFinite(layout.colliders)).toBe(true);
  });

  it('round-trips the canonical WorldBuilder export_mapdoc_v2 schema through fromJSON and layout', () => {
    const n = 64;
    const spanM = 960.0;
    const spacingM = Math.round((spanM / (n - 1)) * 1000) / 1000; // 15.238
    const widthM = Math.round(spacingM * (n - 1) * 1000) / 1000; // 959.994
    const half = 0.5 * widthM;
    const riverHalfW = 22.0;
    const heights = [];
    const zones = [];
    for (let row = 0; row < n; row++) {
      const wy = half - ((row + 0.5) / n) * widthM;
      for (let col = 0; col < n; col++) {
        const wx = ((col + 0.5) / n) * widthM - half;
        const riverX = 0.14 * widthM * Math.sin(wy / (widthM * 0.35));
        const d = Math.abs(wx - riverX);
        if (d < riverHalfW) {
          heights.push(-3.5 + 1.5 * (d / riverHalfW));
          zones.push(2); // ZONE_WATER
        } else {
          heights.push(0.012 * (d * d) / widthM + 6.0 * Math.min(1, d / half));
          zones.push(d < riverHalfW + 14.0 ? 3 : 0); // ZONE_GRAVEL : ZONE_GRASS
        }
      }
    }
    const exported = {
      version: 2,
      name: 'living--21.07_127.97',
      width_m: widthM,
      height_m: widthM,
      spacing_m: spacingM,
      cols: n,
      rows: n,
      water_level_m: -0.8,
      datumOffsetM: 210.5,
      origin: { lat: -21.066, lon: 127.974, alt_m: 210.5, x_m: 0.0, y_m: 0.0 },
      heights,
      zones,
      objects: [
        {
          id: 'lw-bldg-1',
          generator: 'living_world_building',
          seed: 1,
          x: 65.0,
          y: 25.0,
          z: 0.0,
          yaw: 0.12,
          scale: 1.0,
          params: {
            width_m: 12.0,
            depth_m: 10.0,
            floors: 2,
            system: 2,
            roof_kind: 1,
            roof_pitch_deg: 28,
            rock_id: 3,
            wwr_pct: 18,
            wall_rock_token: 3,
            ruin_stage: 0,
            flyable: false,
          },
        },
        {
          id: 'lw-bridge-main',
          generator: 'living_world_bridge',
          seed: 0,
          x: 0.0,
          y: 0.0,
          z: 5.5,
          yaw: -0.38,
          scale: 1.0,
          params: { span_m: 58.0, clearance_m: 6.5, perpendicular: true },
        },
      ],
    };

    const world = buildLivingWorldFromMapDoc(exported);
    expect(world.terrain.cols).toBe(n);
    expect(world.terrain.rows).toBe(n);
    expect(world.terrain.heights.length).toBe(n * n);
    expect(world.objects.some((o) => o.generator === 'living_world_building')).toBe(true);
    expect(world.objects.some((o) => o.generator === 'living_world_bridge')).toBe(true);
    expect(Number.isFinite(world.spawn.x) && Number.isFinite(world.spawn.y) && Number.isFinite(world.spawn.yaw_rad)).toBe(true);
    const layout = buildCustomWorldLayout(world, world.terrain);
    expect(layout.placedCount).toBeGreaterThan(10);
    expect(layout.colliders.length).toBeGreaterThan(10);
    expect(allCollidersFinite(layout.colliders)).toBe(true);
  });
});
