// Repeatable WASM handling comparison between a micro whoop and a 5-inch freestyle quad
// across five core maneuvers: hover, braking, roll-stop, descending turn, and dive recovery.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { initSync, WasmSimulation } from '../../rust/pkg/fpv_physics.js';
import { getJsonDrone } from './drone-library.js';
import { airStartThrottle } from './air-start.js';
import { computeBodyUpZ } from './freestyle-score.js';

initSync({ module: readFileSync(new URL('../../rust/pkg/fpv_physics_bg.wasm', import.meta.url)) });

function runCraft(key, fn) {
  const sim = new WasmSimulation();
  const config = getJsonDrone(key);
  const hover = airStartThrottle(WasmSimulation, config);
  try {
    const id = sim.add_drone_from_json(JSON.stringify(config));
    const rc = sim.add_controller();
    sim.bind_controller(rc, id);
    sim.set_drone_position(id, 0, 0, 45);
    sim.arm_drone(id);
    const stepMs = (ms, { throttle = hover, yaw = 0, pitch = 0, roll = 0, acro = false } = {}) => {
      sim.set_controller_input(rc, throttle, yaw, pitch, roll, true, acro ? 1 : -1, 1);
      let state;
      for (let i = 0; i < ms; i++) {
        sim.step(0.001);
        state = sim.get_drone_state(id);
      }
      return state;
    };
    return fn({ sim, id, rc, hover, config, stepMs });
  } finally {
    sim.free();
  }
}

describe('flight model handling comparison: micro whoop vs 5-inch', () => {
  it('1. hover: stabilizes both craft and reflects higher 5-inch thrust-to-weight', () => {
    const whoop = runCraft('micro_whoop', ({ hover, stepMs }) => {
      const end = stepMs(1000, { throttle: hover });
      return { hover, z: end.position.z, vz: end.linear_velocity.z, crashed: end.crashed };
    });
    const fiveIn = runCraft('nazgul5_v3', ({ hover, stepMs }) => {
      const end = stepMs(1000, { throttle: hover });
      return { hover, z: end.position.z, vz: end.linear_velocity.z, crashed: end.crashed };
    });

    expect(whoop.crashed).toBe(false);
    expect(fiveIn.crashed).toBe(false);
    expect(Math.abs(whoop.z - 45)).toBeLessThan(1.5);
    expect(Math.abs(fiveIn.z - 45)).toBeLessThan(1.5);
    expect(fiveIn.hover).toBeLessThan(whoop.hover);
  });

  it('2. braking: arrests forward cruise cleanly on both craft without tumbling', () => {
    const measureBrake = (key) => runCraft(key, ({ hover, stepMs }) => {
      stepMs(250, { throttle: hover });
      // Accelerate forward in Angle mode
      const peak = stepMs(1000, { throttle: Math.min(0.9, hover + 0.16), pitch: 0.65 });
      const peakVy = peak.linear_velocity.y;
      // Hard pitch-back brake
      const braked = stepMs(800, { throttle: Math.min(0.92, hover + 0.14), pitch: -0.75 });
      return {
        peakVy,
        endVy: braked.linear_velocity.y,
        drop: peakVy - braked.linear_velocity.y,
        upZ: computeBodyUpZ(braked.orientation),
        crashed: braked.crashed,
      };
    });

    const whoop = measureBrake('micro_whoop');
    const fiveIn = measureBrake('nazgul5_v3');

    for (const res of [whoop, fiveIn]) {
      expect(res.crashed).toBe(false);
      expect(res.peakVy).toBeGreaterThan(3.5);
      expect(res.drop).toBeGreaterThan(res.peakVy * 0.65);
      expect(res.upZ).toBeGreaterThan(0.2);
    }
    expect(fiveIn.peakVy).toBeGreaterThan(whoop.peakVy);
  });

  it('3. roll-stop: snaps into roll and settles with bounded bounceback in Acro + Air', () => {
    const measureRollStop = (key) => runCraft(key, ({ sim, id, rc, hover, stepMs }) => {
      stepMs(200, { throttle: hover, acro: true });
      // Command strong roll pulse
      let peakRate = 0;
      sim.set_controller_input(rc, hover, 0, 0, 1.0, true, 1, 1);
      for (let i = 0; i < 200; i++) {
        sim.step(0.001);
        peakRate = Math.max(peakRate, Math.abs(sim.get_drone_state(id).angular_velocity.y));
      }
      // Snap sticks to center and monitor bounceback / settling
      let maxReversal = 0;
      let settledRate = 0;
      const sign = Math.sign(sim.get_drone_state(id).angular_velocity.y) || 1;
      sim.set_controller_input(rc, hover, 0, 0, 0, true, 1, 1);
      for (let i = 0; i < 350; i++) {
        sim.step(0.001);
        const rate = sim.get_drone_state(id).angular_velocity.y;
        if (rate * sign < 0) maxReversal = Math.max(maxReversal, Math.abs(rate));
        if (i === 349) settledRate = Math.abs(rate);
      }
      return { peakRate, maxReversal, settledRate, crashed: sim.get_drone_state(id).crashed };
    });

    const whoop = measureRollStop('micro_whoop');
    const fiveIn = measureRollStop('nazgul5_v3');

    for (const res of [whoop, fiveIn]) {
      expect(res.crashed).toBe(false);
      expect(res.peakRate).toBeGreaterThan(5.0);
      expect(res.settledRate).toBeLessThan(0.5);
      expect(res.maxReversal).toBeLessThan(res.peakRate * 0.35);
    }
  });

  it('4. descending turn: maintains controlled banking descent without tumble', () => {
    const measureDescTurn = (key) => runCraft(key, ({ hover, stepMs }) => {
      stepMs(250, { throttle: hover });
      const start = stepMs(500, { throttle: hover, pitch: 0.45 });
      const end = stepMs(1200, { throttle: Math.max(0.06, hover * 0.52), pitch: 0.3, roll: 0.45, yaw: 0.35 });
      return {
        altLoss: start.position.z - end.position.z,
        speedXY: Math.hypot(end.linear_velocity.x, end.linear_velocity.y),
        upZ: computeBodyUpZ(end.orientation),
        crashed: end.crashed,
      };
    });

    const whoop = measureDescTurn('micro_whoop');
    const fiveIn = measureDescTurn('nazgul5_v3');

    for (const res of [whoop, fiveIn]) {
      expect(res.crashed).toBe(false);
      expect(res.altLoss).toBeGreaterThan(1.0);
      expect(res.speedXY).toBeGreaterThan(1.5);
      expect(res.upZ).toBeGreaterThan(0.35);
    }
    expect(fiveIn.speedXY).toBeGreaterThan(whoop.speedXY);
  });

  it('5. dive recovery: pulls out of steep descent with 5-inch arresting faster than whoop', () => {
    const measureRecovery = (key) => runCraft(key, ({ sim, id, rc, hover, stepMs }) => {
      // Enter steep descent from 45 m
      stepMs(1000, { throttle: 0.05, pitch: 0.25 });
      const diveState = sim.get_drone_state(id);
      const diveVz = diveState.linear_velocity.z;
      const diveZ = diveState.position.z;
      // Full level recovery punch
      let recoverMs = null;
      let minZ = diveZ;
      sim.set_controller_input(rc, Math.min(0.95, hover + 0.48), 0, 0, 0, true, -1, 1);
      for (let i = 1; i <= 1500; i++) {
        sim.step(0.001);
        const st = sim.get_drone_state(id);
        minZ = Math.min(minZ, st.position.z);
        if (recoverMs === null && st.linear_velocity.z >= 0) recoverMs = i;
      }
      const end = sim.get_drone_state(id);
      return { diveVz, recoverMs, dropDuringRecovery: diveZ - minZ, minZ, crashed: end.crashed };
    });

    const whoop = measureRecovery('micro_whoop');
    const fiveIn = measureRecovery('nazgul5_v3');

    for (const res of [whoop, fiveIn]) {
      expect(res.crashed).toBe(false);
      expect(res.diveVz).toBeLessThan(-6.0);
      expect(res.recoverMs).not.toBeNull();
      expect(res.minZ).toBeGreaterThan(15);
    }
    expect(fiveIn.recoverMs).toBeLessThan(whoop.recoverMs);
  });
});
