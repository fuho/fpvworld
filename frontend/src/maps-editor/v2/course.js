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
      Math.abs(x) > (bake.grid?.width ?? 1024) / 2 - 12 ||
      Math.abs(y) > (bake.grid?.depth ?? 1024) / 2 - 12 ||
      gates.some((g) => Math.hypot(g.center[0] - x, g.center[1] - y) < 20)
    )
      continue;
    gates.push(gateAt(bake, x, y, Math.atan2(u - x, v - y)));
  }
  return gates;
}
export function markers(gates, issues = []) {
  if (!gates.length) return;
  const mesh = new T.InstancedMesh(
    new T.TorusGeometry(1, 0.06, 6, 36),
    new T.MeshBasicMaterial({ color: 0xffffff }),
    gates.length,
  );
  const o = new T.Object3D();
  gates.forEach(({ center: [x, y, h], yaw_rad, radius_m }, i) => {
    o.position.set(x, h, -y);
    o.rotation.y = -yaw_rad;
    o.scale.setScalar(radius_m);
    o.updateMatrix();
    mesh.setMatrixAt(i, o.matrix);
    mesh.setColorAt(i, new T.Color(issues[i] ? 0xff4545 : 0xffad39));
  });
  return mesh;
}

// Long transfers get intermediate gates above the local surface. Keep
// feature runs intact so the heading through a bore or a bay stays aligned.
export function transitions(bake, gates, clear) {
  const result = [];
  for (const [i, g] of gates.entries()) {
    const previous = gates[i - 1];
    if (previous) {
      const [x, y, z] = previous.center;
      const [dx, dy, dz] = g.center.map((v, j) => v - previous.center[j]);
      const length = Math.hypot(dx, dy),
        yaw = Math.atan2(dx, dy);
      const pieces = Math.min(1 + 128 - gates.length - (result.length - i), Math.ceil(length / 95));
      for (let k = 1; k < pieces; k++) {
        const t = k / pieces;
        const candidates = [];
        for (const lateral of [0, -15, 15, -32, 32]) {
          const u = x + t * dx + lateral * Math.cos(yaw),
            v = y + t * dy - lateral * Math.sin(yaw);
          const h = Math.max(
            z + t * dz,
            Math.max(sample(bake.ground, u, v), sample(bake.water, u, v)) + 6,
          );
          const candidate = clear(gateAt(bake, u, v, yaw, 2, h));
          if (candidate)
            candidates.push({
              candidate,
              cost: Math.abs(lateral) + 2 * Math.abs(candidate.center[2] - z - t * dz),
            });
          if (!lateral && candidates[0]?.cost < 1) break;
        }
        if (candidates.length) result.push(candidates.sort((a, b) => a.cost - b.cost)[0].candidate);
      }
    }
    result.push(g);
  }
  return result;
}

export function directions(gates) {
  if (gates.length < 2) return;
  const points = [];
  gates.forEach(({ center: [x, y, z], yaw_rad: a }, i) => {
    const current = new T.Vector3(x, z, -y);
    const [u, v, h] = gates[(i + 1) % gates.length].center;
    points.push(current, new T.Vector3(u, h, -v));
    const tip = current.clone().add(new T.Vector3(Math.sin(a) * 4, 0, -Math.cos(a) * 4));
    for (const side of [-1, 1])
      points.push(
        tip,
        current
          .clone()
          .add(
            new T.Vector3(
              2 * Math.sin(a) + side * Math.cos(a),
              0,
              -2 * Math.cos(a) + side * Math.sin(a),
            ),
          ),
      );
  });
  const mesh = new T.LineSegments(
    new T.BufferGeometry().setFromPoints(points),
    new T.LineBasicMaterial({ color: 0xffe18a, transparent: true, opacity: 0.8, depthTest: false }),
  );
  mesh.renderOrder = 8;
  return mesh;
}

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const angleDiff = (a, b) => Math.abs(wrapAngle(a - b));
const dist3 = (a, b) =>
  Math.hypot(a.center[0] - b.center[0], a.center[1] - b.center[1], a.center[2] - b.center[2]);

export function legs(gates = []) {
  const out = [];
  for (let i = 0; i + 1 < gates.length; i++) {
    const a = gates[i];
    const b = gates[i + 1];
    const dx = b.center[0] - a.center[0];
    const dy = b.center[1] - a.center[1];
    const climb = b.center[2] - a.center[2];
    const horizontal = Math.hypot(dx, dy);
    const distance = Math.hypot(horizontal, climb);
    const legYaw = horizontal > 0.01 ? Math.atan2(dx, dy) : b.yaw_rad;
    const turn = Math.max(angleDiff(legYaw, b.yaw_rad), angleDiff(a.yaw_rad, legYaw));
    const grade = horizontal > 0.01 ? climb / horizontal : 0;
    let flag = null;
    if (turn > (100 * Math.PI) / 180 && horizontal < 30) {
      flag =
        'turn ' + Math.round((turn * 180) / Math.PI) + '° over ' + Math.round(horizontal) + ' m';
    } else if (Math.abs(grade) > 0.6) {
      flag = (grade > 0 ? 'steep climb ' : 'steep drop ') + Math.round(Math.abs(grade) * 100) + '%';
    } else if (distance > 150) {
      flag = 'long transfer ' + Math.round(distance) + ' m';
    }
    out.push({ from: i, to: i + 1, distance, horizontal, turn, climb, grade, flag });
  }
  return out;
}

export function optimizeOrder(bake, gates = [], clear = (g) => g) {
  const totalLen = (list) => {
    let sum = 0;
    for (let i = 0; i + 1 < list.length; i++) sum += dist3(list[i], list[i + 1]);
    return sum;
  };
  const before = totalLen(gates);
  if (gates.length < 3) return { gates: structuredClone(gates), before, after: before };

  // Partition into contiguous feature runs while keeping gate 0 and locked gates pinned.
  const units = [];
  for (let i = 0; i < gates.length; i++) {
    const g = structuredClone(gates[i]);
    if (i === 0 || g.locked) {
      units.push({ gates: [g], fixed: true });
      continue;
    }
    const prevUnit = units.at(-1);
    const prev = prevUnit.gates.at(-1);
    const closeFeature =
      !prevUnit.fixed &&
      Math.hypot(g.center[0] - prev.center[0], g.center[1] - prev.center[1]) <= 45 &&
      angleDiff(g.yaw_rad, prev.yaw_rad) < (15 * Math.PI) / 180;
    if (closeFeature) prevUnit.gates.push(g);
    else units.push({ gates: [g], fixed: false });
  }

  const legCost = (a, b) => {
    const dx = b.center[0] - a.center[0];
    const dy = b.center[1] - a.center[1];
    const dz = b.center[2] - a.center[2];
    const h = Math.hypot(dx, dy);
    const d = Math.hypot(h, dz);
    const yaw = h > 0.01 ? Math.atan2(dx, dy) : b.yaw_rad;
    const turn = Math.max(angleDiff(yaw, b.yaw_rad), angleDiff(a.yaw_rad, yaw));
    return d + 18 * Math.max(0, turn - 0.5) + 2.5 * Math.abs(dz);
  };
  const sequenceCost = (seq) => {
    const flat = seq.flatMap((u) => u.gates);
    let c = 0;
    for (let i = 0; i + 1 < flat.length; i++) c += legCost(flat[i], flat[i + 1]);
    return c;
  };

  // Nearest-neighbor fill of unlocked slots, then 2-opt swaps and unit reversals.
  const unlockedSlots = [];
  const pool = [];
  units.forEach((u, i) => {
    if (!u.fixed) {
      unlockedSlots.push(i);
      pool.push(u);
    }
  });
  const arranged = units.map((u) => (u.fixed ? u : null));
  const used = new Set();
  for (const slot of unlockedSlots) {
    const prevGate = arranged[slot - 1]?.gates.at(-1) ?? units[0].gates[0];
    let bestIdx = -1;
    let bestScore = Infinity;
    for (let k = 0; k < pool.length; k++) {
      if (used.has(k)) continue;
      const score = legCost(prevGate, pool[k].gates[0]);
      if (score < bestScore) {
        bestScore = score;
        bestIdx = k;
      }
    }
    used.add(bestIdx);
    arranged[slot] = pool[bestIdx];
  }

  let bestCost = sequenceCost(arranged);
  let improved = true;
  while (improved) {
    improved = false;
    for (let a = 0; a < unlockedSlots.length; a++) {
      const i = unlockedSlots[a];
      // Try reversing multi-gate unlocked units (with yaw + pi)
      if (arranged[i].gates.length > 1) {
        const flipped = {
          fixed: false,
          gates: arranged[i].gates
            .slice()
            .reverse()
            .map((g) => ({ ...g, yaw_rad: wrapAngle(g.yaw_rad + Math.PI) })),
        };
        const saved = arranged[i];
        arranged[i] = flipped;
        const c = sequenceCost(arranged);
        if (c < bestCost - 1e-4) {
          bestCost = c;
          improved = true;
        } else {
          arranged[i] = saved;
        }
      }
      for (let b = a + 1; b < unlockedSlots.length; b++) {
        const j = unlockedSlots[b];
        const tmp = arranged[i];
        arranged[i] = arranged[j];
        arranged[j] = tmp;
        const c = sequenceCost(arranged);
        if (c < bestCost - 1e-4) {
          bestCost = c;
          improved = true;
        } else {
          arranged[j] = arranged[i];
          arranged[i] = tmp;
        }
      }
    }
  }

  const ordered = arranged.flatMap((u) => u.gates);
  const result = transitions(bake, ordered, clear);
  return { gates: result, before, after: totalLen(result) };
}
