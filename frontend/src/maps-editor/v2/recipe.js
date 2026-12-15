import { createMap } from '../map-doc.js';
export const N = 257,
  SIZE = 1024,
  HALF = SIZE / 2,
  STEP = SIZE / (N - 1);
export const defaults = {
  version: 2,
  seed: 42,
  frame: 'valley',
  scale: 1,
  uplift: 1,
  ridge: 1,
  age: 8,
  rain: 1,
  resistance: 1,
  wind: 0.3,
  direction: 45,
  forest: 1,
  growth: 0.8,
  sites: [],
  strokes: [],
};
export const limits = {
  scale: [0.4, 3, 0.05],
  uplift: [0.1, 2, 0.05],
  ridge: [0, 2, 0.05],
  age: [0, 48, 1],
  rain: [0, 2, 0.05],
  resistance: [0, 1.5, 0.05],
  wind: [0, 2, 0.05],
  direction: [0, 360, 5],
  forest: [0, 2, 0.05],
  growth: [0, 1, 0.01],
  population: [5, 220, 5],
  speed: [0.1, 2, 0.1],
  radius: [30, 220, 5],
  reuse: [0, 0.9, 0.05],
};
export const styles = ['local', 'timber', 'brick', 'limewash'];
export const siteDefaults = {
  kind: 'village',
  speed: 1,
  population: 100,
  locked: false,
  style: 'local',
  radius: 130,
  reuse: 0.55,
};
export const kinds = ['village', 'hamlet', 'harbor', 'yard', 'outpost'];
export const palette = {
  grass: '#719352',
  gravel: '#999488',
  sand: '#dcc085',
  meadow: '#b2bd60',
  rock: '#797873',
  mud: '#8d6040',
  asphalt: '#484b4f',
  erase: '#ffffff',
};
const deep = ['raise', 'lower', 'uplift', 'erosion'];
export const masks = [...deep, 'moisture', 'forest', 'no-build'];
export const surface = (s) => Object.hasOwn(palette, s.layer);
export function keyForTerrain(r) {
  const { seed, frame, scale, uplift, ridge, age, rain, resistance, wind, direction } = r;
  return JSON.stringify({
    seed,
    frame,
    scale,
    uplift,
    ridge,
    age,
    rain,
    resistance,
    wind,
    direction,
    strokes: r.strokes.filter((s) => deep.includes(s.layer)),
  });
}
export function readRecipe(json) {
  const r = JSON.parse(json);
  const range = (v, a, b) => Number.isFinite(v) && v >= a && v <= b;
  const check = (ok) => {
    if (!ok) throw Error('Invalid World Studio v2 recipe');
  };
  check(
    r?.version === 2 &&
      Number.isInteger(r.seed) &&
      range(r.seed, 0, 4294967295) &&
      ['valley', 'island', 'continental'].includes(r.frame),
  );
  check(
    Number.isInteger(r.age) &&
      Array.isArray(r.sites) &&
      r.sites.length <= 12 &&
      Array.isArray(r.strokes) &&
      r.strokes.length <= 1024,
  );
  for (const k of Object.keys(limits)) if (k in defaults) check(range(r[k], ...limits[k]));
  check(r.suggest === undefined || typeof r.suggest === 'boolean');
  for (const site of r.sites) {
    site.radius ??= siteDefaults.radius;
    site.reuse ??= siteDefaults.reuse;
    site.style ??= siteDefaults.style;
    check(
      range(site.x, -HALF, HALF) &&
        range(site.y, -HALF, HALF) &&
        typeof site.locked === 'boolean' &&
        styles.includes(site.style) &&
        range(site.radius, ...limits.radius) &&
        range(site.reuse, ...limits.reuse) &&
        kinds.includes(site.kind) &&
        range(site.speed, ...limits.speed) &&
        range(site.population, ...limits.population),
    );
  }
  if (r.gates !== undefined) {
    check(Array.isArray(r.gates) && r.gates.length <= 128);
    for (const g of r.gates)
      check(
        g?.type === 'round' &&
          Array.isArray(g.center) &&
          g.center.length === 3 &&
          range(g.center[0], -HALF, HALF) &&
          range(g.center[1], -HALF, HALF) &&
          range(g.center[2], -500, 1000) &&
          range(g.radius_m, 0.5, 6) &&
          range(g.tube_radius_m, 0.02, 0.25) &&
          Number.isFinite(g.yaw_rad),
      );
  }
  let count = 0;
  for (const s of r.strokes) {
    check(
      typeof s.layer === 'string' &&
        (surface(s) || masks.includes(s.layer)) &&
        range(s.radius, 1, 96) &&
        Array.isArray(s.points),
    );
    count += s.points.length;
    check(
      count <= 50000 &&
        s.points.every(
          (p) => Array.isArray(p) && p.length === 2 && p.every((v) => range(v, -HALF, HALF)),
        ),
    );
  }
  return r;
}
// Same SW–NE diagonal as PlaneGeometry and v2 Terrain::height_at.
export function sample(field, x, y) {
  const u = Math.min(N - 1, Math.max(0, (x + HALF) / STEP)),
    v = Math.min(N - 1, Math.max(0, (HALF - y) / STEP));
  const c = Math.min(N - 2, Math.floor(u)),
    r = Math.min(N - 2, Math.floor(v)),
    i = r * N + c;
  const a = u - c,
    b = v - r;
  return a + b <= 1
    ? field[i] * (1 - a - b) + field[i + 1] * a + field[i + N] * b
    : field[i + N + 1] * (a + b - 1) + field[i + 1] * (1 - b) + field[i + N] * (1 - a);
}
export function flightDoc(bake) {
  const doc = createMap({ name: 'World Studio', width_m: SIZE, height_m: SIZE, spacing_m: STEP });
  doc.heights = bake.ground;
  doc.surface_h = bake.water;
  return doc;
}

export function keyForBake(recipe) {
  return JSON.stringify({
    ...recipe,
    gates: undefined,
    strokes: recipe.strokes.filter((s) => !surface(s)),
  });
}
