use crate::{strata, terrain::LOCAL, Planet};
use half::f16;
use planet_core::*;
use planet_math::*;
use planet_topology::*;
use std::collections::BTreeMap;
use std::sync::Arc;
pub const B: usize = 0;
pub const S: usize = 1;
pub const H: usize = 2;
pub const WATER: usize = 3;
pub const FLOW: usize = 4;
pub const TABLE: usize = 5;
pub const M: usize = 6;
pub const F: usize = 7;
pub const SUN: usize = 8;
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
pub fn interpolate(x: f64, y: f64, mut read: impl FnMut(i32, i32) -> Sample) -> Sample {
    let (i, j) = (libm::floor(x) as i32, libm::floor(y) as i32);
    let (u, v) = ((x - i as f64) as f32, (y - j as f64) as f32);
    let mut result = Sample::default();
    let mut rows = [[0.; 10]; 4];
    for (k, row) in rows.iter_mut().enumerate() {
        let p = [-1, 0, 1, 2].map(|d| read(i + d, j + k as i32 - 1));
        if k == 1 + (v >= 0.5) as usize {
            result = p[1 + (u >= 0.5) as usize];
        }
        for (l, out) in row.iter_mut().enumerate() {
            *out = cubic(p[0].v[l], p[1].v[l], p[2].v[l], p[3].v[l], u)
        }
    }
    for (l, out) in result.v.iter_mut().enumerate() {
        *out = cubic(rows[0][l], rows[1][l], rows[2][l], rows[3][l], v);
        if l != B {
            *out = out.max(0.)
        }
        if l >= M {
            *out = out.min(1.)
        }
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
fn centerlines(parent: &mut [Sample], n: usize, threshold: f32) {
    let mut remove = Vec::new();
    for pass in 0..4 {
        for y in 1..n - 1 {
            for i in y * n + 1..(y + 1) * n - 1 {
                if parent[i].v[FLOW] < threshold {
                    continue;
                }
                let around = [
                    i - n,
                    i - n + 1,
                    i + 1,
                    i + n + 1,
                    i + n,
                    i + n - 1,
                    i - 1,
                    i - n - 1,
                ];
                let p = around.map(|j| parent[j].v[FLOW] >= threshold);
                if thin_pixel(p, pass) {
                    remove.push(i);
                }
            }
        }
        for i in remove.drain(..) {
            parent[i].v[FLOW] = 0.;
        }
    }
}

// Distance to a discharge segment. Include all eight directions once, with
// a radial kernel for lone headwaters and segments ending at an ocean.
fn channel_at(parent: &[Sample], stride: i32, u: f64, v: f64, min_q: f32, scale: f64) -> f32 {
    let mut best = 0.;
    let mut d2 = (0.80 / scale) * (0.80 / scale);
    let col = libm::floor(u) as i32;
    let row = libm::floor(v) as i32;
    for y in row - 1..=row + 1 {
        for x in col - 1..=col + 1 {
            let i = y * stride + x;
            let a = parent[i as usize].v[FLOW];
            if a < min_q {
                continue;
            }
            let dx = u - x as f64;
            let dy = v - y as f64;
            let dist = dx * dx + dy * dy;
            if dist < d2 {
                d2 = dist;
                best = a;
            }
            for (sx, sy) in [(1, 0), (0, 1), (1, 1), (-1, 1)] {
                let b = parent[(i + sx + sy * stride) as usize].v[FLOW];
                if b < min_q {
                    continue;
                }
                // A right-angle turn already has two connected reaches.
                // Adding the diagonal as a third creates triangular islands
                // which are then magnified at the next level of detail.
                if sx != 0
                    && sy != 0
                    && (parent[(i + sx) as usize].v[FLOW] >= min_q
                        || parent[(i + sy * stride) as usize].v[FLOW] >= min_q)
                {
                    continue;
                }
                let f =
                    ((dx * sx as f64 + dy * sy as f64) / (sx * sx + sy * sy) as f64).clamp(0., 1.);
                let du = dx - f * sx as f64;
                let dv = dy - f * sy as f64;
                let d = du * du + dv * dv;
                if d < d2 {
                    d2 = d;
                    best = a + (b - a) * f as f32;
                }
            }
        }
    }
    best
}
pub type Packed = Arc<Vec<u8>>;
#[derive(Default)]
pub struct Cache {
    // When reopening an extract without its in-memory delta track, replay
    // just the requested tier once per tile. Its parent buffers stay valid.
    pub replay: Option<(u8, std::collections::BTreeSet<TileId>)>,
    pub interactive: bool,
    pub observer: Option<Observer>,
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
        while self.used + data.len() > 448 * 1024 * 1024 {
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
        let side = n + 2 * a;
        let len = side * side;
        let r = p.phys.radius_km * 1000.;
        let center = id.oriented_metric(0.5, 0.5, r, n, p.cube);
        let dx = libm::sqrt(center.area) as f32;
        let per_cell = stage == 2
            || [0., 1.].into_iter().any(|u| {
                [0., 1.]
                    .into_iter()
                    .any(|v| id.metric(u, v, r, n).shear.abs() > 0.43)
            });
        let pos = |x: usize| (x as f64 - a as f64 + 0.5) / n as f64;
        let seed = w.rng(stage, &[id.level as u32]);
        let visible = stage == 5 || id.level == p.phys.levels[stage as usize - 2];
        let observer = self.observer.filter(|_| visible);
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
                parent.push(Sample::unpack(&tiles[&addr][off..]));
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
                guide: vec![0.; len],
            }
        };
        let min_q = [0., 0., 0., 55., 5., 0.45][stage as usize];
        if stage >= 4 {
            centerlines(&mut parent, span as usize, min_q);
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
        );
        let mut init = vec![(Sample::default(), Climate::default(), 0., 0.); len];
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
                if parent.is_empty() {
                    value.v[B] = at(&p.z);
                    value.v[WATER] = (at(&p.lake) - 125.).max(0.);
                    q = at(&p.q);
                } else {
                    let pad = (a as f64 / scale) as i32 + if stage >= 4 { 8 } else { 4 };
                    let uv = |x| pos(x) * n as f64 / scale - 0.5 + pad as f64;
                    value = interpolate(uv(x), uv(y), |i, j| parent[(j * span + i) as usize]);
                    q = value.v[FLOW];
                    if stage >= 3 {
                        // Interpolate the surface, never the channel footprint.
                        // Project the warped query onto the parent network in
                        // lattice coordinates. Width is reapplied in metres.
                        let warp = pt * (freq / (scale * 2.7));
                        let u = uv(x) + noise(seed ^ 73, warp) * 0.63;
                        let v = uv(y) + noise(seed ^ 84, warp) * 0.63;
                        let guide = channel_at(&parent, span, u, v, min_q, scale);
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
                let rough = fbm(seed, pt * (freq / 22.), 3) as f32;
                let ridge_noise = noise(seed ^ 32, pt * (freq / 17.)) as f32;
                let ridge = 0.24 - libm::sqrtf(ridge_noise * ridge_noise + 0.008);
                let hardness = strata((climate.fold + anchor) as f64, province).k as f32;
                let mask = q / (q + if stage == 2 { 2500. } else { 18. });
                let amp = match stage {
                    2 => (if visible { 0.24 } else { 0.095 }) * refinement,
                    3 => 0.23,
                    4 => 0.165 * libm::sqrtf(contrast),
                    _ => 0.11,
                } * (0.46 + (anchor.abs() / 2600.).min(1.3));
                let burn = if stage >= 4 {
                    libm::log1pf(q) * 0.008
                } else {
                    mask * if stage == 2 && visible { 0.18 } else { 0.037 }
                };
                value.v[B] += wavelength as f32
                    * (amp
                        * (rough + ridge * (1.3 - hardness))
                        * (1. - mask * (1. - if stage >= 4 { floor } else { 0.7 }))
                        - burn);
                // Resistant spurs below the structural tier. Use the same
                // world phase on both sides of any tile seam.
                if stage == 4 {
                    let spur = noise(seed ^ 93, pt * (freq / 32.)) as f32;
                    value.v[B] += wavelength as f32
                        * spur
                        * (1. - mask)
                        * 0.84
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
                // Parent temperatures already include the globe's lapse rate.
                // Apply only relief gained or lost during refinement.
                climate.temp -=
                    (value.height().max(0.) - at(&p.z).max(0.)) * 0.0065 * p.phys.gravity_g as f32;
                if stage <= 3 && value.height() > 0. {
                    value.v[M] = (climate.rain / 1800.).clamp(0., 1.);
                    value.v[BIO] = value.v[M] * ((climate.temp + 5.) / 20.).clamp(0., 1.);
                }
                *out = (value, climate, anchor, q)
            }
        });
        for (i, (s, c, h, q)) in init.into_iter().enumerate() {
            for k in 0..10 {
                tile.values[k][i] = s.v[k]
            }
            tile.flags[i] = s.flags;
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
fn broad_discharge_has_one_centerline() {
    let n = 20;
    let mut parent = vec![Sample::default(); n * n];
    for y in 0..n {
        for x in 8..11 {
            parent[y * n + x].v[FLOW] = 30.;
        }
    }
    centerlines(&mut parent, n, 5.);
    for y in 4..n - 4 {
        assert_eq!(
            parent[y * n..(y + 1) * n]
                .iter()
                .filter(|p| p.v[FLOW] >= 5.)
                .count(),
            1
        );
    }
}
