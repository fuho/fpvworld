/**
 * flight-replay.test.js
 *
 * Input-driven lap verification with full Rust WASM physics, world colliders,
 * and gate colliders enabled. Unlike sampled guide splines or scripted position
 * teleports, every flight below drives the real controller -> PID -> motors ->
 * rigid-body -> collision pipeline strictly via set_controller_input() + step().
 *
 * Covers:
 *  - Shoreline Sprint: slow (~8 m/s) and fast (~19 m/s) approaches
 *  - Open-loop stick-tape replay consistency across 30 / 60 / 120 / 240 Hz
 *  - Missed-gate enforcement (strict backtrack rejection & missedGateCount)
 *  - Medal tier calibration against observed input-driven lap times
 *  - Power Loop Pier: waterside takeoff, stacked pier crossings, and shore exit
 *  - Island shoreline & settlement grounding invariants (dry lighthouse, seabed
 *    pier pilings, water-level boats, no drowned streetlights, bounded plinths)
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { initSync, WasmSimulation } from '../../rust/pkg/fpv_physics.js';
import { BUNDLED_CHALLENGES } from './bundled-challenges/index.js';
import { buildWorldLayout, riverWidthAt, riverTangentAt } from './world-layout.js';
import { createWaterQuery } from './road-network.js';
import { gateNormal, isTurnMarker } from './gate-types.js';
import { terrainStagePose, missedGateCount } from './race-start.js';
import { alderValley } from './maps-editor/alder-valley.js';
import { buildRaceCourse } from './maps-editor/send-to-race.js';
import { buildCustomWorldLayout } from './custom-world.js';
import { airStartThrottle } from './air-start.js';
import { sectorApproach } from './sector-practice.js';
import { RaceTracker } from './race.js';

initSync({ module: readFileSync(new URL('../../rust/pkg/fpv_physics_bg.wasm', import.meta.url)) });

const sim = new WasmSimulation();
const terrain = sim.get_terrain();
const island = { sim, terrain };
const layout = buildWorldLayout(terrain, sim);
sim.set_terrain_from_json(JSON.stringify(layout.roadTerrain));
sim.set_world_colliders(JSON.stringify(layout.colliders));

function quatYaw(q) {
  const { x, y, z, w } = q;
  return Math.atan2(2 * (x * y - w * z), 1 - 2 * (x * x + z * z));
}

function wrapAngle(a) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Fly a course using only stick inputs (Angle mode, aux1=-1,
 * airmode aux2=1) at 50 Hz RC cadence while stepping Rust physics at 1 kHz.
 * Records the exact open-loop stick tape so it can be replayed at any render Hz.
 */
function flyWithStickInputs({
  courseId,
  preset = 'cinelog35',
  cruiseSpeed = 14,
  maxTilt = 0.72,
  missGateIdx = -1,
  renderHz = 60,
  maxTimeS = 38, airStart = null,
}, { sim, terrain, gates = BUNDLED_CHALLENGES.find(c => c.id === courseId).course.gates } = island) {
  sim.set_gates(JSON.stringify(gates.filter(g => !isTurnMarker(g))));

  const drone = sim.add_drone(preset);
  const ctrl = sim.add_controller();
  const pose = airStart ?? terrainStagePose(gates[0], sim, terrain);
  const tracker = new RaceTracker(gates, null, { separateStart: true });
  const tape = [];

  try {
    expect(pose).toBeTruthy();
    expect(sim.bind_controller(ctrl, drone)).toBe(true);
    sim.set_drone_position(drone, pose.x, pose.y, pose.z);
    sim.set_drone_yaw(drone, pose.yaw_rad);
    sim.arm_drone(drone);
    if (airStart) {
      const throttle = airStartThrottle(WasmSimulation, sim.get_drone_config(drone));
      sim.set_controller_input(ctrl, throttle, 0, 0, 0, true, -1, 1);
      for (let i = 0; i < 500; i++) sim.step(0.001);
    }

    const waypoints = [];
    gates.forEach((g, idx) => {
      const n = gateNormal(g);
      if (idx === missGateIdx) {
        const lat = [-n[1], n[0], 0];
        waypoints.push({
          p: [g.center[0] + lat[0] * 9, g.center[1] + lat[1] * 9, g.center[2] + 1],
          tol: 3.0,
          gateIdx: idx,
        });
        return;
      }
      if (idx === 0) {
        waypoints.push({ p: [pose.x, pose.y, g.center[2] - 0.5], tol: 2.0, gateIdx: -1 });
      }
      const prev = gates[idx - 1];
      const stacked = prev && Math.hypot(prev.center[0] - g.center[0], prev.center[1] - g.center[1]) < 1.0;
      if (stacked) {
        const pn = gateNormal(prev);
        waypoints.push({
          p: [prev.center[0] + pn[0] * 3.5, prev.center[1] + pn[1] * 3.5, prev.center[2] + 3.0],
          tol: 2.8,
          gateIdx: -1,
        });
        waypoints.push({
          p: [g.center[0] - n[0] * 6.5, g.center[1] - n[1] * 6.5, g.center[2] - 3.5],
          tol: 2.6,
          gateIdx: -1,
        });
      } else {
        waypoints.push({
          p: [g.center[0] - n[0] * 5.8, g.center[1] - n[1] * 5.8, g.center[2]],
          tol: g.radius_m >= 2.0 ? 2.6 : 1.5,
          gateIdx: -1,
        });
      }
      if (g.radius_m < 2.0) {
        waypoints.push({
          p: [g.center[0], g.center[1], g.center[2]],
          tol: g.radius_m * 0.7,
          gateIdx: idx,
        });
      }
      waypoints.push({
        p: [g.center[0] + n[0] * 2.5, g.center[1] + n[1] * 2.5, g.center[2]],
        tol: 2.0,
        gateIdx: idx,
      });
    });

    let wpIdx = 0;
    const renderEvery = Math.max(1, Math.round(1000 / renderHz));
    const totalSteps = Math.round(maxTimeS * 1000);
    const hoverThr = 0.44;
    let prevCmd = { throttle: 0, yaw: 0, pitch: 0, roll: 0 };
    let maxSpeed = 0;

    for (let step = 0; step < totalSteps; step++) {
      const st = sim.get_drone_state(drone);
      if (st.crashed) {
        return {
          completed: false, crashed: true, crashedAt: step, pos: st.position,
          lapCount: tracker.lapCount, nextGate: tracker.nextGate, maxSpeed, tape,
        };
      }
      const spd = Math.hypot(st.linear_velocity.x, st.linear_velocity.y, st.linear_velocity.z);
      if (spd > maxSpeed) maxSpeed = spd;

      if (step % renderEvery === 0) {
        tracker.update([st.position.x, st.position.y, st.position.z], step);
        if (tracker.lapCount >= 1) {
          return {
            completed: true, crashed: false, lapTimeMs: tracker.lastLapMs,
            totalSimMs: step, lapCount: tracker.lapCount, nextGate: tracker.nextGate,
            maxSpeed, tape,
          };
        }
      }

      while (wpIdx < waypoints.length - 1) {
        const wp = waypoints[wpIdx];
        if (wp.gateIdx >= 0 && tracker.running && tracker.nextGate > wp.gateIdx) {
          wpIdx++;
          continue;
        }
        const d = Math.hypot(
          wp.p[0] - st.position.x,
          wp.p[1] - st.position.y,
          wp.p[2] - st.position.z,
        );
        if (d < wp.tol) wpIdx++;
        else break;
      }

      if (step % 20 === 0) {
        const wp = waypoints[Math.min(wpIdx, waypoints.length - 1)].p;
        const ex = wp[0] - st.position.x;
        const ey = wp[1] - st.position.y;
        const ez = wp[2] - st.position.z;
        const distXY = Math.hypot(ex, ey);
        const speed = Math.min(cruiseSpeed, Math.max(3.5, distXY * 0.95));
        const vxDes = distXY > 0.2 ? (ex / distXY) * speed : 0;
        const vyDes = distXY > 0.2 ? (ey / distXY) * speed : 0;
        const vzDes = clamp(ez * 2.2, -6.0, 8.0);

        const ax = clamp((vxDes - st.linear_velocity.x) * 0.14, -maxTilt, maxTilt);
        const ay = clamp((vyDes - st.linear_velocity.y) * 0.14, -maxTilt, maxTilt);

        const yaw = quatYaw(st.orientation);
        const pitchCmd = clamp(ax * Math.sin(yaw) + ay * Math.cos(yaw), -maxTilt, maxTilt);
        const rollCmd  = clamp(ax * Math.cos(yaw) - ay * Math.sin(yaw), -maxTilt, maxTilt);
        const targetYaw = distXY > 1.0 ? Math.atan2(ex, ey) : yaw;
        const yawCmd = clamp(wrapAngle(targetYaw - yaw) * 0.65, -0.75, 0.75);

        const tiltMag = Math.hypot(pitchCmd, rollCmd);
        const thr = clamp(hoverThr + tiltMag * 0.14 + (vzDes - st.linear_velocity.z) * 0.09, 0.10, 0.96);

        const alpha = 0.5;
        prevCmd = {
          throttle: prevCmd.throttle + (thr - prevCmd.throttle) * alpha,
          yaw: prevCmd.yaw + (yawCmd - prevCmd.yaw) * alpha,
          pitch: prevCmd.pitch + (pitchCmd - prevCmd.pitch) * alpha,
          roll: prevCmd.roll + (rollCmd - prevCmd.roll) * alpha,
        };
        tape.push([step, prevCmd.throttle, prevCmd.yaw, prevCmd.pitch, prevCmd.roll]);
        sim.set_controller_input(
          ctrl, prevCmd.throttle, prevCmd.yaw, prevCmd.pitch, prevCmd.roll, true, -1, 1,
        );
      }

      sim.step(0.001);
    }

    return {
      completed: false, crashed: false, lapCount: tracker.lapCount,
      nextGate: tracker.nextGate, running: tracker.running, maxSpeed, tape,
    };
  } finally {
    sim.remove_controller(ctrl);
    sim.remove_drone(drone);
  }
}

/** Replay a recorded stick tape purely open-loop at an arbitrary render rate. */
function replayStickTape(courseId, preset, tape, renderHz) {
  const challenge = BUNDLED_CHALLENGES.find(c => c.id === courseId);
  const gates = challenge.course.gates;
  sim.set_gates(JSON.stringify(gates.filter(g => !isTurnMarker(g))));

  const drone = sim.add_drone(preset);
  const ctrl = sim.add_controller();
  const pose = terrainStagePose(gates[0], sim, terrain);
  const tracker = new RaceTracker(gates, null, { separateStart: true });

  try {
    sim.bind_controller(ctrl, drone);
    sim.set_drone_position(drone, pose.x, pose.y, pose.z);
    sim.set_drone_yaw(drone, pose.yaw_rad);
    sim.arm_drone(drone);

    const renderEvery = Math.max(1, Math.round(1000 / renderHz));
    let ti = 0;
    const maxStep = tape.at(-1)[0] + 1500;
    for (let step = 0; step <= maxStep; step++) {
      while (ti < tape.length && tape[ti][0] <= step) {
        const [, thr, yaw, pitch, roll] = tape[ti++];
        sim.set_controller_input(ctrl, thr, yaw, pitch, roll, true, -1, 1);
      }
      const st = sim.get_drone_state(drone);
      if (st.crashed) return { completed: false, crashed: true, step, renderHz };
      if (step % renderEvery === 0) {
        tracker.update([st.position.x, st.position.y, st.position.z], step);
        if (tracker.lapCount >= 1) {
          return { completed: true, crashed: false, renderHz, lapTimeMs: tracker.lastLapMs };
        }
      }
      sim.step(0.001);
    }
    return {
      completed: false, crashed: false, renderHz,
      lapCount: tracker.lapCount, nextGate: tracker.nextGate,
    };
  } finally {
    sim.remove_controller(ctrl);
    sim.remove_drone(drone);
  }
}

describe('input-driven collision-enabled flight replays', () => {
  const shoreline = BUNDLED_CHALLENGES.find(c => c.id === 'shoreline-sprint');

  it('launches into Shoreline Sprint G2 → G3 and flies through both solid gates from stick input', () => {
    const gates = shoreline.course.gates;
    const lap = flyWithStickInputs({ airStart: sectorApproach(gates, 1), cruiseSpeed: 10, maxTimeS: 16 },
      { sim, terrain, gates: gates.slice(1, 3) });
    expect(lap.completed).toBe(true);
    expect(lap.crashed).toBe(false);
    expect(lap.lapTimeMs).toBeGreaterThan(0);
    expect(lap.totalSimMs).toBeGreaterThan(lap.lapTimeMs + 500);
  });

  it('Shoreline Sprint: slow approach completes cleanly and matches across 30/60/120 Hz', () => {
    const slow = flyWithStickInputs({
      courseId: 'shoreline-sprint', cruiseSpeed: 7, maxTilt: 0.40, renderHz: 60,
    });
    expect(slow.crashed).toBe(false);
    expect(slow.completed).toBe(true);
    expect(slow.maxSpeed).toBeLessThan(11);
    // Slow beginner pace sits cleanly inside calibrated Silver/Bronze window (not unrealistically beating Gold)
    expect(slow.lapTimeMs).toBeGreaterThan(shoreline.tiers.gold);
    expect(slow.lapTimeMs).toBeLessThanOrEqual(shoreline.tiers.bronze);

    const r30 = replayStickTape('shoreline-sprint', 'cinelog35', slow.tape, 30);
    const r60 = replayStickTape('shoreline-sprint', 'cinelog35', slow.tape, 60);
    const r120 = replayStickTape('shoreline-sprint', 'cinelog35', slow.tape, 120);
    for (const r of [r30, r60, r120]) {
      expect(r.crashed).toBe(false);
      expect(r.completed).toBe(true);
      expect(Math.abs(r.lapTimeMs - slow.lapTimeMs)).toBeLessThanOrEqual(1);
    }
  });

  it('Shoreline Sprint: fast approach earns Gold and replays identically across 30/60/120/240 Hz', () => {
    const fast = flyWithStickInputs({
      courseId: 'shoreline-sprint', cruiseSpeed: 24, maxTilt: 0.95, renderHz: 60,
    });
    expect(fast.crashed).toBe(false);
    expect(fast.completed).toBe(true);
    expect(fast.maxSpeed).toBeGreaterThan(17);
    expect(fast.lapTimeMs).toBeLessThanOrEqual(shoreline.tiers.gold);

    for (const hz of [30, 60, 120, 240]) {
      const replay = replayStickTape('shoreline-sprint', 'cinelog35', fast.tape, hz);
      expect(replay.crashed, `renderHz=${hz}`).toBe(false);
      expect(replay.completed, `renderHz=${hz}`).toBe(true);
      expect(Math.abs(replay.lapTimeMs - fast.lapTimeMs)).toBeLessThanOrEqual(1);
    }
  });

  it('Shoreline Sprint: bypassing gate 3 does not credit the gate or finish the lap', () => {
    const missed = flyWithStickInputs({
      courseId: 'shoreline-sprint', cruiseSpeed: 12, maxTilt: 0.65, missGateIdx: 2, maxTimeS: 26,
    });
    expect(missed.crashed, JSON.stringify(missed.pos)).toBe(false);
    expect(missed.completed).toBe(false);
    expect(missed.lapCount).toBe(0);
    // Passed G1 (0) and G2 (1), blocked waiting for G3 (index 2); crossing G4 (3) would skip 1 gate.
    expect(missed.nextGate).toBe(2);
    expect(missedGateCount(missed.nextGate, 3, shoreline.course.gates.length)).toBe(1);
  });

  it('Power Loop Pier: completes takeoff, stacked pier crossings, and shore exit with collisions on', () => {
    const plp = flyWithStickInputs({
      courseId: 'power-loop-pier', cruiseSpeed: 9.5, maxTilt: 0.62, maxTimeS: 42,
    });
    expect(plp.crashed, JSON.stringify(plp.pos)).toBe(false);
    expect(plp.completed, `stuck at nextGate=${plp.nextGate}`).toBe(true);
    const challenge = BUNDLED_CHALLENGES.find(c => c.id === 'power-loop-pier');
    expect(plp.lapTimeMs).toBeLessThanOrEqual(challenge.tiers.bronze);
  });
});

describe('island shoreline and settlement placement invariants', () => {
  const wl = terrain.water_level_m;

  const { roads, bridges, river, villages, machines, poles } = layout.debug;
  const water = createWaterQuery({
    groundH: (x, y) => sim.sample_height(x, y), waterLevel: wl, river, riverWidthAt,
    lakes: terrain.lakes.map(l => ({ ...l, radius: l.radius_m + 2 })),
  });

  it('connects dry village lanes to smooth roads and continuous bridge decks', () => {
    expect(bridges.length).toBeGreaterThan(0);
    const wet = [];
    let maxTurn = 0;
    const crossfalls = [];
    for (const road of roads) {
      expect(road.blocked, JSON.stringify(road.hubs)).toBeFalsy();
      const { dryRuns, width } = road;
      expect(dryRuns).toHaveLength(road.bridges.length + 1);
      for (const [i, b] of road.bridges.entries()) {
        expect(dryRuns[i].at(-1)).toEqual(b.entry);
        expect(dryRuns[i + 1][0]).toEqual(b.exit);
        expect(b.zBase + b.deckH + 0.4).toBeCloseTo(b.deckTop);
        expect(b.deckTop - b.waterZ).toBeGreaterThan(1.4);
        // Every bridge deck seat and its adjacent approach must rest flush on
        // gradable dry ground without altering any preserved water cell.
        for (const pt of [b.entry, b.exit]) {
          expect(Math.abs(sim.sample_height(...pt) + 0.07 - b.deckTop)).toBeLessThan(0.15);
        }
        for (const pt of [dryRuns[i].at(-2), dryRuns[i + 1][1]]) {
          expect(Math.abs(sim.sample_height(...pt) + 0.07 - b.deckTop)).toBeLessThan(0.35);
        }
      }
      for (const run of dryRuns) {
        let previous;
        for (const [i, [x, y]] of run.entries()) {
          const [tx, ty] = riverTangentAt(run, i);
          const edge = d => sim.sample_height(x - ty * d, y + tx * d);
          crossfalls.push(Math.abs(edge(width / 2) - edge(-width / 2)) / width);
          for (const offset of [-width / 2 - 1.2, -width / 2, 0, width / 2, width / 2 + 1.2]) {
            if (!water.isDry(x - ty * offset, y + tx * offset)) wet.push([x, y, offset]);
          }
          if (!i) continue;
          const angle = Math.atan2(y - run[i - 1][1], x - run[i - 1][0]);
          if (i > 1) maxTurn = Math.max(maxTurn, Math.acos(Math.cos(angle - previous)));
          previous = angle;
        }
      }
    }
    expect(wet).toEqual([]);
    crossfalls.sort((a, b) => a - b);
    expect(crossfalls[Math.floor(crossfalls.length * 0.95)]).toBeLessThan(0.02);
    expect(crossfalls.filter(v => v > 0.1).length).toBeLessThanOrEqual(2);
    expect(maxTurn * 180 / Math.PI).toBeLessThan(12);
    expect(villages).toHaveLength(16);
    for (const { hub, houses, heading, length } of villages) {
      expect(houses.length).toBeGreaterThan(0);
      expect(roads.some(r => r.dryRuns.some(run => run.some(([x, y]) =>
        Math.hypot(x - hub[0], y - hub[1]) < 0.01)))).toBe(true);
      for (let t = -length / 2; t <= length / 2; t += 1) {
        for (const offset of [-2.6, 0, 2.6]) {
          const c = Math.cos(heading), s = Math.sin(heading);
          if (!water.isDry(hub[0] + t * c - offset * s, hub[1] + t * s + offset * c)) wet.push(hub);
        }
      }
    }
    expect(wet).toEqual([]);
  });

  it('keeps tree trunks and upright poles clear of through roads', () => {
    const obstacles = layout.colliders.filter(c => (c.type === 'capsule' || c.type === 'cylinder') &&
      Math.hypot(c.a[0] - c.b[0], c.a[1] - c.b[1]) < 0.1 && Math.abs(c.b[2] - c.a[2]) > 1.4);
    const blocked = [];
    for (const { dryRuns, width } of roads) {
      for (const { a: [x, y], radius } of obstacles) {
        const clearance = (width / 2 + radius) ** 2;
        if (dryRuns.some(run => run.some(([px, py]) => (px - x) ** 2 + (py - y) ** 2 < clearance))) {
          blocked.push([x, y]);
        }
      }
    }
    for (const { cx, cy, span, yaw } of bridges) {
      for (const { a: [x, y], radius } of obstacles) {
        const dx = x - cx, dy = y - cy;
        if (Math.abs(dx * Math.cos(yaw) + dy * Math.sin(yaw)) < span / 2 &&
            Math.abs(-dx * Math.sin(yaw) + dy * Math.cos(yaw)) < 2 + radius) blocked.push([x, y]);
      }
    }
    expect(blocked).toEqual([]);
  });

  it('keeps both diggers, their buckets and roadside poles on dry ground', () => {
    expect(machines).toHaveLength(2);
    for (const { x, y, yaw, hx, hy } of machines) {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      for (const dx of [-hx, 0, hx]) {
        for (let dy = -hy; dy <= hy; dy += 0.5) {
          expect(water.isDry(x + dx * c - dy * s, y + dx * s + dy * c)).toBe(true);
        }
      }
    }
    expect(poles.length).toBeGreaterThan(0);
    expect(poles.every(([x, y]) => water.isDry(x, y))).toBe(true);
  });

  it('grounds the headland lighthouse on dry rock and pier pilings into the solid seabed', () => {
    expect(sim.sample_height(74.5, -26.5)).toBeGreaterThanOrEqual(wl + 0.5);
    // Every pier piling capsule over the cove must extend cleanly below the local seabed
    const coveCapsules = layout.colliders.filter(c =>
      c.type === 'capsule' &&
      c.a[0] >= 30 && c.a[0] <= 43 &&
      c.a[1] >= 12 && c.a[1] <= 17 &&
      c.a[2] < wl,
    );
    expect(coveCapsules.length).toBeGreaterThanOrEqual(4);
    for (const pile of coveCapsules) {
      const seabed = sim.sample_height(pile.a[0], pile.a[1]);
      expect(pile.a[2]).toBeLessThan(seabed - 0.3);
    }
  });

  it('keeps moored boats in water and eliminates drowned streetlights/hamlet poles', () => {
    expect(sim.sample_height(38.8, 17.8)).toBeLessThan(wl - 0.15);
    expect(sim.sample_height(47.8, 2.8)).toBeLessThan(wl - 0.15);
    // No non-pier capsule colliders should stand in water below waterline
    const strayWet = layout.colliders.filter(c => {
      if (c.type !== 'capsule') return false;
      const inPierFootprint = c.a[0] >= 30 && c.a[0] <= 43 && c.a[1] >= 12 && c.a[1] <= 17;
      if (inPierFootprint) return false;
      return sim.sample_height(c.a[0], c.a[1]) < wl - 0.05;
    });
    expect(strayWet).toEqual([]);
  });

  it('keeps building foundation plinths bounded without towering hillside pedestals', () => {
    let maxPlinthH = 0;
    for (const col of layout.colliders) {
      if (col.type !== 'box' || col.half[0] < 2.0 || col.half[1] < 2.0) continue;
      const h = sim.sample_height(col.center[0], col.center[1]);
      const top = col.center[2] + col.half[2];
      const bot = col.center[2] - col.half[2];
      if (top <= h + 2.0 && bot < h - 0.1) {
        maxPlinthH = Math.max(maxPlinthH, col.half[2] * 2);
      }
    }
    expect(maxPlinthH).toBeLessThan(2.5);
  });

  it('has zero overlapping containers, buildings, vehicles, or water-tower pads on the island', () => {
    const largeBoxes = layout.colliders
      .filter(c => c.type === 'box' && c.half[0] >= 0.8 && c.half[1] >= 0.8 && c.half[2] >= 0.4)
      .map(c => {
        const [cx, cy, cz] = c.center;
        const [hx, hy, hz] = c.half;
        const ca = Math.abs(Math.cos(c.yaw || 0)), sa = Math.abs(Math.sin(c.yaw || 0));
        const ex = hx * ca + hy * sa, ey = hx * sa + hy * ca;
        return { c, min: [cx - ex, cy - ey, cz - hz], max: [cx + ex, cy + ey, cz + hz] };
      });
    const overlaps = [];
    for (let i = 0; i < largeBoxes.length; i++) {
      for (let j = i + 1; j < largeBoxes.length; j++) {
        const a = largeBoxes[i], b = largeBoxes[j];
        const ox = Math.min(a.max[0], b.max[0]) - Math.max(a.min[0], b.min[0]);
        const oy = Math.min(a.max[1], b.max[1]) - Math.max(a.min[1], b.min[1]);
        const oz = Math.min(a.max[2], b.max[2]) - Math.max(a.min[2], b.min[2]);
        if (ox > 0.15 && oy > 0.15 && oz > 0.15) {
          const dxy = Math.hypot(a.c.center[0] - b.c.center[0], a.c.center[1] - b.c.center[1]);
          // Ignore multi-box parts of the same vehicle or a plinth directly beneath its structure
          if (dxy < 0.85 && Math.min(a.c.half[0], b.c.half[0]) <= 1.25) continue;
          if (dxy < 0.15 && Math.abs(a.max[2] - b.min[2]) < 0.3) continue;
          overlaps.push({ a: a.c.center, b: b.c.center, overlap: [ox, oy, oz] });
        }
      }
    }
    expect(overlaps).toEqual([]);
  });
});

it('flies Alder Valley with stick inputs against the exported terrain and infrastructure', () => {
  const { world, gates } = buildRaceCourse(alderValley());
  const pilot = new WasmSimulation();
  try {
    pilot.set_terrain_from_json(JSON.stringify(world.terrain));
    const custom = buildCustomWorldLayout(world);
    pilot.set_world_colliders(JSON.stringify(custom.colliders));
    const lap = flyWithStickInputs({ cruiseSpeed: 12, maxTimeS: 100 },
      { sim: pilot, terrain: world.terrain, gates });
    expect(lap.completed, JSON.stringify({ pos: lap.pos, next: lap.nextGate, crashed: lap.crashed })).toBe(true);
    expect(lap.lapCount).toBe(1);
  } finally {
    pilot.free();
  }
});
