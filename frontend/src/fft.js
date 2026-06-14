/**
 * fft.js — Radix-2 Cooley-Tukey FFT for real signals.
 * Provides in-place complex FFT, a real-signal wrapper, Power Spectral Density,
 * and utility helpers (nextPow2, zeroPadToPow2). No external dependencies.
 */

/** Returns the smallest power-of-2 >= n. */
export function nextPow2(n) {
  if (n <= 1) return 1;
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

/** Returns a new Float64Array of length nextPow2(signal.length), zero-padded. */
export function zeroPadToPow2(signal) {
  const len = nextPow2(signal.length);
  const out = new Float64Array(len);
  out.set(signal);
  return out;
}

/**
 * In-place radix-2 DIT FFT.
 * @param {Float64Array} re - Real parts (length must be power-of-2).
 * @param {Float64Array} im - Imaginary parts (same length as re).
 */
export function fft(re, im) {
  const N = re.length;

  // Bit-reversal permutation
  for (let i = 0, j = 0; i < N; i++) {
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
  }

  // Butterfly passes
  for (let len = 2; len <= N; len <<= 1) {
    const half = len >> 1;
    const ang = -2 * Math.PI / len;
    const wRe = Math.cos(ang);
    const wIm = Math.sin(ang);
    for (let i = 0; i < N; i += len) {
      let curRe = 1, curIm = 0;
      for (let k = 0; k < half; k++) {
        const uRe = re[i + k],        uIm = im[i + k];
        const vRe = re[i + k + half], vIm = im[i + k + half];
        const tRe = curRe * vRe - curIm * vIm;
        const tIm = curRe * vIm + curIm * vRe;
        re[i + k]        = uRe + tRe;  im[i + k]        = uIm + tIm;
        re[i + k + half] = uRe - tRe;  im[i + k + half] = uIm - tIm;
        const nextRe = curRe * wRe - curIm * wIm;
        curIm = curRe * wIm + curIm * wRe;
        curRe = nextRe;
      }
    }
  }
}

/**
 * FFT of a real signal. Returns { re, im } as Float64Array pairs.
 * @param {Float64Array|number[]} signal - Length must be power-of-2.
 */
export function realFft(signal) {
  const N = signal.length;
  const re = new Float64Array(signal);
  const im = new Float64Array(N); // zeros
  fft(re, im);
  return { re, im };
}

/**
 * One-sided Power Spectral Density.
 * @param {Float64Array|number[]} signal - Real samples (power-of-2 length).
 * @param {number} sampleRateHz
 * @returns {{ freqs: Float64Array, power: Float64Array }} — N/2+1 bins.
 */
export function psd(signal, sampleRateHz) {
  const N = signal.length;
  const { re, im } = realFft(signal);

  const bins = (N >> 1) + 1;
  const freqs = new Float64Array(bins);
  const power = new Float64Array(bins);

  for (let k = 0; k < bins; k++) {
    freqs[k] = (k * sampleRateHz) / N;
    const mag2 = re[k] * re[k] + im[k] * im[k];
    // Two-sided → one-sided: double all bins except DC (0) and Nyquist (N/2)
    power[k] = (k === 0 || k === N >> 1)
      ? mag2 / (N * N)
      : 2 * mag2 / (N * N);
  }

  return { freqs, power };
}
