//! Optimal racing-line spline, Menger curvature, friction-circle speed profile,
//! and brake/accel color mapping — compiled into Rust/WASM.

use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
pub struct LineGate {
    pub center: [f64; 3],
    #[serde(default)]
    pub yaw_rad: f64,
    #[serde(default)]
    pub r#type: Option<String>,
    #[serde(default)]
    pub side: Option<String>,
}

#[derive(Deserialize, Default)]
pub struct LineMotor {
    #[serde(default)]
    pub max_thrust: f64,
}

#[derive(Deserialize, Default)]
pub struct LineFrame {
    pub weight_g: Option<f64>,
}

#[derive(Deserialize, Default)]
pub struct LineDroneConfig {
    pub total_mass_g: Option<f64>,
    pub frame: Option<LineFrame>,
    #[serde(default)]
    pub motors: Vec<LineMotor>,
    pub drag_coefficient: Option<f64>,
    pub drag_areas_m2: Option<Vec<f64>>,
    pub cross_sectional_area: Option<f64>,
}

#[derive(Serialize, Clone)]
pub struct DroneLimits {
    #[serde(rename = "massKg")]
    pub mass_kg: f64,
    #[serde(rename = "thrustN")]
    pub thrust_n: f64,
    pub tw: f64,
    #[serde(rename = "aLat")]
    pub a_lat: f64,
    #[serde(rename = "aAccel")]
    pub a_accel: f64,
    #[serde(rename = "aBrake")]
    pub a_brake: f64,
    #[serde(rename = "vMax")]
    pub v_max: f64,
}

#[derive(Serialize)]
pub struct RacingLineOutput {
    pub positions: Vec<f32>,
    pub colors: Vec<f32>,
    pub speed: Vec<f64>,
    pub kappa: Vec<f64>,
    #[serde(rename = "segLen")]
    pub seg_len: Vec<f64>,
    pub limits: DroneLimits,
    pub count: usize,
}

#[inline]
fn dist(a: [f64; 3], b: [f64; 3]) -> f64 {
    let dx = a[0] - b[0];
    let dy = a[1] - b[1];
    let dz = a[2] - b[2];
    (dx * dx + dy * dy + dz * dz).sqrt()
}

#[inline]
fn lerp_knot(a: f64, b: f64, ta: f64, tb: f64, t: f64) -> f64 {
    if tb == ta {
        return a;
    }
    a + (b - a) * ((t - ta) / (tb - ta))
}

fn catmull_rom(p0: [f64; 3], p1: [f64; 3], p2: [f64; 3], p3: [f64; 3], t: f64) -> [f64; 3] {
    let t0 = 0.0;
    let d01 = dist(p0, p1).sqrt();
    let d12 = dist(p1, p2).sqrt();
    let d23 = dist(p2, p3).sqrt();
    let t1 = t0 + if d01 != 0.0 { d01 } else { 1e-4 };
    let t2 = t1 + if d12 != 0.0 { d12 } else { 1e-4 };
    let t3 = t2 + if d23 != 0.0 { d23 } else { 1e-4 };
    let tt = t1 + (t2 - t1) * t;
    let mut out = [0.0; 3];
    for i in 0..3 {
        let a1 = lerp_knot(p0[i], p1[i], t0, t1, tt);
        let a2 = lerp_knot(p1[i], p2[i], t1, t2, tt);
        let a3 = lerp_knot(p2[i], p3[i], t2, t3, tt);
        let b1 = lerp_knot(a1, a2, t0, t2, tt);
        let b2 = lerp_knot(a2, a3, t1, t3, tt);
        out[i] = lerp_knot(b1, b2, t1, t2, tt);
    }
    out
}

pub fn build_spline_path(
    gate_centers: &[[f64; 3]],
    samples_per_segment: usize,
    closed: bool,
) -> Vec<[f64; 3]> {
    let n = gate_centers.len();
    if n < 2 {
        return gate_centers.to_vec();
    }
    let segs = if closed { n } else { n - 1 };
    let mut pts = Vec::with_capacity(segs * samples_per_segment + usize::from(!closed));
    let at = |i: isize| -> [f64; 3] {
        if closed {
            gate_centers[((i % n as isize + n as isize) % n as isize) as usize]
        } else if i < 0 {
            [
                2.0 * gate_centers[0][0] - gate_centers[1][0],
                2.0 * gate_centers[0][1] - gate_centers[1][1],
                2.0 * gate_centers[0][2] - gate_centers[1][2],
            ]
        } else if i >= n as isize {
            [
                2.0 * gate_centers[n - 1][0] - gate_centers[n - 2][0],
                2.0 * gate_centers[n - 1][1] - gate_centers[n - 2][1],
                2.0 * gate_centers[n - 1][2] - gate_centers[n - 2][2],
            ]
        } else {
            gate_centers[i as usize]
        }
    };
    for i in 0..segs {
        let ii = i as isize;
        let p0 = at(ii - 1);
        let p1 = gate_centers[i];
        let p2 = at(ii + 1);
        let p3 = at(ii + 2);
        for s in 0..samples_per_segment {
            let t = s as f64 / samples_per_segment as f64;
            pts.push(catmull_rom(p0, p1, p2, p3, t));
        }
    }
    if !closed {
        pts.push(gate_centers[n - 1]);
    }
    pts
}

pub fn curvature_profile(pts: &[[f64; 3]]) -> Vec<f64> {
    let n = pts.len();
    let mut kappa = vec![0.0; n];
    if n < 3 {
        return kappa;
    }
    for i in 0..n {
        let a = pts[(i + n - 1) % n];
        let b = pts[i];
        let c = pts[(i + 1) % n];
        let ab = dist(a, b);
        let bc = dist(b, c);
        let ca = dist(c, a);
        let ux = b[0] - a[0];
        let uy = b[1] - a[1];
        let uz = b[2] - a[2];
        let vx = c[0] - a[0];
        let vy = c[1] - a[1];
        let vz = c[2] - a[2];
        let cx = uy * vz - uz * vy;
        let cy = uz * vx - ux * vz;
        let cz = ux * vy - uy * vx;
        let area = 0.5 * (cx * cx + cy * cy + cz * cz).sqrt();
        let denom = ab * bc * ca;
        kappa[i] = if denom > 1e-9 { (4.0 * area) / denom } else { 0.0 };
    }
    kappa
}

pub fn drone_limits(config: Option<&LineDroneConfig>) -> DroneLimits {
    let g = 9.81;
    let mass_g = config
        .and_then(|c| c.total_mass_g.or_else(|| c.frame.as_ref().and_then(|f| f.weight_g)))
        .unwrap_or(500.0);
    let mass_kg = (mass_g / 1000.0).max(0.02);
    let sum_thrust: f64 = config
        .map(|c| c.motors.iter().map(|m| m.max_thrust).sum())
        .unwrap_or(0.0);
    let thrust_n = if sum_thrust != 0.0 {
        sum_thrust
    } else {
        mass_kg * g * 2.0
    };
    let tw = thrust_n / (mass_kg * g);
    let a_horiz = if tw > 1.02 {
        (tw * tw - 1.0).sqrt() * g
    } else {
        0.3 * g
    };
    let a_lat = a_horiz.max(2.0);
    let a_accel = a_horiz.max(2.0);
    let a_brake = (a_horiz * 1.1).max(2.0);

    let rho = 1.225;
    let cd = config.and_then(|c| c.drag_coefficient).unwrap_or(1.0);
    let area = config
        .and_then(|c| {
            c.drag_areas_m2
                .as_ref()
                .filter(|v| !v.is_empty())
                .map(|v| v.iter().copied().fold(f64::NEG_INFINITY, f64::max))
                .or(c.cross_sectional_area)
        })
        .unwrap_or(0.01);
    let v_max_drag = ((2.0 * mass_kg * a_horiz) / (rho * cd * area.max(1e-4))).sqrt();
    let v_max = v_max_drag.clamp(5.0, 90.0);

    DroneLimits {
        mass_kg,
        thrust_n,
        tw,
        a_lat,
        a_accel,
        a_brake,
        v_max,
    }
}

pub fn speed_profile(
    pts: &[[f64; 3]],
    kappa: &[f64],
    limits: &DroneLimits,
    closed: bool,
) -> (Vec<f64>, Vec<f64>) {
    let n = pts.len();
    let mut speed = vec![0.0; n];
    let mut seg_len = vec![0.0; n];
    if n == 0 {
        return (speed, seg_len);
    }
    for i in 0..n {
        seg_len[i] = dist(pts[i], pts[(i + 1) % n]);
    }
    if !closed {
        seg_len[n - 1] = 0.0;
    }
    for i in 0..n {
        let k = kappa[i];
        let v_corner = if k > 1e-6 {
            (limits.a_lat / k).sqrt()
        } else {
            limits.v_max
        };
        speed[i] = limits.v_max.min(v_corner);
    }
    for _pass in 0..2 {
        for step in 0..n {
            let i = (n - 1 - step + n) % n;
            let j = (i + 1) % n;
            if !closed && j == 0 {
                continue;
            }
            let ds = seg_len[i];
            let v_max = (speed[j] * speed[j] + 2.0 * limits.a_brake * ds).sqrt();
            if speed[i] > v_max {
                speed[i] = v_max;
            }
        }
        for step in 0..n {
            let i = step % n;
            let j = (i + 1) % n;
            if !closed && j == 0 {
                continue;
            }
            let ds = seg_len[i];
            let v_max = (speed[i] * speed[i] + 2.0 * limits.a_accel * ds).sqrt();
            if speed[j] > v_max {
                speed[j] = v_max;
            }
        }
    }
    (speed, seg_len)
}

fn color_profile(speed: &[f64], seg_len: &[f64], limits: &DroneLimits, speed_mode: bool) -> Vec<f32> {
    let n = speed.len();
    let mut colors = vec![0.0f32; n * 3];
    if speed_mode {
        for i in 0..n {
            let t = if limits.v_max > 0.0 {
                (speed[i] / limits.v_max).min(1.0)
            } else {
                0.0
            };
            colors[i * 3] = t as f32;
            colors[i * 3 + 1] = (0.15 + 0.3 * (1.0 - (t - 0.5).abs() * 2.0)) as f32;
            colors[i * 3 + 2] = (1.0 - t) as f32;
        }
        return colors;
    }
    for i in 0..n {
        let j = (i + 1) % n;
        let ds = seg_len[i];
        let a_long = if ds > 1e-6 {
            (speed[j] * speed[j] - speed[i] * speed[i]) / (2.0 * ds)
        } else {
            0.0
        };
        let norm = if a_long >= 0.0 {
            (a_long / limits.a_accel).min(1.0)
        } else {
            (a_long / limits.a_brake).max(-1.0)
        };
        let t = (norm + 1.0) / 2.0;
        let (r, g, b) = if t < 0.5 {
            let f = t / 0.5;
            (0.1 + 0.9 * f, 0.4 + 0.6 * f, 1.0)
        } else {
            let f = (t - 0.5) / 0.5;
            (1.0, 1.0 - 0.8 * f, 1.0 - 0.9 * f)
        };
        colors[i * 3] = r as f32;
        colors[i * 3 + 1] = g as f32;
        colors[i * 3 + 2] = b as f32;
    }
    colors
}

pub fn compute_racing_line(
    gates: &[LineGate],
    config: Option<&LineDroneConfig>,
    samples_per_segment: usize,
    closed: bool,
    color_mode: &str,
) -> Option<RacingLineOutput> {
    if gates.len() < 2 {
        return None;
    }
    let centers: Vec<[f64; 3]> = gates
        .iter()
        .map(|g| {
            let is_marker = matches!(g.r#type.as_deref(), Some("flag") | Some("pylon"));
            if !is_marker {
                return g.center;
            }
            let side = if g.side.as_deref() == Some("left") {
                -1.0
            } else {
                1.0
            };
            let left = [-g.yaw_rad.cos(), g.yaw_rad.sin(), 0.0];
            [
                g.center[0] + side * left[0] * 2.0,
                g.center[1] + side * left[1] * 2.0,
                g.center[2],
            ]
        })
        .collect();

    let pts = build_spline_path(&centers, samples_per_segment, closed);
    let mut kappa = curvature_profile(&pts);
    if !closed && !pts.is_empty() {
        let last = pts.len() - 1;
        kappa[0] = 0.0;
        kappa[last] = 0.0;
    }
    let limits = drone_limits(config);
    let (speed, seg_len) = speed_profile(&pts, &kappa, &limits, closed);
    let colors = color_profile(&speed, &seg_len, &limits, color_mode == "speed");

    let n = pts.len();
    let mut positions = Vec::with_capacity(n * 3);
    for p in &pts {
        positions.push(p[0] as f32);
        positions.push(p[1] as f32);
        positions.push(p[2] as f32);
    }
    Some(RacingLineOutput {
        positions,
        colors,
        speed,
        kappa,
        seg_len,
        limits,
        count: n,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_closed_square_line_with_positive_speed() {
        let gates = vec![
            LineGate { center: [0.0, 0.0, 5.0], yaw_rad: 0.0, r#type: None, side: None },
            LineGate { center: [30.0, 0.0, 5.0], yaw_rad: 0.0, r#type: None, side: None },
            LineGate { center: [30.0, 30.0, 5.0], yaw_rad: 0.0, r#type: None, side: None },
            LineGate { center: [0.0, 30.0, 5.0], yaw_rad: 0.0, r#type: None, side: None },
        ];
        let out = compute_racing_line(&gates, None, 16, true, "accel").unwrap();
        assert_eq!(out.count, 64);
        assert!(out.speed.iter().all(|&v| v > 0.0 && v <= out.limits.v_max + 1e-6));
    }
}
