//! Ground-truth WorldBuilder V7 (`codex/worldbuilder-v7` @ `238bc51`) adapter primitives.
//!
//! Mirrors V7's exact cubed-sphere topology (`crates/topology/src/lib.rs`), stratigraphic
//! depth lookup (`crates/solvers/src/tile.rs:128-133`, `global.rs:76-86`), and pre-normalized
//! wind speed synthesis (`global.rs:990-1009`), using pure-Rust `libm` & `BTreeMap` exclusively
//! so native `aarch64` and `wasm32-unknown-unknown` remain bit-exact.

use crate::strata;
use std::collections::BTreeMap;

const FRAC_PI_4: f64 = core::f64::consts::FRAC_PI_4;

/// 3D unit-sphere / tangent vector matching V7's `planet_math::V`.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Vec3(pub f64, pub f64, pub f64);

impl Vec3 {
    #[inline]
    pub fn dot(self, o: Self) -> f64 {
        self.0 * o.0 + self.1 * o.1 + self.2 * o.2
    }

    #[inline]
    pub fn cross(self, o: Self) -> Self {
        Self(
            self.1 * o.2 - self.2 * o.1,
            self.2 * o.0 - self.0 * o.2,
            self.0 * o.1 - self.1 * o.0,
        )
    }

    #[inline]
    #[allow(clippy::should_implement_trait)]
    pub fn add(self, o: Self) -> Self {
        Self(self.0 + o.0, self.1 + o.1, self.2 + o.2)
    }

    #[inline]
    #[allow(clippy::should_implement_trait)]
    pub fn sub(self, o: Self) -> Self {
        Self(self.0 - o.0, self.1 - o.1, self.2 - o.2)
    }

    #[inline]
    #[allow(clippy::should_implement_trait)]
    pub fn mul(self, s: f64) -> Self {
        Self(self.0 * s, self.1 * s, self.2 * s)
    }

    #[inline]
    pub fn len(self) -> f64 {
        libm::sqrt(self.dot(self))
    }

    #[inline]
    pub fn unit(self) -> Self {
        let l = self.len();
        if l > 1e-18 {
            self.mul(1.0 / l)
        } else {
            Self(0.0, 0.0, 1.0)
        }
    }

    #[inline]
    pub fn from_lat_lon_deg(lat_deg: f64, lon_deg: f64) -> Self {
        let d2r = core::f64::consts::PI / 180.0;
        let lat = lat_deg * d2r;
        let lon = lon_deg * d2r;
        let clat = libm::cos(lat);
        Self(clat * libm::cos(lon), clat * libm::sin(lon), libm::sin(lat))
    }
}

/// Exact V7 face adjacency (`[+u, -u, +v, -v]` neighbor faces? Mirrors `topology/src/lib.rs:58-65`).
/// Specifically: `ADJ[f] = [face(-u), face(+u), face(-v), face(+v)]` in V7's basis ordering.
pub const ADJ: [[u8; 4]; 6] = [
    [3, 2, 5, 4],
    [2, 3, 5, 4],
    [0, 1, 5, 4],
    [1, 0, 5, 4],
    [3, 2, 0, 1],
    [3, 2, 1, 0],
];

/// Exact V7 cubed-sphere orthonormal frame `[normal, u_axis, v_axis]` (`topology/src/lib.rs:66-75`).
pub fn basis(f: u8) -> [Vec3; 3] {
    let x = Vec3(1.0, 0.0, 0.0);
    let y = Vec3(0.0, 1.0, 0.0);
    let z = Vec3(0.0, 0.0, 1.0);
    let nx = Vec3(-1.0, 0.0, 0.0);
    let ny = Vec3(0.0, -1.0, 0.0);
    let nz = Vec3(0.0, 0.0, -1.0);
    match f {
        0 => [x, y, z],
        1 => [nx, ny, z],
        2 => [y, nx, z],
        3 => [ny, x, z],
        4 => [z, y, nx],
        _ => [nz, y, x],
    }
}

/// Equiangular projection from face `f` and `(u, v) in [-1, 1]^2` onto unit sphere (`topology/src/lib.rs:76-79`).
pub fn sphere(f: u8, u: f64, v: f64) -> Vec3 {
    let [n, a, b] = basis(f);
    n.add(a.mul(libm::tan(FRAC_PI_4 * u)))
        .add(b.mul(libm::tan(FRAC_PI_4 * v)))
        .unit()
}

/// Exact inverse equiangular projection from unit sphere onto `(face, u, v)` (`topology/src/lib.rs:80-95`).
pub fn cube(p: Vec3) -> (u8, f64, f64) {
    let ax = libm::fabs(p.0);
    let ay = libm::fabs(p.1);
    let az = libm::fabs(p.2);
    let f = if ax >= ay.max(az) {
        u8::from(p.0 < 0.0)
    } else if ay >= az {
        2 + u8::from(p.1 < 0.0)
    } else {
        4 + u8::from(p.2 < 0.0)
    };
    let [n, a, b] = basis(f);
    let dn = p.dot(n);
    (
        f,
        libm::atan(p.dot(a) / dn) / FRAC_PI_4,
        libm::atan(p.dot(b) / dn) / FRAC_PI_4,
    )
}

/// Rotate a 2D tangent vector from face `from` into face `to`'s local `(u, v)` frame (`topology/src/lib.rs:96-101`).
pub fn rotate(from: u8, to: u8, vec: [f64; 2]) -> [f64; 2] {
    let [n, a, b] = basis(from);
    let [m, c, d] = basis(to);
    let v = a.mul(vec[0]).add(b.mul(vec[1]));
    let w = v.sub(n.add(m).mul(v.dot(m)));
    [w.dot(c), w.dot(d)]
}

/// Exact V7 `TileId` (`topology/src/lib.rs:51-57, 111-129`).
#[derive(Clone, Copy, Debug, Eq, PartialEq, Ord, PartialOrd)]
pub struct V7TileId {
    pub face: u8,
    pub level: u8,
    pub tx: u32,
    pub ty: u32,
}

impl V7TileId {
    pub fn at(p: Vec3, level: u8) -> (Self, f64, f64) {
        let (f, u, v) = cube(p);
        let size = 1u32 << level;
        let coord = |a: f64| {
            let x = (a + 1.0) * 0.5 * size as f64;
            let max_i = size - 1;
            let i = if x <= 0.0 {
                0
            } else if x >= max_i as f64 {
                max_i
            } else {
                libm::floor(x) as u32
            };
            (i, (x - i as f64).clamp(0.0, 1.0))
        };
        let (tx, x) = coord(u);
        let (ty, y) = coord(v);
        (
            Self {
                face: f,
                level,
                tx,
                ty,
            },
            x,
            y,
        )
    }
}

/// Enumerate all 12 canonical undirected cube edges as `(face_a, face_b, midpoint_on_sphere)`.
pub fn all_12_cube_edges() -> [(u8, u8, Vec3); 12] {
    let mut edges = Vec::with_capacity(12);
    let mut seen = BTreeMap::<(u8, u8), Vec3>::new();
    for f in 0..6u8 {
        for &(u, v) in &[(-1.0, 0.0), (1.0, 0.0), (0.0, -1.0), (0.0, 1.0)] {
            let mid = sphere(f, u, v);
            let eps = 1e-4;
            let probes = [
                sphere(f, u - eps, v),
                sphere(f, u + eps, v),
                sphere(f, u, v - eps),
                sphere(f, u, v + eps),
            ];
            let mut other = f;
            for pr in probes {
                let (pf, _, _) = cube(pr);
                if pf != f {
                    other = pf;
                    break;
                }
            }
            if other != f {
                let key = (f.min(other), f.max(other));
                seen.entry(key).or_insert(mid);
            }
        }
    }
    for ((a, b), mid) in seen {
        edges.push((a, b, mid));
    }
    edges
        .try_into()
        .expect("cube must have exactly 12 unique edges")
}

/// Enumerate all 8 cube corners as `(corner_dir_on_sphere, [face0, face1, face2])`.
pub fn all_8_cube_corners() -> [(Vec3, [u8; 3]); 8] {
    let mut out = [(Vec3(0.0, 0.0, 1.0), [0u8; 3]); 8];
    for (idx, slot) in out.iter_mut().enumerate() {
        let sx = if idx & 1 == 0 { 1.0 } else { -1.0 };
        let sy = if idx & 2 == 0 { 1.0 } else { -1.0 };
        let sz = if idx & 4 == 0 { 1.0 } else { -1.0 };
        let dir = Vec3(sx, sy, sz).unit();
        let f0 = u8::from(sx < 0.0);
        let f1 = 2 + u8::from(sy < 0.0);
        let f2 = 4 + u8::from(sz < 0.0);
        *slot = (dir, [f0, f1, f2]);
    }
    out
}

/// Exact V7 `TileData::material(i)` lookup (`crates/solvers/src/tile.rs:128-133`):
/// uses `bedrock_m + fold_offset_m` verbatim (NO arbitrary scaling).
pub fn v7_strata_rock_id(bedrock_m: f64, fold_offset_m: f64, province: u8) -> u8 {
    strata(bedrock_m + fold_offset_m, province.min(4)).id
}

/// Offline fallback depth proxy for `atlas_planet_land.csv`, which exported scalar `fold_amp`
/// rather than per-node `fold_at()` offset. Clearly separated from live `v7_strata_rock_id()`.
pub fn offline_csv_strata_rock_id(z_m: f64, fold_amp: f64, province: u8) -> u8 {
    let fold_excess = (fold_amp - 15.0).max(0.0);
    strata(libm::fabs(z_m) * 0.15 + fold_excess * 120.0, province.min(4)).id
}

/// Reconstruct physical wind speed (`m/s`) from V7's pre-normalized `climate()` formula
/// (`worldbuilder/crates/solvers/src/global.rs:990-1009`), since V7 stores `t.wind[i] = wind.unit()`.
pub fn reconstruct_v7_wind_speed_ms(
    lat_rad: f64,
    wind_cells: f64,
    slope: f64,
    is_coastal: bool,
) -> f64 {
    let band = libm::fabs(lat_rad) * 2.0 * wind_cells;
    let raw_e = -libm::sin(band);
    let sign = if lat_rad >= 0.0 { 1.0 } else { -1.0 };
    let raw_n = 0.32 * libm::cos(band) * sign;
    let base_mag = libm::sqrt(raw_e * raw_e + raw_n * raw_n);
    let froude = (base_mag / (0.05 + 4.0 * slope.max(0.0))).min(1.0);
    let topo_factor = (0.35 + 0.65 * froude).clamp(0.25, 1.0);
    let coast_boost = if is_coastal { 1.28 } else { 1.0 };
    // Map V7 dimensionless circulation magnitude onto physical 10m wind speed (m/s).
    (2.4 + 7.2 * base_mag) * topo_factor * coast_boost
}

/// Deterministic cubed-sphere spatial hash (`O(N)` overland & coastal queries without `O(N^2)` scan).
/// Uses `BTreeMap` exclusively for bit-exact cross-platform parity.
pub struct CubeSpatialGrid {
    bins: usize,
    buckets: BTreeMap<(u8, i32, i32), Vec<usize>>,
    points: Vec<Vec3>,
}

impl CubeSpatialGrid {
    pub fn build(points: &[Vec3], bins: usize) -> Self {
        let bins = bins.max(4);
        let mut buckets: BTreeMap<(u8, i32, i32), Vec<usize>> = BTreeMap::new();
        for (idx, &p) in points.iter().enumerate() {
            let key = Self::cell_key(p, bins);
            buckets.entry(key).or_default().push(idx);
        }
        Self {
            bins,
            buckets,
            points: points.to_vec(),
        }
    }

    fn cell_key(p: Vec3, bins: usize) -> (u8, i32, i32) {
        let (f, u, v) = cube(p);
        let bu = (libm::floor((u + 1.0) * 0.5 * bins as f64) as i32).clamp(0, bins as i32 - 1);
        let bv = (libm::floor((v + 1.0) * 0.5 * bins as f64) as i32).clamp(0, bins as i32 - 1);
        (f, bu, bv)
    }

    /// Return all node indices within angular distance `max_angle_rad` of `query` (great-circle),
    /// using deterministic cross-face projection around cell neighbors.
    pub fn query_radius(&self, query: Vec3, max_angle_rad: f64, out: &mut Vec<usize>) {
        out.clear();
        let (f, u, v) = cube(query);
        // Each cube face spans pi/2 radians across `bins` cells.
        let cell_rad = (core::f64::consts::PI * 0.5) / self.bins as f64;
        let ring = (libm::ceil(max_angle_rad / cell_rad) as i32).max(1) + 1;
        let cos_lim = libm::cos(max_angle_rad.min(core::f64::consts::PI));
        let half_step = 2.0 / self.bins as f64;

        let bu0 = (libm::floor((u + 1.0) * 0.5 * self.bins as f64) as i32)
            .clamp(0, self.bins as i32 - 1);
        let bv0 = (libm::floor((v + 1.0) * 0.5 * self.bins as f64) as i32)
            .clamp(0, self.bins as i32 - 1);

        let mut visited_buckets: Vec<(u8, i32, i32)> = Vec::new();
        for du in -ring..=ring {
            for dv in -ring..=ring {
                let bu = bu0 + du;
                let bv = bv0 + dv;
                let key = if bu >= 0 && bu < self.bins as i32 && bv >= 0 && bv < self.bins as i32 {
                    (f, bu, bv)
                } else {
                    // Project off-face cell center through sphere onto owning face cleanly.
                    let cu = -1.0 + (bu as f64 + 0.5) * half_step;
                    let cv = -1.0 + (bv as f64 + 0.5) * half_step;
                    let p_probe = sphere(f, cu, cv);
                    Self::cell_key(p_probe, self.bins)
                };
                if !visited_buckets.contains(&key) {
                    visited_buckets.push(key);
                }
            }
        }
        visited_buckets.sort_unstable();
        for key in visited_buckets {
            if let Some(list) = self.buckets.get(&key) {
                for &idx in list {
                    if self.points[idx].dot(query) >= cos_lim {
                        out.push(idx);
                    }
                }
            }
        }
    }
}

/// Deterministic `oc_html_fpv_sim` `ColliderShape` mirror (`rust/src/colliders.rs`).
#[derive(Clone, Debug, PartialEq)]
pub enum FpvColliderShape {
    Box {
        center: [f64; 3],
        half: [f64; 3],
        yaw: f64,
    },
    Cylinder {
        inner_radius: f64,
        a: [f64; 3],
        b: [f64; 3],
        radius: f64,
    },
    Tunnel {
        entry: [f64; 3],
        exit: [f64; 3],
        radius: f64,
        clearance: f64,
    },
}

impl FpvColliderShape {
    pub fn to_json(&self) -> String {
        match self {
            FpvColliderShape::Box { center, half, yaw } => format!(
                "{{\"type\":\"box\",\"center\":[{:.3},{:.3},{:.3}],\"half\":[{:.3},{:.3},{:.3}],\"yaw\":{:.5}}}",
                center[0], center[1], center[2], half[0], half[1], half[2], yaw
            ),
            FpvColliderShape::Cylinder {
                inner_radius,
                a,
                b,
                radius,
            } => format!(
                "{{\"type\":\"cylinder\",\"inner_radius\":{:.3},\"a\":[{:.3},{:.3},{:.3}],\"b\":[{:.3},{:.3},{:.3}],\"radius\":{:.3}}}",
                inner_radius, a[0], a[1], a[2], b[0], b[1], b[2], radius
            ),
            FpvColliderShape::Tunnel {
                entry,
                exit,
                radius,
                clearance,
            } => format!(
                "{{\"type\":\"tunnel\",\"entry\":[{:.3},{:.3},{:.3}],\"exit\":[{:.3},{:.3},{:.3}],\"radius\":{:.3},\"clearance\":{:.3}}}",
                entry[0], entry[1], entry[2], exit[0], exit[1], exit[2], radius, clearance
            ),
        }
    }

    pub fn is_finite_valid(&self) -> bool {
        match self {
            FpvColliderShape::Box { center, half, yaw } => {
                center.iter().all(|v| v.is_finite())
                    && half.iter().all(|v| v.is_finite() && *v > 0.0)
                    && yaw.is_finite()
            }
            FpvColliderShape::Cylinder {
                inner_radius,
                a,
                b,
                radius,
            } => {
                inner_radius.is_finite()
                    && *inner_radius >= 0.0
                    && a.iter().all(|v| v.is_finite())
                    && b.iter().all(|v| v.is_finite())
                    && radius.is_finite()
                    && *radius > 0.0
            }
            FpvColliderShape::Tunnel {
                entry,
                exit,
                radius,
                clearance,
            } => {
                entry.iter().all(|v| v.is_finite())
                    && exit.iter().all(|v| v.is_finite())
                    && radius.is_finite()
                    && *radius > 0.0
                    && clearance.is_finite()
                    && *clearance > 0.0
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn v7_cube_sphere_roundtrip_and_edges_corners() {
        let edges = all_12_cube_edges();
        let corners = all_8_cube_corners();
        assert_eq!(edges.len(), 12);
        assert_eq!(corners.len(), 8);
        for f in 0..6u8 {
            for &u in &[-0.85, -0.25, 0.0, 0.35, 0.92] {
                for &v in &[-0.85, -0.1, 0.4, 0.9] {
                    let p = sphere(f, u, v);
                    let (rf, ru, rv) = cube(p);
                    assert_eq!(rf, f);
                    assert!((ru - u).abs() < 1e-11);
                    assert!((rv - v).abs() < 1e-11);
                }
            }
        }
        // Check rotate preserves vector length across every canonical edge.
        for &(fa, fb, _) in &edges {
            let v = [0.7, -0.4];
            let r = rotate(fa, fb, v);
            let la = libm::sqrt(v[0] * v[0] + v[1] * v[1]);
            let lb = libm::sqrt(r[0] * r[0] + r[1] * r[1]);
            assert!((la - lb).abs() < 1e-10, "edge {fa}->{fb}: {la} vs {lb}");
        }
    }

    #[test]
    fn v7_strata_and_wind_match_source_semantics() {
        // Exact B + fold lookup matches strata(depth, province) verbatim.
        assert_eq!(v7_strata_rock_id(100.0, 28.0, 1), strata(128.0, 1).id);
        assert_eq!(v7_strata_rock_id(0.0, 64.0, 2), strata(64.0, 2).id);
        // Wind speed stays positive, higher on coasts & trades than steep blocked lee slopes.
        let trade_coast = reconstruct_v7_wind_speed_ms(0.45, 3.0, 0.01, true);
        let steep_inland = reconstruct_v7_wind_speed_ms(0.45, 3.0, 0.45, false);
        assert!(trade_coast > steep_inland && steep_inland > 0.5);
    }

    #[test]
    fn v7_cube_spatial_grid_matches_bruteforce_across_seams() {
        let mut rng = crate::SplitMix64::from_seed(999);
        let mut pts = Vec::with_capacity(400);
        for _ in 0..400 {
            let z = rng.next_f64() * 2.0 - 1.0;
            let phi = rng.next_f64() * 2.0 * core::f64::consts::PI;
            let r = libm::sqrt((1.0 - z * z).max(0.0));
            pts.push(Vec3(r * libm::cos(phi), r * libm::sin(phi), z));
        }
        let grid = CubeSpatialGrid::build(&pts, 12);
        let max_ang = 0.28;
        let cos_lim = libm::cos(max_ang);
        let mut hits = Vec::new();
        for (i, &p) in pts.iter().enumerate().step_by(17) {
            grid.query_radius(p, max_ang, &mut hits);
            hits.sort_unstable();
            hits.dedup();
            let mut brute = Vec::new();
            for (j, &q) in pts.iter().enumerate() {
                if q.dot(p) >= cos_lim {
                    brute.push(j);
                }
            }
            assert_eq!(hits, brute, "mismatch at node {i}");
        }
    }
}
