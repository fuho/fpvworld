import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { initSync, WasmSimulation } from '../../rust/pkg/fpv_physics.js';
import {
  VENUE_LINES, allVenueLines, lineForVenue, FreestyleLineSession, LinePlayback,
  loadBestLine, saveBestLine,
} from './freestyle-lines.js';
import { buildBandoLayout } from './bando-layout.js';
import { buildCanyonLayout } from './canyon-layout.js';
import { buildWorldLayout } from './world-layout.js';
import { buildCustomWorldLayout } from './custom-world.js';
import { alderValley } from './maps-editor/alder-valley.js';
import { buildRaceCourse } from './maps-editor/send-to-race.js';
import { venueTerrain } from './venue.js';
import { minDistanceToColliders } from './freestyle.js';

initSync({ module: readFileSync(new URL('../../rust/pkg/fpv_physics_bg.wasm', import.meta.url)) });

function makeStore() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
}

function buildVenueEnv(scene) {
  const sim = new WasmSimulation();
  let layout;
  if (scene === 'island') {
    layout = buildWorldLayout(sim.get_terrain(), sim);
    if (layout.roadTerrain) sim.set_terrain_from_json(JSON.stringify(layout.roadTerrain));
  } else if (scene === 'alder') {
    const course = JSON.parse(JSON.stringify(buildRaceCourse(alderValley())));
    sim.set_terrain_from_json(JSON.stringify(course.world.terrain));
    layout = buildCustomWorldLayout(course.world, sim.get_terrain());
  } else {
    sim.set_terrain_from_json(JSON.stringify(venueTerrain(scene)));
    layout = scene === 'bando' ? buildBandoLayout(sim.get_terrain()) : buildCanyonLayout(sim.get_terrain());
  }
  const terrain = sim.get_terrain();
  return {
    sim,
    terrain,
    colliders: layout.colliders,
    groundHeightAt: (x, y) => Math.max(sim.sample_height(x, y), terrain.water_level_m),
    nearestObstacleDist: (pos) => minDistanceToColliders(pos, layout.colliders, 10),
  };
}

function replayDemoIntoSession(line, env, hz = 60, store = makeStore(), opts = {}) {
  const session = new FreestyleLineSession(line, 0.3, {
    groundHeightAt: env.groundHeightAt,
    nearestObstacleDist: env.nearestObstacleDist,
    getDroneName: () => 'Nazgul5 V3',
    store,
  });
  expect(session.hold(false, 0)).toBe(true);
  expect(session.hold(true, 0.1)).toBe(true);
  expect(session.hold(true, 0.35)).toBe(false);

  const playback = new LinePlayback(line.demo, 'demo', line.title);
  const dt = 1 / hz;
  let nowMs = 0;
  // Run slightly past the demo end so follow-through settle completes cleanly.
  const totalSteps = Math.ceil((playback.duration + 1.0) * hz);
  for (let i = 0; i <= totalSteps && !session.result; i++) {
    const frame = playback.step(i === 0 ? 0 : dt);
    const state = {
      position: frame.pose.position,
      orientation: frame.pose.orientation,
      linear_velocity: frame.velocity,
      angular_velocity: { x: 0, y: 0, z: 0 },
      armed: opts.disarmAtStep === i ? false : true,
      crashed: opts.crashAtStep === i,
      on_ground: false,
      god_mode: !!opts.godMode,
    };
    session.update(state, dt, nowMs);
    nowMs += dt * 1000;
  }
  return session;
}

describe('venue freestyle lines', () => {
  it('defines a distinct signature line for every venue', () => {
    expect(allVenueLines().map((l) => l.scene).sort()).toEqual(['alder', 'bando', 'canyon', 'island']);
    expect(lineForVenue('unknown').scene).toBe('island');
  });

  for (const scene of ['bando', 'canyon', 'island', 'alder']) {
    describe(scene, () => {
      const env = buildVenueEnv(scene);
      const line = VENUE_LINES[scene];

      it('has a clear air-start and collider-free demonstration flight', () => {
        const s = line.start;
        expect(s.z).toBeGreaterThan(env.groundHeightAt(s.x, s.y) + 1.5);
        expect(env.nearestObstacleDist(s)).toBeGreaterThan(0.5);

        for (const sample of line.demo) {
          const p = sample.position;
          const surface = env.groundHeightAt(p.x, p.y);
          expect(p.z, `${scene} t=${sample.t}`).toBeGreaterThan(surface + 0.5);
          expect(env.nearestObstacleDist(p), `${scene} t=${sample.t} (${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)})`).toBeGreaterThan(0.4);
        }
      });

      it('demo completes feature checkpoint and all required tricks at 20, 60 and 120 Hz', () => {
        for (const hz of [20, 60, 120]) {
          const store = makeStore();
          const session = replayDemoIntoSession(line, env, hz, store);
          expect(session.featureHit, `${scene} feature @ ${hz}Hz`).toBe(true);
          for (const trick of line.requiredTricks) {
            expect(session.tricksHit.has(trick), `${scene} trick ${trick} @ ${hz}Hz`).toBe(true);
          }
          expect(session.result?.completed, `${scene} completed @ ${hz}Hz`).toBe(true);
          expect(session.result?.clean).toBe(true);
          expect(session.result?.improved).toBe(true);
          expect(session.result?.score).toBeGreaterThan(0);

          const saved = loadBestLine(line.id, store);
          expect(saved).toBeTruthy();
          expect(saved.score).toBe(session.result.score);
          expect(saved.samples.length).toBeGreaterThan(10);
        }
      });
    });
  }

  it('rejects god-mode runs from best clean line and handles crashes/disarms cleanly', () => {
    const env = buildVenueEnv('bando');
    const line = VENUE_LINES.bando;
    const store = makeStore();

    const crashed = replayDemoIntoSession(line, env, 60, store, { crashAtStep: 30 });
    expect(crashed.result?.completed).toBe(false);
    expect(crashed.result?.reason).toBe('Crashed');
    expect(loadBestLine(line.id, store)).toBeNull();

    const assisted = replayDemoIntoSession(line, env, 60, store, { godMode: true });
    expect(assisted.result?.completed).toBe(true);
    expect(assisted.result?.clean).toBe(false);
    expect(loadBestLine(line.id, store)).toBeNull();

    // Saving a valid best line and loading it back works and ignores corrupted storage
    expect(saveBestLine(line.id, { score: 500, durationMs: 4200, tricks: ['POWER LOOP'], droneName: 'Nazgul', samples: line.demo }, store)).toBe(true);
    expect(loadBestLine(line.id, store)?.score).toBe(500);
    expect(loadBestLine(line.id, { getItem: () => 'corrupt' })).toBeNull();
  });

  it('LinePlayback smoothly steps, computes velocity, finishes and restarts', () => {
    const line = VENUE_LINES.canyon;
    const pb = new LinePlayback(line.demo, 'demo', line.title);
    const start = pb.step(0);
    expect(start.progress).toBe(0);
    expect(start.finished).toBe(false);
    const mid = pb.step(pb.duration / 2);
    expect(mid.progress).toBeCloseTo(0.5, 2);
    expect(Math.hypot(mid.velocity.x, mid.velocity.y, mid.velocity.z)).toBeGreaterThan(5);
    const end = pb.step(pb.duration);
    expect(end.finished).toBe(true);
    expect(end.progress).toBe(1);
    pb.restart();
    expect(pb.finished).toBe(false);
    expect(pb.elapsed).toBe(0);
  });
});
