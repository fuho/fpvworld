import { sample, gridSpec } from './recipe.js';
import { computeStartStagePose } from '../../race-start.js';
import { street } from './views.js';

function section(t, x, y) {
  const [dx, dy] = t.axis;
  const u = (x - t.entry[0]) * dx + (y - t.entry[1]) * dy;
  const w = (y - t.entry[1]) * dx - (x - t.entry[0]) * dy;
  if (u < 0 || u > t.length || Math.abs(w) > t.radius + 0.5) return;
  return { w, floor: t.entry[2] + ((t.exit[2] - t.entry[2]) * u) / t.length };
}
export function reference(bake, [x, y], anchor) {
  if (anchor === 'absolute') return 0;
  if (anchor === 'terrain') return sample(bake.ground, x, y);
  if (anchor === 'water') {
    const h = sample(bake.water, x, y);
    return h > sample(bake.ground, x, y) ? h : undefined;
  }
  if (anchor === 'bore')
    for (const t of bake.plan.tunnels) {
      const p = section(t, x, y);
      if (p) return p.floor;
    }
  if (anchor === 'bridge')
    for (const { a, b, top } of bake.plan.roads.flatMap((r) => r.bridges)) {
      const dx = b[0] - a[0],
        dy = b[1] - a[1],
        u = ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy);
      if (u >= 0 && u <= 1 && Math.hypot(x - a[0] - u * dx, y - a[1] - u * dy) < 4) return top;
    }
}
export function resolvedGates(bake, gates = []) {
  return gates.map((g) => {
    if (!g.anchor || g.anchor === 'absolute') return g;
    const h = reference(bake, g.center, g.anchor);
    return h === undefined
      ? { ...g, lost: true }
      : { ...g, center: [g.center[0], g.center[1], h + g.offset] };
  });
}
function intersects(shape, x, y, z, skin) {
  if (shape.type === 'box') {
    const [a, b, c] = shape.center,
      [w, d, h] = shape.half,
      cos = Math.cos(shape.yaw),
      sin = Math.sin(shape.yaw);
    return (
      Math.abs(z - c) <= h + skin &&
      Math.abs((x - a) * cos + (y - b) * sin) <= w + skin &&
      Math.abs((y - b) * cos - (x - a) * sin) <= d + skin
    );
  }
  const [a, b, c] = shape.a,
    [u, v, w] = shape.b,
    dx = u - a,
    dy = v - b,
    dz = w - c;
  const t = Math.max(
    0,
    Math.min(1, ((x - a) * dx + (y - b) * dy + (z - c) * dz) / (dx * dx + dy * dy + dz * dz || 1)),
  );
  return Math.hypot(x - a - dx * t, y - b - dy * t, z - c - dz * t) <= skin + shape.radius;
}
function probe(bake, colliders, cx, cy, radius) {
  const grid = bake.grid ?? gridSpec();
  const nearby = colliders.filter((s) => {
    if (s.type === 'box')
      return Math.hypot(cx - s.center[0], cy - s.center[1]) <= radius + Math.hypot(...s.half);
    if (s.type === 'capsule')
      return (
        Math.hypot(cx - s.a[0], cy - s.a[1]) <=
        radius + s.radius + Math.hypot(s.a[0] - s.b[0], s.a[1] - s.b[1])
      );
    return false;
  });
  return (x, y, z, skin) => {
    if (Math.abs(x) + skin > grid.width / 2 || Math.abs(y) + skin > grid.depth / 2)
      return 'outside map';
    const ground = sample(bake.ground, x, y),
      water = sample(bake.water, x, y);
    let interior = false;
    for (const t of bake.plan.tunnels) {
      const p = section(t, x, y);
      if (!p) continue;
      const rise = z - p.floor;
      const side = Math.hypot(p.w, Math.max(0, rise - t.clearance + t.radius));
      if (rise < -0.5 || side > t.radius + 0.5) continue;
      if (rise < skin || side + skin >= t.radius) return 'bore lining';
      interior = true;
    }
    if (!interior && z - skin <= ground) return 'terrain';
    if (water > ground && z - skin <= water) return 'water';
    if (nearby.some((s) => intersects(s, x, y, z, skin))) return 'collider';
  };
}
export function gateIssue(bake, colliders, g) {
  if (g.lost) return 'anchor lost';
  const {
    center: [x, y, z],
    yaw_rad: yaw,
    radius_m: r,
    tube_radius_m: t,
  } = g;
  if (r - t < 0.24) return 'opening too small';
  const check = probe(bake, colliders, x, y, r + 5);
  const dx = Math.sin(yaw),
    dy = Math.cos(yaw);
  const center = check(x, y, z, 0.2);
  if (center) return 'center · ' + center;
  // Sweep the disk on concentric circles, including the tube's outer surface.
  for (let ring = Math.ceil(r / 0.28); ring > 0; ring--) {
    const d = (ring * r) / Math.ceil(r / 0.28),
      steps = Math.ceil((Math.PI * 2 * d) / 0.24);
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2,
        u = d * Math.cos(a);
      const reason = check(
        x + u * dy,
        y - u * dx,
        z + d * Math.sin(a),
        d >= r - 0.01 ? t + 0.12 : 0.2,
      );
      if (reason) return 'opening or rim · ' + reason;
    }
  }
  for (let d = -4; d <= 4; d += 0.25) {
    const reason = check(x + d * dx, y + d * dy, z, 0.25);
    if (reason) return 'approach · ' + reason;
  }
}
export function spawnIssue(bake, colliders, { x, y, yaw_rad, z }) {
  const check = probe(bake, colliders, x, y, 6);
  const h = z ?? sample(bake.ground, x, y);
  if (sample(bake.water, x, y) > h) return 'submerged pad';
  // Check the climb from the staging height, including low objects that
  // would be below the assisted Test Fly hover point.
  for (let dz = 0.28; dz < 1.15; dz += 0.18) {
    const reason = check(x, y, h + dz, 0.24);
    if (reason) return reason;
  }
  for (let i = 0; i <= 12; i++) {
    const reason = check(
      x + (Math.sin(yaw_rad) * i) / 4,
      y + (Math.cos(yaw_rad) * i) / 4,
      h + 1.15,
      0.25,
    );
    if (reason) return reason;
  }
}
export function preflight(bake, colliders, r) {
  const gates = r.features?.gates === false ? [] : resolvedGates(bake, r.gates);
  const issues = gates.map((g) => gateIssue(bake, colliders, g) ?? null);
  const spawn = r.spawn ?? street(bake);
  const blocked = spawnIssue(bake, colliders, spawn);
  const raceSpawn = r.spawn ?? computeStartStagePose(gates[0]);
  let raceBlocked = raceSpawn && spawnIssue(bake, colliders, raceSpawn);
  if (raceSpawn && gates.length && !issues[0] && !raceBlocked) {
    const {
      center: [x, y, z],
      yaw_rad,
    } = gates[0];
    const padHeight = sample(bake.ground, raceSpawn.x, raceSpawn.y) + 1.15;
    const distance = Math.hypot(x - raceSpawn.x, y - raceSpawn.y);
    // Inspect the straight launch when the pad is nearby. For remote
    // starts test the final approach along the gate normal.
    const remote = distance > 24;
    const dx = remote ? -6 * Math.sin(yaw_rad) : raceSpawn.x - x;
    const dy = remote ? -6 * Math.cos(yaw_rad) : raceSpawn.y - y;
    const check = probe(bake, colliders, x, y, 26);
    for (let i = 1; i <= 100; i++) {
      const t = i / 100;
      const reason = check(x + t * dx, y + t * dy, remote ? z : z + (padHeight - z) * t, 0.25);
      if (reason) {
        raceBlocked = 'first gate approach · ' + reason;
        break;
      }
    }
  }
  let alternative;
  if (blocked) {
    const grid = bake.grid ?? gridSpec();
    for (let i = 0; i < bake.ground.length; i += 7) {
      const p = {
        x: (i % grid.cols) * grid.spacing - grid.width / 2,
        y: grid.depth / 2 - Math.floor(i / grid.cols) * grid.spacing,
        yaw_rad: 0,
      };
      if (bake.ground[i] < bake.water[i] || bake.layers[i * 8 + 6] > 0.15) continue;
      if (!spawnIssue(bake, colliders, p)) {
        alternative = p;
        break;
      }
    }
  }
  return {
    gates,
    issues,
    spawn,
    blocked,
    alternative,
    raceSpawn,
    raceBlocked,
    canRace: !raceBlocked && gates.length >= 2 && !issues.some(Boolean),
  };
}
export function repair(bake, colliders, g) {
  if (g.locked) return g;
  const candidate = { ...g, anchor: 'absolute', offset: 0, center: [...g.center] };
  delete candidate.lost;
  const [x, y] = candidate.center;
  candidate.center[2] =
    Math.max(sample(bake.water, x, y), sample(bake.ground, x, y)) + g.radius_m + 1.5;
  for (let i = 0; i < 10; i++) {
    if (!gateIssue(bake, colliders, candidate)) return candidate;
    candidate.center[2] += 3;
  }
  return g;
}
