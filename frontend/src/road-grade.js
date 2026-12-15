// Construct a road bed on a COPY of the source heightfield. All distances,
// including the profile constraint, are in metres in the physics XY plane.
// Core earthworks grading and junction-coupled longitudinal profiles run in Rust/WASM.
import { grade_roads_wasm } from '@wasm/fpv_physics.js';

export const PAVEMENT = 0.07;

export function gradeRoads(terrain, roads, { northFirst = false, protectedAt = null, ceilingAt = null } = {}) {
  if (!roads?.length || !terrain?.heights) return terrain;
  const { cols, rows, spacing_m: sp, width_m, height_m, water_level_m: water } = terrain;
  if (!cols || !rows || !sp || terrain.heights.length !== rows * cols) return terrain;

  const source = terrain.heights;
  const hx = width_m / 2, hy = height_m / 2, sign = northFirst ? -1 : 1;

  // Pre-evaluate optional JS callbacks into compact flat buffers for the WASM core.
  const ceilings = [];
  const wireRoads = roads.map((road) => {
    const dryRuns = (road.dryRuns || []).map((pts) => {
      if (ceilingAt) {
        for (let i = 0; i < pts.length; i++) {
          const v = ceilingAt(pts[i][0], pts[i][1]);
          ceilings.push(Number.isFinite(v) ? v : null);
        }
      }
      return pts;
    });
    const bridges = (road.bridges || []).map((b) => (b ? { deckTop: b.deckTop } : null));
    return { width: road.width, lane: !!road.lane, dryRuns, bridges };
  });

  let protectedMask;
  if (protectedAt) {
    protectedMask = new Uint8Array(source.length);
    const checked = new Uint8Array(source.length);
    for (const road of wireRoads) {
      const flat = road.width / 2 + 1.15 * sp;
      const reach = flat + Math.max(3, sp * 1.75);
      for (const pts of road.dryRuns) {
        if (pts.length < 2) continue;
        for (let k = 1; k < pts.length; k++) {
          const a = pts[k - 1], b = pts[k];
          const x0 = Math.max(0, Math.ceil((Math.min(a[0], b[0]) - reach + hx) / sp));
          const x1 = Math.min(cols - 1, Math.floor((Math.max(a[0], b[0]) + reach + hx) / sp));
          const y0 = Math.max(0, Math.ceil((Math.min(sign * a[1], sign * b[1]) - reach + hy) / sp));
          const y1 = Math.min(rows - 1, Math.floor((Math.max(sign * a[1], sign * b[1]) + reach + hy) / sp));
          for (let row = y0; row <= y1; row++) {
            const y = sign * (row * sp - hy);
            for (let col = x0; col <= x1; col++) {
              const i = row * cols + col;
              if (checked[i]) continue;
              checked[i] = 1;
              const x = col * sp - hx;
              if (protectedAt(x, y, i)) protectedMask[i] = 1;
            }
          }
        }
      }
    }
  } else {
    protectedMask = new Uint8Array(0);
  }

  const spec = {
    cols,
    rows,
    spacing_m: sp,
    width_m,
    height_m,
    water_level_m: Number.isFinite(water) ? water : null,
    north_first: !!northFirst,
    roads: wireRoads,
    ceilings: ceilingAt ? ceilings : [],
  };

  const out = grade_roads_wasm(Float64Array.from(source), protectedMask, JSON.stringify(spec));
  const heights = source instanceof Float32Array ? Float32Array.from(out) : Array.from(out);
  return { ...terrain, heights };
}
