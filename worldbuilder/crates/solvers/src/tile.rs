use crate::{strata, terrain::LOCAL, Planet};
use half::f16;
use planet_core::*;
use planet_math::*;
use planet_topology::*;
use std::collections::BTreeMap;
use std::sync::Arc;
pub(crate) fn relief(seed: u64, pt: V, freq: f64, hardness: f32) -> f32 {
    // Rotate successive octave lattices in world coordinates. Resampling
    // a child tile must not change the phase or orientation of a ridge.
    let rotate = |V(x, y, z): V| {
        V(
            2. * x - y + 2. * z,
            2. * x + 2. * y - z,
            -x + 2. * y + 2. * z,
        ) * (1. / 3.)
    };
    let p = pt * (freq / 22.);
    let q = rotate(p) * 2.07;
    let rough = (noise(seed, p)
        + 0.52 * noise(seed ^ 1, q)
        + 0.2704 * noise(seed ^ 2, rotate(q) * 2.07)) as f32;
    let ridge_noise = noise(seed ^ 32, pt * (freq / 17.)) as f32;
    let ridge = 0.24 - libm::sqrtf(ridge_noise * ridge_noise + 0.008);
    rough + ridge * (1.3 - hardness)
}
pub(crate) fn amplitude(z: f32) -> f32 {
    0.46 + (z.abs() / 2600.).min(1.3)
}
pub const B: usize = 0;
pub const S: usize = 1;
pub const H: usize = 2;
pub const WATER: usize = 3;
pub const FLOW: usize = 4;
/// Empirical hydraulic geometry, with discharge in m³/s and width in metres.
pub fn wetted_width(q: f32) -> f32 {
    5. * libm::sqrtf(q)
}
pub const TABLE: usize = 5;
pub const M: usize = 6;
pub const F: usize = 7;
pub const SUN: usize = 8;
// Sunlight is first computed in Local. Before then its two bytes carry a
// discrete half-float receiving level or terminal Q, never a water-table depth.
// Encode as a normalized u16 to preserve the existing 30-byte cache layout.
fn pack_reach(v: f32) -> f32 {
    f16::from_f32(v.clamp(0., 65504.)).to_bits() as f32 / 65535.
}
fn unpack_reach(v: f32) -> f32 {
    f16::from_bits((v * 65535. + 0.5) as u16).to_f32()
}
pub const BIO: usize = 9;
#[derive(Clone, Copy, Default)]
pub struct Sample {
    pub v: [f32; 10],
    pub weights: [u8; 4],
    pub rock: u8,
    pub flags: u8,
}
impl Sample {
    pub fn height(self) -> f32 {
        self.v[B] + self.v[S] + self.v[H]
    }
    fn pack(&self, out: &mut Vec<u8>) {
        for (i, &v) in self.v.iter().enumerate() {
            match i {
                B | FLOW => out.extend(v.to_le_bytes()),
                1..=5 => out.extend(f16::from_f32(v.clamp(0., 65504.)).to_le_bytes()),
                _ => out.extend(((v.clamp(0., 1.) * 65535. + 0.5) as u16).to_le_bytes()),
            }
        }
        out.extend(self.weights);
        out.extend([self.rock, self.flags])
    }
    pub fn unpack(data: &[u8]) -> Self {
        let mut s = Sample::default();
        let mut offset = 0;
        for (i, v) in s.v.iter_mut().enumerate() {
            let a = &data[offset..];
            let word = u16::from_le_bytes([a[0], a[1]]);
            *v = match i {
                B | FLOW => {
                    offset += 2;
                    f32::from_le_bytes(a[..4].try_into().unwrap())
                }
                1..=5 => f16::from_bits(word).to_f32(),
                _ => word as f32 / 65535.,
            };
            offset += 2;
        }
        s.weights.copy_from_slice(&data[24..28]);
        s.rock = data[28];
        s.flags = data[29];
        s
    }
}
#[derive(Clone, Copy, Default)]
pub struct Climate {
    pub ash: f32,
    pub temp: f32,
    pub seasonal_range: f32,
    pub rain: f32,
    pub ice: f32,
    pub wind: [f32; 2],
    pub lat: f32,
    pub fold: f32,
    pub province: u8,
    pub stress: f32,
    pub velocity: f32,
}
pub type Observer = fn(u8, usize, &TileData);
pub struct TileData {
    pub recent: Vec<crate::history::ClimatePoint>,
    pub observer: Option<Observer>,
    pub id: TileId,
    pub n: usize,
    pub apron: usize,
    pub side: usize,
    pub dx: f32,
    pub preview: bool,
    pub low: f32,
    pub gravity: f32,
    pub density: f32,
    pub values: [Vec<f32>; 10],
    pub climate: Vec<Climate>,
    pub metrics: Vec<Metric>,
    pub weights: Vec<[u8; 4]>,
    pub flags: Vec<u8>,
    pub anchor: Vec<f32>,
    pub lake_level: Vec<f32>,
    pub receiving_level: Vec<f32>,
    pub guide: Vec<f32>,
}
impl TileData {
    pub fn metric(&self, i: usize) -> Metric {
        self.metrics[if self.metrics.len() > 1 { i } else { 0 }]
    }
    pub fn z(&self, i: usize) -> f32 {
        self.values[B][i] + self.values[S][i] + self.values[H][i]
    }
    pub fn material(&self, i: usize) -> crate::Rock {
        strata(
            (self.values[B][i] + self.climate[i].fold) as f64,
            self.climate[i].province,
        )
    }
    pub fn sample(&self, i: usize) -> Sample {
        Sample {
            v: std::array::from_fn(|j| self.values[j][i]),
            weights: self.weights[i],
            rock: self.material(i).id,
            flags: self.flags[i],
        }
    }
    pub fn slope(&self, i: usize) -> (f32, f32, f32) {
        let x = (self.z(i + 1) - self.z(i - 1)) * 0.5;
        let y = (self.z(i + self.side) - self.z(i - self.side)) * 0.5;
        (x, y, self.metric(i).slope(x as f64, y as f64) as f32)
    }
    pub fn inside(&self) -> impl Iterator<Item = usize> {
        let n = self.side;
        (1..n - 1).flat_map(move |y| y * n + 1..(y + 1) * n - 1)
    }
}
pub fn cubic(a: f32, b: f32, c: f32, d: f32, t: f32) -> f32 {
    // Bound overshoot at cliffs and narrow channels. Cubic ringing
    // otherwise feeds artificial peaks back into the child lattice.
    (b + 0.5 * t * (c - a + t * (2. * a - 5. * b + 4. * c - d + t * (3. * (b - c) + d - a))))
        .clamp(b.min(c), b.max(c))
}
pub fn interpolate(x: f64, y: f64, read: impl FnMut(i32, i32) -> Sample) -> Sample {
    interpolate_stage(x, y, 5, read)
}
pub fn interpolate_stage(
    x: f64,
    y: f64,
    stage: u8,
    read: impl FnMut(i32, i32) -> Sample,
) -> Sample {
    reconstruct(x, y, stage, false, read)
}

// Relief transferred to the next broad solver uses a compact radial
// kernel instead of independently clamping both axes. Preserve the
// interpolated hydraulic surface without averaging discharge directions.
fn reconstruct(
    x: f64,
    y: f64,
    stage: u8,
    basin: bool,
    mut read: impl FnMut(i32, i32) -> Sample,
) -> Sample {
    let mut mass = 0.;
    let mut height = 0.;
    let (i, j) = (libm::floor(x) as i32, libm::floor(y) as i32);
    let (u, v) = ((x - i as f64) as f32, (y - j as f64) as f32);
    let mut result = Sample::default();
    let mut marine = false;
    let mut rows = [[0.; 10]; 4];
    for (k, row) in rows.iter_mut().enumerate() {
        let mut p = [-1, 0, 1, 2].map(|d| read(i + d, j + k as i32 - 1));
        // Reconstruct the zero-datum column from the interpolated bed.
        // Interpolating sea depth independently floods dry coastal slopes.
        for cell in &mut p {
            let z = cell.height();
            if z < 0. && cell.v[WATER] > 0. {
                marine = true;
                let excess = cell.v[WATER] + z;
                cell.v[WATER] = if excess > -z * 0.001 { excess } else { 0. };
            }
        }
        if basin {
            for (l, cell) in p.iter().enumerate() {
                let dx = l as f64 - 1. - u as f64;
                let dy = k as f64 - 1. - v as f64;
                let r = (1. - 0.25 * (dx * dx + dy * dy)).max(0.);
                let weight = (r * r * r * r) * r;
                mass += weight;
                height += weight * cell.height() as f64;
            }
        }
        if k == 1 + (v >= 0.5) as usize {
            result = p[1 + (u >= 0.5) as usize];
        }
        for (l, out) in row.iter_mut().enumerate() {
            *out = cubic(p[0].v[l], p[1].v[l], p[2].v[l], p[3].v[l], u)
        }
    }
    // Only intermediate guided cells carry a hydraulic boundary. Keep
    // this discrete value separate from both groundwater and terminal Q.
    let floor =
        if stage < 5 && result.weights[3] == 2 && result.v[FLOW] > 0. && result.v[WATER] > 0. {
            unpack_reach(result.v[SUN])
        } else {
            0.
        };
    for (l, out) in result.v.iter_mut().enumerate() {
        *out = cubic(rows[0][l], rows[1][l], rows[2][l], rows[3][l], v);
        if l != B {
            *out = out.max(0.)
        }
        if l >= M {
            *out = out.min(1.)
        }
    }
    if stage < 5 {
        result.v[SUN] = 0.;
    }
    if basin {
        let shift = (height / mass) as f32 - result.height();
        result.v[B] += shift;
        if !marine && result.v[WATER] > 0. {
            result.v[WATER] = (result.v[WATER] - shift).max(0.);
        }
    }
    if marine {
        result.v[WATER] += (-result.height()).max(0.);
    }
    if floor > 0. && result.v[WATER] > 0. {
        result.v[WATER] = result.v[WATER].max(floor - result.height());
    }
    result
}

// Thin the discharge mask in a private parent window. A broad reach
// crossing a child tile must become one polyline before width is restored.
// Two Zhang-Suen iterations use at most four extra parent cells on each
// side. Each half-step deletes simultaneously and preserves junctions.
pub fn thin_pixel(p: [bool; 8], pass: usize) -> bool {
    if !(2..=6).contains(&p.iter().filter(|&&b| b).count()) {
        return false;
    }
    if (0..8).filter(|&j| !p[j] && p[(j + 1) % 8]).count() != 1 {
        return false;
    }
    let keep = if pass.is_multiple_of(2) {
        p[2] && p[4] && (p[0] || p[6])
    } else {
        p[0] && p[6] && (p[2] || p[4])
    };
    !keep
}
// Intermediate tiles have no biome weights. Use those four bytes for
// reach geometry until Local replaces them with its own habitat weights.
// Kind 1 is a routed receiver, kind 2 a subcell point on an inherited reach.
// This keeps the disk and WASM stride unchanged.
pub(crate) fn reach_direction(x: usize, u: usize, y: usize, v: usize) -> [u8; 4] {
    [
        0,
        0,
        ((x as isize - u as isize) + 3 * (y as isize - v as isize) + 4) as u8,
        1,
    ]
}
fn reach_point(dx: f64, dy: f64) -> [u8; 4] {
    let pack = |x: f64| libm::round(x * 128.).clamp(-127., 127.) as i8 as u8;
    [pack(dx), pack(dy), 0, 2]
}
pub(crate) fn reach_offset(code: [u8; 4]) -> (f64, f64) {
    if code[3] != 2 {
        return (0., 0.);
    }
    (code[0] as i8 as f64 / 128., code[1] as i8 as f64 / 128.)
}
// Parent windows may straddle a cube edge. Express the packed direction
// or displacement in the child face's basis before connecting neighbours.
fn rotate_reach(code: [u8; 4], from: u8, to: u8) -> [u8; 4] {
    if from == to {
        return code;
    }
    match code[3] {
        1 => {
            let [x, y] = rotate(
                from,
                to,
                [(code[2] % 3) as f64 - 1., (code[2] / 3) as f64 - 1.],
            );
            reach_direction((1. + x) as usize, 1, (1. + y) as usize, 1)
        }
        2 => {
            let (x, y) = reach_offset(code);
            let [u, v] = rotate(from, to, [x, y]);
            reach_point(u, v)
        }
        _ => code,
    }
}
#[test]
fn reach_round_trip_across_cube_edges() {
    for (f, faces) in ADJ.iter().enumerate() {
        for &g in faces {
            for c in [reach_direction(0, 1, 2, 1), reach_point(-0.25, 0.625)] {
                assert_eq!(rotate_reach(rotate_reach(c, f as u8, g), g, f as u8), c);
            }
        }
    }
}
// Project directed links and subcell points without thinning their endpoints.
// Distance to a discharge segment. Include all eight directions once, with
// a radial kernel for lone headwaters and segments ending at an ocean.
#[cfg(test)]
fn channel_at(parent: &[Sample], stride: i32, u: f64, v: f64, min_q: f32, scale: f64) -> f32 {
    project_channel(parent, stride, u, v, min_q, scale).0
}
fn project_channel(
    parent: &[Sample],
    stride: i32,
    u: f64,
    v: f64,
    min_q: f32,
    scale: f64,
) -> (f32, [u8; 4], f32) {
    let mut level = 0.;
    let mut point = [0; 4];
    let mut best = 0.;
    let mut d2 = (0.80 / scale) * (0.80 / scale);
    let col = libm::floor(u) as i32;
    let row = libm::floor(v) as i32;
    for y in row - 2..=row + 2 {
        for x in col - 2..=col + 2 {
            if x < 1 || y < 1 || x >= stride - 1 || y >= stride - 1 {
                continue;
            }
            let i = y * stride + x;
            let a = parent[i as usize].v[FLOW];
            if a < min_q {
                continue;
            }
            let code = parent[i as usize].weights;
            let (ox, oy) = reach_offset(code);
            let dx = u - (x as f64 + ox);
            let dy = v - (y as f64 + oy);
            let dist = dx * dx + dy * dy;
            if dist < d2 {
                d2 = dist;
                best = a;
                level = unpack_reach(parent[i as usize].v[SUN]);
                point = reach_point(-dx * scale, -dy * scale);
            }
            for (sx, sy) in [(1, 0), (0, 1), (1, 1), (-1, 1)] {
                let b = parent[(i + sx + sy * stride) as usize].v[FLOW];
                if b < min_q {
                    continue;
                }
                let end = parent[(i + sx + sy * stride) as usize].weights;
                let direction = sx + sy * 3;
                let explicit = (code[3] == 1 && code[2] as i32 == 4 + direction)
                    || (end[3] == 1 && end[2] as i32 == 4 - direction);
                if code[3] == 1 && end[3] == 1 && !explicit {
                    continue;
                }
                // A right-angle turn already has two connected reaches.
                // Adding the diagonal as a third creates triangular islands
                // which are then magnified at the next level of detail.
                if !explicit
                    && sx != 0
                    && sy != 0
                    && (parent[(i + sx) as usize].v[FLOW] >= min_q
                        || parent[(i + sy * stride) as usize].v[FLOW] >= min_q)
                {
                    continue;
                }
                let (ex, ey) = reach_offset(end);
                let (vx, vy) = (sx as f64 + ex - ox, sy as f64 + ey - oy);
                let f = ((dx * vx + dy * vy) / (vx * vx + vy * vy).max(1e-12)).clamp(0., 1.);
                let du = dx - f * vx;
                let dv = dy - f * vy;
                let d = du * du + dv * dv;
                if d < d2 {
                    d2 = d;
                    best = a + (b - a) * f as f32;
                    // Stage is a boundary condition. Never average two
                    // different reservoirs at a junction.
                    level = unpack_reach(
                        parent[if f < 0.5 { i } else { i + sx + sy * stride } as usize].v[SUN],
                    );
                    point = reach_point(-du * scale, -dv * scale);
                }
            }
        }
    }
    (best, point, level)
}
// Sample receiver edges on the same cubed-sphere lattice as the terrain,
// including the apron. Neighbouring tiles see the same river at the seam.
fn trunk_flow(p: &Planet, id: TileId, n: usize, apron: usize) -> Vec<(f32, [u8; 4], f32)> {
    let side = n + 2 * apron;
    let mut field = vec![(0f32, [0; 4], 0.); side * side];
    let [normal, east, north] = basis(id.face).map(|v| p.cube.world(v));
    let size = (1 << id.level) as f64;
    let center = p.cube.world(id.point(0.5, 0.5));
    let radius =
        (1.6 * side as f64 / (size * n as f64) + if p.preview { 0.08 } else { 0.01 }).min(2.);
    let project = |v: V| {
        let d = v.dot(normal);
        let coord = |axis: V, tile: u32| {
            let a = libm::atan(v.dot(axis) / d) / std::f64::consts::FRAC_PI_4;
            ((a + 1.) * 0.5 * size - tile as f64) * n as f64 + apron as f64 - 0.5
        };
        (coord(east, id.tx), coord(north, id.ty))
    };
    for &(a, b, q, level) in &p.reaches {
        if a.dot(center) < 1. - radius * radius * 0.5 || a.dot(normal) <= 0. || b.dot(normal) <= 0.
        {
            continue;
        }
        let (x, y) = project(a);
        let (u, v) = project(b);
        let (dx, dy) = (u - x, v - y);
        let len = (dx * dx + dy * dy).max(1e-15);
        let bounds =
            |a: f64, b: f64| ((a.min(b) - 1.) as usize)..(((a.max(b) + 2.) as usize).min(side));
        for row in bounds(y, v) {
            for col in bounds(x, u) {
                let (ex, ey) = (col as f64 - x, row as f64 - y);
                let along = ((ex * dx + ey * dy) / len).clamp(0., 1.);
                let (du, dv) = (ex - along * dx, ey - along * dy);
                if du * du + dv * dv <= 0.75 * 0.75 {
                    let cell = &mut field[row * side + col];
                    if q > cell.0 {
                        *cell = (q, reach_point(-du, -dv), level);
                    }
                }
            }
        }
    }
    field
}
pub type Packed = Arc<Vec<u8>>;
#[derive(Default)]
pub struct Cache {
    // When reopening an extract without its in-memory delta track, replay
    // just the requested tier once per tile. Its parent buffers stay valid.
    pub replay: Option<(u8, std::collections::BTreeSet<TileId>)>,
    pub interactive: bool,
    pub observer: Option<Observer>,
    // Optional live-only previews of intermediate parent levels. Never
    // use these to build a playback track for the requested resolution.
    pub parent_observer: Option<Observer>,
    scratch: Option<TileData>,
    entries: std::collections::HashMap<String, Entry>,
    oldest: Option<String>,
    newest: Option<String>,
    pub hits: [usize; 6],
    pub misses: [usize; 6],
    pub used: usize,

    pub evicted: Vec<(String, Packed)>,
    pub persist: bool,
}
struct Entry {
    prev: Option<String>,
    next: Option<String>,
    data: Packed,
}
impl Cache {
    pub fn contains(&self, key: &str) -> bool {
        self.entries.contains_key(key)
    }
    pub fn remove(&mut self, key: &str) -> Option<Packed> {
        let entry = self.entries.remove(key)?;
        if let Some(ref k) = entry.prev {
            self.entries.get_mut(k).unwrap().next = entry.next.clone()
        } else {
            self.oldest = entry.next.clone()
        }
        if let Some(ref k) = entry.next {
            self.entries.get_mut(k).unwrap().prev = entry.prev
        } else {
            self.newest = entry.prev
        }
        self.used -= entry.data.len();
        Some(entry.data)
    }
    pub fn insert(&mut self, key: String, data: Packed) {
        if self.contains(&key) {
            return;
        }
        // Leave headroom for hydrology and output planes in a WASM
        // linear heap even on glaciated, heavily inundated extracts.
        let budget = if cfg!(target_arch = "wasm32") {
            288
        } else {
            448
        };
        while self.used + data.len() > budget * 1024 * 1024 {
            let Some(first) = self.oldest.take() else {
                break;
            };
            let dead = self.remove(&first).unwrap();
            if self.persist && self.evicted.len() < 6 {
                self.evicted.push((first, dead))
            }
        }
        let prev = self.newest.replace(key.clone());
        if let Some(ref k) = prev {
            self.entries.get_mut(k).unwrap().next = Some(key.clone())
        } else {
            self.oldest = Some(key.clone())
        }
        self.used += data.len();
        self.entries.insert(
            key,
            Entry {
                prev,
                next: None,
                data,
            },
        );
    }
    pub fn tile(&mut self, w: &World, p: &Planet, stage: u8, id: TileId) -> Packed {
        let mut key = w.key(stage, p.preview, Some(id));
        if self.interactive && stage == 5 {
            key.push_str("-strip");
        }
        if let Some((target, seen)) = &mut self.replay {
            if *target == stage
                && (stage == 5 || id.level == p.phys.levels[stage as usize - 2])
                && seen.insert(id)
            {
                self.remove(&key);
            }
        }
        if let Some(data) = self.remove(&key) {
            self.insert(key, data.clone());
            self.hits[stage as usize] += 1;
            return data.clone();
        }
        self.misses[stage as usize] += 1;
        let data = Arc::new(self.solve(w, p, stage, id));
        self.insert(key, data.clone());
        data
    }
    fn solve(&mut self, w: &World, p: &Planet, stage: u8, id: TileId) -> Vec<u8> {
        let coarse = self.interactive && stage == 5;
        let parent_n = if p.preview { 128 } else { 512 };
        let n = if coarse { 128 } else { parent_n };
        let a = w
            .overrides
            .get("topology.apron_radius_px")
            .copied()
            .unwrap_or(match stage {
                2 => 32.,
                3 => 48.,
                _ => 64.,
            }) as usize
            / (512 / n);
        // Continental runoff also needs a full catchment on the other
        // side of every tile edge, even when local erosion uses a small apron.
        let a = match stage {
            2 => n * 3 / 8 + 1,
            // Shared receiving windows need both sides of a crossing.
            3 => n / 4 + 8,
            _ => a,
        };
        let side = n + 2 * a;
        let len = side * side;
        let r = p.phys.radius_km * 1000.;
        let center = id.oriented_metric(0.5, 0.5, r, n, p.cube);
        let dx = libm::sqrt(center.area) as f32;
        let per_cell = stage <= 3
            || [0., 1.].into_iter().any(|u| {
                [0., 1.]
                    .into_iter()
                    .any(|v| id.metric(u, v, r, n).shear.abs() > 0.43)
            });
        let pos = |x: usize| (x as f64 - a as f64 + 0.5) / n as f64;
        let seed = w.rng(stage, &[id.level as u32]);
        let visible = stage == 5 || id.level == p.phys.levels[stage as usize - 2];
        let observer = if visible {
            self.observer
        } else {
            self.parent_observer
        };
        // Noise coordinates must never use a tile-center metric. Even tiny scale
        // changes cause a different phase on a neighboring tile.
        let wavelength = r * std::f64::consts::FRAC_PI_2 / (n << id.level) as f64;
        let freq = r / wavelength;
        // Read only the required window of the parent lattice, including cubic support.
        let mut parent = Vec::new();
        let mut span = 0;
        let mut scale = 1.;
        if let Some((pass, level)) = p.phys.parent(stage, id.level, coarse) {
            scale = (1 << (id.level - level)) as f64 * n as f64 / parent_n as f64;
            let pad = (a as f64 / scale) as i32 + if stage >= 4 { 8 } else { 4 };
            span = (n as f64 / scale) as i32 + 2 * pad + 1;
            let mut dependencies = BTreeMap::new();
            let mut window = Vec::with_capacity((span * span) as usize);
            for y in 0..span {
                for x in 0..span {
                    let pt = id.point(
                        (x - pad) as f64 * scale / n as f64 + 0.5 * scale / n as f64,
                        (y - pad) as f64 * scale / n as f64 + 0.5 * scale / n as f64,
                    );
                    let (t, u, v) = TileId::at(pt, level);
                    dependencies.entry(t).or_insert_with(|| {
                        let (tri, weights) = p.mesh.locate(p.cube.world(t.point(0.5, 0.5)));
                        let i = (0..3)
                            .max_by(|&a, &b| weights[a].total_cmp(&weights[b]))
                            .unwrap();
                        let cell = tri[i];
                        let receiver = p.receiver[cell];
                        (
                            p.drainage_rank[cell],
                            p.cube.at(p.mesh.p[receiver], level).0,
                        )
                    });
                    let off = 30
                        * (((v * parent_n as f64) as usize).min(parent_n - 1) * parent_n
                            + ((u * parent_n as f64) as usize).min(parent_n - 1));
                    window.push((t, off));
                }
            }
            // Resolve upstream parents before downstream parents within the
            // bounded footprint. Each completed buffer is immutable. Use the
            // inherited parent flux at outlets outside the footprint.
            let mut tiles = BTreeMap::new();
            for addr in upstream_order(&dependencies) {
                tiles.insert(addr, self.tile(w, p, pass, addr));
            }
            for (addr, off) in window {
                let mut s = Sample::unpack(&tiles[&addr][off..]);
                s.weights = rotate_reach(s.weights, addr.face, id.face);
                parent.push(s);
            }
            if stage >= 4 && parent.iter().all(|v| v.height() < p.lowstand as f32 - 80.) {
                // Separable cubic filtering needs only the one height channel.
                let axis: Vec<_> = (0..n)
                    .map(|i| {
                        let x = (i as f64 + 0.5) / scale - 0.5 + pad as f64;
                        (x as usize, (x - libm::floor(x)) as f32)
                    })
                    .collect();
                let mut horiz = vec![0.; n * span as usize];
                for y in 0..span as usize {
                    for (x, &(i, t)) in axis.iter().enumerate() {
                        let j = y * span as usize + i;
                        horiz[y * n + x] = cubic(
                            parent[j - 1].height(),
                            parent[j].height(),
                            parent[j + 1].height(),
                            parent[j + 2].height(),
                            t,
                        );
                    }
                }
                let mut data = vec![0; n * n * 30];
                rows(&mut data, n * 30, |y, row| {
                    let (i, t) = axis[y];
                    for (x, chunk) in row.as_chunks_mut::<30>().0.iter_mut().enumerate() {
                        let j = i * n + x;
                        let z = cubic(horiz[j - n], horiz[j], horiz[j + n], horiz[j + 2 * n], t);
                        chunk[..4].copy_from_slice(&(z - 2.).to_le_bytes());
                        chunk[4..6].copy_from_slice(&f16::from_f32(2.).to_le_bytes());
                        chunk[8..10]
                            .copy_from_slice(&f16::from_f32((-z).min(65504.)).to_le_bytes());
                        chunk[24] = 255;
                        chunk[28] = 1;
                    }
                });
                return data;
            }
        }
        let mut tile = if let Some(mut slot) = self
            .scratch
            .take()
            .filter(|v| v.side == side && v.metrics.len() == 1 && !per_cell)
        {
            slot.id = id;
            slot.dx = dx;
            slot.gravity = p.phys.gravity_g as f32;
            slot.density = p.phys.density as f32;
            slot.low = p.lowstand as f32;
            slot.metrics[0] = center;
            slot.observer = observer;
            slot.flags.fill(0);
            slot.weights.fill([0; 4]);
            slot
        } else {
            TileData {
                recent: vec![],
                observer,
                id,
                n,
                apron: a,
                side,
                dx,
                preview: p.preview,
                low: p.lowstand as f32,
                gravity: p.phys.gravity_g as f32,
                density: p.phys.density as f32,
                values: std::array::from_fn(|_| vec![0.; len]),
                climate: vec![Climate::default(); len],
                metrics: if per_cell {
                    vec![center; len]
                } else {
                    vec![center]
                },
                weights: vec![[0; 4]; len],
                flags: vec![0; len],
                anchor: vec![0.; len],
                lake_level: vec![0.; len],
                receiving_level: vec![0.; len],
                guide: vec![0.; len],
            }
        };
        // Spatial downscaling uses the planet-fixed tile centre. Sample
        // synchronised k=3 moisture, vegetation and ice independently of
        // the requested raster or order in which the user visits tiles.
        tile.recent.clone_from(&p.recent);
        if !tile.recent.is_empty() {
            let (idx, weights) = p.mesh.locate_level(p.cube.world(id.point(0.5, 0.5)), 3);
            let sites = p.regional_history.len() / tile.recent.len();
            for (record, cells) in tile
                .recent
                .iter_mut()
                .zip(p.regional_history.chunks_exact(sites))
            {
                let at = |k: usize| {
                    (0..3)
                        .map(|i| weights[i] * f64::from(cells[idx[i]][k]))
                        .sum::<f64>()
                        .max(0.)
                };
                record.rain = 0.25 * record.rain + 0.75 * at(0);
                record.cover = at(1);
                // Keep the large-scale temperature signal below the
                // snowline and use local ice for high-latitude persistence.
                record.ice *= 0.85 + 0.15 * (at(2) / 500.).min(1.);
            }
        }
        let min_q = [0., 0., 0., 55., 5., 0.45][stage as usize];
        // A resolved meso river can be wider than the entire fine tile.
        // Keep its cross-section and water surface, even when the centre
        // is beyond the apron. Only unresolved streams need re-incision.
        let resolved_q = (3. * wavelength * scale / wetted_width(1.) as f64).powi(2) as f32;
        let mut network = parent.clone();
        // Receiver links and projected centre points are geometry already.
        // Transfer their flux even through the submerged end of a reach.
        // Bank discharge is a section reading, never a new channel.
        if !parent.is_empty() {
            for s in &mut network {
                match s.weights[3] {
                    1 | 2 => {
                        if s.v[SUN] > 0. && s.v[FLOW] == 0. {
                            s.v[FLOW] = unpack_reach(s.v[SUN]);
                            s.v[SUN] = 0.;
                        }
                    }
                    _ => s.v[FLOW] = 0.,
                }
            }
        }
        if stage == 5 {
            for s in &mut network {
                if s.v[FLOW] >= resolved_q || s.weights[3] != 2 {
                    s.v[FLOW] = 0.;
                }
            }
        }

        let [_, east, north] = basis(id.face).map(|v| p.cube.world(v));
        let floor = w.get("meso.river_noise_floor") as f32;
        let refinement = w.get("watershed.refinement") as f32;
        let contrast = w.get("meso.strata_contrast") as f32;
        let impacts = crate::craters::Impacts::new(
            seed,
            wavelength,
            w.get("atmo.surface_pressure_bar"),
            w.get("planet.ocean_frac"),
            w.get("origins.bombardment"),
        );
        let trunks = (stage == 2).then(|| trunk_flow(p, id, n, a));
        let mut init = vec![(Sample::default(), Climate::default(), 0., 0., 0., 0.); len];
        rows(&mut init, side, |y, row| {
            for (x, out) in row.iter_mut().enumerate() {
                let pt = p.cube.world(id.point(pos(x), pos(y)));
                let (idx, weights) = p.mesh.locate(pt);
                let at = |field: &[f32]| {
                    (field[idx[0]] as f64 * weights[0]
                        + field[idx[1]] as f64 * weights[1]
                        + field[idx[2]] as f64 * weights[2]) as f32
                };
                let wind = p.wind[idx[0]] * weights[0]
                    + p.wind[idx[1]] * weights[1]
                    + p.wind[idx[2]] * weights[2];
                let (fold, province) = p.fold_at(pt, idx, weights);
                let mut climate = Climate {
                    temp: at(&p.temp),
                    seasonal_range: at(&p.summer) - at(&p.winter),
                    rain: at(&p.rain),
                    ice: at(&p.ice),
                    velocity: at(&p.velocity),
                    wind: [wind.dot(east) as f32, wind.dot(north) as f32],
                    lat: libm::asin(pt.2) as f32,
                    fold: fold as f32,
                    province,
                    stress: at(&p.slab),
                    ash: at(&p.ash),
                };
                let mut value = Sample::default();
                let mut q;
                let mut receiving = 0.;
                if stage == 2 {
                    value.v[B] = if parent.is_empty() {
                        p.elevation(pt, idx)
                    } else {
                        let pad = (a as f64 / scale) as i32 + 4;
                        let uv = |x| pos(x) * n as f64 / scale - 0.5 + pad as f64;
                        reconstruct(uv(x), uv(y), 2, true, |i, j| {
                            parent[(j * span + i) as usize]
                        })
                        .height()
                    };

                    (q, value.weights, receiving) = trunks.as_ref().unwrap()[y * side + x];
                } else {
                    let pad = (a as f64 / scale) as i32 + if stage >= 4 { 8 } else { 4 };
                    let uv = |x| pos(x) * n as f64 / scale - 0.5 + pad as f64;
                    value = reconstruct(uv(x), uv(y), stage - 1, stage <= 3, |i, j| {
                        parent[(j * span + i) as usize]
                    });
                    q = value.v[FLOW];
                    value.weights = [0; 4];
                    if stage == 5 && q >= resolved_q && value.v[WATER] > 0. {
                        // Keep discharge for the readout, but don't burn the
                        // same profile into each bank as a new centreline.
                        q = 0.;
                    } else {
                        // Interpolate the surface, never the channel footprint.
                        // Project the warped query onto the parent network in
                        // lattice coordinates. Width is reapplied in metres.
                        let warp = pt * (freq / (scale * 2.7));
                        // Keep the path anchored at its shore crossing. A displacement
                        // of half a parent cell can leave an inlet on dry ground.
                        let bend = 0.63
                            * (value.height().max(0.) as f64 / (wavelength * scale * 0.15)).min(1.);
                        let u = uv(x) + noise(seed ^ 73, warp) * bend;
                        let v = uv(y) + noise(seed ^ 84, warp) * bend;
                        let (guide, point, level) =
                            project_channel(&network, span, u, v, min_q, scale);
                        value.weights = point;
                        receiving = level;
                        if value.height() > 0. && (q > min_q * 0.025 || value.v[WATER] < 3.) {
                            value.v[WATER] = 0.;
                        }
                        q = guide;
                        value.v[FLOW] = q;
                    }
                }
                let anchor = value.height();
                // Keep the shortest octave above the Nyquist limit, including
                // where cubed-sphere cells are foreshortened. Fine-scale
                // relief has a smaller slope budget than the inherited hills.
                let hardness = strata((climate.fold + anchor) as f64, province).k as f32;
                let mask = q / (q + if stage == 2 { 2500. } else { 18. });
                let amp = match stage {
                    2 => (if visible { 0.18 } else { 0.025 }) * refinement,
                    3 => 0.16,
                    4 => 0.11 * libm::sqrtf(contrast),
                    _ => 0.07,
                } * (0.46 + (anchor.abs() / 2600.).min(1.3));
                let burn = if stage >= 4 {
                    libm::log1pf(q) * 0.008
                } else {
                    mask * if stage == 2 && visible { 0.032 } else { 0.037 }
                };
                value.v[B] += wavelength as f32
                    * (amp
                        * relief(seed, pt, freq, hardness)
                        * (1. - mask * (1. - if stage >= 4 { floor } else { 0.7 }))
                        - burn * (anchor.max(0.) / wavelength as f32 * 8.).min(1.));
                // Resistant spurs below the structural tier. Use the same
                // world phase on both sides of any tile seam.
                if stage == 4 {
                    let spur = noise(seed ^ 93, pt * (freq / 32.)) as f32;
                    value.v[B] += wavelength as f32
                        * spur
                        * (1. - mask)
                        * 0.34
                        * (1.3 - 0.42 * hardness)
                        * libm::sqrtf(contrast);
                }
                value.v[B] += impacts.relief(pt * r);
                if stage == 2 && visible {
                    let shield = at(&p.shield);
                    let arc = at(&p.arc);
                    // The interpolated vent envelope sets the footprint. A
                    // narrower cone is truncated and excavated at its summit.
                    let cone = 1800. * (arc - 0.42).max(0.) - 5300. * (arc - 0.91).max(0.);
                    let burst = (shield - 0.33).max(0.)
                        + if climate.stress > 0. {
                            0.
                        } else {
                            (climate.fold.abs() / 3000. - 0.8).clamp(0., 0.3)
                        };
                    value.v[B] += cone + 380. * shield * shield + libm::floorf(8. * burst) * 22.;
                }
                value.v[WATER] = if anchor < 0. {
                    (-value.height()).max(0.)
                } else {
                    (value.v[WATER] + anchor - value.height())
                        .max(0.)
                        .min(value.v[WATER] * 1.3)
                };
                let mut lake = 0.;
                if let Some(storage) = p.storage(idx, weights).filter(|s| s.margin > 0.) {
                    let ground = value.height();
                    value.v[B] += storage.bed(ground) - ground;
                    if value.height() > 0. && value.height() < storage.level {
                        lake = storage.level;
                        value.v[WATER] = lake - value.height();
                    }
                }
                // Parent temperatures already include the globe's lapse rate.
                // Apply only relief gained or lost during refinement.
                climate.temp -=
                    (value.height().max(0.) - at(&p.z).max(0.)) * 0.0065 * p.phys.gravity_g as f32;
                if stage <= 3 && value.height() > 0. {
                    value.v[M] = (climate.rain / 1800.).clamp(0., 1.);
                    value.v[BIO] = value.v[M]
                        * ((climate.temp + 5.) / 20.).clamp(0., 1.)
                        * (0.8 + 0.2 * at(&p.inheritance));
                }
                *out = (value, climate, anchor, q, lake, receiving)
            }
        });
        let mut resolved = Vec::new();

        for (i, (s, c, h, q, lake, receiving)) in init.into_iter().enumerate() {
            tile.lake_level[i] = lake;
            tile.receiving_level[i] = receiving;
            if stage == 5 && lake == 0. && q == 0. && s.v[FLOW] >= resolved_q && s.v[WATER] > 0. {
                resolved.push((i, s.height() + s.v[WATER], s.v[FLOW]));
            }
            for k in 0..10 {
                tile.values[k][i] = s.v[k]
            }
            tile.flags[i] = s.flags;
            tile.weights[i] = s.weights;
            tile.climate[i] = c;
            tile.anchor[i] = h;
            tile.guide[i] = q;
            if per_cell {
                tile.metrics[i] = id.oriented_metric(pos(i % side), pos(i / side), r, n, p.cube)
            }
        }

        id.missing_corners(n, a, |i, j, k, weight| {
            let mut channel_index = 0;
            let blend = |u: f32, v: f32| lerp(u as f64, v as f64, weight) as f32;
            for channel in &mut tile.values {
                // Extrapolate both normal derivatives, bounded to two cells.
                let project = |edge: usize| {
                    let step = if i.abs_diff(edge) >= side { side } else { 1 };
                    let inner = if i > edge { edge - step } else { edge + step };
                    channel[edge]
                        + (channel[edge] - channel[inner]) * (i.abs_diff(edge) / step).min(2) as f32
                };
                let z = blend(project(j), project(k));
                channel[i] = if channel_index == 0 || channel_index == 10 {
                    z
                } else {
                    z.max(0.)
                };
                channel_index += 1;
            }
            for channel in [&mut tile.anchor, &mut tile.guide] {
                // Extrapolate both normal derivatives, bounded to two cells.
                let project = |edge: usize| {
                    let step = if i.abs_diff(edge) >= side { side } else { 1 };
                    let inner = if i > edge { edge - step } else { edge + step };
                    channel[edge]
                        + (channel[edge] - channel[inner]) * (i.abs_diff(edge) / step).min(2) as f32
                };
                let z = blend(project(j), project(k));
                channel[i] = if channel_index == 0 || channel_index == 10 {
                    z
                } else {
                    z.max(0.)
                };
                channel_index += 1;
            }
            let (u, v) = (tile.climate[j], tile.climate[k]);
            tile.climate[i] = Climate {
                wind: [blend(u.wind[0], v.wind[0]), blend(u.wind[1], v.wind[1])],
                temp: blend(u.temp, v.temp),
                seasonal_range: blend(u.seasonal_range, v.seasonal_range),
                rain: blend(u.rain, v.rain),
                ice: blend(u.ice, v.ice),
                velocity: blend(u.velocity, v.velocity),
                stress: blend(u.stress, v.stress),
                ash: blend(u.ash, v.ash),
                lat: blend(u.lat, v.lat),
                fold: blend(u.fold, v.fold),
                province: if weight < 0.5 { u.province } else { v.province },
            };
        });
        if let Some(snapshot) = observer {
            snapshot(stage, 0, &tile)
        }
        LOCAL[stage as usize - 2].run(w, &mut tile);
        if stage != 5 {
            crate::terrain::channels(&mut tile, stage);
        }
        if stage == 4 {
            crate::terrain::phreatic(&mut tile);
        }
        for i in tile.inside() {
            let level = tile.lake_level[i];
            if level == 0. {
                continue;
            }
            let depth = level - tile.z(i);
            if depth > 0. {
                tile.values[WATER][i] = depth;
                tile.values[FLOW][i] = 0.;
                // Keep the subcell endpoint of an inlet or spill. It is
                // private geometry, never a new channel across the lake.
                if tile.guide[i] == 0. {
                    tile.weights[i] = [0; 4];
                }
            }
        }
        if stage == 5 {
            for (i, level, flow) in resolved {
                let depth = level - tile.z(i);
                if depth > 0. {
                    // Prescribed river stage is an open boundary. Excess returns to the reach.
                    tile.values[WATER][i] = depth;
                    tile.values[FLOW][i] = flow;
                }
            }
            let tolerance = w.get("detail.flood_tolerance_m") as f32;
            // Channel incision can inundate previously dry ground after the last epoch.
            for i in tile.inside() {
                if tile.z(i) < 0. || tile.values[WATER][i] >= tolerance {
                    tile.values[BIO][i] = 0.;
                }
            }
        }
        // The sunlight slot is private until Local. On active guides
        // (positive FLOW) carry the receiving level. At submerged endpoints
        // (zero FLOW) carry the guide flux for the next projection.
        if stage < 5 {
            for i in tile.inside() {
                tile.values[SUN][i] = if tile.values[FLOW][i] > 0. {
                    pack_reach(tile.receiving_level[i])
                } else {
                    0.
                };
                if tile.lake_level[i] > 0. && tile.values[WATER][i] > 0. && tile.guide[i] > 0. {
                    tile.values[SUN][i] = pack_reach(tile.guide[i]);
                } else if tile.z(i) < 0. && tile.weights[i][3] != 0 {
                    let flux = if tile.weights[i][3] == 2 {
                        tile.guide[i]
                    } else {
                        tile.values[FLOW][i]
                    };
                    if flux > 0.
                        && tile.values[WATER][i] > crate::terrain::mouth_depth(flux, tile.gravity)
                    {
                        tile.values[SUN][i] = pack_reach(flux);
                        tile.values[FLOW][i] = 0.;
                    }
                }
            }
        }
        if p.water.total_m3 == 0. {
            // No liquid sources or standing water on an air-dry planet.
            for field in [FLOW, WATER, M, BIO, H] {
                tile.values[field].fill(0.);
            }
            tile.flags.iter_mut().for_each(|f| *f &= !3);
            tile.weights.fill([255, 0, 0, 0]);
        }
        if let Some(snapshot) = observer {
            snapshot(stage, usize::MAX, &tile)
        }
        let mut data = Vec::with_capacity(n * n * 30);
        for y in a..a + n {
            for x in a..a + n {
                tile.sample(y * side + x).pack(&mut data)
            }
        }
        if stage >= 4 {
            self.scratch = Some(tile)
        }
        data
    }
}

// A tile may contain both banks of a meander. Only contract receiver edges
// descending in rank, otherwise the quotient graph could contain a cycle.
fn upstream_order(deps: &BTreeMap<TileId, (u32, TileId)>) -> Vec<TileId> {
    let mut donors: BTreeMap<TileId, usize> = deps.keys().map(|&id| (id, 0)).collect();
    let mut receiver = BTreeMap::new();
    for (&id, &(rank, to)) in deps {
        if deps.get(&to).is_some_and(|&(other, _)| other < rank) {
            receiver.insert(id, to);
            *donors.get_mut(&to).unwrap() += 1;
        }
    }
    let mut result = Vec::with_capacity(deps.len());
    while !donors.is_empty() {
        let id = *donors
            .iter()
            .filter(|(_, count)| **count == 0)
            .max_by_key(|(id, _)| deps[id].0)
            .expect("acyclic parent ranks")
            .0;
        result.push(id);
        donors.remove(&id);
        if let Some(to) = receiver.get(&id) {
            *donors.get_mut(to).unwrap() -= 1;
        }
    }
    result
}
#[test]
fn shared_outlet_waits_for_both_donors() {
    let id = |tx| TileId {
        face: 0,
        level: 4,
        tx,
        ty: 0,
    };
    let order = upstream_order(&BTreeMap::from([
        (id(1), (1, id(0))),
        (id(3), (3, id(1))),
        (id(2), (2, id(1))),
    ]));
    assert_eq!(order, vec![id(3), id(2), id(1)]);
}

#[test]
fn interpolation_bounds_at_cliff_and_river() {
    for profile in [
        [0., 0., 0., 100.],
        [60., 60., -10., -10.],
        [2., -1., 2., 800.],
    ] {
        let [a, b, c, d] = profile;
        for i in 0..=100 {
            let v = cubic(a, b, c, d, i as f32 / 100.);
            assert!(v >= b.min(c) && v <= b.max(c));
        }
    }
}

#[test]
fn no_shortcut_across_channel_bend() {
    let mut parent = vec![Sample::default(); 49];
    for i in [16, 17, 24] {
        parent[i].v[FLOW] = 50.;
    }
    assert_eq!(channel_at(&parent, 7, 2.5, 2.5, 5., 8.), 0.);
    assert_eq!(channel_at(&parent, 7, 2.5, 2., 5., 8.), 50.);
    assert_eq!(channel_at(&parent, 7, 3., 2.5, 5., 8.), 50.);
    parent[17].v[FLOW] = 0.;
    assert_eq!(channel_at(&parent, 7, 2.5, 2.5, 5., 8.), 50.);
}

#[test]
fn projected_stair_and_parallel_receivers() {
    let mut p = vec![Sample::default(); 49];
    for i in [16, 17, 24] {
        p[i].v[FLOW] = 50.;
    }
    p[17].weights = reach_point(-0.5, 0.5);
    assert_eq!(channel_at(&p, 7, 2.5, 2.5, 5., 8.), 50.);
    assert_eq!(channel_at(&p, 7, 3., 2., 5., 8.), 0.);
    for i in [16, 17, 23, 24] {
        p[i].v[FLOW] = 50.;
        p[i].weights = reach_direction(2, 2, 3, 2);
    }
    assert_eq!(channel_at(&p, 7, 2.5, 2., 5., 8.), 0.);
    assert_eq!(channel_at(&p, 7, 2., 2.5, 5., 8.), 50.);
}
#[test]
fn trunk_discharge_crosses_the_same_tile_edge_as_the_globe() {
    let world = World::parse(r#"{"schema_version":2,"master_seed":"flow"}"#).unwrap();
    let mut planet = Planet::new(&world, true);
    let left = TileId {
        face: 0,
        level: 4,
        tx: 7,
        ty: 8,
    };
    let right = TileId { tx: 8, ..left };
    planet
        .reaches
        .push((left.point(0.92, 0.5), right.point(0.08, 0.5), 2800., 75.));
    for (id, col) in [(left, 67), (right, 4)] {
        let field = trunk_flow(&planet, id, 64, 4);
        for row in [35, 36] {
            assert_eq!(field[row * 72 + col].0, 2800.);
            assert_eq!(field[row * 72 + col].2, 75.);
        }
        assert_eq!(field[30 * 72 + col].0, 0.);
    }
}

#[test]
fn hydraulic_metadata_survives_cache_without_overwriting_groundwater() {
    for (input, stored) in [
        (-1., 0.),
        (0., 0.),
        (4.625, 4.625),
        (25914., 25920.),
        (90000., 65504.),
    ] {
        let mut sample = Sample::default();
        sample.v[TABLE] = 7.125;
        sample.v[SUN] = pack_reach(input);
        let mut bytes = Vec::new();
        sample.pack(&mut bytes);
        assert_eq!(bytes.len(), 30);
        let decoded = Sample::unpack(&bytes);
        assert_eq!(decoded.v[TABLE], 7.125);
        assert_eq!(unpack_reach(decoded.v[SUN]), stored);
    }
}

#[test]
fn coarse_basin_is_radial_and_bounded() {
    let bed = |x, y| {
        reconstruct(x, y, 2, true, |i, j| {
            let mut s = Sample::default();
            s.v[B] = if i == 0 && j == 0 { 50. } else { 100. };
            s
        })
        .height()
    };
    let axis = bed(0.8, 0.);
    let diagonal = bed(
        0.8 * std::f64::consts::FRAC_1_SQRT_2,
        0.8 * std::f64::consts::FRAC_1_SQRT_2,
    );
    assert!((axis - diagonal).abs() < 1.);
    assert!(bed(0., 0.) >= 50. && bed(0., 0.) < axis && axis < 100.);
    assert_eq!(bed(2., 0.), 100.);
}
