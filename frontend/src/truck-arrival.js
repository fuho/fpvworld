import { Frustum, Matrix4, Sphere, Vector3 } from 'three';

export function findArrival(drone, camera, terrain, roads, colliders, sim) {
  camera.updateWorldMatrix(true, false);
  const view = new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  );
  const dist = ([x, y]) => Math.hypot(x - drone.x, y - drone.y);
  const visible = ([x, y], radius) =>
    view.intersectsSphere(new Sphere(new Vector3(x, sim.sample_height(x, y) + 1.2, -y), radius));
  const nearby = [];
  for (const object of colliders ?? []) {
    const p = object.center ?? object.a;
    if (!p) continue;
    const r = object.half ? Math.hypot(...object.half.slice(0, 2)) : (object.radius ?? 1);
    if (dist(p) < 85 + r) nearby.push([p[0], p[1], r + 1.65]);
  }
  function clear([x, y], dx, dy, length) {
    const base = sim.sample_height(x, y);
    let last = base;
    for (let i = -3; i <= length + 3; i++) {
      const u = x + dx * i,
        v = y + dy * i;
      if (
        dist([u, v]) < 4 ||
        Math.abs(u) > terrain.width_m / 2 - 2 ||
        Math.abs(v) > terrain.height_m / 2 - 2
      )
        return false;
      if (nearby.some(([a, b, r]) => (u - a) ** 2 + (v - b) ** 2 < r * r)) return false;
      const h = sim.sample_height(u, v);
      if (Math.abs(h - last) > (i === -3 ? 0.68 : 0.22)) return false;
      last = h;
      for (const side of [-1.4, 0, 1.4]) {
        const a = u + side * dy,
          b = v - side * dx,
          z = sim.sample_height(a, b);
        if (Math.abs(z - h) > 0.32 || z < sim.sample_water(a, b)) return false;
      }
    }
    return true;
  }
  let best, park;
  function candidate(start, end, road) {
    const length = Math.hypot(end[0] - start[0], end[1] - start[1]);
    if (length < 9 || dist(start) > 75 || dist(end) > 55 || visible(start, 3.8)) return;
    const score = dist(end) + length * 0.3;
    if (best && best.score <= score) return;
    const dx = (end[0] - start[0]) / length,
      dy = (end[1] - start[1]) / length;
    const route = { start, end, yaw: Math.atan2(dx, dy), road, score, time: 0 };
    if (visible(end, 0) && clear(start, dx, dy, length)) best = route;
    else if ((!park || dist(park.start) > dist(start)) && clear(start, dx, dy, 0))
      park = { ...route, park: true };
  }
  // Restrict approaches to straight, unobstructed sections of a single run.
  for (const road of roads) {
    if (road.width < 3) continue;
    for (const run of road.runs)
      for (let k = 0; k < run.length; k++) {
        const end = run[k];
        if (dist(end) > 55 || !visible(end, 0)) continue;
        for (const sign of [-1, 1]) {
          for (let i = k + sign; run[i] && Math.abs(i - k) < 32; i += sign) {
            const start = run[i],
              x = start[0] - end[0],
              y = start[1] - end[1],
              len = Math.hypot(x, y);
            if (len > 36) break;
            if (len < 10 || visible(start, 3.8)) continue;
            const part = run.slice(Math.min(i, k), Math.max(i, k) + 1);
            if (
              part.every(
                ([a, b]) =>
                  Math.abs((a - end[0]) * y - (b - end[1]) * x) < len * (road.width / 2 - 1.25),
              )
            )
              candidate(start, end, true);
          }
        }
      }
  }
  if (best) return best;
  const forward = camera.getWorldDirection(new Vector3());
  const yaw = Math.atan2(forward.x, -forward.z);
  for (const distance of [10, 16, 24, 36, 48]) {
    for (let i = 0; i < 24; i++) {
      const angle = yaw + (i * Math.PI) / 12;
      const end = [drone.x + Math.sin(angle) * distance, drone.y + Math.cos(angle) * distance];
      for (const side of [-1, 1])
        for (const offset of [Math.PI / 2, Math.PI * 0.78, Math.PI]) {
          const dir = angle + side * offset;
          const length = Math.max(14, distance * 0.9);
          candidate([end[0] + Math.sin(dir) * length, end[1] + Math.cos(dir) * length], end, false);
        }
    }
    if (best) break;
  }
  return best ?? park;
}

export function arrivalInput(route, state, dt) {
  route.time += dt;
  const dx = route.end[0] - state.position[0],
    dy = route.end[1] - state.position[1];
  const distance = Math.hypot(dx, dy);
  const error = Math.atan2(dx, dy) - state.yaw_rad;
  if (
    distance < 1.9 ||
    route.time > 14 ||
    Math.cos(error) < 0.3 ||
    state.engine_flooded ||
    state.last_impact_m_s > 1.8
  )
    return null;
  const target = Math.min(5, Math.sqrt(4 * (distance - 1)));
  const diff = target - state.forward_speed_m_s;
  return [
    Math.max(0, Math.min(0.62, diff * 0.25)),
    Math.max(0, Math.min(1, -diff * 0.4)),
    Math.sin(error),
    false,
  ];
}
