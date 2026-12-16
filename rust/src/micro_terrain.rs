//! Deterministic 64x64 m sliding micro-terrain engine.
//!
//! Upsamples the coarse macro `Terrain` heightfield around the active vehicle or
//! drone using bicubic Catmull-Rom interpolation plus deterministic world-space
//! multi-octave micro-relief (grass tussocks, gravel undulations, rocky slope
//! crags). The micro-detail is a pure function of `(world_x, world_y)` so
//! revisiting any location always rebuilds the exact same bumps, and it blends
//! smoothly back to the exact macro `Terrain::height_at` before the perimeter
//! of the sliding patch so there are zero edge seams.
//!
//! Both the Rust vehicle/drone physics and the Three.js sliding clipmap mesh
//! sample this exact module so wheel suspension and landing skids match the
//! rendered micro-ground millimetre-for-millimetre.

use serde::Serialize;

use crate::world::{LaunchPad, Terrain};

/// Default sliding patch half-extent: 32 m → 64 × 64 m square around player.
pub const DEFAULT_PATCH_HALF_EXTENT_M: f64 = 32.0;

/// Default vertex grid spacing inside the micro-terrain patch: 0.5 m → 129 × 129 vertices.
pub const DEFAULT_PATCH_STEP_M: f64 = 0.5;

#[inline]
fn smoothstep(lo: f64, hi: f64, x: f64) -> f64 {
    if hi <= lo {
        return if x >= hi { 1.0 } else { 0.0 };
    }
    let t = ((x - lo) / (hi - lo)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

#[inline]
fn quintic(t: f64) -> f64 {
    t * t * t * (t * (t * 6.0 - 15.0) + 10.0)
}

/// Deterministic integer hash in `[0, 1)` for a 2D integer lattice point.
#[inline]
fn hash2d(ix: i64, iy: i64, seed: u64) -> f64 {
    let mut h = (ix as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15)
        ^ (iy as u64).wrapping_mul(0xBF58_476D_1CE4_E5B9)
        ^ seed.wrapping_mul(0x94D0_49BB_1331_11EB);
    h ^= h >> 30;
    h = h.wrapping_mul(0xBF58_476D_1CE4_E5B9);
    h ^= h >> 27;
    h = h.wrapping_mul(0x94D0_49BB_1331_11EB);
    h ^= h >> 31;
    // Use top 53 bits for uniform f64 in [0, 1).
    ((h >> 11) as f64) * (1.0 / ((1u64 << 53) as f64))
}

/// Deterministic smooth value noise in `[-1, 1]` at world coordinates `(x, y)`.
#[inline]
fn value_noise_2d(x: f64, y: f64, seed: u64) -> f64 {
    let ix = x.floor() as i64;
    let iy = y.floor() as i64;
    let fx = quintic(x - ix as f64);
    let fy = quintic(y - iy as f64);

    let v00 = hash2d(ix, iy, seed);
    let v10 = hash2d(ix + 1, iy, seed);
    let v01 = hash2d(ix, iy + 1, seed);
    let v11 = hash2d(ix + 1, iy + 1, seed);

    let a = v00 + (v10 - v00) * fx;
    let b = v01 + (v11 - v01) * fx;
    (a + (b - a) * fy) * 2.0 - 1.0
}

/// Catmull-Rom cubic interpolation of 4 uniformly spaced samples at `t ∈ [0, 1]`.
#[inline]
fn catmull_rom(p0: f64, p1: f64, p2: f64, p3: f64, t: f64) -> f64 {
    let t2 = t * t;
    let t3 = t2 * t;
    0.5 * ((2.0 * p1)
        + (-p0 + p2) * t
        + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
        + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3)
}

/// True when this terrain carries a World Studio v2 mesh-exact water raster
/// (`surface_h`) whose road ribbons and tunnel bores sit flush on the macro
/// bilinear diagonals. On those worlds, micro-relief is suppressed to avoid
/// poking through flush road ribbons.
#[inline]
pub fn is_micro_relief_eligible(terrain: &Terrain) -> bool {
    terrain.surface_h.is_empty() && terrain.cols >= 4 && terrain.rows >= 4
}

/// Bicubic Catmull-Rom interpolation of `terrain.heights` at `(x, y)`.
/// Falls back to bilinear `Terrain::height_at` on tiny/flat grids or v2 worlds.
pub fn bicubic_height_at(terrain: &Terrain, x: f64, y: f64) -> f64 {
    if !is_micro_relief_eligible(terrain) {
        return terrain.height_at(x, y);
    }

    let half_w = terrain.width_m * 0.5;
    let half_h = terrain.height_m * 0.5;
    let max_col = (terrain.cols - 1) as f64;
    let max_row = (terrain.rows - 1) as f64;

    let gx = ((x + half_w) / terrain.spacing_m).clamp(0.0, max_col);
    let gy = ((y + half_h) / terrain.spacing_m).clamp(0.0, max_row);

    let ix = (gx.floor() as isize).clamp(0, terrain.cols as isize - 2);
    let iy = (gy.floor() as isize).clamp(0, terrain.rows as isize - 2);
    let fx = gx - ix as f64;
    let fy = gy - iy as f64;

    let cols = terrain.cols as isize;
    let rows = terrain.rows as isize;
    let sample = |cx: isize, cy: isize| -> f64 {
        let sx = cx.clamp(0, cols - 1) as usize;
        let sy = cy.clamp(0, rows - 1) as usize;
        terrain.heights[sy * terrain.cols + sx] as f64
    };

    let mut row_vals = [0.0f64; 4];
    for (r, dy) in (-1..=2).enumerate() {
        let sy = iy + dy;
        let p0 = sample(ix - 1, sy);
        let p1 = sample(ix, sy);
        let p2 = sample(ix + 1, sy);
        let p3 = sample(ix + 2, sy);
        row_vals[r] = catmull_rom(p0, p1, p2, p3, fx);
    }
    let cubic = catmull_rom(row_vals[0], row_vals[1], row_vals[2], row_vals[3], fy);

    // Prevent Catmull-Rom overshoot from digging below or spiking above steep
    // artificial steps (e.g., the concrete launch slab edge).
    let h00 = sample(ix, iy);
    let h10 = sample(ix + 1, iy);
    let h01 = sample(ix, iy + 1);
    let h11 = sample(ix + 1, iy + 1);
    let lo = h00.min(h10).min(h01).min(h11) - 0.15;
    let hi = h00.max(h10).max(h01).max(h11) + 0.15;
    cubic.clamp(lo, hi)
}

/// Deterministic micro-relief vertical offset (metres) at world `(x, y)`.
///
/// Always returns the exact same value for a given `(terrain, x, y)` regardless
/// of where the sliding patch is centered:
/// - Exact `0.0` inside the standard concrete launch pad (`|x|, |y| <= 4.3 m`).
/// - Suppressed smoothly near/below the shoreline or inland lake/river water.
/// - Subtle rolling turf/gravel micro-undulations (`±4–8 cm`) on gentle ground
///   so pickup suspension dances naturally without feeling noisy.
/// - Crisper rocky strata/ledge texture (`±12–20 cm`) on steeper hills & cliffs.
pub fn micro_detail_offset(terrain: &Terrain, x: f64, y: f64) -> f64 {
    if !is_micro_relief_eligible(terrain) {
        return 0.0;
    }

    // Keep the launch slab and its immediate concrete apron dead flat.
    let pad = LaunchPad::standard();
    let pad_dist = x.abs().max(y.abs());
    let pad_mask = smoothstep(pad.half_extent_m + 0.4, pad.half_extent_m + 3.2, pad_dist);
    if pad_mask <= 0.0 {
        return 0.0;
    }

    // Suppress underwater & wet beach shore to prevent z-fighting with water.
    let h_macro = terrain.height_at(x, y);
    let water = terrain.splash_level_at(x, y);
    let dry_mask = smoothstep(water + 0.12, water + 0.95, h_macro);
    if dry_mask <= 0.0 {
        return 0.0;
    }

    // Estimate local macro slope (dimensionless rise/run) cleanly via central diff.
    let eps = terrain.spacing_m.max(1.0);
    let dhdx = (terrain.height_at(x + eps, y) - terrain.height_at(x - eps, y)) / (2.0 * eps);
    let dhdy = (terrain.height_at(x, y + eps) - terrain.height_at(x, y - eps)) / (2.0 * eps);
    let slope = dhdx.hypot(dhdy);

    // 3 deterministic world-space octaves:
    //   n1: 5.5 m gentle ground swells / wheel-rut undulation
    //   n2: 2.1 m turf hummocks / gravel mounds
    //   n3: 0.9 m fine pebbles / rocky micro-facets
    let n1 = value_noise_2d(x * (1.0 / 5.5), y * (1.0 / 5.5), 0x1041_A7B3);
    let n2 = value_noise_2d(x * (1.0 / 2.1) + 17.3, y * (1.0 / 2.1) - 11.7, 0x29F2_C3D1);
    let n3 = value_noise_2d(x * (1.0 / 0.9) - 31.1, y * (1.0 / 0.9) + 23.9, 0x4C7E_91B5);

    // Ridged rock detail kicks in on steep slopes (> 18 deg / slope > 0.32).
    let rock_factor = smoothstep(0.22, 0.72, slope);
    let ridged = (1.0 - n2.abs()) * 2.0 - 1.0;

    // Gentle meadow/gravel relief (~5.5 cm RMS) + rocky slope relief (~14 cm).
    let gentle_amp = 0.055;
    let rock_amp = 0.135;
    let gentle_signal = n1 * 0.56 + n2 * 0.30 + n3 * 0.14;
    let rock_signal = ridged * 0.55 + n1 * 0.25 + n3 * 0.20;

    let raw = gentle_signal * gentle_amp * (1.0 - 0.35 * rock_factor)
        + rock_signal * rock_amp * rock_factor;

    raw * pad_mask * dry_mask
}

/// Full deterministic micro-terrain height at world `(x, y)` (inside the inner
/// `blend == 1.0` core of the sliding patch). Used directly by vehicle wheel
/// raycasts and landed drone contacts.
#[inline]
pub fn micro_height_full(terrain: &Terrain, x: f64, y: f64) -> f64 {
    if !is_micro_relief_eligible(terrain) {
        return terrain.height_at(x, y);
    }
    // Near the launch pad or paved roads/shoulders, blend cleanly back to exact
    // macro terrain so asphalt ribbons and the concrete pad never z-fight.
    let pad = LaunchPad::standard();
    let pad_dist = x.abs().max(y.abs());
    let pad_blend = smoothstep(pad.half_extent_m + 0.1, pad.half_extent_m + 2.4, pad_dist);
    let road_blend = terrain.road_relief_weight(x, y);
    let blend = pad_blend * road_blend;
    let macro_h = terrain.height_at(x, y);
    if blend <= 0.0 {
        return macro_h;
    }
    let smooth_h = bicubic_height_at(terrain, x, y);
    let detail = micro_detail_offset(terrain, x, y);
    macro_h + (smooth_h + detail - macro_h) * blend
}

/// Blended micro-terrain height at `(x, y)` for a sliding square patch centered
/// at `(focus_x, focus_y)` with half-extent `half_extent_m`.
///
/// - Inside `0.72 * half_extent_m` (Chebyshev distance): returns exact
///   `micro_height_full(terrain, x, y)` — 100% independent of `focus`.
/// - Between `0.72 * half_extent_m` and `half_extent_m - 0.5`: smoothly blends
///   back to exact bilinear `terrain.height_at(x, y)`.
/// - On/outside the patch perimeter: equals exact `terrain.height_at(x, y)`.
pub fn micro_height_at(
    terrain: &Terrain,
    x: f64,
    y: f64,
    focus_x: f64,
    focus_y: f64,
    half_extent_m: f64,
) -> f64 {
    let macro_h = terrain.height_at(x, y);
    if !is_micro_relief_eligible(terrain) || half_extent_m <= 1.0 {
        return macro_h;
    }
    let edge_dist = (x - focus_x).abs().max((y - focus_y).abs());
    let outer = (half_extent_m - 0.5).max(1.0);
    let inner = (half_extent_m * 0.72).min(outer - 0.5).max(0.5);
    if edge_dist >= outer {
        return macro_h;
    }
    let full = micro_height_full(terrain, x, y);
    if edge_dist <= inner {
        return full;
    }
    let fade = 1.0 - smoothstep(inner, outer, edge_dist);
    macro_h + (full - macro_h) * fade
}

/// Snap an arbitrary world coordinate to the deterministic micro-terrain grid
/// (`step_m`, default `0.5 m`) so patch vertices never swim as the player moves.
#[inline]
pub fn snap_to_grid(coord: f64, step_m: f64) -> f64 {
    (coord / step_m).round() * step_m
}

/// Serialized sliding micro-terrain mesh patch in Three.js coordinates
/// (`x = east, y = up, z = -north`), ready for direct upload into a single
/// reusable `THREE.BufferGeometry`.
#[derive(Debug, Clone, Serialize)]
pub struct MicroTerrainPatch {
    /// Grid vertices per side (e.g. 129 for 64 m @ 0.5 m step).
    pub side: usize,
    /// Snapped world center X (physics east, metres).
    pub origin_x: f64,
    /// Snapped world center Y (physics north, metres).
    pub origin_y: f64,
    /// Half-extent of the square patch (metres).
    pub half_extent_m: f64,
    /// Vertex spacing (metres).
    pub step_m: f64,
    /// Flat Three.js positions `[x0, y0, z0, ...]` (`side * side * 3`).
    pub positions: Vec<f32>,
    /// Flat Three.js vertex normals `[nx0, ny0, nz0, ...]` (`side * side * 3`).
    pub normals: Vec<f32>,
    /// Per-vertex signed micro-relief scalar (metres) for subtle AO/rock tinting.
    pub relief: Vec<f32>,
}

/// Build the sliding `64×64 m` deterministic micro-terrain mesh patch centered
/// around `(focus_x, focus_y)` (snapped to `step_m`).
pub fn build_micro_patch(
    terrain: &Terrain,
    focus_x: f64,
    focus_y: f64,
    half_extent_m: f64,
    step_m: f64,
    sink_launch_pad: bool,
) -> MicroTerrainPatch {
    let step = step_m.clamp(0.25, 2.0);
    let half = ((half_extent_m / step).round().max(4.0)) * step;
    let side = ((2.0 * half) / step).round() as usize + 1;

    // Snap center to the macro terrain grid alignment so perimeter vertices
    // sit cleanly and interior vertices never swim when moving.
    let ox = snap_to_grid(focus_x, step);
    let oy = snap_to_grid(focus_y, step);

    let count = side * side;
    let mut heights = vec![0.0f64; count];
    let mut relief = vec![0.0f32; count];
    let mut positions = vec![0.0f32; count * 3];

    let pad = LaunchPad::standard();
    let wl = terrain.water_level_m;
    let outer = (half - 0.5).max(1.0);
    let inner = (half * 0.72).min(outer - 0.5).max(0.5);

    for iy in 0..side {
        let wy = oy - half + iy as f64 * step;
        for ix in 0..side {
            let wx = ox - half + ix as f64 * step;
            let idx = iy * side + ix;

            let macro_h = terrain.height_at(wx, wy);
            let macro_mesh_h = terrain.mesh_triangle_height_at(wx, wy, sink_launch_pad);
            let edge_dist = (wx - ox).abs().max((wy - oy).abs());

            // Compute full micro-terrain height + render-only offsets inside the patch,
            // then blend smoothly onto the EXACT macro mesh triangle plane before the
            // outer perimeter so there is zero vertical step or see-through tear at the
            // macro terrain cutout boundary.
            let h = if edge_dist >= outer {
                relief[idx] = 0.0;
                macro_mesh_h
            } else {
                let mut h_inner = micro_height_full(terrain, wx, wy);
                let raw_relief = h_inner - macro_h;
                if sink_launch_pad && wx.abs() <= pad.half_extent_m && wy.abs() <= pad.half_extent_m {
                    h_inner -= 0.15;
                }
                if h_inner < wl {
                    h_inner -= (0.6 - (wl - h_inner)).max(0.0);
                }
                if edge_dist <= inner {
                    relief[idx] = raw_relief as f32;
                    h_inner
                } else {
                    let fade = 1.0 - smoothstep(inner, outer, edge_dist);
                    relief[idx] = (raw_relief * fade) as f32;
                    macro_mesh_h + (h_inner - macro_mesh_h) * fade
                }
            };

            heights[idx] = h;
            let p3 = idx * 3;
            positions[p3] = wx as f32;
            positions[p3 + 1] = h as f32;
            positions[p3 + 2] = (-wy) as f32;
        }
    }

    // Smooth vertex normals from central height differences inside the patch
    // (physics `(nx, ny, nz)` → Three.js `(nx, nz, -ny)`).
    let mut normals = vec![0.0f32; count * 3];
    let inv_2s = 1.0 / (2.0 * step);
    let inv_s = 1.0 / step;
    for iy in 0..side {
        for ix in 0..side {
            let idx = iy * side + ix;
            let dhdx = if ix > 0 && ix + 1 < side {
                (heights[idx + 1] - heights[idx - 1]) * inv_2s
            } else if ix + 1 < side {
                (heights[idx + 1] - heights[idx]) * inv_s
            } else {
                (heights[idx] - heights[idx - 1]) * inv_s
            };
            let dhdy = if iy > 0 && iy + 1 < side {
                (heights[idx + side] - heights[idx - side]) * inv_2s
            } else if iy + 1 < side {
                (heights[idx + side] - heights[idx]) * inv_s
            } else {
                (heights[idx] - heights[idx - side]) * inv_s
            };
            let nx = -dhdx;
            let ny = -dhdy;
            let nz = 1.0;
            let inv_len = 1.0 / (nx * nx + ny * ny + nz * nz).sqrt();
            let n3 = idx * 3;
            normals[n3] = (nx * inv_len) as f32;
            normals[n3 + 1] = (nz * inv_len) as f32;
            normals[n3 + 2] = (-ny * inv_len) as f32;
        }
    }

    MicroTerrainPatch {
        side,
        origin_x: ox,
        origin_y: oy,
        half_extent_m: half,
        step_m: step,
        positions,
        normals,
        relief,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deterministic_inside_inner_zone_regardless_of_patch_center() {
        let terrain = Terrain::generate(600.0, 2.0);
        let x = 24.35;
        let y = -18.72;
        let h_full = micro_height_full(&terrain, x, y);
        let h_a = micro_height_at(&terrain, x, y, 20.0, -15.0, DEFAULT_PATCH_HALF_EXTENT_M);
        let h_b = micro_height_at(&terrain, x, y, 30.0, -22.0, DEFAULT_PATCH_HALF_EXTENT_M);
        assert!(h_full.is_finite());
        assert_eq!(h_full, h_a);
        assert_eq!(h_a, h_b);
    }

    #[test]
    fn perimeter_matches_macro_terrain_exactly() {
        let terrain = Terrain::generate(600.0, 2.0);
        let fx = 16.0;
        let fy = -12.0;
        let half = DEFAULT_PATCH_HALF_EXTENT_M;
        for &offset in &[-half, -half + 0.25, half - 0.25, half] {
            let h_edge = micro_height_at(&terrain, fx + offset, fy + 5.0, fx, fy, half);
            let h_macro = terrain.height_at(fx + offset, fy + 5.0);
            assert!(
                (h_edge - h_macro).abs() < 1e-12,
                "edge mismatch: micro={h_edge} macro={h_macro}"
            );
        }
    }

    #[test]
    fn launch_pad_stays_flat() {
        let terrain = Terrain::generate(600.0, 2.0);
        for &(x, y) in &[(0.0, 0.0), (2.5, -2.5), (-3.8, 3.8)] {
            assert_eq!(micro_detail_offset(&terrain, x, y), 0.0);
            assert!((micro_height_full(&terrain, x, y) - terrain.height_at(x, y)).abs() < 1e-12);
        }
    }

    #[test]
    fn micro_detail_produces_nontrivial_tactile_relief_off_pad() {
        let terrain = Terrain::generate(600.0, 2.0);
        let mut max_abs = 0.0f64;
        for ix in 0..40 {
            for iy in 0..40 {
                let x = 14.0 + ix as f64 * 0.7;
                let y = 14.0 + iy as f64 * 0.7;
                max_abs = max_abs.max(micro_detail_offset(&terrain, x, y).abs());
            }
        }
        assert!(
            max_abs > 0.02 && max_abs < 0.35,
            "expected tactile cm-scale relief, got max_abs={max_abs}"
        );
    }

    #[test]
    fn build_patch_generates_129x129_valid_buffers() {
        let terrain = Terrain::generate(600.0, 2.0);
        let patch = build_micro_patch(
            &terrain,
            18.3,
            -11.8,
            DEFAULT_PATCH_HALF_EXTENT_M,
            DEFAULT_PATCH_STEP_M,
            true,
        );
        assert_eq!(patch.side, 129);
        assert_eq!(patch.origin_x, 18.5);
        assert_eq!(patch.origin_y, -12.0);
        assert_eq!(patch.positions.len(), 129 * 129 * 3);
        assert_eq!(patch.normals.len(), 129 * 129 * 3);
        assert_eq!(patch.relief.len(), 129 * 129);
        assert!(patch.positions.iter().all(|v| v.is_finite()));
        assert!(patch.normals.iter().all(|v| v.is_finite()));
        // Normals should point generally upward (+Y in Three.js)
        let center_idx = (64 * 129 + 64) * 3;
        assert!(patch.normals[center_idx + 1] > 0.5);
    }

    #[test]
    fn build_patch_perimeter_stitches_flush_to_macro_triangles() {
        let terrain = Terrain::generate(600.0, 2.0);
        // Sloped hillside + coastal area where bilinear height_at and triangulated mesh differ
        let patch = build_micro_patch(
            &terrain,
            45.3,
            -38.7,
            DEFAULT_PATCH_HALF_EXTENT_M,
            DEFAULT_PATCH_STEP_M,
            true,
        );
        let s = patch.side;
        for i in 0..s {
            for &(ix, iy) in &[(i, 0), (i, s - 1), (0, i), (s - 1, i)] {
                let idx = (iy * s + ix) * 3;
                let wx = patch.positions[idx] as f64;
                let hy = patch.positions[idx + 1] as f64;
                let wy = -(patch.positions[idx + 2] as f64);
                let expected = terrain.mesh_triangle_height_at(wx, wy, true);
                assert!(
                    (hy - expected).abs() < 1e-4,
                    "perimeter stitch mismatch at ({ix},{iy}): patch={hy} macro_tri={expected}"
                );
            }
        }
    }

    #[test]
    fn flat_terrain_falls_back_cleanly() {
        let terrain = Terrain::flat();
        assert_eq!(micro_height_full(&terrain, 12.0, -5.0), 0.0);
        let patch = build_micro_patch(&terrain, 0.0, 0.0, 8.0, 1.0, false);
        assert_eq!(patch.side, 17);
        assert!(patch.positions.iter().all(|v| v.is_finite()));
    }
}
