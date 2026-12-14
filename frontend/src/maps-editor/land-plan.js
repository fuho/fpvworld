// Plan in physics metres (east, north). Keep the result independent of Three
// objects so the exact preview can travel with an exported map or race.
import { makeRng } from '../assets/_kit.js';
import { makeGroundHSampler } from '../world-layout-math.js';
import { riverTangentAt } from '../rivers.js';
import {
  routeTerrainRoad, smoothRoadSpline, splitRoadAtWater, selectVillageLane,
} from '../road-network.js';
import { ZONE } from './map-doc.js';

export const LAND = Object.freeze({ CLEAR: 0, VILLAGE: 1, FARM: 2, DEPOT: 3, WOODS: 4, RESERVE: 5 });
export const LAND_NAMES = ['Erase', 'Village', 'Farm', 'Depot', 'Woodland', 'Flight corridor'];
export const LAND_COLORS = ['#a5abb3', '#ffb660', '#dbd969', '#72bcff', '#3dd0a1', '#e092fb'];
export const DEFAULT_PLAN = { seed: 42, style: 0.25, density: 1, power: true };
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const limit = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function settingsFor(raw = {}) {
  const number = key => Number.isFinite(raw[key]) ? raw[key] : DEFAULT_PLAN[key];
  return {
    seed: Math.round(limit(number('seed'), 0, 65535)),
    style: limit(number('style'), 0, 1),
    density: limit(number('density'), 0.5, 2),
    power: raw.power !== false,
  };
}

// Four-connected regions keep two villages separated by a single clear strip
// distinct. Never allocate one object per pixel for a large woodland brush.
function districts(doc) {
  const { cols, landUse } = doc;
  const seen = new Uint8Array(landUse.length);
  const regions = [];
  for (let i = 0; i < landUse.length; i++) {
    const kind = landUse[i];
    if (seen[i] || !kind || kind >= LAND.RESERVE) continue;
    const cells = [i];
    let col = 0, row = 0;
    seen[i] = 1;
    function visit(j) {
      if (!seen[j] && landUse[j] === kind) {
        cells.push(j);
        seen[j] = 1;
      }
    }
    for (let j = 0; j < cells.length; j++) {
      const k = cells[j], x = k % cols;
      col += x;
      row += Math.floor(k / cols);
      if (x) visit(k - 1);
      if (x + 1 < cols) visit(k + 1);
      visit(k - cols);
      visit(k + cols);
    }
    regions.push({ kind, cells, col: col / cells.length, row: row / cells.length });
  }
  return regions.sort((a, b) => b.cells.length - a.cells.length);
}

export function editorGround(doc) {
  const sample = makeGroundHSampler(doc);
  return (x, y) => sample(x, -y);
}

export function planInfrastructure(doc, options = doc.planning) {
  const settings = settingsFor(options);
  const rng = makeRng(settings.seed);
  const { cols, rows, spacing_m: spacing, landUse } = doc;
  const halfX = doc.width_m / 2, halfY = doc.height_m / 2;
  const height = editorGround(doc);
  const point = k => [(k % cols) * spacing - halfX, halfY - Math.floor(k / cols) * spacing];
  const cell = (x, y) => {
    const c = Math.round((x + halfX) / spacing), r = Math.round((halfY - y) / spacing);
    return c < 0 || c >= cols || r < 0 || r >= rows ? -1 : r * cols + c;
  };
  const hubs = [], roads = [], sites = [], power = [], warnings = [];
  const plan = { version: 1, settings, hubs, roads, sites, power, fields: [], warnings };
  const reserved = (doc.objects ?? []).map(o => ({
    x: o.x, y: o.y, r: (['race_frame', 'square_gate', 'hoop_gate'].includes(o.generator) ? 9 :
      Math.max(5, Math.hypot(o.params?.w || 0, o.params?.d || 0) / 2)) * (o.scale || 1),
  }));
  const free = (x, y, r) => Math.abs(x) + r < halfX && Math.abs(y) + r < halfY &&
    !reserved.some(o => (o.x - x) ** 2 + (o.y - y) ** 2 < (o.r + r) ** 2);
  const dry = (x, y) => doc.zones[cell(x, y)] !== ZONE.WATER && height(x, y) >= doc.water_level_m;
  const water = {
    isDry: dry,
    waterAt(x, y) {
      const groundZ = height(x, y);
      const wet = !dry(x, y);
      return { wet, kind: wet ? 'lake' : 'dry', groundZ, surfaceZ: doc.water_level_m };
    },
  };
  const clear = (x, y) => landUse[cell(x, y)] !== LAND.RESERVE;
  function inBounds(x, y, r) {
    if (!free(x, y, r)) return false;
    return clear(x, y) && clear(x + r, y) && clear(x - r, y) && clear(x, y + r) && clear(x, y - r);
  }

  const regions = districts(doc);
  const settlements = regions.filter(d => d.kind !== LAND.WOODS);
  if (settlements.length > 16) warnings.push('Using the 16 largest settlement areas.');
  for (const region of settlements.slice(0, 16)) {
    // Prefer flat, dry land close to the painted centroid. The seed lets
    // users explore neighbouring viable lots without moving their brushwork.
    const { kind, col, row, cells } = region;
    let hub, best = Infinity;
    const stride = Math.max(1, Math.floor(cells.length / 500));
    for (let k = 0; k < cells.length; k += stride) {
      const [x, y] = point(cells[k]);
      if (!inBounds(x, y, 6)) continue;
      const samples = [[x,y], [x+5,y], [x-5,y], [x,y-5], [x,y+5]];
      if (samples.some(p => !dry(...p))) continue;
      const levels = samples.map(p => height(...p));
      const slope = Math.max(...levels) - Math.min(...levels);
      if (slope > 3) continue;
      const dist = Math.hypot(x + halfX - col * spacing, y - halfY + row * spacing);
      const score = dist + slope * 9 + rng() * 8;
      if (score < best) { hub = [x, y]; best = score; }
    }
    if (hub) hubs.push({ kind, point: hub, area: cells.length * spacing ** 2 });
    else warnings.push(LAND_NAMES[kind] + ' needs flatter dry ground away from objects.');
  }

  // Search with a shoulder buffer. Check again after smoothing because a
  // spline can cut inside the clearance of the original grid path.
  function link(a, b) {
    const width = 4;
    const step = limit(Math.round(distance(a, b) / 22), 4, 14);
    for (const [gridStep, bridge] of [[step, false], [Math.max(3, step * 0.65), false], [step, true]]) {
      const controls = routeTerrainRoad(a, b, {
        groundH: height, waterQuery: water, gridStep, style: settings.style,
        bounds: Math.max(halfX, halfY), clearance: 6, maxExpand: 1600,
        allowBridge: bridge, bridgeInlets: bridge,
        blocked: (x, y) => !inBounds(x, y, 6 + gridStep * 0.35),
      });
      if (!controls.length) continue;
      const path = smoothRoadSpline(controls, { stepM: 1.25 });
      let legal = true;
      for (let i = 0; i < path.length && legal; i++) {
        const [x, y] = path[i];
        const [tx, ty] = riverTangentAt(path, i);
        if (!inBounds(x, y, 3.3)) legal = false;
        for (let k = -4; k <= 4; k++) {
          if (!clear(x - ty * k * 0.82, y + tx * k * 0.82)) legal = false;
        }
        if (i && i + 1 < path.length) {
          const [ax, ay] = path[i - 1], [bx, by] = path[i + 1];
          const dot = ((x - ax) * (bx - x) + (y - ay) * (by - y)) /
            (distance(path[i], path[i - 1]) * distance(path[i], path[i + 1]));
          if (dot < Math.cos(Math.PI / 12)) legal = false;
        }
      }
      if (!legal) continue;
      const split = splitRoadAtWater(path, water, {
        halfWidth: 3.2, groundH: height, maxBridgeSpan: 38, gridSpacing: spacing,
      });
      if (split.blocked || (!bridge && split.bridges.length)) continue;
      if (split.dryRuns.some(run => run.some((p, i) => i &&
        Math.abs(height(...p) - height(...run[i - 1])) > distance(p, run[i - 1]) * 0.32))) continue;
      // A deck spans a straight chord, including when the wet path bends.
      if (split.bridges.some(b => {
        for (let t = -b.span / 2; t <= b.span / 2; t++) {
          if (!inBounds(b.cx + Math.cos(b.yaw) * t, b.cy + Math.sin(b.yaw) * t, 3.5)) return true;
        }
        return b.span < 3 || b.deckTop - Math.min(height(...b.entry), height(...b.exit)) > 3;
      })) continue;
      return { width, dryRuns: split.dryRuns, bridges: split.bridges };
    }
  }

  // Kruskal over viable links. Failed links never mark two hubs connected.
  const edges = [];
  const travel = hubs.map((_, i) => hubs.map((_, j) => i === j ? 0 : Infinity));
  function connect({ i, j, length }, road) {
    roads.push(road);
    travel[i][j] = travel[j][i] = length;
  }
  const components = hubs.map((_, i) => i);
  hubs.forEach(({ point: a }, i) => {
    for (let j = 0; j < i; j++) {
      const b = hubs[j].point;
      edges.push({ i, j, a, b, length: distance(a, b) });
    }
  });
  edges.sort((a, b) => a.length - b.length);
  let attempts = 0;
  for (const edge of edges) {
    const { i, j, a, b } = edge;
    if (components[i] === components[j]) continue;
    if (++attempts > 32) break;
    const road = link(a, b);
    if (!road) continue;
    connect(edge, road);
    const from = components[j], to = components[i];
    components.forEach((id, k) => { if (id === from) components[k] = to; });
  }
  if (new Set(components).size > 1) warnings.push('Disconnected districts. Check slopes, water and flight corridors.');

  // Add a bypass only if it avoids a large detour, without crossing an
  // existing carriageway mid-block. Keep the graph sparse on small maps.
  for (let k = 0; k < hubs.length; k++) for (let i = 0; i < hubs.length; i++) {
    for (let j = 0; j < hubs.length; j++) {
      travel[i][j] = Math.min(travel[i][j], travel[i][k] + travel[k][j]);
    }
  }
  for (const { i, j, a, b, length } of edges) {
    if (!Number.isFinite(travel[i][j]) || travel[i][j] < 2.2 * length || attempts++ >= 32) continue;
    const bypass = link(a, b);
    if (!bypass) continue;
    const existing = roads.flatMap(r => r.dryRuns.flat());
    const collides = bypass.dryRuns.flat().some(p =>
      distance(p, a) > 12 && distance(p, b) > 12 &&
      existing.some(q => Math.abs(p[0] - q[0]) < 6 && distance(p, q) < 6));
    if (collides) continue;
    roads.push(bypass);
    break;
  }

  // Give each settlement a local street. Find a free heading between the
  // through routes so the street cannot double back along another road.
  const street = [];
  const through = roads.flatMap(r => r.dryRuns.flat());
  for (const hub of hubs) {
    const [x, y] = hub.point;
    const nearby = through.filter(p => distance(p, hub.point) < 39);
    const branches = [];
    for (const road of roads) {
      const start = road.dryRuns[0], end = road.dryRuns.at(-1);
      if (distance(start[0], hub.point) < 0.1) branches.push(start[Math.min(8, start.length - 1)]);
      if (distance(end.at(-1), hub.point) < 0.1) branches.push(end[Math.max(0, end.length - 9)]);
    }
    const facing = branches[0];
    const angle = facing ? Math.atan2(facing[1] - y, facing[0] - x) + Math.PI / 2 : (rng() - 0.5) * (1 - settings.style);
    const baseRadius = limit(Math.sqrt(hub.area) * 0.43, 8, 34);
    const rawAngles = [0, 0.25, -0.25, 0.4, -0.4, 0.125, -0.125].map(f => angle + Math.PI * f);
    function clearance(yaw) {
      return Math.min(1, ...branches.map(([px, py]) => Math.abs(
        Math.sin(yaw - Math.atan2(py - y, px - x)),
      )));
    }
    const validAngles = rawAngles.filter(yaw => clearance(yaw) > 0.32);
    const candAngles = validAngles.length ? validAngles : rawAngles;
    const candLengths = [baseRadius * 2, Math.max(16, baseRadius * 1.6), Math.max(14, baseRadius * 1.3)];
    const laneOk = (px, py) => inBounds(px, py, 3) &&
      (Math.hypot(px - x, py - y) <= 9 || nearby.every(q => distance(q, [px, py]) >= 5));
    const chosen = selectVillageLane({
      candidates: [[x, y]],
      headings: candAngles,
      lengths: candLengths,
      groundH: height,
      isDry: (px, py) => dry(px, py) && clear(px, py),
      isAllowed: laneOk,
      laneHalfW: 3.0,
      preferredHub: [x, y],
      preferredHeading: angle,
      preferredLength: baseRadius * 2,
      minPlots: 0,
    });
    const tryOrder = chosen
      ? [{ yaw: chosen.heading, radius: chosen.length / 2 }, ...candAngles.map(yaw => ({ yaw, radius: baseRadius }))]
      : candAngles.sort((a, b) => clearance(b) - clearance(a)).map(yaw => ({ yaw, radius: baseRadius }));
    for (const { yaw, radius } of tryOrder) {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const lane = [[x - radius * c, y - radius * s], [x, y], [x + radius * c, y + radius * s]];
      const pts = smoothRoadSpline(lane, { stepM: 1.2 });
      if (pts.some(([px, py], i) => !inBounds(px, py, 3) ||
        (i && Math.abs(height(px, py) - height(...pts[i - 1])) > 0.4) ||
        (Math.hypot(px - x, py - y) > 9 && nearby.some(q => distance(q, pts[i]) < 5)) ||
        [-3, -2, -1, 0, 1, 2, 3].some(d => !dry(px + d * s, py - d * c) || !clear(px + d * s, py - d * c)))) continue;
      street.push({ hub, angle: yaw, radius });
      roads.push({ width: 3.5, dryRuns: [pts], bridges: [], lane: true });
      break;
    }
  }

  const samples = roads.flatMap(r => r.dryRuns.flat());
  const nearRoad = (x, y, r) => samples.some(([px, py]) => (px - x) ** 2 + (py - y) ** 2 < (r + 2.6) ** 2);
  // Keep upright scenery away from the free-flight spawn.
  if (!doc.objects.some(o => o.generator === 'race_frame')) reserved.push({ x: 0, y: 0, r: 3 });
  // Finalise power lines before lots so sheds and houses cannot grow into
  // the wires. Break long runs at a crossing or bend instead of spanning it.
  const wire = [];
  if (settings.power) for (const road of roads) {
    if (road.lane) continue;
    for (const run of road.dryRuns) {
      let poles = [], walked = 0;
      function finish() {
        if (poles.length >= 2) {
          power.push(poles);
          for (let k = 1; k < poles.length; k++) {
            const [x, y] = poles[k - 1], [bx, by] = poles[k];
            const n = Math.ceil(distance(poles[k - 1], poles[k]));
            for (let j = 0; j <= n; j++) wire.push([x + (bx - x) * j / n, y + (by - y) * j / n]);
          }
        }
        poles = [];
      }
      for (let i = 1; i < run.length; i++) {
        walked += distance(run[i], run[i - 1]);
        if (walked < (poles.length ? 24 : 12)) continue;
        walked = 0;
        const [tx, ty] = riverTangentAt(run, i);
        const x = run[i][0] - ty * 4.8, y = run[i][1] + tx * 4.8;
        if (!inBounds(x, y, 2) || !dry(x, y) || nearRoad(x, y, 1.1)) { finish(); continue; }
        if (poles.length) {
          const [ax, ay] = poles.at(-1);
          for (let j = 1; j < 24; j++) {
            const px = ax + (x - ax) * j / 24, py = ay + (y - ay) * j / 24;
            if (!inBounds(px, py, 2) || nearRoad(px, py, 0.5)) { finish(); break; }
          }
        }
        poles.push([x, y]);
      }
      finish();
    }
  }

  function place(kind, x, y, yaw, r, district) {
    if (landUse[cell(x, y)] !== district || !inBounds(x, y, r) || nearRoad(x, y, r)) return false;
    if (wire.some(([px, py]) => (px - x) ** 2 + (py - y) ** 2 < (r + 2) ** 2)) return false;
    let lo = Infinity, hi = -Infinity;
    const steps = Math.ceil(r);
    for (let i = -steps; i <= steps; i++) for (let j = -steps; j <= steps; j++) {
      const px = x + i * r / steps, py = y + j * r / steps;
      if (!clear(px, py) || !dry(px, py)) return false;
      const h = height(px, py);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    if (kind !== 'tree' && hi - lo > 1.25) return false;
    const z = kind === 'house' || kind === 'barn' ? hi : height(x, y);
    sites.push({ kind, x, y, z, yaw, seed: Math.floor(rng() * 65536), r });
    reserved.push({ x, y, r });
    return true;
  }
  const frontages = [];
  for (const { hub, angle, radius } of street) {
    const c = Math.cos(angle), s = Math.sin(angle);
    const before = sites.length;
    const kind = hub.kind === LAND.VILLAGE ? 'house' : hub.kind === LAND.FARM ? 'barn' : 'container';
    const size = { house: 5.8, barn: 6.9, container: 3.7 }[kind];
    const spacing = size * 2 + 4 / settings.density;
    for (const side of [-1, 1]) {
      for (let t = -radius + 3; t <= radius; t += spacing) {
        const off = side * (size + 3.5 + rng() * 1.5);
        const x = hub.point[0] + t * c - off * s, y = hub.point[1] + t * s + off * c;
        const type = kind === 'barn' && sites.length > before ? (sites.length === before + 1 ? 'tractor' : 'bales') : kind;
        const yaw = angle + (side > 0 ? Math.PI : 0);
        // Verify the entire path from the street to the entrance.
        const length = Math.abs(off);
        let accessible = true;
        for (let d = 2; d <= length; d++) {
          const px = x + s * side * d, py = y - c * side * d;
          if (!inBounds(px, py, 1.5) || !dry(px, py)) { accessible = false; break; }
        }
        if (!accessible || !place(type, x, y, yaw, size, hub.kind)) continue;
        if (type === 'house' || type === 'barn' || type === 'container') {
          sites.at(-1).access = length;
          frontages.push({ x, y, angle, side, size, length, district: hub.kind });
        }
      }
    }
    if (sites.length === before) warnings.push(LAND_NAMES[hub.kind] + ' has no buildable plots. Paint a wider area.');
  }
  if (street.length < hubs.length) warnings.push('Some local streets need more dry space.');
  // Dress the lots after the whole street is reserved. A parked vehicle
  // or garden tree must never displace a building on a neighbouring lot.
  for (const { x, y, angle, side, size, length, district } of frontages) {
    const c = Math.cos(angle), s = Math.sin(angle);
    const add = (kind, along, back, r, yaw) =>
      place(kind, x + c * along - s * side * back, y + s * along + c * side * back, yaw, r, district);
    if (district === LAND.VILLAGE) {
      add('tree', rng() * 8 - 4, size + 4.5, 2.1, rng() * 6.28);
      if (rng() < 0.7) add('car', size + 1.6, -length + 4.6, 2.7, angle + Math.PI / 2);
      if (rng() < 0.65) add('lamp', -5, -length + 3.6, 0.8, angle + (side > 0 ? Math.PI : 0));
    } else if (district === LAND.DEPOT) {
      add('container', 0, 8.5, 3.7, angle);
    } else {
      add('tree', 0, size + 5, 2.5, rng() * 6.28);
    }
  }
  // Work outwards from the farm lane. Keep headlands at the boundary
  // and run straight furrows under the tractor and bales, never the barn.
  const fixed = sites.filter(site => !['bales', 'tractor'].includes(site.kind));
  for (const { hub, angle, radius } of street) {
    if (hub.kind !== LAND.FARM) continue;
    const c = Math.cos(angle), s = Math.sin(angle);
    const at = (u, v) => [hub.point[0] + u * c - v * s, hub.point[1] + u * s + v * c];
    const workable = ([x, y]) => landUse[cell(x, y)] === LAND.FARM && dry(x, y) &&
      !nearRoad(x, y, 1) && !fixed.some(site => Math.hypot(x - site.x, y - site.y) < site.r + 1) &&
      !doc.objects.some(o => Math.hypot(x - o.x, y - o.y) < 10 * (o.scale || 1));
    for (const side of [-1, 1]) {
      for (let v = 5; v < radius * 1.6; v += 1.5) {
        let start = null, last, prevH;
        const end = () => {
          if (start && distance(start, last) >= 7) {
            plan.fields.push({ row: [start, last], stubble: side > 0 });
          }
          start = null;
        };
        for (let u = -radius * 1.8; u <= radius * 1.8; u++) {
          const p = at(u, side * v), h = height(...p);
          if (![p, at(u, side * v - 0.75), at(u, side * v + 0.75)].every(workable)) {
            end();
            continue;
          }
          if (start && Math.abs(h - prevH) > 0.2) end();
          start ??= p;
          last = p;
          prevH = h;
        }
        end();
      }
    }
  }

  for (const { kind, cells } of regions) {
    if (kind !== LAND.WOODS) continue;
    const count = Math.min(400, Math.ceil(cells.length * spacing ** 2 * settings.density / 34));
    for (let j = 0, n = 0; j < count * 4 && n < count && sites.length < 400; j++) {
      const [x, y] = point(cells[Math.floor(rng() * cells.length)]);
      if (place('tree', x, y, rng() * Math.PI * 2, 1.85, kind)) n++;
    }
  }
  if (!roads.length && !sites.length) warnings.push('Paint a larger village, farm, depot or woodland on dry land.');
  return plan;
}
