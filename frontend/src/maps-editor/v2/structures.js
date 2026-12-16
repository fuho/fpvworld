/**
 * Plan stepped or split-level foundations from 5x5 local ground samples.
 * `heights` follows row-major `(a, b)` order where `a` is along local width `u`
 * and `b` is along local depth `v` (`-2..=2`).
 */
export function foundationPlan(heights, floor, w, d) {
  const minH = Math.min(...heights);
  const maxH = Math.max(...heights);
  const exposure = floor - minH;
  if (exposure <= 0.9) {
    return {
      mode: 'simple',
      blocks: [{ u: 0, v: 0, w: w + 0.3, d: d + 0.3, bottom: minH - 0.6, top: floor }],
      retaining: null,
      lowerStory: null,
    };
  }
  // Estimate slope across local u (a) and v (b) axes to step along the steepest downhill axis.
  let uGrad = 0;
  let vGrad = 0;
  for (let b = 0; b < 5; b++) uGrad += heights[4 * 5 + b] - heights[b];
  for (let a = 0; a < 5; a++) vGrad += heights[a * 5 + 4] - heights[a * 5];
  const alongU = Math.abs(uGrad) >= Math.abs(vGrad);
  const steps = 3;
  const blocks = [];
  for (let s = 0; s < steps; s++) {
    const t0 = s / steps - 0.5;
    const t1 = (s + 1) / steps - 0.5;
    const iStart = Math.floor((s * 4) / steps);
    const iEnd = Math.min(4, Math.ceil(((s + 1) * 4) / steps));
    let localMin = Infinity;
    for (let a = alongU ? iStart : 0; a <= (alongU ? iEnd : 4); a++)
      for (let b = alongU ? 0 : iStart; b <= (alongU ? 4 : iEnd); b++)
        localMin = Math.min(localMin, heights[a * 5 + b]);
    const centerFrac = (t0 + t1) * 0.5;
    const stepTop = exposure > 2.2 ? floor : Math.min(floor, localMin + 1.1);
    blocks.push({
      u: alongU ? centerFrac * w : 0,
      v: alongU ? 0 : centerFrac * d,
      w: alongU ? w / steps + 0.24 : w + 0.3,
      d: alongU ? d + 0.3 : d / steps + 0.24,
      bottom: localMin - 0.55,
      top: Math.max(localMin + 0.2, stepTop),
    });
  }
  let retaining = null;
  if (maxH - floor > 0.6) {
    const uphillSign = alongU ? (uGrad > 0 ? 1 : -1) : vGrad > 0 ? 1 : -1;
    retaining = {
      u: alongU ? uphillSign * (w * 0.5 + 0.45) : 0,
      v: alongU ? 0 : uphillSign * (d * 0.5 + 0.45),
      w: alongU ? 0.35 : w + 0.6,
      d: alongU ? d + 0.6 : 0.35,
      bottom: floor - 0.4,
      top: maxH + 0.25,
    };
  }
  if (exposure > 2.2) {
    // Lower daylight story covers the downhill half of the footprint.
    const downSign = alongU ? (uGrad < 0 ? 1 : -1) : vGrad < 0 ? 1 : -1;
    const lowerBottom = Math.max(minH - 0.2, floor - 2.85);
    const lowerStory = {
      u: alongU ? downSign * (w * 0.24) : 0,
      v: alongU ? 0 : downSign * (d * 0.24),
      w: alongU ? w * 0.52 : w - 0.1,
      d: alongU ? d - 0.1 : d * 0.52,
      bottom: lowerBottom,
      top: floor,
    };
    for (const blk of blocks) {
      blk.top = Math.min(blk.top, Math.max(blk.bottom + 0.85, lowerBottom + 0.15));
    }
    return { mode: 'split', blocks, retaining, lowerStory };
  }
  return { mode: 'stepped', blocks, retaining, lowerStory: null };
}

/**
 * Select bridge structural type and clear-channel pier locations.
 */
export function bridgePlan({ a, b, top }, sampleGround, sampleWater) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = Math.hypot(dx, dy);
  const steps = Math.max(2, Math.ceil(length / 2));
  let maxWater = -Infinity;
  let maxDepth = -Infinity;
  let deepSum = 0;
  let deepCount = 0;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = a[0] + dx * t;
    const y = a[1] + dy * t;
    const w = sampleWater(x, y);
    const g = sampleGround(x, y);
    const depth = w - g;
    if (w > g && w > maxWater) maxWater = w;
    if (depth > maxDepth + 0.05) {
      maxDepth = depth;
      deepSum = t;
      deepCount = 1;
    } else if (Math.abs(depth - maxDepth) <= 0.05) {
      deepSum += t;
      deepCount++;
    }
  }
  const deepT = deepCount ? deepSum / deepCount : 0.5;
  const type = length < 14 ? 'slab' : length <= 40 ? 'beam' : 'truss';
  const clearanceCap = Number.isFinite(maxWater) ? Math.max(0.32, top - (maxWater + 2.5)) : 1.2;
  const soffitDepth = Math.min(type === 'slab' ? 0.48 : 0.55, clearanceCap);
  const piers = [];
  if (type !== 'slab') {
    const spans = Math.ceil(length / 23);
    const deepU = (deepT - 0.5) * length;
    for (let k = 1; k < spans; k++) {
      let u = (k / spans - 0.5) * length;
      if (maxDepth > 0 && Math.abs(u - deepU) < 5.5) {
        const shifted = deepU + (u >= deepU ? 5.5 : -5.5);
        if (Math.abs(shifted) < length * 0.5 - 3) u = shifted;
        else continue;
      }
      piers.push(u);
    }
  }
  return { type, length, piers, soffitDepth, wingSetback: 1.8 };
}
