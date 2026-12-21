//! Zero-copy WorldBuilder V7.1 adapter (`V7MacroView`, `V7TileView`) + V7.1 cubed-sphere
//! spatial indexing and physical wind reconstruction (`LW-024`, `LW-028`).

use crate::adapter::{MacroNodeInput, MacroPlanetView, TileView};
use planet_core::{Physics, World};
use planet_math::V;
use planet_solvers::history::ClimatePoint;
use planet_solvers::tile::{Packed, Sample};
use planet_solvers::water::Budget;
use planet_solvers::Planet;
use planet_topology::ico::{Globe, NONE};
use planet_topology::{cube, sphere, Rotation, TileId};
use std::collections::{BTreeMap, VecDeque};

/// Reconstruct physical 10 m wind speed (`m/s`) from V7.1's pre-normalized circulation formula
/// (`global.rs:990-1015`), because `Planet.wind[i]` stores unit direction only.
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
    (2.4 + 7.2 * base_mag) * topo_factor * coast_boost
}

/// Deterministic cubed-sphere spatial index using `BTreeMap` exclusively (O(N) queries).
pub struct CubeSpatialGrid {
    bins: usize,
    buckets: BTreeMap<(u8, i32, i32), Vec<usize>>,
    points: Vec<V>,
}

impl CubeSpatialGrid {
    pub fn build(points: &[V], bins: usize) -> Self {
        let bins = bins.max(4);
        let mut buckets: BTreeMap<(u8, i32, i32), Vec<usize>> = BTreeMap::new();
        for (idx, &p) in points.iter().enumerate() {
            buckets
                .entry(Self::cell_key(p, bins))
                .or_default()
                .push(idx);
        }
        Self {
            bins,
            buckets,
            points: points.to_vec(),
        }
    }

    fn cell_key(p: V, bins: usize) -> (u8, i32, i32) {
        let (f, u, v) = cube(p);
        let bu = (libm::floor((u + 1.0) * 0.5 * bins as f64) as i32).clamp(0, bins as i32 - 1);
        let bv = (libm::floor((v + 1.0) * 0.5 * bins as f64) as i32).clamp(0, bins as i32 - 1);
        (f, bu, bv)
    }

    pub fn query_radius(&self, query: V, max_angle_rad: f64, out: &mut Vec<usize>) {
        out.clear();
        let (f, u, v) = cube(query);
        let cell_rad = (core::f64::consts::PI * 0.5) / self.bins as f64;
        let ring = (libm::ceil(max_angle_rad / cell_rad) as i32).max(1) + 1;
        let cos_lim = libm::cos(max_angle_rad.min(core::f64::consts::PI));
        let half_step = 2.0 / self.bins as f64;

        let bu0 =
            (libm::floor((u + 1.0) * 0.5 * self.bins as f64) as i32).clamp(0, self.bins as i32 - 1);
        let bv0 =
            (libm::floor((v + 1.0) * 0.5 * self.bins as f64) as i32).clamp(0, self.bins as i32 - 1);

        let mut visited: Vec<(u8, i32, i32)> = Vec::new();
        for du in -ring..=ring {
            for dv in -ring..=ring {
                let bu = bu0 + du;
                let bv = bv0 + dv;
                let key = if bu >= 0 && bu < self.bins as i32 && bv >= 0 && bv < self.bins as i32 {
                    (f, bu, bv)
                } else {
                    let cu = -1.0 + (bu as f64 + 0.5) * half_step;
                    let cv = -1.0 + (bv as f64 + 0.5) * half_step;
                    Self::cell_key(sphere(f, cu, cv), self.bins)
                };
                visited.push(key);
            }
        }
        visited.sort_unstable();
        visited.dedup();
        for key in visited {
            if let Some(list) = self.buckets.get(&key) {
                for &idx in list {
                    if self.points[idx].dot(query) >= cos_lim {
                        out.push(idx);
                    }
                }
            }
        }
        out.sort_unstable();
        out.dedup();
    }
}

/// Exact vertex count of subdivided icosphere level `k` (`10 * 4^k + 2`).
#[inline]
pub fn ico_vertex_count(k: u8) -> usize {
    10usize * (1usize << (2 * k as usize)) + 2
}

/// Build canonically sorted vertex adjacency `[u32; 6]` from level `k` triangles.
pub fn build_level_adj(tris: &[[u32; 3]], n_verts: usize) -> Vec<[u32; 6]> {
    let mut adj = vec![[NONE; 6]; n_verts];
    let push_edge = |adj: &mut [[u32; 6]], a: u32, b: u32| {
        let row = &mut adj[a as usize];
        for slot in row.iter_mut() {
            if *slot == b {
                return;
            }
            if *slot == NONE {
                *slot = b;
                return;
            }
        }
    };
    for &[a, b, c] in tris {
        push_edge(&mut adj, a, b);
        push_edge(&mut adj, b, a);
        push_edge(&mut adj, b, c);
        push_edge(&mut adj, c, b);
        push_edge(&mut adj, c, a);
        push_edge(&mut adj, a, c);
    }
    for row in &mut adj {
        let len = row.iter().take_while(|&&v| v != NONE).count();
        row[..len].sort_unstable();
    }
    adj
}

/// Read-only macro adapter borrowing a completed WorldBuilder V7.1 `World` and `Planet`.
pub struct V7MacroView<'a> {
    pub world: &'a World,
    pub planet: &'a Planet,
    pub default_k: u8,
}

impl<'a> V7MacroView<'a> {
    pub fn new(world: &'a World, planet: &'a Planet, default_k: u8) -> Self {
        Self {
            world,
            planet,
            default_k,
        }
    }

    fn reduce_f32_to_k(mesh: &Globe, src: &[f32], n_k: usize) -> Vec<f64> {
        let n_src = src.len();
        if n_src <= n_k {
            let mut out = vec![0.0; n_k];
            for (i, &v) in src.iter().enumerate() {
                out[i] = v as f64;
            }
            return out;
        }
        let mut acc = vec![0.0f64; n_src];
        let mut wsum = vec![1.0f64; n_src];
        for (i, &v) in src.iter().enumerate() {
            acc[i] = v as f64;
        }
        // Reverse parent walk propagates fine vertex mass onto `0..n_k` prefix in O(N).
        for i in (n_k..n_src).rev() {
            let [a, b] = mesh.parents[i];
            let (au, bu) = (a as usize, b as usize);
            let w_half = 0.5 * wsum[i];
            acc[au] += 0.5 * acc[i];
            acc[bu] += 0.5 * acc[i];
            wsum[au] += w_half;
            wsum[bu] += w_half;
        }
        let mut out = vec![0.0f64; n_k];
        for i in 0..n_k {
            out[i] = acc[i] / wsum[i].max(1e-12);
        }
        out
    }

    fn reduce_area_to_k(mesh: &Globe, r2: f64, n_k: usize) -> Vec<f64> {
        let n_src = mesh.area.len();
        let mut acc = vec![0.0f64; n_src];
        for (i, &a) in mesh.area.iter().enumerate() {
            acc[i] = a as f64 * r2;
        }
        if n_src <= n_k {
            return acc;
        }
        for i in (n_k..n_src).rev() {
            let [a, b] = mesh.parents[i];
            let half = 0.5 * acc[i];
            acc[a as usize] += half;
            acc[b as usize] += half;
        }
        acc.truncate(n_k);
        acc
    }

    fn reduce_ice_frames_to_k(
        mesh: &Globe,
        frames: &[u16],
        fallback: &[f32],
        n_k: usize,
    ) -> Vec<[f32; 12]> {
        let mut out = vec![[0.0f32; 12]; n_k];
        if frames.len() >= 12 && frames.len().is_multiple_of(12) {
            let n_ice = frames.len() / 12;
            let mut buf = vec![0.0f32; n_ice];
            for k in 0..12 {
                let slice = &frames[k * n_ice..(k + 1) * n_ice];
                for (i, &v) in slice.iter().enumerate() {
                    buf[i] = v as f32;
                }
                let reduced = Self::reduce_f32_to_k(mesh, &buf, n_k);
                for (i, &v) in reduced.iter().enumerate() {
                    out[i][k] = v as f32;
                }
            }
        } else {
            let reduced = Self::reduce_f32_to_k(mesh, fallback, n_k);
            for (i, &v) in reduced.iter().enumerate() {
                for (k, slot) in out[i].iter_mut().enumerate() {
                    let f = planet_solvers::water::phase(k) as f32;
                    *slot = v as f32 * f;
                }
            }
        }
        out
    }
}

impl<'a> MacroPlanetView for V7MacroView<'a> {
    fn world_key(&self) -> String {
        self.world.key(4, self.planet.preview, None)
    }

    fn seed(&self) -> u64 {
        self.planet.seed
    }

    fn physics(&self) -> &Physics {
        &self.planet.phys
    }

    fn globe(&self) -> &Globe {
        &self.planet.mesh
    }

    fn cube_rotation(&self) -> Rotation {
        self.planet.cube
    }

    fn recent_climate(&self) -> &[ClimatePoint] {
        &self.planet.recent
    }

    fn glacial_cycle(&self) -> &[Budget] {
        &self.planet.cycle
    }

    fn present_sea_level_m(&self) -> f64 {
        self.planet.water.level_m
    }

    fn lowstand_m(&self) -> f64 {
        self.planet.lowstand
    }

    fn glacial_cooling_c(&self) -> f64 {
        let peak = self
            .planet
            .recent
            .iter()
            .map(|p| p.ice)
            .fold(0.0f64, f64::max);
        let intensity = self.world.get("climate.glacial_intensity");
        let tilt = self.planet.phys.season_factor;
        let ecc = self.world.get("orbit.eccentricity");
        let base_peak = if self.planet.recent.is_empty() {
            1.0
        } else {
            peak
        };
        6.0 * base_peak * intensity * (0.7 + tilt * 0.25 + ecc * 3.0)
    }

    fn macro_level(&self) -> u8 {
        self.effective_level(self.default_k)
    }

    fn effective_level(&self, target_k: u8) -> u8 {
        target_k.min(self.planet.mesh.levels.len().saturating_sub(1) as u8)
    }

    fn macro_triangles(&self, target_k: u8) -> &[[u32; 3]] {
        let k = self.effective_level(target_k) as usize;
        &self.planet.mesh.levels[k]
    }

    fn macro_adj(&self, target_k: u8) -> Vec<[u32; 6]> {
        let k = self.effective_level(target_k);
        let n_k = ico_vertex_count(k);
        build_level_adj(&self.planet.mesh.levels[k as usize], n_k)
    }

    fn fold_at(&self, p: V) -> (f64, u8) {
        if self.planet.fold.is_empty() {
            return (0.0, 0);
        }
        let (idx, w) = self.planet.mesh.locate(p);
        self.planet.fold_at(p, idx, w)
    }

    fn aggregate_macro_nodes(&self, target_k: u8) -> Vec<MacroNodeInput> {
        let p = self.planet;
        let mesh = &p.mesh;
        let k = self.effective_level(target_k);
        let n_k = ico_vertex_count(k).min(mesh.p.len());
        let r_m = p.phys.radius_km * 1000.0;
        let r2 = r_m * r_m;

        let area_m2 = Self::reduce_area_to_k(mesh, r2, n_k);
        let z = Self::reduce_f32_to_k(mesh, &p.z, n_k);
        let q = Self::reduce_f32_to_k(mesh, &p.q, n_k);
        let temp = Self::reduce_f32_to_k(mesh, &p.temp, n_k);
        let summer = Self::reduce_f32_to_k(mesh, &p.summer, n_k);
        let winter = Self::reduce_f32_to_k(mesh, &p.winter, n_k);
        let rain = Self::reduce_f32_to_k(mesh, &p.rain, n_k);
        let lgm_rain = Self::reduce_f32_to_k(mesh, &p.lgm_rain, n_k);
        let ice = Self::reduce_f32_to_k(mesh, &p.ice, n_k);
        let ash = Self::reduce_f32_to_k(mesh, &p.ash, n_k);
        let arc = Self::reduce_f32_to_k(mesh, &p.arc, n_k);
        let shield = Self::reduce_f32_to_k(mesh, &p.shield, n_k);
        let thickness = Self::reduce_f32_to_k(mesh, &p.thickness, n_k);

        let stress_src: Vec<f32> = p.stress.iter().map(|v| v.len() as f32).collect();
        let stress = Self::reduce_f32_to_k(mesh, &stress_src, n_k);

        let fold_amp_src: Vec<f32> = if p.fold.len() == mesh.p.len() {
            p.fold.iter().map(|f| f.amplitude as f32).collect()
        } else {
            vec![0.0; mesh.p.len()]
        };
        let fold_amp = Self::reduce_f32_to_k(mesh, &fold_amp_src, n_k);

        let salt_src: Vec<f32> = p.salt.iter().map(|&s| if s { 1.0 } else { 0.0 }).collect();
        let salt = Self::reduce_f32_to_k(mesh, &salt_src, n_k);

        let ice_cycle = Self::reduce_ice_frames_to_k(mesh, &p.ice_frames, &p.ice, n_k);
        let adj = build_level_adj(&mesh.levels[k as usize], n_k);

        // Deterministic multi-source BFS for distance to present shoreline (km).
        let mut coast_dist = vec![f32::INFINITY; n_k];
        let mut queue = VecDeque::new();
        for (i, &zi) in z.iter().enumerate() {
            if zi <= 0.0 {
                coast_dist[i] = 0.0;
                queue.push_back(i);
            }
        }
        while let Some(u) = queue.pop_front() {
            let pu = mesh.p[u];
            for &vn in &adj[u] {
                if vn == NONE {
                    break;
                }
                let v = vn as usize;
                let step_km = p.phys.radius_km * libm::acos(pu.dot(mesh.p[v]).clamp(-1.0, 1.0));
                let cand = coast_dist[u] + step_km as f32;
                if cand < coast_dist[v] {
                    coast_dist[v] = cand;
                    queue.push_back(v);
                }
            }
        }

        let mut out = Vec::with_capacity(n_k);
        for i in 0..n_k {
            let pos = mesh.p[i];
            let (fold_offset_m, province) = if !p.fold.is_empty() {
                let (idx, w) = mesh.locate_level(pos, k as usize);
                p.fold_at(pos, idx, w)
            } else {
                (0.0, 0)
            };
            let mut max_slope = 0.0f64;
            let mut is_coastal = false;
            for &vn in &adj[i] {
                if vn == NONE {
                    break;
                }
                let v = vn as usize;
                if (z[i] > 0.0) != (z[v] > 0.0) {
                    is_coastal = true;
                }
                let dist_m = (r_m * libm::acos(pos.dot(mesh.p[v]).clamp(-1.0, 1.0))).max(1.0);
                let s = libm::fabs(z[i] - z[v]) / dist_m;
                if s > max_slope {
                    max_slope = s;
                }
            }
            let lat_rad = libm::asin(pos.2.clamp(-1.0, 1.0));
            let wind_ms =
                reconstruct_v7_wind_speed_ms(lat_rad, p.phys.wind_cells, max_slope, is_coastal);
            let cd = if coast_dist[i].is_finite() {
                coast_dist[i]
            } else {
                p.phys.radius_km as f32 * 0.5
            };
            out.push(MacroNodeInput {
                ico_id: i as u32,
                pos,
                area_m2: area_m2[i],
                z_m: z[i] as f32,
                q_m3_s: q[i] as f32,
                temp_c: temp[i] as f32,
                summer_c: summer[i] as f32,
                winter_c: winter[i] as f32,
                rain_mm_yr: rain[i] as f32,
                lgm_rain_mm_yr: lgm_rain[i] as f32,
                ice_m: ice[i] as f32,
                ice_cycle_m: ice_cycle[i],
                wind_ms: wind_ms as f32,
                ash: ash[i] as f32,
                arc: arc[i] as f32,
                shield: shield[i] as f32,
                stress_mag: stress[i] as f32,
                thickness_m: thickness[i] as f32,
                fold_amp: fold_amp[i] as f32,
                fold_offset_m: fold_offset_m as f32,
                province,
                salt: salt[i] > 0.5,
                is_land: z[i] > 0.0,
                basin_id: p.basin.get(i).copied().unwrap_or(0),
                coast_dist_km: cd,
            });
        }
        out
    }
}

/// Zero-copy tile view borrowing V7.1 `Packed` (`Arc<Vec<u8>>`) directly from `Cache::tile()`.
pub struct V7TileView<'a> {
    planet: &'a Planet,
    id: TileId,
    stage: u8,
    side: usize,
    dx: f64,
    packed: Packed,
}

impl<'a> V7TileView<'a> {
    pub fn new(
        planet: &'a Planet,
        id: TileId,
        stage: u8,
        side: usize,
        dx: f64,
        packed: Packed,
    ) -> Self {
        Self {
            planet,
            id,
            stage,
            side,
            dx,
            packed,
        }
    }

    pub fn packed_len(&self) -> usize {
        self.packed.len()
    }
}

impl<'a> TileView for V7TileView<'a> {
    fn tile_id(&self) -> TileId {
        self.id
    }

    fn stage(&self) -> u8 {
        self.stage
    }

    fn side(&self) -> usize {
        self.side
    }

    fn cell_spacing_m(&self) -> f64 {
        self.dx
    }

    fn sample(&self, x: usize, y: usize) -> Sample {
        let off = (y * self.side + x) * 30;
        Sample::unpack(&self.packed[off..off + 30])
    }

    fn climate_and_strata(&self, x: usize, y: usize) -> (f64, u8, f32, f32, f32) {
        let u = (x as f64 + 0.5) / self.side as f64;
        let v = (y as f64 + 0.5) / self.side as f64;
        let p_world = self.planet.cube.world(self.id.point(u, v));
        let (idx, w) = self.planet.mesh.locate(p_world);
        let (fold_offset_m, province) = if !self.planet.fold.is_empty() {
            self.planet.fold_at(p_world, idx, w)
        } else {
            (0.0, 0)
        };
        let mut temp = 0.0f64;
        let mut rain = 0.0f64;
        let mut ice = 0.0f64;
        for (i, weight) in idx.into_iter().zip(w) {
            temp += self.planet.temp.get(i).copied().unwrap_or(14.0) as f64 * weight;
            rain += self.planet.rain.get(i).copied().unwrap_or(800.0) as f64 * weight;
            ice += self.planet.ice.get(i).copied().unwrap_or(0.0) as f64 * weight;
        }
        (
            fold_offset_m,
            province,
            temp as f32,
            rain as f32,
            ice as f32,
        )
    }
}
