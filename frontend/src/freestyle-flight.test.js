import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { initSync, WasmSimulation } from '../../rust/pkg/fpv_physics.js';
import { getJsonDrone } from './drone-library.js';
import { createFreestyleFlowDetector } from './freestyle.js';
import { createFreestyleScorer } from './freestyle-score.js';

initSync({ module: readFileSync(new URL('../../rust/pkg/fpv_physics_bg.wasm', import.meta.url)) });

// Open-loop stick tapes on the stock Nazgul, Acro + Air. Each row gives
// duration (ms), throttle, pitch, roll. No attitude or position overrides
// after launch. Sample the identical flight at different display rates.
const flights = [
  ['roll', [[500, .27], [392, .25, 0, 1], [400, .27]], ['roll'], 120],
  ['unfinished roll', [[500, .27], [377, .25, 0, 1], [400, .27]], [], 0],
  ['flip', [[500, .27], [392, .25, -1], [400, .27]], ['flip'], 150],
  ['split S', [[500, .27], [205, .18, 0, 1], [440, .02], [208, .13, -1], [350, .45], [450, .27]],
    ['split_s'], 260],
  ['inverted loop', [[500, .27], [180, .34, .5], [1220, .30], [510, .51, -.54], [240, .40, -.54],
    [190, .08, -.54], [440, .02], [470, .10, -.54], [275, .46, -.54], [490, .38]],
    ['inverted_hang', 'power_loop'], 620],
  ['dive into a low pass', [[500, .27], [250, .26, .45], [1700, .10], [120, .5, -.4], [300, .60], [1260, .316]],
    ['dive_drop', 'proximity_skim'], 440],
];

describe('stick-driven freestyle recognition', () => {
  it.each(flights)('scores %s consistently in both modes from 20–240 Hz', (_, tape, expected, score) => {
    const sim = new WasmSimulation();
    try {
      const id = sim.add_drone_from_json(JSON.stringify(getJsonDrone('nazgul5_v3')));
      const ctl = sim.add_controller();
      sim.bind_controller(ctl, id);
      sim.set_drone_position(id, 0, 0, 16.5);
      sim.arm_drone(id);
      const world = { groundHeightAt: (x, y) => sim.sample_height(x, y) };
      const pilots = [20, 30, 50, 60, 90, 120, 240].map(hz => ({
        hz, prev: 0, next: 0, events: [],
        flow: createFreestyleFlowDetector(world), timed: createFreestyleScorer(world),
      }));
      let ms = 0;
      for (const [duration, throttle, pitch = 0, roll = 0] of tape) {
        sim.set_controller_input(ctl, throttle, 0, pitch, roll, true, 1, 1);
        for (let i = 0; i < duration; i++) {
          sim.step(0.001);
          ms++;
          let state;
          for (const p of pilots) {
            if (ms < p.next) continue;
            state ??= sim.get_drone_state(id);
            if (!state.armed || state.crashed) throw new Error('Flight interrupted at ' + ms);
            const dt = (ms - p.prev) / 1000;
            const events = p.timed.update(state, dt, ms);
            const passive = p.flow.update(state, dt, ms);
            if (events.length || passive.length) expect(passive).toEqual(events);
            for (const ev of events) p.events.push(ev.type);
            p.prev = ms;
            p.next += 1000 / p.hz;
          }
        }
      }
      for (const p of pilots) {
        expect(p.events, p.hz + ' Hz').toEqual(expected);
        expect(p.flow.getState(ms).score).toBe(score);
        expect(p.timed.getRunSummary().score).toBe(score);
      }
    } finally {
      sim.free();
    }
  });
});
