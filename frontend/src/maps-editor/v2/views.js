import { approach } from './tunnels.js';
import { sample } from './recipe.js';

// Pick a long, straight, occupied street from the actual bake for low flight.
export function street(bake) {
  let score = -Infinity,
    choice;
  for (const road of bake.plan.roads)
    for (const run of road.runs) {
      for (let i = 0; i < run.length - 3; i++)
        for (const count of [4, 8, 12]) {
          const part = run.slice(i, i + count);
          if (part.length < count) continue;
          const [x, y] = part[0],
            [a, b] = part.at(-1);
          const len = Math.hypot(a - x, b - y);
          if (!len) continue;
          const dx = (a - x) / len,
            dy = (b - y) / len;
          const drift = Math.max(...part.map(([u, v]) => Math.abs((u - x) * dy - (v - y) * dx)));
          const nearby = bake.plan.houses.filter(
            ({ center: [u, v] }) => Math.hypot(u - (x + a) / 2, v - (y + b) / 2) < len * 0.5 + 9,
          ).length;
          const rank = len + nearby * 9 - drift * 13;
          if (rank > score) {
            score = rank;
            choice = { x, y, yaw_rad: Math.atan2(dx, dy) };
          }
        }
    }
  if (choice) return choice;
  const { cols, spacing, width, depth } = bake.grid ?? {
    cols: 257,
    spacing: 4,
    width: 1024,
    depth: 1024,
  };
  let best = -Infinity;
  for (let i = 0; i < bake.ground.length; i++) {
    const s = bake.layers[i * 8 + 4];
    if (s > best) {
      best = s;
      choice = {
        x: (i % cols) * spacing - width / 2,
        y: depth / 2 - Math.floor(i / cols) * spacing,
        yaw_rad: 0,
      };
    }
  }
  return choice;
}

// An orthographic projection keeps a metre the same size at every elevation.
export function fitMap(camera, { width, depth }, aspect) {
  const half = Math.max(width / aspect, depth) * 0.63;
  camera.left = -half * aspect;
  camera.right = half * aspect;
  camera.top = half;
  camera.bottom = -half;
  camera.updateProjectionMatrix();
}

export function frameView(camera, controls, name, bake, spawn) {
  const at = (x, y) => sample(bake.ground, x, y);
  const pose = (x, h, y, a, t, b) => {
    camera.position.set(x, h, -y);
    controls.target.set(a, t, -b);
    controls.update();
  };
  if (name === 'Aerial' || !bake) {
    const scale = Math.max(bake?.grid?.width ?? 1024, bake?.grid?.depth ?? 1024) / 1024;
    const focus = bake && scale < 0.5 ? at(0, 0) : 20;
    return pose(260 * scale, focus + 474 * scale, -655 * scale, 0, focus, Math.min(20, 20 * scale));
  }
  if (name === 'Map') {
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    return pose(0, Math.max(2000, bake.grid.depth * 0.25), -0.01, 0, 0, 0);
  }
  if (name === 'Tunnel') {
    const t = bake.plan.tunnels[0],
      a = approach(t, 15),
      b = approach(t, -6);
    return pose(a.x, a.z + 2.25, a.y, b.x, b.z + 3, b.y);
  }
  if (name === 'Launch') {
    const { x, y, yaw_rad: yaw } = spawn;
    const a = x + Math.sin(yaw) * 19,
      b = y + Math.cos(yaw) * 19;
    return pose(x, at(x, y) + 1.65, y, a, at(a, b) + 2.25, b);
  }
  if (name === 'Bridge') {
    const span = bake.plan.roads
      .flatMap((r) => r.bridges)
      .sort(
        (a, b) =>
          Math.hypot(...a.a.map((v, i) => v - a.b[i])) -
          Math.hypot(...b.a.map((v, i) => v - b.b[i])),
      )
      .at(-1);
    if (!span) return frameView(camera, controls, 'Aerial', bake, spawn);
    const x = (span.a[0] + span.b[0]) / 2,
      y = (span.a[1] + span.b[1]) / 2;
    return pose(x + 36, Math.max(at(x + 36, y - 43), at(x, y)) + 19, y - 43, x, at(x, y) + 4, y);
  }
  let best = -Infinity,
    tree = [0, 0];
  for (let i = 0; i < bake.trees.length; i += 6) {
    const [x, y, kind, seed] = bake.trees.subarray(i, i + 4);
    const score =
      seed * 7 -
      Math.hypot(x, y) / 80 +
      (kind === 2 ? 3 : 0) -
      Math.abs(at(x, y) - at(x + 9, y - 14));
    if (score > best) {
      best = score;
      tree = [x, y];
    }
  }
  const [x, y] = tree;
  pose(x + 5, at(x + 5, y - 8) + 1.4, y - 8, x, at(x, y) + 3.8, y);
}
