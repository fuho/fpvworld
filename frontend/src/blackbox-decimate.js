// Pure decimation / scaling helpers for the in-app blackbox chart viewer.
//
// A recorded session is one BbFrame per 1 kHz FC loop, so a 30 s flight is
// 30k frames — far more than a ~600 px-wide canvas can show one-pixel-per-
// sample. These helpers turn a raw series into a draw-ready, fixed-width
// envelope (min/max per pixel bucket so transients survive downsampling) and
// map values to canvas Y. Kept dependency-free and side-effect-free so the
// viewer stays a thin drawing layer and the math is unit-tested in isolation.

// Min/max envelope of `values` reduced to at most `maxBuckets` columns. Each
// bucket spans a contiguous run of samples and keeps both extremes, so a single
// spike between two pixels still draws (a plain stride-pick would alias it
// away). Returns parallel arrays the renderer fills as a filled band + mid
// line. `xOf(i)` maps an original sample index to its 0..1 horizontal position
// (so buckets land where their samples actually were, even when sparse).
export function decimateMinMax(values, maxBuckets) {
  const n = values.length;
  if (n === 0 || maxBuckets <= 0) return { min: [], max: [], x: [] };
  // Fewer samples than columns: pass each sample through, min==max.
  if (n <= maxBuckets) {
    const x = new Array(n);
    for (let i = 0; i < n; i++) x[i] = n === 1 ? 0 : i / (n - 1);
    return { min: values.slice(), max: values.slice(), x };
  }
  const buckets = maxBuckets;
  const min = new Array(buckets);
  const max = new Array(buckets);
  const x = new Array(buckets);
  for (let b = 0; b < buckets; b++) {
    // Half-open [start, end) slice of the source for this column.
    const start = Math.floor((b * n) / buckets);
    const end = Math.max(start + 1, Math.floor(((b + 1) * n) / buckets));
    let lo = values[start], hi = values[start];
    for (let i = start + 1; i < end; i++) {
      const v = values[i];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    min[b] = lo;
    max[b] = hi;
    // Anchor the column at the midpoint sample of its slice.
    const mid = (start + end - 1) / 2;
    x[b] = n === 1 ? 0 : mid / (n - 1);
  }
  return { min, max, x };
}

// Inclusive [lo, hi] data range over one or more series, padded by `pad`
// (fraction of the span, default 5%) so traces don't kiss the strip edge.
// Degenerate (all-equal) series get a ±1 fallback so the line sits centered
// instead of collapsing. NaN/Infinity samples are skipped.
export function seriesRange(seriesList, pad = 0.05) {
  let lo = Infinity, hi = -Infinity;
  for (const s of seriesList) {
    for (const v of s) {
      if (!Number.isFinite(v)) continue;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  if (lo === Infinity) return [-1, 1]; // no finite data at all
  if (lo === hi) { lo -= 1; hi += 1; }
  const span = (hi - lo) * pad;
  return [lo - span, hi + span];
}

// Map a value in [lo, hi] to a Y pixel inside a strip of height `h` whose top
// edge is at `top` (canvas Y grows downward, so lo→bottom, hi→top). Clamped to
// the strip so an out-of-range sample rides the edge instead of escaping.
export function valueToY(v, lo, hi, top, h) {
  if (hi === lo) return top + h / 2;
  const t = (v - lo) / (hi - lo);
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return top + h - c * h;
}

// Sample window [i0, i1) for a 0..1 scrub center and a 0..1 zoom width over a
// series of `n` samples. width=1 shows the whole flight; smaller zooms in,
// centered on `center` and clamped so the window stays inside [0, n). Returns
// integer bounds suitable for slicing.
export function scrubWindow(n, center, width) {
  if (n <= 0) return [0, 0];
  const w = Math.min(1, Math.max(0, width)) || 1;
  const count = Math.max(1, Math.round(n * w));
  const c = Math.min(1, Math.max(0, center));
  let i0 = Math.round(c * n - count / 2);
  i0 = Math.min(Math.max(0, i0), n - count);
  return [i0, i0 + count];
}
