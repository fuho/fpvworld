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

describe('nextPow2 — edge cases', () => {
  it('handles n=0 by returning 1', () => {
    expect(nextPow2(0)).toBe(1);
  });

  it('handles negative numbers by returning 1', () => {
    expect(nextPow2(-5)).toBe(1);
  });

  it('returns powers of 2 unchanged', () => {
    for (const p of [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024]) {
      expect(nextPow2(p)).toBe(p);
    }
  });

  it('handles large values', () => {
    expect(nextPow2(1000000)).toBe(1048576); // 2^20
  });

  it('handles just-above-power-of-2 values', () => {
    expect(nextPow2(65)).toBe(128);
    expect(nextPow2(1025)).toBe(2048);
  });
});

describe('zeroPadToPow2 — edge cases', () => {
  it('handles single-element input', () => {
    const out = zeroPadToPow2(new Float64Array([42]));
    expect(out.length).toBe(1);
    expect(out[0]).toBe(42);
  });

  it('handles power-of-2 input without padding', () => {
    const src = new Float64Array([1, 2, 3, 4]);
    const out = zeroPadToPow2(src);
    expect(out.length).toBe(4);
    for (let i = 0; i < 4; i++) {
      expect(out[i]).toBeCloseTo(src[i], 10);
    }
  });

  it('preserves large signals accurately', () => {
    const src = new Float64Array([1e10, 1e-10, -1e10]);
    const out = zeroPadToPow2(src);
    expect(out[0]).toBeCloseTo(1e10, 5);
    expect(out[1]).toBeCloseTo(1e-10, 15);
    expect(out[2]).toBeCloseTo(-1e10, 5);
  });
});

describe('fft — sine signal', () => {
  it('correctly identifies a pure sine at bin k=2, N=16', () => {
    const N = 16;
    const re = new Float64Array(N);
    // x[n] = sin(2π·2·n/N)
    for (let n = 0; n < N; n++) re[n] = Math.sin(2 * Math.PI * 2 * n / N);
    const im = new Float64Array(N);
    fft(re, im);

    // For a pure sine: imaginary component in bins 2 and N-2 should be strong
    const mag2 = Math.sqrt(re[2] * re[2] + im[2] * im[2]);
    const magN2 = Math.sqrt(re[N - 2] * re[N - 2] + im[N - 2] * im[N - 2]);
    expect(mag2).toBeCloseTo(N / 2, 4);
    expect(magN2).toBeCloseTo(N / 2, 4);

    // DC and Nyquist should be near zero
    expect(Math.abs(re[0])).toBeLessThan(1e-9);
    expect(Math.abs(im[0])).toBeLessThan(1e-9);
  });
});

describe('psd — one-sided scaling correctness', () => {
  it('applies correct one-sided scaling: DC and Nyquist un-doubled, others doubled', () => {
    const N = 16;
    const fs = 1000;
    const signal = new Float64Array(N);
    // Create a test signal
    for (let n = 0; n < N; n++) signal[n] = Math.sin(2 * Math.PI * n / N);
    const { re, im } = realFft(signal);
    const { power } = psd(signal, fs);

    // DC bin (k=0): should NOT be doubled
    const dcMag2 = re[0] * re[0] + im[0] * im[0];
    expect(power[0]).toBeCloseTo(dcMag2 / (N * N), 10);

    // Nyquist bin (k=N/2): should NOT be doubled
    const nyqIdx = N / 2;
    const nyqMag2 = re[nyqIdx] * re[nyqIdx] + im[nyqIdx] * im[nyqIdx];
    expect(power[nyqIdx]).toBeCloseTo(nyqMag2 / (N * N), 10);

    // Middle bin (k=3): should BE doubled
    const midMag2 = re[3] * re[3] + im[3] * im[3];
    expect(power[3]).toBeCloseTo(2 * midMag2 / (N * N), 10);
  });

  it('frequency bins are spaced correctly per sample rate', () => {
    const N = 32;
    const fs = 8000; // 8 kHz
    const signal = new Float64Array(N).fill(0);
    const { freqs } = psd(signal, fs);

    // Bin spacing should be fs / N = 8000/32 = 250 Hz
    expect(freqs[1]).toBeCloseTo(250, 5);
    expect(freqs[2]).toBeCloseTo(500, 5);
    expect(freqs[N / 2]).toBeCloseTo(4000, 5); // Nyquist = fs/2

    for (let k = 0; k < freqs.length; k++) {
      expect(freqs[k]).toBeCloseTo((k * fs) / N, 5);
    }
  });
});

describe('psd — complex signal (two components)', () => {
  it('shows two peaks for a signal with two sine components', () => {
    const N = 256;
    const fs = 1000;
    // 200 Hz sine + 400 Hz sine
    const signal = new Float64Array(N);
    for (let n = 0; n < N; n++) {
      signal[n] = Math.sin(2 * Math.PI * 200 * n / fs) + 0.5 * Math.sin(2 * Math.PI * 400 * n / fs);
    }
    const { freqs, power } = psd(signal, fs);

    // Find peaks above a threshold
    const threshold = Math.max(...power) * 0.1;
    const peaks = [];
    for (let k = 0; k < power.length; k++) {
      if (power[k] > threshold) {
        peaks.push(freqs[k]);
      }
    }

    // Should have peaks around 200 Hz and 400 Hz
    expect(peaks.some(f => Math.abs(f - 200) < 50)).toBe(true);
    expect(peaks.some(f => Math.abs(f - 400) < 50)).toBe(true);
  });
});
