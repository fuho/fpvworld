import { sample } from './recipe.js';
export function census(site, buildings, recipe) {
  const target = site.population,
    household = recipe.household,
    vacancy = recipe.vacancy;
  const occupied = Math.ceil(target / household),
    needed = Math.ceil(occupied / (1 - vacancy));
  const units =
    typeof buildings === 'number'
      ? buildings * (site.units ?? 2)
      : buildings.reduce((n, h) => n + h.units, 0);
  const capacity = Math.floor(Math.floor(units * (1 - vacancy)) * household);
  const housed = Math.min(target, capacity);
  return {
    target,
    occupied,
    needed,
    vacant: needed - occupied,
    units,
    capacity,
    housed,
    unmet: target - housed,
    missing: Math.max(0, needed - units),
  };
}
export function location(grid, x, y) {
  return (
    Math.max(0, Math.min(grid.rows - 1, Math.round((grid.depth / 2 - y) / grid.spacing))) *
      grid.cols +
    Math.max(0, Math.min(grid.cols - 1, Math.round((grid.width / 2 + x) / grid.spacing)))
  );
}
export const REJECT_REASONS = [
  'radius',
  'collision',
  'exclusion',
  'water',
  'slope',
  'shoreline or elevation',
  'setback',
  'road',
  'plinth',
  'access',
];
export const REJECT_COLORS = [
  0x9a9ea8, // radius
  0xffb84d, // collision
  0xe63946, // exclusion
  0x3b82f6, // water
  0xf97316, // slope
  0xeab308, // shoreline or elevation
  0xa855f7, // setback
  0x64748b, // road
  0xf43f5e, // plinth
  0xec4899, // access
];

export function watershed(bake, x, y) {
  const { grid, receivers } = bake;
  const start = location(grid, x, y),
    path = [],
    seen = new Set();
  let i = start;
  let length = 0;
  while (!seen.has(i)) {
    seen.add(i);
    const pt = [
      (i % grid.cols) * grid.spacing - grid.width / 2,
      grid.depth / 2 - Math.floor(i / grid.cols) * grid.spacing,
    ];
    if (path.length) length += Math.hypot(pt[0] - path.at(-1)[0], pt[1] - path.at(-1)[1]);
    path.push(pt);
    if (receivers[i] === i) break;
    i = receivers[i];
  }
  const upstreamSet = new Set([start]);
  const upstream = [start];
  for (let k = 0; k < upstream.length; k++) {
    const j = upstream[k];
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const n = j + dy * grid.cols + dx;
        if (n >= 0 && n < grid.samples && n !== j && receivers[n] === j && !upstreamSet.has(n)) {
          upstreamSet.add(n);
          upstream.push(n);
        }
      }
  }
  return {
    path,
    upstream,
    length,
    area: upstream.reduce(
      (sum, j) =>
        sum +
        grid.spacing ** 2 *
          (j % grid.cols === 0 || j % grid.cols === grid.cols - 1 ? 0.5 : 1) *
          (j < grid.cols || j >= grid.samples - grid.cols ? 0.5 : 1),
      0,
    ),
    outlet:
      (i < grid.cols
        ? 'North'
        : i % grid.cols === 0
          ? 'West'
          : i % grid.cols === grid.cols - 1
            ? 'East'
            : 'South') +
      ' ' +
      i,
  };
}

export function catchmentMask(grid, upstream = []) {
  const mask = new Uint8Array(grid.samples);
  for (const i of upstream) if (i >= 0 && i < mask.length) mask[i] = 255;
  return mask;
}

export function estimateCapacity(bake, site) {
  const { spacing, width, depth } = bake.grid;
  const roadPts = bake.plan.roads.flatMap((r) => r.runs.flat());
  const hasRoads = roadPts.length > 0;
  let area = 0;
  for (let a = -site.radius; a <= site.radius; a += spacing)
    for (let b = -site.radius; b <= site.radius; b += spacing) {
      if (a * a + b * b > site.radius ** 2) continue;
      const x = site.x + a,
        y = site.y + b;
      if (Math.abs(x) > width / 2 || Math.abs(y) > depth / 2) continue;
      if (bake.layers[location(bake.grid, x, y) * 8 + 4] <= 0) continue;
      const accessible = hasRoads
        ? roadPts.some(([rx, ry]) => (rx - x) ** 2 + (ry - y) ** 2 <= 1600)
        : a * a + b * b <= 78 * 78;
      if (accessible) area += spacing ** 2;
    }
  return Math.floor(area / 224) * (site.units ?? 2);
}
export function describe(bake, x, y) {
  const i = location(bake.grid, x, y),
    [moisture, fertility, , exposure, score, cost, slope, biome] = bake.layers.slice(
      i * 8,
      i * 8 + 8,
    );
  const rules = [
    'under water',
    'protected',
    'within 14 m of water',
    'low elevation',
    'slope above 24%',
    'road exclusion',
  ].filter((_, bit) => bake.reasons[i] & (1 << bit));
  return [
    x + ' E · ' + y + ' N · ' + sample(bake.ground, x, y).toFixed(1) + ' m',
    ['Bare', 'Meadow', 'Broadleaf', 'Conifer', 'Riparian', 'Coastal'][biome],
    'Slope ' +
      Math.round(slope * 100) +
      '% · wetness ' +
      moisture.toFixed(2) +
      ' · fertility ' +
      fertility.toFixed(2),
    'Exposure ' +
      exposure.toFixed(2) +
      ' · cost ' +
      cost.toFixed(2) +
      ' · suitability ' +
      score.toFixed(2),
    'Flood risk ' + bake.risk[i].toFixed(2),
    ...rules,
  ].join(' · ');
}
export function profile(bake, a, b) {
  const len = Math.hypot(a[0] - b[0], a[1] - b[1]);
  const series = ['original', 'bed', 'ground', 'water'].map((k) =>
    Array.from({ length: 101 }, (_, i) =>
      sample(bake[k], ...a.map((v, j) => v + ((b[j] - v) * i) / 100)),
    ),
  );
  const deck = series[2].map((h, i) => {
    const [x, y] = a.map((v, j) => v + ((b[j] - v) * i) / 100);
    for (const { a, b, top } of bake.plan.roads.flatMap((r) => r.bridges)) {
      const dx = b[0] - a[0],
        dy = b[1] - a[1],
        u = ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy);
      if (u >= 0 && u <= 1 && Math.hypot(x - a[0] - u * dx, y - a[1] - u * dy) < 3.8) return top;
    }
    return h;
  });
  series.push(deck);
  const min = Math.min(...series.flat()),
    max = Math.max(...series.flat());
  const paths = series.map(
    (values, k) =>
      '<polyline fill="none" stroke="' +
      ['#aaa', '#d89570', '#94ecbb', '#61bcff', '#ffde76'][k] +
      '" points="' +
      values.map((h, i) => [i * 2, 88 - (84 * (h - min)) / (max - min || 1)].join(',')).join(' ') +
      '"/>',
  );
  return (
    len.toFixed(1) +
    ' m · ' +
    min.toFixed(1) +
    ' to ' +
    max.toFixed(1) +
    ' m<svg viewBox="0 0 200 92">' +
    paths.join('') +
    '</svg>Grey original · rust bed · green grade · blue water · gold deck'
  );
}
export function stats(bake) {
  const h = bake.ground.slice().sort(),
    wet = bake.water.reduce((n, z, i) => n + Number(z > bake.ground[i]), 0);
  return (
    Math.round(h[0]) +
    ' / ' +
    Math.round(h[Math.floor(h.length / 2)]) +
    ' / ' +
    Math.round(h.at(-1)) +
    ' m low / median / high · ' +
    ((100 * wet) / h.length).toFixed(1) +
    '% wet'
  );
}
export function resize(r, dimensions, anchor) {
  const next = { ...structuredClone(r), ...dimensions },
    lost = [];
  const dx = ((next.width - r.width) / 2) * (anchor === 'West' ? -1 : anchor === 'East' ? 1 : 0);
  const dy = ((next.depth - r.depth) / 2) * (anchor === 'South' ? -1 : anchor === 'North' ? 1 : 0);
  next.origin = [r.origin[0] + dx, r.origin[1] + dy];
  if (r.frame === 'island')
    next.island_radius ??= (Math.min(r.depth / 2, r.width / (2 * r.aspect)) * 475) / 512;
  function move(p) {
    p[0] += dx;
    p[1] += dy;
    return Math.abs(p[0]) <= next.width / 2 && Math.abs(p[1]) <= next.depth / 2;
  }
  function keep(ok, name) {
    if (!ok) lost.push(name);
    return ok;
  }
  next.sites = next.sites.filter((s, i) => {
    const p = [s.x, s.y],
      ok = move(p);
    [s.x, s.y] = p;
    if (s.via) s.via = s.via.filter((v) => keep(move(v), 'via ' + (i + 1)));
    return keep(ok, 'site ' + (i + 1));
  });
  next.gates = next.gates?.filter((g, i) => keep(move(g.center), 'gate ' + (i + 1)));
  next.strokes = next.strokes.filter((s, i) => keep(s.points.every(move), 'stroke ' + (i + 1)));
  if (next.spawn) {
    const p = [next.spawn.x, next.spawn.y];
    if (keep(move(p), 'pad')) [next.spawn.x, next.spawn.y] = p;
    else delete next.spawn;
  }
  return { next, lost };
}

// A district lock records the geometry that was accepted, so conflicts can
// be detected after reload and after edits to other centers.
export function district(plan, site, buildings) {
  const inside = ([x, y]) => Math.hypot(x - site.x, y - site.y) <= site.radius;
  const entries = buildings
    ? plan.houses
        .filter((h) => h.owner === site.id)
        .map((h) => [h.center, h.style, h.yaw, h.width, h.depth, h.wealth, site.units])
    : plan.roads.flatMap((r) =>
        r.runs.map((run) => run.filter(inside)).filter((run) => run.length),
      );
  const json = JSON.stringify(entries);
  let hash = 2166136261;
  for (let i = 0; i < json.length; i++) hash = Math.imul(hash ^ json.charCodeAt(i), 16777619);
  return entries.length + '-' + (hash >>> 0);
}
export function lockConflicts(plan, sites, buildings = true) {
  return sites.flatMap((s, i) =>
    (buildings ? ['planLock', 'buildingLock'] : ['planLock']).flatMap((key) =>
      s[key] && district(plan, s, key === 'buildingLock') !== s[key]
        ? [
            'Site ' +
              (i + 1) +
              ' · ' +
              (key === 'planLock' ? 'street geometry' : 'building footprints or style') +
              ' changed. Undo or release the lock.',
          ]
        : [],
    ),
  );
}
export function auditRoutes(bake) {
  const { plan, ground, bed, grid } = bake;
  const components = plan.sites.map((_, i) => i);
  for (const [a, b] of plan.links) {
    const from = components[a],
      to = components[b];
    for (let i = 0; i < components.length; i++) if (components[i] === from) components[i] = to;
  }
  let cut = 0,
    fill = 0,
    wheel = 0,
    crossfall = 0,
    turns = 0,
    drainage = 0;
  for (let i = 0; i < ground.length; i++) {
    const delta = (ground[i] - bed[i]) * grid.spacing ** 2;
    cut += Math.max(0, -delta);
    fill += Math.max(0, delta);
    const j = bake.receivers[i];
    if (bake.flow[i] > 420 && ground[j] > ground[i] + 0.1 && ground[j] > bed[j] + 0.1) drainage++;
  }
  for (const road of plan.roads)
    for (const run of road.runs) {
      let prev;
      for (let i = 1; i < run.length; i++) {
        const [x, y] = run[i - 1],
          [u, v] = run[i],
          d = Math.hypot(x - u, y - v);
        if (!d) continue;
        const dx = (v - y) / d,
          dy = (x - u) / d;
        if (prev) {
          const dot = Math.max(-1, Math.min(1, prev[0] * dx + prev[1] * dy));
          const radius = (prev[2] + d) / (4 * Math.sqrt((1 - dot) / 2));
          if (road.spec ? radius + 0.05 < road.spec.radius : dot < 0.7) turns++;
        }
        prev = [dx, dy, d];
        const z = (a, b, w) => sample(ground, a + dx * w, b + dy * w);
        for (const w of [-1, 0, 1])
          if (
            Math.abs(z(x, y, w) - z(u, v, w)) >
            d * (road.spec?.grade ?? (road.width > 6 ? 0.12 : 0.16))
          )
            wheel++;
        if (Math.abs(z(x, y, -1) - z(x, y, 1)) > 0.16) crossfall++;
      }
    }
  return { cut, fill, wheel, crossfall, turns, drainage, components };
}
