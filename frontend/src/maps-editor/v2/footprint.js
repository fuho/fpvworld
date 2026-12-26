import { palette, sculpt } from './recipe.js';

const SCULPT_SET = new Set(sculpt);
const ADDITIVE_SCULPT = new Set(['raise', 'lower', 'spine', 'valley axis']);
const SCULPT_PEAK_M = 6;

function smoothstep(v) {
  const t = Math.max(0, Math.min(1, v));
  return t * t * (3 - 2 * t);
}

/**
 * Classify how a brush layer interacts with the underlying terrain grid.
 * - `'sculpt'`: modifies terrain heights directly on the sample grid.
 * - `'mask'`: modifies grid-sampled masks (geology/ecology/planning) or physical traction / clear-cover.
 * - `'paint'`: color-atlas only (not limited by terrain grid vertex spacing).
 */
export function brushSampleKind(layer, opts = {}) {
  if (SCULPT_SET.has(layer)) return 'sculpt';
  if (layer in palette) {
    return layer !== 'erase' && (opts.physical || opts.clearCover) ? 'mask' : 'paint';
  }
  return 'mask';
}

/**
 * Compute the effective sample-grid footprint for a single circular brush dab
 * using the exact falloff law from `rust/src/world_gen/mod.rs` and `drainage.rs`.
 */
export function brushFootprint(grid, x, y, radius, opts = {}) {
  const layer = opts.layer ?? 'raise';
  const kind = brushSampleKind(layer, opts);
  const strength = opts.strength ?? 1;
  const falloff = opts.falloff ?? 1;
  const subtract = Boolean(opts.subtract);
  const { width, depth, spacing, cols, rows } = grid;
  const minGuaranteedRadiusM = Math.ceil((spacing / Math.SQRT2) * 10 + 0.01) / 10;

  if (kind === 'paint') {
    return {
      kind,
      covered: null,
      zeroCoverage: false,
      maxWeight: 1,
      meanWeight: 1,
      nearestDistM: 0,
      peakDeltaM: null,
      nominalPeakM: null,
      minGuaranteedRadiusM,
      label: `Paint atlas · ${radius} m brush`,
    };
  }

  const cMin = Math.max(0, Math.floor((x - radius + width * 0.5) / spacing));
  const cMax = Math.min(cols - 1, Math.ceil((x + radius + width * 0.5) / spacing));
  const rMin = Math.max(0, Math.floor((depth * 0.5 - (y + radius)) / spacing));
  const rMax = Math.min(rows - 1, Math.ceil((depth * 0.5 - (y - radius)) / spacing));

  let covered = 0;
  let weightSum = 0;
  let maxWeight = 0;
  let nearestDistM = Infinity;

  for (let row = rMin; row <= rMax; row++) {
    const wy = depth * 0.5 - row * spacing;
    const dy = wy - y;
    for (let col = cMin; col <= cMax; col++) {
      const wx = col * spacing - width * 0.5;
      const d = Math.hypot(wx - x, dy);
      if (d < nearestDistM) nearestDistM = d;
      if (d >= radius) continue;
      const cov = smoothstep(1 - d / radius);
      if (cov <= 0) continue;
      covered++;
      weightSum += cov;
      if (cov > maxWeight) maxWeight = cov;
    }
  }

  const zeroCoverage = covered === 0;
  const meanWeight = covered > 0 ? weightSum / covered : 0;
  const effectiveWeight = Math.pow(maxWeight, falloff) * strength;
  const additive = ADDITIVE_SCULPT.has(layer);
  const nominalPeakM = additive ? SCULPT_PEAK_M * strength : null;
  const peakDeltaM = additive ? SCULPT_PEAK_M * effectiveWeight : null;

  let label;
  if (zeroCoverage) {
    label = `0 grid samples · move onto a vertex or set radius > ${minGuaranteedRadiusM} m`;
  } else if (additive) {
    const sign = layer === 'lower' || layer === 'valley axis' ? '−' : '+';
    const peakStr = peakDeltaM.toFixed(peakDeltaM < 0.1 ? 3 : 2);
    const nomStr = nominalPeakM.toFixed(2);
    label = `${covered} ${covered === 1 ? 'sample' : 'samples'} · peak ${sign}${peakStr} m (nominal ${sign}${nomStr} m)`;
  } else {
    const pct = Math.round(Math.min(1, effectiveWeight) * 100);
    const verb = subtract ? '−' : '';
    label = `${covered} ${covered === 1 ? 'sample' : 'samples'} · peak ${verb}${pct}%`;
  }

  return {
    kind,
    covered,
    zeroCoverage,
    maxWeight,
    meanWeight,
    nearestDistM,
    peakDeltaM,
    nominalPeakM,
    minGuaranteedRadiusM,
    label,
  };
}
