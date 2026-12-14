// Compare sustained motor levels. Reject quiet gaps between passes and
// cap compensation against both peak level and excessive boost.
export function clipLevels(buffer) {
  const block = Math.round(buffer.sampleRate / 10);
  const energy = new Float64Array(Math.ceil(buffer.length / block));
  let peak = 0, loudest = 0;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < data.length; i++) {
      const power = data[i] * data[i];
      peak = Math.max(peak, power);
      const index = Math.floor(i / block);
      energy[index] += power;
      loudest = Math.max(loudest, energy[index]);
    }
  }
  let sum = 0, n = 0;
  for (const e of energy) {
    if (e > loudest * 0.032) { sum += e; n++; }
  }
  return { rms: Math.sqrt(sum / Math.max(1, n * block * buffer.numberOfChannels)), peak: Math.sqrt(peak) };
}

export function matchGain({ rms, peak }, target) {
  if (!(rms > 0 && peak > 0)) return 0;
  return Math.max(0, Math.min(2, 0.95 / peak, target / rms));
}

// Illustrative motor speeds & wind states for reproducible comparisons.
// All bundled clips are CC0 (public domain) excerpts under frontend/public/audio/.
export const RECORDINGS = {
  677833: { by: 'Sadiquecat', kind: 'motor', craft: 'micro_whoop', rpm: 21800, voltage: 3.8 },
  524331: { by: '5deMayo', kind: 'motor', craft: 'nazgul5_v3', rpm: 18200, voltage: 22.2 },
  383904: { by: 'simeonradivoev', kind: 'motor', craft: 'nazgul5_v3', rpm: 14200, voltage: 22.2, ramp: true },
  854466: { by: 'qubodup', kind: 'motor', craft: 'nazgul5_v3', rpm: 14800, voltage: 22.2 },
};

export const WIND_RECORDINGS = {
  665641: { by: 'felix.blume', kind: 'wind', wind: { airspeed: 4, ambient: 7.5, propwash: 0 }, label: 'Desert wind gust' },
  653425: { by: 'T_Archer', kind: 'wind', wind: { airspeed: 12, ambient: 11.0, propwash: 0.5 }, label: 'Mic wind buffeting' },
  390740: { by: 'FunWithSound', kind: 'wind', wind: { airspeed: 22, ambient: 3.0, propwash: 0 }, label: 'Fast airflow rush' },
};

export function comparisonLog({ rpm: base, voltage, ramp }) {
  const time = Float64Array.from({ length: 301 }, (_, i) => i / 50);
  const target = Array.from({ length: 4 }, () =>
    time.map(t => base * (ramp ? 1 - 0.53 * Math.cos(t * Math.PI) : 1)));
  const rpm = target.map((curve, i) => curve.map((v, j) => v * (1 + 0.008 * Math.sin(time[j] * 6 + i))));
  return { name: 'Synthetic RPM', time, rpm, target, vbat: time.map(() => voltage) };
}

// AnalyserNode reports magnitudes in dB. Sum linear power before normalising.
export function spectrumBands(db, rate) {
  const hz = rate / (2 * db.length);
  const energy = [0, 0, 0, 0];
  for (let i = Math.ceil(80 / hz); i < db.length && i * hz < 14000; i++) {
    const f = i * hz;
    energy[f < 500 ? 0 : f < 2000 ? 1 : f < 6000 ? 2 : 3] += 10 ** (db[i] / 10);
  }
  const total = energy.reduce((a, b) => a + b);
  return total > 1e-10 ? energy.map(e => 100 * e / total) : null;
}
