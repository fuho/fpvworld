import * as T from 'three';
import { sample } from './recipe.js';
import { approach } from './tunnels.js';
import { street } from './views.js';

export function gateAt(bake, x, y, yaw_rad = 0, radius_m = 1.6, z) {
  const above = Math.max(sample(bake.ground, x, y), sample(bake.water, x, y));
  return {
    center: [x, y, z ?? above + radius_m + 1.5],
    yaw_rad,
    radius_m,
    tube_radius_m: 0.095,
    type: 'round',
  };
}
export function scenic(bake) {
  const gates = [];
  const { rivers, tunnels, roads } = bake.plan;
  const tunnel = tunnels[0];
  if (tunnel) {
    const n = Math.ceil(tunnel.length / 42);
    for (const s of [
      -5,
      ...Array.from({ length: n }, (_, i) => ((i + 0.5) * tunnel.length) / n),
      tunnel.length + 4,
    ]) {
      const { x, y, z, yaw_rad } = approach(tunnel, -s);
      gates.push(gateAt(bake, x, y, yaw_rad, 1.8, z + 2.6));
    }
  } else {
    const { x, y, yaw_rad } = street(bake);
    for (const d of [6, 17, 28])
      gates.push(gateAt(bake, x + d * Math.sin(yaw_rad), y + d * Math.cos(yaw_rad), yaw_rad));
  }
  // Score actual pier bays by water depth. Leave space under the soffit
  // and keep both the lead-in and departure on the bridge normal.
  let best = 0,
    bay;
  for (const { a, b, top } of roads.flatMap((r) => r.bridges)) {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      length = Math.hypot(dx, dy),
      spans = Math.ceil(length / 23);
    if (length / spans < 6) continue;
    for (let i = 0; i < spans; i++) {
      const x = a[0] + (dx * (i + 0.5)) / spans,
        y = a[1] + (dy * (i + 0.5)) / spans;
      const h = sample(bake.water, x, y),
        depth = h - sample(bake.ground, x, y);
      if (depth > best && top - h >= 3.3) {
        const sign =
          (gates.at(-1).center[0] - x) * dy - (gates.at(-1).center[1] - y) * dx > 0 ? 1 : -1;
        best = depth;
        bay = { x, y, yaw: Math.atan2(-dy * sign, dx * sign), z: (top - 0.55 + h) * 0.5 };
      }
    }
  }
  if (bay) {
    const { x, y, yaw, z } = bay;
    for (const s of [-10, 0, 10])
      gates.push(
        gateAt(
          bake,
          x + s * Math.sin(yaw),
          y + s * Math.cos(yaw),
          yaw,
          s ? 1.35 : 1.04,
          s ? undefined : z,
        ),
      );
  }
  const reach = rivers.reduce((best, r) => (r.length > best.length ? r : best), []);
  for (let i = 18; i < reach.length - 4 && gates.length < 28; i += 34) {
    const [x, y] = reach[i],
      [u, v] = reach[i + 4];
    if (
      Math.abs(x) > 500 ||
      Math.abs(y) > 500 ||
      gates.some((g) => Math.hypot(g.center[0] - x, g.center[1] - y) < 20)
    )
      continue;
    gates.push(gateAt(bake, x, y, Math.atan2(u - x, v - y)));
  }
  return gates;
}
export function markers(gates) {
  if (!gates.length) return;
  const mesh = new T.InstancedMesh(
    new T.TorusGeometry(1, 0.06, 6, 36),
    new T.MeshBasicMaterial({ color: 0xffad39 }),
    gates.length,
  );
  const o = new T.Object3D();
  gates.forEach(({ center: [x, y, h], yaw_rad, radius_m }, i) => {
    o.position.set(x, h, -y);
    o.rotation.y = -yaw_rad;
    o.scale.setScalar(radius_m);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
  });
  return mesh;
}
