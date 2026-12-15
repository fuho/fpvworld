import { describe, it, expect } from 'vitest';
import {
  PATCH_SCHEMA,
  normalizeParam,
  denormalizeParam,
  formatParamValue,
  serializePatch,
  deserializePatch,
} from './audio-plugin.js';

const DESC = {
  id: 'com.fpvsim.test-synth',
  name: 'Test Synth',
  vendor: 'FPV Sim',
  version: '1.0.0',
  category: 'Synth',
  parameters: [
    { id: 'freq', label: 'Cutoff', unit: 'Hz', min: 100, max: 10000, def: 1000, curve: 'log', group: 'Filter', bank: 0 },
    { id: 'mix', label: 'Mix', unit: '%', min: 0, max: 1, def: 0.5, curve: 'linear', group: 'Master', bank: 0 },
    { id: 'delay', label: 'Delay', unit: 'ms', min: 0.5, max: 8, def: 2.5, curve: 'linear', group: 'FX', bank: 0 },
  ],
};

describe('audio-plugin VST/WAM parameter contract', () => {
  it('round-trips log and linear parameters cleanly', () => {
    const freq = DESC.parameters[0];
    expect(normalizeParam(freq, 1000)).toBeCloseTo(0.5, 5);
    expect(denormalizeParam(freq, 0.5)).toBeCloseTo(1000, 3);
    expect(denormalizeParam(freq, 0)).toBeCloseTo(100, 5);
    expect(denormalizeParam(freq, 1)).toBeCloseTo(10000, 5);

    const mix = DESC.parameters[1];
    expect(normalizeParam(mix, 0.25)).toBeCloseTo(0.25, 5);
    expect(denormalizeParam(mix, 0.75)).toBeCloseTo(0.75, 5);
  });

  it('formats physical units cleanly', () => {
    expect(formatParamValue(DESC.parameters[0], 450)).toBe('450 Hz');
    expect(formatParamValue(DESC.parameters[0], 2400)).toBe('2.40 kHz');
    expect(formatParamValue(DESC.parameters[1], 0.49)).toBe('49%');
    expect(formatParamValue(DESC.parameters[2], 2.8)).toBe('2.8 ms');
  });

  it('serializes and deserializes versioned patches with clamping and pluginId guard', () => {
    const patch = serializePatch(DESC, { freq: 99999, mix: 0.35, delay: 4.2 }, 'My Patch');
    expect(patch.schema).toBe(PATCH_SCHEMA);
    expect(patch.pluginId).toBe('com.fpvsim.test-synth');
    expect(patch.params.freq).toBe(10000);

    const parsed = deserializePatch(JSON.stringify(patch), DESC);
    expect(parsed.name).toBe('My Patch');
    expect(parsed.params).toEqual({ freq: 10000, mix: 0.35, delay: 4.2 });

    expect(() => deserializePatch({ ...patch, pluginId: 'com.other.plugin' }, DESC)).toThrow(/not com\.fpvsim\.test-synth/);
  });

  it('accepts legacy flat parameter maps', () => {
    const parsed = deserializePatch({ freq: 500, mix: 0.8 }, DESC);
    expect(parsed.params).toEqual({ freq: 500, mix: 0.8, delay: 2.5 });
  });
});
