import { describe, it, expect } from 'vitest';
import {
  rushGain,
  rushFilterHz,
  howlGain,
  buffetGain,
  WIND_PARAMS,
  WIND_PLUGIN_DESCRIPTOR,
} from './wind-audio.js';
import { serializePatch, deserializePatch } from './audio-plugin.js';

describe('rushGain', () => {
  it('is 0 at rest', () => {
    expect(rushGain(0, 22)).toBe(0);
  });

  it('rises monotonically with airspeed', () => {
    expect(rushGain(5, 22)).toBeLessThan(rushGain(10, 22));
    expect(rushGain(10, 22)).toBeLessThan(rushGain(20, 22));
  });

  it('reaches 1 at the speed reference', () => {
    expect(rushGain(22, 22)).toBeCloseTo(1, 5);
  });

  it('is clamped to 1 above the reference', () => {
    expect(rushGain(100, 22)).toBe(1);
  });

  it('handles negative / NaN as 0', () => {
    expect(rushGain(-5, 22)).toBe(0);
    expect(rushGain(NaN, 22)).toBe(0);
  });

  it('is cubic (t^3) at mid-speed', () => {
    expect(rushGain(11, 22)).toBeCloseTo(0.125, 3);
  });
});

describe('rushFilterHz', () => {
  it('is at the lo value at rest', () => {
    expect(rushFilterHz(0, 420, 1950, 22)).toBeCloseTo(420, 5);
  });

  it('is at the hi value at the speed reference', () => {
    expect(rushFilterHz(22, 420, 1950, 22)).toBeCloseTo(1950, 5);
  });

  it('rises monotonically with airspeed', () => {
    expect(rushFilterHz(5, 420, 1950, 22)).toBeLessThan(rushFilterHz(15, 420, 1950, 22));
  });
});

describe('howlGain', () => {
  it('is 0 at calm', () => {
    expect(howlGain(0, 8)).toBe(0);
  });

  it('reaches 1 at the howl reference wind speed', () => {
    expect(howlGain(8, 8)).toBeCloseTo(1, 5);
  });

  it('is clamped to 1 above the reference', () => {
    expect(howlGain(100, 8)).toBe(1);
  });

  it('rises linearly', () => {
    expect(howlGain(4, 8)).toBeCloseTo(0.5, 5);
  });

  it('handles NaN as 0', () => {
    expect(howlGain(NaN, 8)).toBe(0);
  });
});

describe('buffetGain', () => {
  it('is 0 when calm, still, and out of propwash', () => {
    expect(buffetGain(0, 0, 0)).toBe(0);
  });

  it('rises with ambient wind, high airspeed, and propwash intensity', () => {
    expect(buffetGain(0, 6, 0)).toBeGreaterThan(buffetGain(0, 2, 0));
    expect(buffetGain(18, 0, 0)).toBeGreaterThan(buffetGain(6, 0, 0));
    expect(buffetGain(5, 0, 0.8)).toBeGreaterThan(buffetGain(5, 0, 0));
  });

  it('is clamped to [0, 1]', () => {
    expect(buffetGain(50, 30, 2)).toBe(1);
    expect(buffetGain(NaN, -3, NaN)).toBe(0);
  });
});

describe('WIND_PLUGIN_DESCRIPTOR', () => {
  it('exposes valid VST/WAM parameter metadata and round-trips patches', () => {
    expect(WIND_PLUGIN_DESCRIPTOR.id).toBe('com.fpvsim.wind-synth');
    expect(WIND_PLUGIN_DESCRIPTOR.parameters).toBe(WIND_PARAMS);
    const patch = serializePatch(WIND_PLUGIN_DESCRIPTOR, { wVolume: 0.7, buffetLevel: 1.1, rushLo: 360 }, 'Coastal Gust');
    const back = deserializePatch(patch, WIND_PLUGIN_DESCRIPTOR);
    expect(back.name).toBe('Coastal Gust');
    expect(back.params.buffetLevel).toBeCloseTo(1.1, 5);
    expect(back.params.rushLo).toBeCloseTo(360, 5);
  });
});
