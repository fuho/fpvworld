import { describe, expect, it } from 'vitest';
import { spectrumBands, clipLevels, matchGain, RECORDINGS, comparisonLog } from './matching.js';
import { sampleLog } from './player.js';

describe('studio comparison', () => {
  it('ignores silent gaps and measures energy across channels', () => {
    const levels = clipLevels({
      length: 20, sampleRate: 100, numberOfChannels: 2,
      getChannelData: ch => new Float32Array(20).fill(ch ? -0.25 : 0.25, 10),
    });
    expect(levels.rms).toBeCloseTo(0.25);
    expect(matchGain(levels, 0.1)).toBeCloseTo(0.4);
  });
  it('bounds boosts for quiet, transient and silent clips', () => {
    expect(matchGain({ rms: 0.01, peak: 0.02 }, 0.3)).toBe(2);
    expect(matchGain({ rms: 0.1, peak: 1 }, 0.2)).toBe(0.95);
    expect(matchGain({ rms: 0, peak: 0 }, 0.2)).toBe(0);
  });
  it('feeds all four motors over the same six seconds as the recording', () => {
    for (const spec of Object.values(RECORDINGS)) {
      const log = comparisonLog(spec);
      expect(log.time.at(-1)).toBe(6);
      const sample = sampleLog(log, 1);
      expect(sample.motors).toHaveLength(4);
      expect(sample.battery_voltage).toBe(spec.voltage);
      expect(sample.motors[0].target_rpm).toBeCloseTo(spec.rpm * (spec.ramp ? 1.53 : 1));
    }
  });
});

it('normalises power in dB and excludes frequencies outside the displayed bands', () => {
  const bins = new Float32Array(2400).fill(-Infinity);
  bins[5] = bins[1600] = 0;
  bins[10] = -20;
  bins[800] = -30;
  expect(spectrumBands(bins, 48000)[0]).toBeCloseTo(100 * 10 / 11);
  expect(spectrumBands(bins.fill(-Infinity), 48000)).toBeNull();
});
