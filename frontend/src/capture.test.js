import { describe, it, expect } from 'vitest';
import { timestamp, captureFilename } from './capture.js';

// A fixed local Date so the formatted parts are deterministic regardless of the
// machine's timezone (we read the local getters, so construct via local args).
const FIXED = new Date(2026, 5, 13, 9, 4, 7); // 2026-06-13 09:04:07 local

describe('timestamp', () => {
  it('formats YYYY-MM-DD_HH-MM-SS with zero padding', () => {
    expect(timestamp(FIXED)).toBe('2026-06-13_09-04-07');
  });

  it('pads single-digit month, day, and time fields', () => {
    const d = new Date(2026, 0, 1, 1, 2, 3); // 2026-01-01 01:02:03
    expect(timestamp(d)).toBe('2026-01-01_01-02-03');
  });

  it('uses no colons or dots (filesystem-safe)', () => {
    expect(timestamp(FIXED)).not.toMatch(/[:.]/);
  });
});

describe('captureFilename', () => {
  it('builds fpvsim_<label>_<stamp>.<ext>', () => {
    expect(captureFilename('Mini Freestyle', 'png', FIXED))
      .toBe('fpvsim_Mini_Freestyle_2026-06-13_09-04-07.png');
  });

  it('slugs spaces to underscores', () => {
    expect(captureFilename('Cine Whoop 35', 'webm', FIXED))
      .toBe('fpvsim_Cine_Whoop_35_2026-06-13_09-04-07.webm');
  });

  it('strips characters that are not filename-safe', () => {
    expect(captureFilename('drone/#1: "fast"', 'png', FIXED))
      .toBe('fpvsim_drone1_fast_2026-06-13_09-04-07.png');
  });

  it('falls back to "capture" for an empty or whitespace label', () => {
    expect(captureFilename('', 'png', FIXED))
      .toBe('fpvsim_capture_2026-06-13_09-04-07.png');
    expect(captureFilename('   ', 'webm', FIXED))
      .toBe('fpvsim_capture_2026-06-13_09-04-07.webm');
  });

  it('falls back to "capture" when label is null/undefined', () => {
    expect(captureFilename(null, 'png', FIXED))
      .toBe('fpvsim_capture_2026-06-13_09-04-07.png');
    expect(captureFilename(undefined, 'png', FIXED))
      .toBe('fpvsim_capture_2026-06-13_09-04-07.png');
  });

  it('honors the provided extension', () => {
    expect(captureFilename('x', 'webm', FIXED)).toMatch(/\.webm$/);
    expect(captureFilename('x', 'png', FIXED)).toMatch(/\.png$/);
  });
});
