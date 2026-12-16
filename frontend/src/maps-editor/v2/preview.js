import * as T from 'three';
import { siteKeys } from './controls.js';
import { attachGrid, sample } from './recipe.js';
import { previewMesh } from './terrain.js';

export const SHORT_DWELL = 65;
export const FULL_DWELL = 950;

// The first preview ends at the edited dependency. Display-only settings
// and late district details use the existing layout after the long dwell.
export function previewStage(key) {
  if (
    [
      'floor',
      'wall',
      'gradient',
      'aspect',
      'coast',
      'shelf',
      'basin',
      'basin_east',
      'basin_north',
      'basin_size',
      'sill',
      'band',
      'dip',
      'relief',
      'scale',
      'uplift',
      'ridge',
    ].includes(key)
  )
    return 'relief';
  if (
    [
      'age',
      'rain',
      'flow',
      'sea',
      'resistance',
      'wind',
      'direction',
      'infiltration',
      'evaporation',
      'shadow',
      'meander',
    ].includes(key)
  )
    return 'water';
  if (key === 'high_flow') return 'flood';
  if (key === 'flood_bias') return 'suitability';
  if (['forest', 'temperature', 'regrowth', 'transition'].includes(key)) return 'habitat';
  if (
    siteKeys.includes(key) ||
    [
      'growth',
      'count',
      'settlement_seed',
      'site_density',
      'population_total',
      'household',
      'vacancy',
    ].includes(key)
  )
    return 'towns';
}

export function sketch(data, recipe, layer, visible) {
  attachGrid(data, recipe);
  const { ground, hardness, water, habitat: canopy, flow, plan } = data;
  const mesh = previewMesh(ground, recipe);
  const colors = new Float32Array(ground.length * 3);
  const land = new T.Color(0x9b9f70),
    hill = new T.Color(0xb19376),
    snow = new T.Color(0xe4e2d6);
  const wet = new T.Color(0x318eaf),
    woods = new T.Color(0x165436);
  const low = new T.Color(0x243b62),
    mid = new T.Color(0x26bcb0),
    high = new T.Color(0xffbf5c);
  const color = new T.Color();
  for (let i = 0; i < ground.length; i++) {
    const z = ground[i];
    const value =
      data.flood?.[i] ??
      data.suitability?.[i] ??
      (layer === 'Hardness' && hardness
        ? hardness[i]
        : layer === 'Elevation'
          ? z / 130
          : layer === 'Flow' && flow
            ? Math.log1p(flow[i]) / 9
            : undefined);
    if (value !== undefined) {
      const t = T.MathUtils.clamp(value, 0, 1) * 2;
      if (t < 1) color.copy(low).lerp(mid, t);
      else color.copy(mid).lerp(high, t - 1);
    } else {
      color
        .copy(land)
        .lerp(hill, T.MathUtils.clamp(z / 110, 0, 1))
        .lerp(snow, T.MathUtils.clamp((z - 100) / 120, 0, 1));
      if (canopy && visible.trees) color.lerp(woods, Math.min(1, canopy[i] * 3));
    }
    if (visible.water && water && water[i] > z) color.copy(wet);
    color.toArray(colors, i * 3);
  }
  mesh.geometry.setAttribute('color', new T.BufferAttribute(colors, 3));
  mesh.material.vertexColors = true;
  mesh.material.color.set(0xffffff);
  if (!plan) return mesh;
  const point = ([x, y]) => new T.Vector3(x, sample(ground, x, y) + 1, -y);
  if (visible.roads) {
    const lines = [];
    for (const road of plan.roads) {
      for (const run of road.runs)
        for (let j = 1; j < run.length; j++) lines.push(point(run[j - 1]), point(run[j]));
      for (const bridge of road.bridges) lines.push(point(bridge.a), point(bridge.b));
    }
    mesh.add(
      new T.LineSegments(
        new T.BufferGeometry().setFromPoints(lines),
        new T.LineBasicMaterial({ color: 0xffe6a3 }),
      ),
    );
  }
  if (visible.buildings && plan.houses.length) {
    const homes = new T.InstancedMesh(
      new T.BoxGeometry(),
      new T.MeshLambertMaterial({ color: 0xffd0a6 }),
      plan.houses.length,
    );
    const model = new T.Object3D();
    plan.houses.forEach((h, i) => {
      model.position.copy(point(h.center));
      model.position.y += 1.5;
      model.scale.set(h.width, 4, h.depth);
      model.rotation.y = h.yaw;
      model.updateMatrix();
      homes.setMatrixAt(i, model.matrix);
    });
    mesh.add(homes);
  }
  return mesh;
}
