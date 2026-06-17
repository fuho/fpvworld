/**
 * scatter.js — Scatter/Sprinkle tool logic for the Map Editor.
 *
 * Pure functions only — no THREE, no DOM.
 *
 * computeScatterPoints(cx, cz, radius, density, seed)
 *   Returns an array of { x, z, yaw, scale } objects representing one scatter
 *   stamp. The caller maps these to MapDoc objects with a chosen generator.
 *
 * density: number of points per (radius²·π) — i.e. conceptually "objects per
 *   unit area". count = Math.round(density * π * radius²), clamped to 1–200.
 *
 * Points are distributed with uniform random sampling inside the disc. Each
 * point gets an independent random yaw (0–2π) and a scale jitter (±20 %).
 */

import { makeRng } from '../assets/_kit.js';

// ---------------------------------------------------------------------------
// Pure helpers (exported for unit tests)
// ---------------------------------------------------------------------------

/**
 * Compute scatter point positions for one stamp.
 *
 * @param {number} cx         world X of stamp centre
 * @param {number} cz         world Z of stamp centre
 * @param {number} radius     brush radius in world units (metres)
 * @param {number} density    points per m² (area of brush disc)
 * @param {number} seed       integer seed for reproducibility
 * @returns {{ x:number, z:number, yaw:number, scale:number }[]}
 */
export function computeScatterPoints(cx, cz, radius, density, seed) {
  const area = Math.PI * radius * radius;
  const count = Math.max(1, Math.min(200, Math.round(density * area)));
  const rng = makeRng(seed >>> 0);
  const pts = [];

  for (let i = 0; i < count; i++) {
    // Uniform disc sampling: sqrt(u) ensures uniform density (not clumped at centre).
    const r = Math.sqrt(rng()) * radius;
    const a = rng() * Math.PI * 2;
    const yaw   = rng() * Math.PI * 2;
    const scale = 0.8 + rng() * 0.4;   // 0.8 – 1.2  (±20 %)
    pts.push({
      x:     cx + Math.cos(a) * r,
      z:     cz + Math.sin(a) * r,
      yaw,
      scale,
    });
  }

  return pts;
}

/**
 * Expected point count for given density + radius.
 * Exported so the UI can show a live estimate.
 *
 * @param {number} radius
 * @param {number} density
 * @returns {number}
 */
export function scatterCount(radius, density) {
  return Math.max(1, Math.min(200, Math.round(density * Math.PI * radius * radius)));
}
