//! Procedural venue terrain generation, road spline smoothing, and
//! junction-coupled road-bed earthworks grading — compiled into Rust/WASM.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;

pub const PAVEMENT: f64 = 0.07;
const MAX_GRADE: f64 = 0.16;

#[inline]
fn clamp(x: f64, a: f64, b: f64) -> f64 {
    x.clamp(a, b)
}

#[inline]
fn smooth(t: f64) -> f64 {
    let c = t.clamp(0.0, 1.0);
    c * c * (3.0 - 2.0 * c)
}

pub fn canyon_axis(y: f64) -> f64 {
    11.0 * (y / 19.0).sin() + 3.0 * (y / 8.0).sin()
}

#[derive(Serialize)]
pub struct GeneratedVenueTerrain {
    pub width_m: f64,
    pub height_m: f64,
    pub spacing_m: f64,
    pub cols: usize,
    pub rows: usize,
    pub heights: Vec<f64>,
    pub water_level_m: f64,
    pub lakes: Vec<serde_json::Value>,
    pub rivers: Vec<serde_json::Value>,
}

pub fn generate_venue_terrain(scene: &str, size: f64) -> GeneratedVenueTerrain {
    let spacing = 2.0;
    let n = (size / spacing) as usize + 1;
    let mut heights = Vec::with_capacity(n * n);
    let is_canyon = scene == "canyon";
    for row in 0..n {
        let y = row as f64 * spacing - size / 2.0;
        for col in 0..n {
            let x = col as f64 * spacing - size / 2.0;
            let d = x.abs().max(y.abs());
            let mut h;
            if is_canyon {
                let channel = (x - canyon_axis(y)).abs();
                let bank = channel - 10.0 + 1.7 * (y / 6.0).sin() + (x * 0.6).cos();
                let ledges = 8.0 * smooth(bank / 6.0) + 15.0 * smooth((bank - 7.0) / 8.0);
                let ridge = 2.3 * (x / 6.0 + (y / 8.0).cos()).sin()
                    + 4.0 * (y / 9.0 + (x / 11.0).sin()).cos()
                    + 5.0 * (x / 14.0).sin()
                    + 1.6 * (y / 3.0).cos() * (x / 4.0).sin();
                h = 1.4
                    + 1.1 * (y / 13.0).sin()
                    + 0.14 * (x / 3.0).cos()
                    + ledges
                    + ridge * smooth(bank / 10.0);
                h *= smooth((d - 6.0) / 15.0);
            } else {
                h = smooth((d - 58.0) / 76.0)
                    * (12.0 + 6.0 * (x / 17.0).sin() + 5.0 * (y / 13.0).sin());
            }
            let edge = smooth((d - size / 2.0 + 22.0) / 21.0);
            let val = if d <= 4.0 {
                0.35
            } else {
                h * (1.0 - edge) - 12.0 * edge
            };
            heights.push(val);
        }
    }
    GeneratedVenueTerrain {
        width_m: size,
        height_m: size,
        spacing_m: spacing,
        cols: n,
        rows: n,
        heights,
        water_level_m: -4.0,
        lakes: Vec::new(),
        rivers: Vec::new(),
    }
}

// --- Polyline simplification & centripetal Catmull-Rom road spline ---------

pub fn simplify_polyline(pts: &[[f64; 2]], epsilon: f64) -> Vec<[f64; 2]> {
    if pts.len() <= 2 {
        return pts.to_vec();
    }
    let [ax, ay] = pts[0];
    let [bx, by] = pts[pts.len() - 1];
    let dx = bx - ax;
    let dy = by - ay;
    let len_sq = dx * dx + dy * dy;

    let mut max_dist = 0.0;
    let mut idx = 0;
    for (i, &[px, py]) in pts.iter().enumerate().take(pts.len() - 1).skip(1) {
        let d = if len_sq < 1e-8 {
            (px - ax).hypot(py - ay)
        } else {
            let t = clamp(((px - ax) * dx + (py - ay) * dy) / len_sq, 0.0, 1.0);
            (px - (ax + t * dx)).hypot(py - (ay + t * dy))
        };
        if d > max_dist {
            max_dist = d;
            idx = i;
        }
    }
    if max_dist > epsilon {
        let mut left = simplify_polyline(&pts[..=idx], epsilon);
        let right = simplify_polyline(&pts[idx..], epsilon);
        left.pop();
        left.extend_from_slice(&right);
        left
    } else {
        vec![pts[0], pts[pts.len() - 1]]
    }
}

pub fn resample_polyline(pts: &[[f64; 2]], step_m: f64) -> Vec<[f64; 2]> {
    if pts.len() < 2 {
        return pts.to_vec();
    }
    let mut out = vec![pts[0]];
    for i in 1..pts.len() {
        let [ax, ay] = pts[i - 1];
        let [bx, by] = pts[i];
        let dist = (bx - ax).hypot(by - ay);
        if dist < 1e-4 {
            continue;
        }
        let n = (dist / step_m).round().max(1.0) as usize;
        for k in 1..=n {
            let t = k as f64 / n as f64;
            out.push([ax + (bx - ax) * t, ay + (by - ay) * t]);
        }
    }
    out
}

pub fn smooth_road_spline(waypoints: &[[f64; 2]], step_m: f64, alpha: f64) -> Vec<[f64; 2]> {
    if waypoints.len() < 2 {
        return waypoints.to_vec();
    }
    let mut ctrl = vec![waypoints[0]];
    for &p in &waypoints[1..] {
        let prev = *ctrl.last().unwrap();
        if (p[0] - prev[0]).hypot(p[1] - prev[1]) > 0.25 {
            ctrl.push(p);
        }
    }
    if ctrl.len() < 2 {
        return ctrl;
    }
    if ctrl.len() == 2 {
        return resample_polyline(&ctrl, step_m);
    }

    let first = [
        2.0 * ctrl[0][0] - ctrl[1][0],
        2.0 * ctrl[0][1] - ctrl[1][1],
    ];
    let n = ctrl.len();
    let last = [
        2.0 * ctrl[n - 1][0] - ctrl[n - 2][0],
        2.0 * ctrl[n - 1][1] - ctrl[n - 2][1],
    ];
    let mut ext = Vec::with_capacity(n + 2);
    ext.push(first);
    ext.extend_from_slice(&ctrl);
    ext.push(last);

    let mut dense = vec![ctrl[0]];
    let knot = |ti: f64, p0: [f64; 2], p1: [f64; 2]| -> f64 {
        ti + (p1[0] - p0[0]).hypot(p1[1] - p0[1]).max(1e-4).powf(alpha)
    };

    for i in 1..(ext.len() - 2) {
        let p0 = ext[i - 1];
        let p1 = ext[i];
        let p2 = ext[i + 1];
        let p3 = ext[i + 2];
        let seg_len = (p2[0] - p1[0]).hypot(p2[1] - p1[1]);
        let steps = ((seg_len / (step_m * 0.65).max(1.2)).ceil() as usize).max(4);

        let t0 = 0.0;
        let t1 = knot(t0, p0, p1);
        let t2 = knot(t1, p1, p2);
        let t3 = knot(t2, p2, p3);

        let blend = |a: [f64; 2], b: [f64; 2], ta: f64, tb: f64, t: f64| -> [f64; 2] {
            let denom = (tb - ta).max(1e-6);
            let w1 = (tb - t) / denom;
            let w2 = (t - ta) / denom;
            [a[0] * w1 + b[0] * w2, a[1] * w1 + b[1] * w2]
        };

        for s in 1..=steps {
            let t = t1 + (t2 - t1) * (s as f64 / steps as f64);
            let a1 = blend(p0, p1, t0, t1, t);
            let a2 = blend(p1, p2, t1, t2, t);
            let a3 = blend(p2, p3, t2, t3, t);
            let b1 = blend(a1, a2, t0, t2, t);
            let b2 = blend(a2, a3, t1, t3, t);
            dense.push(blend(b1, b2, t1, t2, t));
        }
    }
    resample_polyline(&dense, step_m)
}

// --- Road-bed earthworks & junction-coupled profile grading ----------------

#[derive(Deserialize)]
pub struct GradeBridge {
    #[serde(rename = "deckTop")]
    pub deck_top: f64,
}

#[derive(Deserialize)]
pub struct GradeRoad {
    pub width: f64,
    #[serde(default)]
    pub lane: bool,
    #[serde(rename = "dryRuns")]
    pub dry_runs: Vec<Vec<[f64; 2]>>,
    #[serde(default)]
    pub bridges: Vec<Option<GradeBridge>>,
}

#[derive(Deserialize)]
pub struct GradeInput {
    pub cols: usize,
    pub rows: usize,
    pub spacing_m: f64,
    pub width_m: f64,
    pub height_m: f64,
    pub water_level_m: Option<f64>,
    pub north_first: bool,
    pub roads: Vec<GradeRoad>,
    /// Pre-evaluated per-node ceiling limits (parallel to flattened dryRuns vertices,
    /// using `f64::INFINITY` / `None` when uncapped).
    #[serde(default)]
    pub ceilings: Vec<Option<f64>>,
}

struct Node {
    x: f64,
    y: f64,
    z: f64,
    path_idx: usize,
    low: f64,
    high: f64,
    min: f64,
    max: f64,
    lo: f64,
    hi: f64,
    next: f64,
}

fn sample_bilinear(
    heights: &[f64],
    cols: usize,
    rows: usize,
    sp: f64,
    hx: f64,
    hy: f64,
    x: f64,
    y: f64,
) -> f64 {
    let fx = clamp((x + hx) / sp, 0.0, (cols - 1) as f64);
    let fy = clamp((y + hy) / sp, 0.0, (rows - 1) as f64);
    let x0 = (fx.floor() as usize).min(cols - 1);
    let y0 = (fy.floor() as usize).min(rows - 1);
    let x1 = (x0 + 1).min(cols - 1);
    let y1 = (y0 + 1).min(rows - 1);
    let tx = fx - x0 as f64;
    let ty = fy - y0 as f64;
    let h00 = heights[y0 * cols + x0];
    let h10 = heights[y0 * cols + x1];
    let h01 = heights[y1 * cols + x0];
    let h11 = heights[y1 * cols + x1];
    let a = h00 + (h10 - h00) * tx;
    let b = h01 + (h11 - h01) * tx;
    a + (b - a) * ty
}

pub fn grade_roads_heights(
    source: &[f64],
    protected: &[u8],
    input: &GradeInput,
) -> Vec<f64> {
    let cols = input.cols;
    let rows = input.rows;
    let sp = input.spacing_m;
    if input.roads.is_empty() || cols == 0 || rows == 0 || sp <= 0.0 || source.len() != rows * cols {
        return source.to_vec();
    }
    let hx = input.width_m / 2.0;
    let hy = input.height_m / 2.0;
    let sign = if input.north_first { -1.0 } else { 1.0 };
    let water = input.water_level_m;

    let mut nodes: Vec<Node> = Vec::new();
    let mut edges: Vec<(usize, usize, f64)> = Vec::new();
    let mut paths: Vec<(Vec<usize>, f64)> = Vec::new();
    let mut cells: HashMap<i64, Vec<usize>> = HashMap::new();
    let cell_key = |i: i64, j: i64| -> i64 { (i << 32) ^ (j & 0xffff_ffff) };

    let mut ceiling_cursor = 0usize;
    for road in &input.roads {
        for (k, pts) in road.dry_runs.iter().enumerate() {
            if pts.len() < 2 {
                ceiling_cursor += pts.len();
                continue;
            }
            let path_idx = paths.len();
            let mut path_nodes: Vec<usize> = Vec::with_capacity(pts.len());
            for (i, &[x, y]) in pts.iter().enumerate() {
                let deck = if i == 0 {
                    if k > 0 {
                        road.bridges.get(k - 1).and_then(|b| b.as_ref())
                    } else {
                        None
                    }
                } else if i + 1 == pts.len() {
                    road.bridges.get(k).and_then(|b| b.as_ref())
                } else {
                    None
                };
                let z = if let Some(b) = deck {
                    b.deck_top - PAVEMENT
                } else {
                    sample_bilinear(source, cols, rows, sp, hx, hy, x, sign * y)
                };
                let ceil_val = input
                    .ceilings
                    .get(ceiling_cursor)
                    .and_then(|v| *v)
                    .unwrap_or(f64::INFINITY);
                ceiling_cursor += 1;

                let anchor = road.lane && ((i as f64) - (pts.len() as f64) / 2.0).abs() <= 1.0;
                let node_idx = nodes.len();
                let (min_v, max_v) = if deck.is_some() {
                    (z, z)
                } else {
                    (f64::NEG_INFINITY, ceil_val)
                };
                nodes.push(Node {
                    x,
                    y,
                    z,
                    path_idx,
                    low: if anchor { z } else { f64::INFINITY },
                    high: if anchor { z } else { f64::NEG_INFINITY },
                    min: min_v,
                    max: max_v,
                    lo: z,
                    hi: z,
                    next: z,
                });
                if let Some(&prev_idx) = path_nodes.last() {
                    let dx = x - nodes[prev_idx].x;
                    let dy = y - nodes[prev_idx].y;
                    edges.push((prev_idx, node_idx, dx.hypot(dy) * MAX_GRADE));
                }
                let cx = (x / 5.0).floor() as i64;
                let cy = (y / 5.0).floor() as i64;
                for u in (cx - 1)..=(cx + 1) {
                    for v in (cy - 1)..=(cy + 1) {
                        if let Some(bucket) = cells.get(&cell_key(u, v)) {
                            for &b_idx in bucket {
                                if nodes[b_idx].path_idx == path_idx {
                                    continue;
                                }
                                let dist = (x - nodes[b_idx].x).hypot(y - nodes[b_idx].y);
                                if dist < 5.0 {
                                    edges.push((b_idx, node_idx, dist * 0.035));
                                }
                            }
                        }
                    }
                }
                cells.entry(cell_key(cx, cy)).or_default().push(node_idx);
                path_nodes.push(node_idx);
            }
            paths.push((path_nodes, road.width));
        }
    }

    let relax = |nodes: &mut [Node], a_idx: usize, b_idx: usize, d: f64| -> bool {
        let (ax, ay, apath, alo, ahi, alow, ahigh, amin, amax) = {
            let a = &nodes[a_idx];
            (a.x, a.y, a.path_idx, a.lo, a.hi, a.low, a.high, a.min, a.max)
        };
        let b = &mut nodes[b_idx];
        let span = if apath == b.path_idx {
            d
        } else {
            (ax - b.x).hypot(ay - b.y) * MAX_GRADE
        };
        if b.lo <= alo + d
            && b.hi >= ahi - d
            && b.low <= alow + d
            && b.high >= ahigh - d
            && b.min >= amin - span
            && b.max <= amax + span
        {
            return false;
        }
        b.lo = b.lo.min(alo + d);
        b.hi = b.hi.max(ahi - d);
        b.low = b.low.min(alow + d);
        b.high = b.high.max(ahigh - d);
        b.min = b.min.max(amin - span);
        b.max = b.max.min(amax + span);
        true
    };

    let mut changed = true;
    let max_passes = nodes.len();
    for _ in 0..max_passes {
        if !changed {
            break;
        }
        changed = false;
        for &(a, b, d) in &edges {
            if relax(&mut nodes, a, b, d) {
                changed = true;
            }
        }
        for &(a, b, d) in edges.iter().rev() {
            if relax(&mut nodes, b, a, d) {
                changed = true;
            }
        }
    }

    for p in &mut nodes {
        let z = if p.high > p.low {
            (p.high + p.low) / 2.0
        } else {
            clamp((p.lo + p.hi) / 2.0, p.high, p.low)
        };
        // Two nearby fixed decks can make the requested grade infeasible.
        // Keep their original anchors and share the excess grade on approaches.
        if p.min > p.max {
            let compromise = if p.z == p.min || p.z == p.max { p.z } else { (p.min + p.max) / 2.0 };
            p.min = compromise;
            p.max = compromise;
        }
        p.z = clamp(z, p.min, p.max);
    }

    for _ in 0..8 {
        for (path, _) in &paths {
            if path.len() < 3 {
                continue;
            }
            for i in 1..(path.len() - 1) {
                let prev_z = nodes[path[i - 1]].z;
                let cur_z = nodes[path[i]].z;
                let next_z = nodes[path[i + 1]].z;
                let p = &mut nodes[path[i]];
                p.next = clamp((prev_z + 2.0 * cur_z + next_z) / 4.0, p.min, p.max);
            }
            for &idx in &path[1..(path.len() - 1)] {
                nodes[idx].z = nodes[idx].next;
            }
        }
    }

    let mut heights = source.to_vec();
    let mut max_w = vec![0.0f32; source.len()];
    let mut z_sum = vec![0.0f32; source.len()];
    let mut w_sum = vec![0.0f32; source.len()];
    let mut touched: Vec<usize> = Vec::new();

    for (path, width) in &paths {
        let flat = width / 2.0 + 1.15 * sp;
        let reach = flat + (sp * 1.75).max(3.0);
        let reach2 = reach * reach;
        let mut local_best: HashMap<usize, (f64, f64)> = HashMap::new();

        for k in 1..path.len() {
            let a = &nodes[path[k - 1]];
            let b = &nodes[path[k]];
            let dx = b.x - a.x;
            let dy = b.y - a.y;
            let len2 = dx * dx + dy * dy;
            if len2 < 1e-10 {
                continue;
            }
            let x0_i = (((a.x.min(b.x) - reach + hx) / sp).ceil() as isize).max(0);
            let x1_i =
                (((a.x.max(b.x) + reach + hx) / sp).floor() as isize).min((cols - 1) as isize);
            let sy_min = (sign * a.y).min(sign * b.y);
            let sy_max = (sign * a.y).max(sign * b.y);
            let y0_i = (((sy_min - reach + hy) / sp).ceil() as isize).max(0);
            let y1_i = (((sy_max + reach + hy) / sp).floor() as isize).min((rows - 1) as isize);
            if x0_i > x1_i || y0_i > y1_i {
                continue;
            }
            let (x0, x1, y0, y1) = (x0_i as usize, x1_i as usize, y0_i as usize, y1_i as usize);
            for row in y0..=y1 {
                let y = sign * (row as f64 * sp - hy);
                for col in x0..=x1 {
                    let i = row * cols + col;
                    let x = col as f64 * sp - hx;
                    let t = clamp(((x - a.x) * dx + (y - a.y) * dy) / len2, 0.0, 1.0);
                    let ex = x - a.x - t * dx;
                    let ey = y - a.y - t * dy;
                    let d2 = ex * ex + ey * ey;
                    if d2 >= reach2 {
                        continue;
                    }
                    if let Some(&(prev_d2, _)) = local_best.get(&i) {
                        if d2 >= prev_d2 {
                            continue;
                        }
                    }
                    if let Some(wl) = water {
                        if source[i] < wl {
                            continue;
                        }
                    }
                    if protected.get(i).copied().unwrap_or(0) != 0 {
                        continue;
                    }
                    let d = d2.sqrt();
                    let raw_z = a.z + t * (b.z - a.z) - 0.015 * d.min(width / 2.0);
                    let clamped_z = match water {
                        Some(wl) => raw_z.max(wl),
                        None => raw_z,
                    };
                    local_best.insert(i, (d2, clamped_z));
                }
            }
        }

        for (i, (d2, best_z)) in local_best {
            let d = d2.sqrt();
            let weight = smooth(clamp((reach - d) / (reach - flat), 0.0, 1.0));
            if weight <= 0.0 {
                continue;
            }
            if w_sum[i] == 0.0 {
                touched.push(i);
            }
            let blend = (if weight >= 0.999 {
                1.0
            } else {
                weight * weight * 0.05
            }) / (d2 + 1.0);
            z_sum[i] += (best_z * blend) as f32;
            w_sum[i] += blend as f32;
            if (weight as f32) > max_w[i] {
                max_w[i] = weight as f32;
            }
        }
    }

    for i in touched {
        let target_z = (z_sum[i] / w_sum[i]) as f64;
        heights[i] = source[i] + (max_w[i] as f64) * (target_z - source[i]);
    }
    heights
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn venue_terrain_matches_canyon_and_bando_dimensions() {
        let c = generate_venue_terrain("canyon", 300.0);
        assert_eq!(c.cols, 151);
        assert_eq!(c.heights.len(), 151 * 151);
        let b = generate_venue_terrain("bando", 400.0);
        assert_eq!(b.cols, 201);
        assert_eq!(b.heights.len(), 201 * 201);
    }

    #[test]
    fn smooth_spline_preserves_endpoints() {
        let pts = vec![[0.0, 0.0], [10.0, 4.0], [20.0, 0.0]];
        let out = smooth_road_spline(&pts, 2.5, 0.5);
        assert!(out.len() >= 6);
        assert_eq!(out[0], [0.0, 0.0]);
        assert_eq!(*out.last().unwrap(), [20.0, 0.0]);
    }
}
