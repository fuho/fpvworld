import { createMap } from '../map-doc.js';
export const N = 257,
  SIZE = 1024,
  HALF = SIZE / 2,
  STEP = SIZE / (N - 1);
export const defaults = {
  version: 2,
  features: { water: true, roads: true, buildings: true, trees: true, cover: true, gates: true },
  generator: 3,
  width: 1024,
  origin: [0, 0],
  high_flow: 2,
  population_total: 0,
  depth: 1024,
  spacing: 4,
  chunk: 128,
  detail: 335,
  texture: 1,
  brushResolution: 1,
  placement: 'automatic',
  count: 4,
  household: 2.5,
  vacancy: 0.05,
  agriculture: 0,
  service_range: 400,
  flow: 1,
  sea: 0,
  outlet: 'all',
  floor: 99,
  wall: 360,
  gradient: 0.031,
  aspect: 1,
  coast: 0.15,
  shelf: 1,
  basin: 12,
  basin_east: 0,
  basin_north: 162,
  basin_size: 1,
  settlement_seed: 0,
  connection: 'major',
  site_density: 1,
  sill: 0,
  band: 28,
  dip: 0.065,
  relief: 0,
  shadow: 0,
  infiltration: 0,
  evaporation: 0,
  transition: 0,
  flood_bias: 0,
  meander: 0,
  temperature: 0,
  regrowth: 1,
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
  population: [0, 10000, 1],
  high_flow: [1, 6, 0.25],
  population_total: [0, 120000, 1],
  count: [0, 12, 1],
  household: [1, 6, 0.1],
  agriculture: [0, 1, 1],
  service_range: [50, 1500, 10],
  vacancy: [0, 0.5, 0.01],
  units: [1, 12, 1],
  prosperity: [0, 1, 0.01],
  priority: [0, 12, 1],
  flow: [0, 3, 0.05],
  sea: [-30, 100, 1],
  floor: [10, 300, 1],
  wall: [40, 600, 1],
  gradient: [-0.1, 0.1, 0.001],
  aspect: [0.5, 3, 0.05],
  coast: [0, 0.5, 0.01],
  shelf: [0.25, 4, 0.05],
  basin: [0, 80, 1],
  basin_east: [-131072, 131072, 1],
  basin_north: [-131072, 131072, 1],
  basin_size: [0.25, 10, 0.05],
  settlement_seed: [0, 4294967295, 1],
  site_density: [0.25, 3, 0.05],
  sill: [-20, 20, 1],
  band: [4, 80, 1],
  dip: [-0.3, 0.3, 0.005],
  relief: [1, 1000, 1],
  shadow: [0, 1, 0.05],
  infiltration: [0, 1, 0.05],
  transition: [0, 1, 0.05],
  flood_bias: [0, 1, 0.05],
  meander: [0, 1, 0.05],
  evaporation: [0, 12, 0.1],
  temperature: [-20, 20, 1],
  regrowth: [0, 1, 0.05],
  chunk: [32, 512, 32],
  detail: [100, 800, 5],
  texture: [0.5, 2, 0.5],
  brushResolution: [0.5, 2, 0.5],
  speed: [0.1, 2, 0.1],
  radius: [30, 220, 5],
  reuse: [0, 0.9, 0.05],
};
export const styles = ['local', 'timber', 'brick', 'limewash'];
export const siteDefaults = {
  kind: 'village',
  units: 2,
  prosperity: 0.5,
  priority: 0,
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
export const sculpt = ['raise', 'lower', 'smooth', 'flatten', 'grade', 'spine', 'valley axis'];
export const geology = ['uplift', 'erosion', 'rainfall'];
export const ecology = ['moisture', 'forest', 'clearing'];
export const planning = ['no-build', 'no-roads', 'preserve', 'exclude', 'corridor'];
export const masks = [...sculpt, ...geology, ...ecology, ...planning];
export const surface = (s) => Object.hasOwn(palette, s.layer);
export const visible = (s) => !s.hidden;
export function keyForTerrain(r, upstream = false) {
  const keys = [
    'origin',
    'island_radius',
    'width',
    'depth',
    'spacing',
    'seed',
    'frame',
    'scale',
    'uplift',
    'ridge',
    'age',
    'rain',
    'resistance',
    'wind',
    'direction',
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
    'shadow',
    'infiltration',
    'sea',
    'outlet',
  ];
  if (!upstream) keys.push('evaporation', 'flow', 'meander');
  return JSON.stringify([
    r.features?.water !== false,
    ...keys.map((k) => r[k]),
    r.strokes.filter(
      (s) => visible(s) && (geology.includes(s.layer) || (!upstream && sculpt.includes(s.layer))),
    ),
  ]);
}
// The renderer holds paint, ground cover and roads in separate atlases.
// Size them in pixels independently of the extent in metres. Dirty uploads
// and brush coordinates use the actual canvas dimensions.
export function atlasSize({ width, depth }, requested) {
  const density = Math.min(
    requested,
    4096 / Math.max(width, depth),
    Math.sqrt((8 * 1024 * 1024) / (width * depth)),
  );
  return { width: Math.ceil(width * density), depth: Math.ceil(depth * density), density };
}
export function gridSpec({ width = SIZE, depth = SIZE, spacing = STEP, brushResolution = 1 } = {}) {
  const cols = 1 + width / spacing,
    rows = 1 + depth / spacing,
    cells = (cols - 1) * (rows - 1),
    samples = cols * rows;
  // Match Rust Grid::valid. The shader also samples a cols × rows texture.
  const valid =
    Number.isInteger(spacing) &&
    spacing >= 1 &&
    spacing <= 64 &&
    [width, depth].every(
      (d) => Number.isSafeInteger(d) && d % spacing === 0 && d / spacing >= 4 && d / spacing < 4096,
    ) &&
    samples <= 1100000;
  const pixels = [0.75, 1, brushResolution].reduce((sum, density) => {
    const atlas = atlasSize({ width, depth }, density);
    return sum + atlas.width * atlas.depth;
  }, 0);
  const mib = Math.ceil((samples * 420 + pixels * 12) / 1048576 + 48);
  return { width, depth, spacing, cols, rows, cells, samples, mib, valid };
}
const fields = new WeakMap();
export function attachGrid(bake, r) {
  const grid = gridSpec(r);
  if (grid.samples !== bake.ground.length) throw Error('Mismatched terrain dimensions');
  bake.grid = grid;
  bake.sea = r.features?.water === false ? -100000 : r.sea;
  for (const v of Object.values(bake))
    if (ArrayBuffer.isView(v) && v.length === grid.samples) fields.set(v, grid);
  return bake;
}
export function readRecipe(json) {
  const raw = JSON.parse(json);
  const range = (v, a, b) => Number.isFinite(v) && v >= a && v <= b;
  const check = (ok, key) => {
    if (!ok) throw Error('Invalid World Studio recipe · ' + key);
  };
  check(raw?.version === 2, 'version');
  check(raw.generator === undefined || raw.generator === 3, 'generator revision');
  const r = { ...structuredClone(defaults), ...raw };
  check(r.features && typeof r.features === 'object' && !Array.isArray(r.features), 'features');
  for (const [k, v] of Object.entries(r.features))
    check(Object.hasOwn(defaults.features, k) && typeof v === 'boolean', 'features.' + k);
  r.features = { ...defaults.features, ...r.features };
  if (raw.generator !== undefined) check(raw.placement !== undefined, 'placement');
  if (!raw.generator) {
    r.placement = raw.sites?.length ? 'manual' : 'automatic';
    r.flow = raw.flow ?? r.rain;
  }
  check(
    Array.isArray(r.origin) &&
      r.origin.length === 2 &&
      r.origin.every((v) => range(v, -262144, 262144)),
    'origin',
  );
  check(r.island_radius === undefined || range(r.island_radius, 1, 131072), 'island_radius');
  check(
    gridSpec(r).valid,
    'terrain grid is misaligned or too dense. Use Auto spacing in World Studio.',
  );
  const inside = (x, y) =>
    range(x, -r.width / 2, r.width / 2) && range(y, -r.depth / 2, r.depth / 2);
  check(Number.isInteger(r.seed) && range(r.seed, 0, 4294967295), 'seed');
  check(['valley', 'island', 'continental'].includes(r.frame), 'frame');
  check(['automatic', 'manual', 'wilderness'].includes(r.placement), 'placement');
  check(['highway', 'major', 'minor', 'dirt', 'track'].includes(r.connection), 'connection');
  check(['all', 'north', 'south', 'east', 'west'].includes(r.outlet), 'outlet');
  check(Array.isArray(r.sites) && r.sites.length <= 12, 'sites');
  check(Array.isArray(r.strokes) && r.strokes.length <= 1024, 'strokes');
  for (const [k, bounds] of Object.entries(limits))
    if (Object.hasOwn(defaults, k) && !(k === 'relief' && r.relief === 0))
      check(range(r[k], ...bounds) && (bounds[2] < 1 || Number.isInteger(r[k])), k);
  check(
    r.manualRelief === undefined ||
      (Number.isInteger(r.manualRelief) && range(r.manualRelief, ...limits.relief)),
    'manualRelief',
  );
  check(r.suggest === undefined || typeof r.suggest === 'boolean', 'suggest');
  const ids = new Set();
  r.sites.forEach((s, i) => {
    const key = 'sites[' + i + ']';
    check(s && inside(s.x, s.y) && typeof s.locked === 'boolean' && kinds.includes(s.kind), key);
    s.id ??= 'site-' + s.x + '-' + s.y;
    check(typeof s.id === 'string' && s.id.length <= 120 && !ids.has(s.id), key + '.id');
    ids.add(s.id);
    check(
      s.name === undefined || (typeof s.name === 'string' && s.name.length <= 80),
      key + '.name',
    );
    for (const k of ['radius', 'reuse', 'style', 'units', 'priority', 'prosperity'])
      s[k] ??= siteDefaults[k];
    for (const k of ['population', 'speed', 'radius', 'reuse', 'units', 'priority', 'prosperity'])
      check(
        range(s[k], ...limits[k]) && (limits[k][2] < 1 || Number.isInteger(s[k])),
        key + '.' + k,
      );
    for (const k of ['planLock', 'buildingLock'])
      check(
        s[k] === undefined || (typeof s[k] === 'string' && /^\d+-\d+$/.test(s[k])),
        key + '.' + k,
      );
    check(styles.includes(s.style), key + '.style');
    check(
      s.via === undefined ||
        (Array.isArray(s.via) &&
          s.via.length <= 16 &&
          s.via.every((p) => Array.isArray(p) && p.length === 2 && inside(...p))),
      key + '.via',
    );
    for (const k of ['expansion', 'accepted'])
      check(s[k] === undefined || typeof s[k] === 'boolean', key + '.' + k);
  });
  if (r.spawn !== undefined)
    check(
      r.spawn &&
        r.spawn.z === undefined &&
        inside(r.spawn.x, r.spawn.y) &&
        Number.isFinite(r.spawn.yaw_rad),
      'launch pad',
    );
  if (r.gates !== undefined) {
    check(Array.isArray(r.gates) && r.gates.length <= 128, 'gates');
    r.gates.forEach((g, i) => {
      const key = 'gates[' + i + ']';
      check(
        g && typeof g === 'object' && (g.locked === undefined || typeof g.locked === 'boolean'),
        key + '.locked',
      );
      delete g.lost;
      check(g.pitch_rad === undefined || g.pitch_rad === 0, key + '.pitch_rad');
      check(
        g?.type === 'round' &&
          Array.isArray(g.center) &&
          g.center.length === 3 &&
          inside(...g.center) &&
          range(g.center[2], -500, 1000),
        key + '.center',
      );
      check(
        range(g.radius_m, 0.5, 6) &&
          range(g.tube_radius_m, 0.02, 0.25) &&
          Number.isFinite(g.yaw_rad),
        key + '.geometry',
      );
      check(
        !g.anchor ||
          (['absolute', 'terrain', 'water', 'bridge', 'bore'].includes(g.anchor) &&
            range(g.offset, -500, 1000)),
        key + '.anchor',
      );
    });
  }
  let count = 0;
  for (const [i, s] of r.strokes.entries()) {
    const key = 'strokes[' + i + ']';
    check(
      s &&
        typeof s.layer === 'string' &&
        (surface(s) || masks.includes(s.layer)) &&
        range(s.radius, 1, 96) &&
        Array.isArray(s.points),
      key,
    );
    count += s.points.length;
    check(
      count <= 50000 && s.points.every((p) => Array.isArray(p) && p.length === 2 && inside(...p)),
      key + '.points',
    );
    for (const k of ['strength', 'falloff'])
      check(s[k] === undefined || range(s[k], 0.01, 6), key + '.' + k);
    for (const k of ['target', 'end'])
      check(s[k] === undefined || range(s[k], -500, 1000), key + '.' + k);
    for (const k of ['subtract', 'hidden', 'clearCover', 'physical'])
      check(s[k] === undefined || typeof s[k] === 'boolean', key + '.' + k);
  }
  return r;
}
const defaultGrid = gridSpec();
// Same SW–NE diagonal as PlaneGeometry and v2 Terrain::height_at.
export function sample(field, x, y, grid = fields.get(field) ?? defaultGrid) {
  const { cols: N, rows, width, depth, spacing: STEP } = grid;
  const u = Math.min(N - 1, Math.max(0, (x + width / 2) / STEP)),
    v = Math.min(rows - 1, Math.max(0, (depth / 2 - y) / STEP));
  const c = Math.min(N - 2, Math.floor(u)),
    r = Math.min(rows - 2, Math.floor(v)),
    i = r * N + c;
  const a = u - c,
    b = v - r;
  return a + b <= 1
    ? field[i] * (1 - a - b) + field[i + 1] * a + field[i + N] * b
    : field[i + N + 1] * (a + b - 1) + field[i + 1] * (1 - b) + field[i + N] * (1 - a);
}
export function flightDoc(bake) {
  const { width, depth, spacing } = bake.grid ?? defaultGrid;
  const doc = createMap({
    name: 'World Studio',
    width_m: width,
    height_m: depth,
    spacing_m: spacing,
    water_level_m: bake.sea ?? 0,
  });
  doc.heights = bake.ground;
  doc.surface_h = bake.water;
  return doc;
}

export function keyForBake(recipe) {
  return JSON.stringify({
    ...recipe,
    features: { ...recipe.features, gates: undefined },
    manualRelief: undefined,
    gates: undefined,
    spawn: undefined,
    strokes: recipe.strokes
      .filter((s) => visible(s) && (!surface(s) || s.clearCover))
      .map((s) =>
        s.clearCover && surface(s) ? { layer: 'clearing', points: s.points, radius: s.radius } : s,
      ),
  });
}

// Appearance, pad and file metadata do not affect a settled raster.
export function layoutKey(r) {
  return keyForBake({
    ...r,
    agriculture: undefined,
    service_range: undefined,
    chunk: undefined,
    detail: undefined,
    texture: undefined,
    brushResolution: undefined,
    sites: r.sites.map((s) => ({
      ...s,
      style: undefined,
      locked: undefined,
      name: undefined,
      planLock: undefined,
      buildingLock: undefined,
      accepted: undefined,
    })),
  });
}

// Physics surface codes are shared with Terrain::paint_surface_zones.
export const contacts = { grass: 0, meadow: 0, asphalt: 1, gravel: 2, sand: 3, mud: 4 };
export function surfaceZones(strokes, roads = []) {
  const zones = [];
  // Apply broad paved roads last at junctions. User-painted traction wins.
  for (const road of [...roads].sort((a, b) => a.width - b.width)) {
    const kind = road.spec?.surface === 'asphalt' ? 1 : road.spec?.surface === 'earth' ? 0 : 2;
    for (const run of road.runs) for (const [x, y] of run) zones.push(x, y, road.width / 2, kind);
  }
  for (const s of strokes) {
    if (!s.physical || s.hidden || !Object.hasOwn(contacts, s.layer)) continue;
    for (const [x, y] of s.points) zones.push(x, y, s.radius, contacts[s.layer]);
  }
  return new Float32Array(zones);
}
