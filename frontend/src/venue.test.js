import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { initSync, WasmSimulation } from '../../rust/pkg/fpv_physics.js';
import { BUNDLED_CHALLENGES } from './bundled-challenges/index.js';
import { venueTerrain } from './venue.js';
import { buildBandoLayout } from './bando-layout.js';
import { buildCanyonLayout } from './canyon-layout.js';
import { alderValley } from './maps-editor/alder-valley.js';
import { buildRaceCourse } from './maps-editor/send-to-race.js';
import { buildCustomWorldLayout } from './custom-world.js';
import { buildWorldLayout } from './world-layout.js';
import { applyGateOrientation, createGateMesh } from './gate-mesh-factory.js';
import { gateNormal, isTurnMarker } from './gate-types.js';
import { computeRacingLine } from './racing-line.js';
import { terrainStagePose } from './race-start.js';
import { sectorApproach } from './sector-practice.js';
import { RaceTracker } from './race.js';
import { CURATED_RIVAL_GHOSTS } from './curated-ghosts.js';
import { importRivalBlob } from './ghost.js';

initSync({ module: readFileSync(new URL('../../rust/pkg/fpv_physics_bg.wasm', import.meta.url)) });

// Probe a 30 cm wide corridor around the displayed route. Restrict narrow
// checks to the segment bounds to keep this cheap on the populated island.
function obstacle(shape) {
  const vec = p => new THREE.Vector3(...p);
  const c = vec(shape.center ?? shape.a);
  const bounds = new THREE.Box3().expandByPoint(c);
  const radius = (shape.radius ?? 0) + 0.15;
  if (shape.type === 'box') {
    const half = vec(shape.half);
    const local = new THREE.Box3(half.clone().negate(), half);
    const up = new THREE.Vector3(0, 0, 1);
    bounds.expandByScalar(half.length() + radius);
    return p => bounds.containsPoint(p) &&
      local.distanceToPoint(p.clone().sub(c).applyAxisAngle(up, -(shape.yaw ?? 0))) < radius;
  }
  if (shape.type === 'sphere') return p => p.distanceTo(c) < radius;
  const line = new THREE.Line3(c, vec(shape.b));
  bounds.expandByPoint(line.end).expandByScalar(radius);
  if (shape.type === 'cylinder') {
    const axis = line.delta(new THREE.Vector3()).normalize();
    return p => {
      if (!bounds.containsPoint(p)) return false;
      const v = p.clone().sub(c);
      const t = v.dot(axis);
      const r = v.addScaledVector(axis, -t).length();
      return Math.hypot(Math.max(-t, t - line.distance(), 0),
        Math.max(r - shape.radius, (shape.inner_radius ?? 0) - r, 0)) < 0.15;
    };
  }
  return p => bounds.containsPoint(p) &&
    line.closestPointToPoint(p, true, new THREE.Vector3()).distanceTo(p) < radius;
}

// Exercise the same serialized payload that the editor sends to the sim.
const example = JSON.parse(JSON.stringify(buildRaceCourse(alderValley())));
for (const [scene, build] of Object.entries({
  alder: terrain => buildCustomWorldLayout(example.world, terrain),
  island: buildWorldLayout, bando: buildBandoLayout, canyon: buildCanyonLayout,
})) {
  describe(scene, () => {
    const sim = new WasmSimulation();
    if (scene !== 'island') {
      sim.set_terrain_from_json(JSON.stringify(scene === 'alder' ? example.world.terrain : venueTerrain(scene)));
    }
    const layout = build(sim.get_terrain(), sim);
    if (layout.roadTerrain) sim.set_terrain_from_json(JSON.stringify(layout.roadTerrain));
    const terrain = sim.get_terrain();
    const obstacles = layout.colliders.map(obstacle);
    sim.set_world_colliders(JSON.stringify(layout.colliders));
    const courses = BUNDLED_CHALLENGES.filter(c => (c.scene ?? 'island') === scene).map(c => c.course);
    if (scene === 'alder') courses.push(example);
    if (scene === 'island') courses.push({ name: 'Island Ridge', gates: sim.get_gates() });

    for (const { name, gates } of courses) {
      it(name + ' survives the start hold at idle', () => {
        const pose = terrainStagePose(gates[0], sim, terrain);
        expect(pose).toBeTruthy();
        const drone = sim.add_drone('cinelog35');
        const controller = sim.add_controller();
        try {
          sim.set_gates(JSON.stringify(gates.filter(g => !isTurnMarker(g))));
          expect(sim.bind_controller(controller, drone)).toBe(true);
          sim.set_drone_position(drone, pose.x, pose.y, pose.z);
          sim.set_drone_yaw(drone, pose.yaw_rad);
          sim.arm_drone(drone);
          sim.set_controller_input(controller, 0, 0, 0, 0, true, -1, 1);
          for (let i = 0; i < 2200; i++) sim.step(0.001);
          const state = sim.get_drone_state(drone);
          expect(state.armed && !state.crashed, JSON.stringify(pose)).toBe(true);
        } finally {
          sim.remove_controller(controller);
          sim.remove_drone(drone);
        }
      });

      it(name + ' has a clear approach to each practice sector', () => {
        for (let i = 1; i < gates.length - 1; i++) {
          const label = name + ' G' + (i + 1);
          const pose = sectorApproach(gates, i);
          expect(pose, label).toBeTruthy();
          const { x, y, z, yaw_rad } = pose;
          const p = new THREE.Vector3(x, y, z);
          const behind = new THREE.Vector3(...gates[i].center).sub(p).dot(new THREE.Vector3(...gateNormal(gates[i])));
          expect(behind, label).toBeGreaterThan(0.05);
          expect(Number.isFinite(yaw_rad), label).toBe(true);
          expect(z, label).toBeGreaterThan(Math.max(sim.sample_height(x, y), terrain.water_level_m) + 0.15);
          expect(obstacles.findIndex(hit => hit(p)), label).toBe(-1);
        }
      });

      it(name + ' aligns rendered gates and scores the visible guide', () => {
        const failures = new Set();
        for (const g of gates.filter(g => !isTurnMarker(g))) {
          const mesh = createGateMesh(g);
          applyGateOrientation(mesh, g);
          mesh.updateMatrixWorld();
          const [x, y, z] = gateNormal(g);
          const normal = new THREE.Vector3(0, 0, -1).transformDirection(mesh.matrixWorld);
          // A centre above ground is insufficient for a tilted frame.
          mesh.traverse(child => {
            if (!child.isMesh) return;
            const vertices = child.geometry.getAttribute('position');
            const v = new THREE.Vector3();
            for (let i = 0; i < vertices.count; i++) {
              v.fromBufferAttribute(vertices, i).applyMatrix4(child.matrixWorld);
              const x = g.center[0] + v.x, y = g.center[1] - v.z, z = g.center[2] + v.y;
              if (z < Math.max(sim.sample_height(x, y), terrain.water_level_m)) {
                failures.add('buried rail ' + (gates.indexOf(g) + 1));
              }
            }
          });
          expect(mesh.quaternion.length()).toBeCloseTo(1, 8);
          expect(normal.dot(new THREE.Vector3(x, z, -y))).toBeCloseTo(1, 8);
        }
        expect([...failures]).toEqual([]);
        const { positions, count } = computeRacingLine(gates, {}, { closed: false });
        const race = new RaceTracker(gates, null, { separateStart: true });
        race.update(gates[0].center.map((v, k) => v - gateNormal(gates[0])[k]), 0);
        const point = new THREE.Vector3();
        const problems = new Map();
        const report = (label, point) => {
          if (!problems.has(label)) problems.set(label, point.toArray().map(n => n.toFixed(2)));
        };
        for (let i = 0; i < count; i++) {
          const p = new THREE.Vector3().fromArray(positions, i * 3);
          race.update(p.toArray(), i + 1);
          if (!i) continue;
          const prev = new THREE.Vector3().fromArray(positions, (i - 1) * 3);
          const steps = Math.ceil(prev.distanceTo(p) / 0.12);
          const leg = Math.ceil(i / 16);
          for (let k = 0; k <= steps; k++) {
            point.lerpVectors(prev, p, k / steps);
            const { x, y, z } = point;
            if (z < Math.max(sim.sample_height(x, y), terrain.water_level_m) + 0.15) report('ground on leg ' + leg, point);
            const idx = obstacles.findIndex(hit => hit(point));
            if (idx !== -1) report('collider ' + idx + ' on leg ' + leg, point);
          }
        }
        expect(race.lapCount, 'next gate ' + (race.nextGate + 1)).toBe(1);
        expect(race.nextGate).toBe(0);
        expect(race.running).toBe(false);
        expect([...problems]).toEqual([]);
      });
    }
  });
}

it('each practice ghost completes the named course', () => {
  for (const { courseId, blob } of CURATED_RIVAL_GHOSTS) {
    const { course } = BUNDLED_CHALLENGES.find(c => c.id === courseId);
    const tracker = new RaceTracker(course.gates);
    for (const s of importRivalBlob(blob, courseId).samples) tracker.update([s.position.x, s.position.y, s.position.z], s.t * 1000);
    expect(tracker.lapCount, courseId).toBe(1);
  }
});
