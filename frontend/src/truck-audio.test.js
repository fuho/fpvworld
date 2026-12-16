import { describe, it, expect } from 'vitest';
import { TRUCK_ENGINE_PROFILES } from './truck-engine-profiles.js';
import {
  buildValvetrainSamples,
  buildStarterSamples,
  buildShutdownSamples,
} from './truck-audio.js';

const SR = 24000;
const MECH = {
  valveLevelIdle: 0.28,
  valveSeatHz: 920,
  valveRockerHz: 2200,
  valveClickHz: 4400,
  valveLashJitter: 0.25,
  crankDurationS: 1.0,
  crankStartRpm: 185,
  crankEndRpm: 240,
  starterToneHz: 130,
  starterGearHz: 320,
  flareMult: 1.65,
  shutdownDurationS: 0.85,
  shutdownPulses: 5,
};

function rms(arr, start = 0, end = arr.length) {
  let sum = 0;
  const n = Math.max(1, end - start);
  for (let i = start; i < end; i++) sum += arr[i] * arr[i];
  return Math.sqrt(sum / n);
}

describe('truck-audio procedural synthesis', () => {
  it('synthesizes rhythmic impulse-train valvetrain samples for every truck preset', () => {
    for (const prof of Object.values(TRUCK_ENGINE_PROFILES)) {
      const buf = buildValvetrainSamples(SR, prof, MECH);
      expect(buf.length).toBeGreaterThan(SR);
      let peak = 0;
      for (let i = 0; i < buf.length; i++) {
        expect(Number.isFinite(buf[i])).toBe(true);
        peak = Math.max(peak, Math.abs(buf[i]));
      }
      const level = rms(buf);
      // High crest factor (peak / RMS > 2.2) proves sharp impulsive valve clicks, not flat hiss!
      expect(peak).toBeGreaterThan(0.5);
      expect(peak / Math.max(1e-6, level)).toBeGreaterThan(2.2);
    }
  });

  it('synthesizes compression-modulated multi-stroke starter samples (not flat)', () => {
    const prof = TRUCK_ENGINE_PROFILES.ford_f350_70s;
    const buf = buildStarterSamples(SR, prof, MECH);
    expect(buf.length).toBeGreaterThan(Math.floor(SR * 1.2));

    // Measure window RMS across 40 ms chunks during cranking (0.1s .. 0.9s) and confirm
    // genuine compression lugging modulation (max/min window RMS ratio > 1.35).
    const win = Math.floor(0.04 * SR);
    const levels = [];
    for (let i = Math.floor(0.10 * SR); i + win < Math.floor(0.90 * SR); i += win) {
      levels.push(rms(buf, i, i + win));
    }
    const maxL = Math.max(...levels);
    const minL = Math.min(...levels);
    expect(maxL).toBeGreaterThan(0.08);
    expect(maxL / Math.max(1e-5, minL)).toBeGreaterThan(1.35);
  });

  it('synthesizes decelerating multi-pulse shutdown coast-down for normal & flooded stops', () => {
    const prof = TRUCK_ENGINE_PROFILES.gmc_sierra_gmt800;
    for (const flooded of [false, true]) {
      const buf = buildShutdownSamples(SR, prof, MECH, flooded);
      expect(buf.length).toBeGreaterThan(Math.floor(SR * 0.7));
      const earlyRms = rms(buf, 0, Math.floor(0.35 * SR));
      const endRms = rms(buf, buf.length - Math.floor(0.08 * SR), buf.length);
      expect(earlyRms).toBeGreaterThan(0.05);
      expect(endRms).toBeLessThan(earlyRms * 0.55);
    }
  });
});
