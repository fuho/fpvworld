import { describe, it, expect } from 'vitest';
import { fft, realFft, psd, nextPow2, zeroPadToPow2 } from './fft.js';

describe('nextPow2', () => {
  it('returns 1 for n=1', () => expect(nextPow2(1)).toBe(1));
  it('returns 2 for n=2', () => expect(nextPow2(2)).toBe(2));
  it('returns 4 for n=3', () => expect(nextPow2(3)).toBe(4));
  it('returns 8 for n=7', () => expect(nextPow2(7)).toBe(8));
  it('returns 8 for n=8', () => expect(nextPow2(8)).toBe(8));
  it('returns 16 for n=9', () => expect(nextPow2(9)).toBe(16));
});

describe('zeroPadToPow2', () => {
  it('output length is a power of 2', () => {
    const out = zeroPadToPow2(new Float64Array([1, 2, 3]));
    expect(out.length).toBe(4);
  });

  it('first samples match the input', () => {
    const src = new Float64Array([1, 2, 3]);
    const out = zeroPadToPow2(src);
    expect(out[0]).toBeCloseTo(1, 5);
    expect(out[1]).toBeCloseTo(2, 5);
    expect(out[2]).toBeCloseTo(3, 5);
  });

  it('tail is zero-padded', () => {
    const out = zeroPadToPow2(new Float64Array([1, 2, 3]));
    expect(out[3]).toBeCloseTo(0, 5);
  });
});

describe('fft — DC signal (all ones, N=4)', () => {
  it('re[0] = N, im[0] = 0, other bins ≈ 0', () => {
    const N = 4;
    const re = new Float64Array([1, 1, 1, 1]);
    const im = new Float64Array(N);
    fft(re, im);
    expect(re[0]).toBeCloseTo(N, 5);
    expect(im[0]).toBeCloseTo(0, 5);
    for (let k = 1; k < N; k++) {
      expect(re[k]).toBeCloseTo(0, 5);
      expect(im[k]).toBeCloseTo(0, 5);
    }
  });
});

describe('fft — pure cosine at k=1, N=8', () => {
  it('energy concentrated in bins 1 and N-1, magnitude ≈ N/2', () => {
    const N = 8;
    const re = new Float64Array(N);
    // x[n] = cos(2π·1·n/N)
    for (let n = 0; n < N; n++) re[n] = Math.cos(2 * Math.PI * n / N);
    const im = new Float64Array(N);
    fft(re, im);

    const mag1 = Math.sqrt(re[1] * re[1] + im[1] * im[1]);
    const magN1 = Math.sqrt(re[N - 1] * re[N - 1] + im[N - 1] * im[N - 1]);
    expect(mag1).toBeCloseTo(N / 2, 5);
    expect(magN1).toBeCloseTo(N / 2, 5);

    // All other bins near zero
    for (let k = 0; k < N; k++) {
      if (k === 1 || k === N - 1) continue;
      const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
      expect(mag).toBeCloseTo(0, 9);
    }
  });
});

describe('realFft — known signal [1,2,3,4]', () => {
  // Hand-computed DFT for [1,2,3,4]:
  //   X[0] = 10+0i
  //   X[1] = -2+2i
  //   X[2] = -2+0i
  //   X[3] = -2-2i
  it('matches hand-computed DFT values', () => {
    const { re, im } = realFft(new Float64Array([1, 2, 3, 4]));
    expect(re[0]).toBeCloseTo(10, 5);
    expect(im[0]).toBeCloseTo(0,  5);
    expect(re[1]).toBeCloseTo(-2, 5);
    expect(im[1]).toBeCloseTo(2,  5);
    expect(re[2]).toBeCloseTo(-2, 5);
    expect(im[2]).toBeCloseTo(0,  5);
    expect(re[3]).toBeCloseTo(-2, 5);
    expect(im[3]).toBeCloseTo(-2, 5);
  });

  it('satisfies conjugate symmetry (X[N-k] = conj(X[k]))', () => {
    const { re, im } = realFft(new Float64Array([1, 2, 3, 4]));
    const N = 4;
    for (let k = 1; k < N; k++) {
      expect(re[k]).toBeCloseTo(re[N - k], 5);
      expect(im[k]).toBeCloseTo(-im[N - k], 5);
    }
  });
});

describe('psd — pure sine at fs/4, N=256', () => {
  const N = 256;
  const fs = 1000; // Hz
  // Sine at fs/4 = 250 Hz → bin index = N/4 = 64
  const signal = new Float64Array(N);
  for (let n = 0; n < N; n++) signal[n] = Math.sin(2 * Math.PI * (fs / 4) * n / fs);
  const { freqs, power } = psd(signal, fs);

  it('returns N/2+1 bins', () => {
    expect(freqs.length).toBe(N / 2 + 1);
    expect(power.length).toBe(N / 2 + 1);
  });

  it('peak bin is at fs/4 Hz', () => {
    let peakIdx = 0;
    for (let k = 1; k < power.length; k++) {
      if (power[k] > power[peakIdx]) peakIdx = k;
    }
    expect(freqs[peakIdx]).toBeCloseTo(fs / 4, 2);
  });

  it('DC power is near zero', () => {
    expect(power[0]).toBeCloseTo(0, 5);
  });

  it('peak power magnitude is approximately 0.5 (unit-amplitude sine)', () => {
    let peakPow = 0;
    for (let k = 0; k < power.length; k++) {
      if (power[k] > peakPow) peakPow = power[k];
    }
    // For a unit sine of length N: PSD peak = 2*(N/2)^2/N^2 = 0.5
    expect(peakPow).toBeCloseTo(0.5, 2);
  });
});

describe('psd — DC signal', () => {
  const N = 64;
  const fs = 500;
  const signal = new Float64Array(N).fill(1);
  const { power } = psd(signal, fs);

  it('power concentrated in bin 0', () => {
    let maxOtherPow = 0;
    for (let k = 1; k < power.length; k++) {
      if (power[k] > maxOtherPow) maxOtherPow = power[k];
    }
    expect(power[0]).toBeGreaterThan(maxOtherPow * 1000);
  });

  it('all non-DC bins are near zero', () => {
    for (let k = 1; k < power.length; k++) {
      expect(power[k]).toBeCloseTo(0, 5);
    }
  });
});

describe('psd — bin count', () => {
  it('returns N/2+1 bins for various sizes', () => {
    for (const N of [16, 32, 128]) {
      const sig = new Float64Array(N).fill(0);
      const { freqs, power } = psd(sig, 1000);
      expect(freqs.length).toBe(N / 2 + 1);
      expect(power.length).toBe(N / 2 + 1);
    }
  });
});
