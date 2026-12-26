import { location, census } from './analysis.js';
import { sample } from './recipe.js';

// Road distances for service areas. Walk actual segments, including the two
// ends of a crossing. Surface detours removed by a bore no longer count.
function accessGraph(bake) {
  const { plan, grid } = bake;
  const edges = new Map();
  function link(a, b) {
    const i = location(grid, ...a),
      j = location(grid, ...b);
    const length = Math.hypot(a[0] - b[0], a[1] - b[1]);
    for (const [from, to] of [
      [i, j],
      [j, i],
    ]) {
      if (!edges.has(from)) edges.set(from, []);
      edges.get(from).push([to, length]);
    }
  }
  for (const road of plan.roads) {
    for (const run of road.runs) for (let i = 1; i < run.length; i++) link(run[i - 1], run[i]);
    for (const { a, b } of road.bridges) link(a, b);
  }
  for (const { entry, exit, axis, approaches } of plan.tunnels) {
    link(
      axis.map((v, i) => entry[i] - v * approaches[0]),
      axis.map((v, i) => exit[i] + v * approaches[1]),
    );
  }
  return (homes) => {
    const dist = new Map(),
      queue = [];
    for (const h of homes) {
      const i = location(grid, ...h.access[1]);
      dist.set(i, 0);
      queue.push(i);
    }
    for (let k = 0; k < queue.length; k++) {
      const i = queue[k];
      for (const [j, d] of edges.get(i) ?? []) {
        const next = dist.get(i) + d;
        if (next >= (dist.get(j) ?? Infinity)) continue;
        dist.set(j, next);
        queue.push(j);
      }
    }
    return (h) => dist.get(location(grid, ...h.access[1])) ?? Infinity;
  };
}
export function districts(bake, r) {
  const { plan } = bake;
  if (!plan.houses.length) {
    plan.services = { served: 0, jobs: 0, hubs: 0 };
    plan.fields = [];
    return;
  }
  const hubs = [];
  for (const site of plan.sites) {
    const controls = r.sites.find((s) => s.id === site.id) ?? site;
    const homes = plan.houses.filter((h) => h.owner === site.id);
    const demand = census(controls, homes.length, r);
    const distance = (h) => Math.hypot(h.center[0] - site.x, h.center[1] - site.y);
    const center = homes.slice().sort((a, b) => distance(a) - distance(b) || a.seed - b.seed);
    const hub = demand.housed >= 10 ? center[0] : null;
    if (hub) hubs.push(hub);
    const temperature = r.temperature - sample(bake.ground, site.x, site.y) * 0.065;
    const family = temperature < -3 ? 'timber' : temperature > 5 ? 'limewash' : 'brick';
    for (const h of homes) {
      const i = location(bake.grid, ...h.center);
      h.era = distance(h) < site.radius * 0.28 ? 'core' : h.rural ? 'extension' : 'infill';
      h.use =
        h === hub
          ? 'civic'
          : h.kind === 'yard'
            ? 'workshop'
            : h.kind === 'harbor'
              ? 'trade'
              : h.kind === 'outpost'
                ? 'station'
                : 'home';
      h.jobs = h === hub ? 4 : h.use === 'home' ? 0 : 2;
      h.family = controls.style === 'local' ? family : controls.style;
      h.pitch = temperature < -3 ? 2.45 : temperature > 5 ? 1.32 : 1.9;
      h.pitch += 0.25 * bake.layers[i * 8] + 0.12 * (h.seed % 3);
    }
  }
  const travel = accessGraph(bake)(hubs);
  let served = 0,
    jobs = 0;
  for (const h of plan.houses) {
    h.serviceDistance = travel(h);
    if (h.serviceDistance <= r.service_range) served++;
    jobs += h.jobs;
  }
  plan.services = { served, jobs, hubs: hubs.length };
  plan.fields = r.agriculture ? fields(bake, r.features?.trees !== false) : [];
}

// Extend a field behind a frontage parcel along the same local axis. Reject
// the whole rectangle if a sample touches a reserve, parcel or other owner.
function fields(bake, treesEnabled) {
  const { plan, grid } = bake,
    occupied = new Set(),
    result = [];
  for (const h of plan.houses) {
    if (!h.rural) continue;
    const [x, y] = h.center,
      dx = Math.cos(h.yaw),
      dy = Math.sin(h.yaw);
    const at = (u, v) => [x + dx * u - dy * v, y + dy * u + dx * v];
    const points = [at(-6, 10), at(6, 10), at(6, 32), at(-6, 32)];
    const ids = new Set();
    let moisture = 0,
      fertility = 0,
      wet = false;
    for (let u = -6; u <= 6; u += 2)
      for (let v = 10; v <= 32; v += 2) {
        const [a, b] = at(u, v);
        const i = location(grid, a, b);
        if (
          Math.abs(a) >= grid.width / 2 - 2 ||
          Math.abs(b) >= grid.depth / 2 - 2 ||
          occupied.has(i) ||
          bake.reasons[i] ||
          bake.risk[i] > 0.5
        ) {
          wet = true;
          break;
        }
        if (!ids.has(i)) {
          ids.add(i);
          fertility += bake.layers[i * 8 + 1];
          moisture += bake.layers[i * 8];
        }
      }
    if (wet) continue;
    const overlaps = ([a, b], pad = 0) => {
      const u = (a - x) * dx + (b - y) * dy,
        v = (b - y) * dx - (a - x) * dy;
      return Math.abs(u) <= 6 + pad && v >= 10 - pad && v <= 32 + pad;
    };
    if (
      plan.houses.some((other) => other !== h && overlaps(other.center, 12)) ||
      plan.roads.some((road) => road.runs.some((run) => run.some((p) => overlaps(p, 7))))
    )
      continue;
    const owner = plan.sites.find((s) => s.id === h.owner);
    if (
      points.some(([a, b]) =>
        plan.sites.some((s) => Math.hypot(s.x - a, s.y - b) < Math.hypot(owner.x - a, owner.y - b)),
      )
    )
      continue;
    for (const i of ids) occupied.add(i);
    const type =
      fertility / ids.size < 0.24
        ? 'woodland'
        : moisture / ids.size > 0.45
          ? 'orchard'
          : fertility / ids.size > 0.56
            ? 'crop'
            : 'pasture';
    const trees = [];
    if (treesEnabled && type === 'orchard')
      for (const u of [-3, 3]) for (let v = 13; v < 32; v += 5) trees.push(at(u, v));
    result.push({ points, type, owner: h.owner, trees, cells: [...ids] });
  }
  return result;
}
