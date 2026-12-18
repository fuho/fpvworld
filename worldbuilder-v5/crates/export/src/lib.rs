use half::f16;
use libm::{atanf, cos, sin, sqrtf};
use planet_core::*;
use planet_math::*;
use planet_solvers::*;
use planet_topology::*;
use serde_json::{json, Value};
use std::collections::BTreeMap;
pub mod vectors;
pub use vectors::*;
pub const FILES: [&str; 3] = ["elevation.bin", "soil_hydro.bin", "masks.bin"];
pub const PLANES: [(&str, &str, usize, usize); 15] = [
    ("total_height_m", "f32", 4, 0),
    ("bedrock_height_m", "f32", 4, 0),
    ("sediment_depth_m", "f16", 2, 1),
    ("humus_depth_m", "f16", 2, 1),
    ("water_depth_m", "f16", 2, 1),
    ("water_table_depth_m", "f16", 2, 1),
    ("flow_accum_m3s", "f32", 4, 1),
    ("soil_moisture", "u16", 2, 1),
    ("soil_fertility", "u16", 2, 1),
    ("insolation", "u16", 2, 1),
    ("biomass", "u16", 2, 1),
    ("rock_type_id", "u8", 1, 2),
    ("slope_deg", "u8", 1, 2),
    ("biome_weights", "u8x4", 4, 2),
    ("hazard_flags", "u8", 1, 2),
];
pub struct Frame {
    pub origin: V,
    pub u: V,
    pub v: V,
    pub r: f64,
    pub width: f64,
    pub height: f64,
}
impl Frame {
    pub fn new(e: &Extract, c: &Physics) -> Self {
        let origin = V::geo(e.center_lat, e.center_lon);
        let east = V::geo(0., e.center_lon + 90.);
        let north = origin.cross(east);
        let h = e.heading_deg.to_radians();
        let u = east * cos(h) - north * sin(h);
        let v = north * cos(h) + east * sin(h);
        Self {
            origin,
            u,
            v,
            r: c.radius_km * 1000.,
            width: e.width_m,
            height: e.height_m,
        }
    }
    pub fn point(&self, u: f64, v: f64) -> V {
        (self.origin * self.r + self.u * u + self.v * v).unit()
    }
    pub fn north(&self, x: f64, y: f64) -> [f64; 2] {
        let p = self.point(x, y);
        let n = Z.tangent(p);
        let d = (n - p * (n.dot(self.origin) / p.dot(self.origin))).unit();
        [d.dot(self.u), d.dot(self.v)]
    }
    pub fn pixel(&self, x: f64, y: f64, w: usize, h: usize) -> V {
        self.point(
            ((x + 0.5) / w as f64 - 0.5) * self.width,
            (0.5 - (y + 0.5) / h as f64) * self.height,
        )
    }
}
pub struct Engine {
    pub world: World,
    pub planet: Planet,
    pub cache: Cache,
    pub completed: usize,
}
impl Engine {
    pub fn new(world: World, preview: bool) -> Self {
        validate_registry().expect("Invalid solver graph");
        Self {
            planet: Planet::new(&world, preview),
            world,
            cache: Cache::default(),
            completed: 0,
        }
    }
    pub fn advance(&mut self) {
        if self.completed < 4 {
            GLOBAL[self.completed].run(&self.world, &mut self.planet);
            self.completed += 1
        }
    }
    pub fn configure(&mut self, w: World, preview: bool) {
        if self.planet.preview != preview
            || w.key(1, preview, None) != self.world.key(1, preview, None)
        {
            // Climate edits reuse the completed geological epoch.
            let mut geology = w.clone();
            for param in PARAMS {
                if [
                    "climate.",
                    "orbit.",
                    "atmo.",
                    "star.",
                    "override.star",
                    "override.mean",
                    "override.wind",
                    "override.flux",
                    "override.year",
                    "override.density",
                    "override.luminosity",
                ]
                .iter()
                .any(|k| param.key.starts_with(k))
                {
                    geology.overrides.remove(param.key);
                    if let Some(&v) = self.world.overrides.get(param.key) {
                        geology.overrides.insert(param.key.into(), v);
                    }
                }
            }
            geology.solvers = self.world.solvers.clone();
            let updated = Physics::new(&w);
            // Equal present temperatures alone do not guarantee equal ice
            // histories. Compare the early forcing as well.
            if self.completed >= 2
                && updated.epoch(&w, 1_000_000.) == self.planet.phys.epoch(&self.world, 1_000_000.)
                && self.world.get("orbit.axial_tilt_deg") == w.get("orbit.axial_tilt_deg")
                && self.planet.phys.mean_temp_c == updated.mean_temp_c
                && self.planet.phys.flux == updated.flux
                && self.planet.preview == preview
                && geology.key(1, preview, None) == self.world.key(1, preview, None)
            {
                let t = &mut self.planet;
                t.phys = updated;
                if !preview && self.completed == 4 {
                    t.mesh = ico::Globe::new(7);
                }
                let n = t.mesh.p.len();
                macro_rules! trim{($($f:ident),*)=>{$(t.$f.truncate(n);)*}}
                trim!(
                    z, thickness, stress, slab, plate, fold, temp, summer, winter, wind, mid, jet,
                    rain, cloud, vapor, lgm_rain, lgm_cloud
                );
                t.ice = vec![0.; n];
                t.velocity = vec![0.; n];
                t.q = vec![0.; n];
                t.salt = vec![false; n];
                t.drainage_rank.clear();
                self.completed = 2;
            } else {
                self.planet = Planet::new(&w, preview);
                self.completed = 0;
            }
        }
        self.world = w;
    }
    pub fn frame(&self) -> Frame {
        Frame::new(&self.world.extract, &self.planet.phys)
    }
    // Count the actual cubic support of a rotated preview, including its
    // ghost aprons. Only the interactive tier can use a coarser address.
    pub fn preview_level(&self, width: usize, height: usize) -> Option<u8> {
        let frame = self.frame();
        let levels = self.planet.phys.levels;
        let side = 128 + 2 * (self.world.get("topology.apron_radius_px") as usize / 4);
        for level in (levels[2]..=levels[3]).rev() {
            let mut ids = std::collections::BTreeSet::new();
            'rows: for y in 0..height {
                for x in 0..width {
                    let (id, u, v) =
                        TileId::at(frame.pixel(x as f64, y as f64, width, height), level);
                    ids.insert(id);
                    let a = libm::floor(u * 128. - 0.5);
                    let b = libm::floor(v * 128. - 0.5);
                    if !(1. ..126.).contains(&a) || !(1. ..126.).contains(&b) {
                        for du in -1..=2 {
                            for dv in -1..=2 {
                                let i = (a + du as f64 + 0.5) / 128.;
                                let j = (b + dv as f64 + 0.5) / 128.;
                                if !(0. ..1.).contains(&i) || !(0. ..1.).contains(&j) {
                                    ids.insert(TileId::at(id.point(i, j), level).0);
                                }
                            }
                        }
                    }
                    if ids.len() * side * side > 2_000_000 {
                        break 'rows;
                    }
                }
            }
            if ids.len() * side * side <= 2_000_000 {
                return Some(level);
            }
        }
        None
    }
    // Window memory only holds tiles touched by the current stripe.
    pub fn stripe(
        &mut self,
        stage: u8,
        width: usize,
        height: usize,
        start: usize,
        count: usize,
    ) -> Vec<Sample> {
        self.window(stage, width, height, start, count, None)
    }
    fn window(
        &mut self,
        stage: u8,
        width: usize,
        height: usize,
        start: usize,
        count: usize,
        mut vectors: Option<&mut Vectors>,
    ) -> Vec<Sample> {
        let frame = self.frame();
        let n = if self.planet.preview || (self.cache.interactive && stage == 5) {
            128
        } else {
            512
        };
        let level = if self.cache.interactive && stage == 5 {
            self.preview_level(width, height)
                .unwrap_or(self.planet.phys.levels[2])
        } else {
            self.planet.phys.levels[stage as usize - 2]
        };
        let mut tiles = BTreeMap::<TileId, Packed>::new();
        let mut out = Vec::with_capacity(width * count);
        for y in start..start + count {
            for x in 0..width {
                let p = frame.pixel(x as f64, y as f64, width, height);
                let (id, u, v) = TileId::at(p, level);
                let read = |i: i32, j: i32| {
                    let (addr, ix, iy) = if i >= 0 && j >= 0 && i < n && j < n {
                        (id, i, j)
                    } else {
                        let (a, b, c) = TileId::at(
                            id.point((i as f64 + 0.5) / n as f64, (j as f64 + 0.5) / n as f64),
                            level,
                        );
                        (
                            a,
                            ((b * n as f64) as i32).min(n - 1),
                            ((c * n as f64) as i32).min(n - 1),
                        )
                    };
                    let data = tiles.entry(addr).or_insert_with(|| {
                        let buf = self.cache.tile(&self.world, &self.planet, stage, addr);
                        if let Some(v) = vectors.as_deref_mut() {
                            v.capture(&frame, addr, &buf, n as u32)
                        }
                        buf
                    });
                    Sample::unpack(&data[((iy * n + ix) * 30) as usize..])
                };
                let mut s = interpolate_stage(u * n as f64 - 0.5, v * n as f64 - 0.5, stage, read);
                if stage < 5 {
                    // Intermediate tiles use this slot for private reach boundaries.
                    s.v[TABLE] = 0.;
                }
                out.push(s);
                if tiles.len() > 40 {
                    tiles.clear()
                }
            }
        }
        out
    }
    pub fn view(&mut self, stage: u8, width: usize, height: usize) -> Vec<f32> {
        let data = self.stripe(stage, width, height, 0, height);
        let mut out = Vec::with_capacity(data.len() * 16);
        let f = self.frame();
        for (i, s) in data.iter().enumerate() {
            let pt = f.pixel((i % width) as f64, (i / width) as f64, width, height);
            let (tri, wt) = self.planet.mesh.locate(pt);
            let (fold, province) = self.planet.fold_at(pt, tri, wt);
            let mut temp = 0.;
            for k in 0..3 {
                temp += self.planet.temp[tri[k]] * wt[k] as f32;
            }
            let base: f32 = (0..3).map(|k| self.planet.z[tri[k]] * wt[k] as f32).sum();
            temp -=
                (s.height().max(0.) - base.max(0.)) * 0.0065 * self.planet.phys.gravity_g as f32;
            out.extend(s.v);
            out.extend([
                s.rock as f32,
                s.flags as f32,
                fold as f32,
                province as f32,
                temp,
                s.height(),
            ]);
        }
        out
    }
    pub fn export(&mut self, start: usize, count: usize, stats: &mut Stats) -> Vec<Vec<u8>> {
        let [w, h] = self.world.extract.grid();
        let first = start.saturating_sub(1);
        let last = (start + count + 1).min(h);
        let samples = self.window(5, w, h, first, last - first, Some(&mut stats.vectors));
        let mut planes: Vec<Vec<u8>> = PLANES
            .iter()
            .map(|p| Vec::with_capacity(p.2 * w * count))
            .collect();
        let dx = self.world.extract.width_m as f32 / w as f32;
        let dy = self.world.extract.height_m as f32 / h as f32;
        for y in start..start + count {
            let base = (y - first) * w;

            for x in 0..w {
                let i = base + x;
                let s = samples[i];
                let z = s.height();
                stats.min = stats.min.min(z);
                stats.max = stats.max.max(z);
                let gx = (samples[i + usize::from(x + 1 < w)].height()
                    - samples[i - usize::from(x > 0)].height())
                    / (dx * if x > 0 && x + 1 < w { 2. } else { 1. });
                let gy = (samples[i + w * usize::from(y + 1 < h)].height()
                    - samples[i - w * usize::from(y > 0)].height())
                    / (dy * if y > 0 && y + 1 < h { 2. } else { 1. });
                planes[0].extend(z.to_le_bytes());
                planes[1].extend(s.v[B].to_le_bytes());
                for (k, j) in [S, H, WATER, TABLE].into_iter().enumerate() {
                    planes[2 + k].extend(f16::from_f32(s.v[j].min(65504.)).to_le_bytes());
                }
                planes[6].extend(s.v[FLOW].to_le_bytes());
                for k in 0..4 {
                    planes[7 + k].extend(((s.v[M + k] * 65535. + 0.5) as u16).to_le_bytes())
                }
                planes[11].push(s.rock);
                planes[12].push(atanf(sqrtf(gx * gx + gy * gy)).to_degrees().round() as u8);
                planes[13].extend(s.weights);
                planes[14].push(s.flags);
            }
        }
        planes
    }
    pub fn manifest(&self, stats: &Stats, hashes: &[String]) -> Value {
        let e = &self.world.extract;
        let [w, h] = e.grid();
        let f = self.frame();
        let mut offset = [0usize; 3];
        let mut channels = BTreeMap::new();
        for (name, kind, stride, file) in PLANES {
            channels.insert(
                name,
                json!({"file":FILES[file],"type":kind,"offset":offset[file],"stride":stride}),
            );
            offset[file] += stride * w * h;
        }
        let corners = [[-1., 1.], [1., 1.], [1., -1.], [-1., -1.]]
            .map(|[x, y]| f.north(x * f.width / 2., y * f.height / 2.));
        let vec = |V(x, y, z)| [x, y, z];
        json!({"model_revision":"5.6","biome_order":["dry","warm","cool","wetland"],"world":self.world,"water_budget":self.planet.water,"glacial_cycle":self.planet.cycle,"constants":self.planet.phys,"frame":{"center_lat":e.center_lat,"center_lon":e.center_lon,"heading_deg":e.heading_deg,"grid_w":w,"grid_h":h,"resolution_m":e.output_resolution_m,"pixel_width_m":e.width_m/w as f64,"pixel_height_m":e.height_m/h as f64,"sea_level_m":0,"elevation_min_m":stats.min,"elevation_max_m":stats.max,"north_vecs":corners,"uv_to_latlon":{"origin":vec(f.origin*f.r),"u":vec(f.u),"v":vec(f.v),"pixel_centers":true,"row_order":"north_to_south","projection":"normalize(origin + u * x_m + v * y_m)"}},"channels":channels,"byte_order":"little","blake3":FILES.iter().zip(hashes).collect::<BTreeMap<_,_>>()})
    }
}
pub struct Stats {
    pub min: f32,
    pub max: f32,
    pub vectors: Vectors,
}
impl Default for Stats {
    fn default() -> Self {
        Self {
            min: f32::MAX,
            max: f32::MIN,
            vectors: Vectors::default(),
        }
    }
}
#[test]
fn invariant() {
    let w = World::parse(r#"{"schema_version":1,"master_seed":"atlas"}"#).unwrap();
    let mut engine = Engine::new(w, false);
    for _ in 0..4 {
        engine.advance()
    }
    let a = engine.stripe(5, 1, 1, 0, 1)[0];
    let e = &mut engine.world.extract;
    e.heading_deg = 37.5;
    e.width_m = 3000.;
    e.height_m = 10000.;
    engine.cache = Cache::default();
    let b = engine.stripe(5, 1, 1, 0, 1)[0];
    assert_eq!(a.v, b.v);
}

impl Engine {
    // Enumerate the exact cubic sample footprint before an asynchronous disk read.
    pub fn required(
        &self,
        stage: u8,
        width: usize,
        height: usize,
        start: usize,
        count: usize,
    ) -> Vec<String> {
        use std::collections::BTreeSet;
        let n = if self.planet.preview || (self.cache.interactive && stage == 5) {
            128
        } else {
            512
        };
        let frame = self.frame();
        let level = self.planet.phys.levels[stage as usize - 2];
        let mut ids = BTreeSet::new();
        for y in start..start + count {
            for x in 0..width {
                let p = frame.pixel(x as f64, y as f64, width, height);
                let (id, u, v) = TileId::at(p, level);
                ids.insert(id);
                let a = u * n as f64 - 0.5;
                let b = v * n as f64 - 0.5;
                if a < 1. || b < 1. || a >= n as f64 - 2. || b >= n as f64 - 2. {
                    for i in -1..=2 {
                        for j in -1..=2 {
                            let x = (libm::floor(a) + i as f64 + 0.5) / n as f64;
                            let y = (libm::floor(b) + j as f64 + 0.5) / n as f64;
                            if !(0. ..1.).contains(&x) || !(0. ..1.).contains(&y) {
                                ids.insert(TileId::at(id.point(x, y), level).0);
                            }
                        }
                    }
                }
            }
        }
        let mut missing = vec![];
        for s in (2..=stage).rev() {
            let mut parents = BTreeSet::new();
            for id in ids {
                let key = self.world.key(s, self.planet.preview, Some(id));
                if self.cache.entries.contains_key(&key) {
                    continue;
                }
                missing.push(key);
                if s > 2 {
                    let level = self.planet.phys.levels[s as usize - 3];
                    let apron = 0.125 + 4. * (1 << (id.level - level)) as f64 / n as f64;
                    for x in [-apron, 0.5, 1. + apron] {
                        for y in [-apron, 0.5, 1. + apron] {
                            parents.insert(TileId::at(id.point(x, y), level).0);
                        }
                    }
                }
            }
            ids = parents;
        }
        missing
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn border_is_independent_of_materialization_order() {
        let w = World::parse(r#"{"schema_version":1,"master_seed":"atlas"}"#).unwrap();
        let mut e = Engine::new(w, false);
        for _ in 0..4 {
            e.advance()
        }
        let p = V::geo(21.62, -49.24);
        let id = TileId::at(p, e.planet.phys.levels[3]).0;
        let [lat, lon] = id.point(1., 0.5).ll();
        e.world.extract.center_lat = lat;
        e.world.extract.center_lon = lon;
        e.world.extract.width_m = 9.;
        e.world.extract.height_m = 9.;
        let left = e.stripe(5, 9, 9, 0, 9);
        e.cache = Cache::default();
        e.world.extract.heading_deg = 180.;
        let mut right = e.stripe(5, 9, 9, 0, 9);
        right.reverse();
        for (a, b) in left.iter().zip(right) {
            for (x, y) in a.v.iter().zip(b.v) {
                assert!((x - y).abs() <= 1e-5, "{x} vs {y}")
            }
        }
    }
    #[test]
    fn export_layout_and_stripes() {
        let w = World::parse(include_str!("../../../examples/check.json")).unwrap();
        let mut e = Engine::new(w, true);
        for _ in 0..4 {
            e.advance()
        }
        let mut stats = Stats::default();
        let all = e.export(0, 64, &mut stats);
        let mut other = Stats::default();
        let a = e.export(0, 21, &mut other);
        let b = e.export(21, 43, &mut other);
        for (i, plane) in all.iter().enumerate() {
            assert_eq!(plane.len(), 64 * 64 * PLANES[i].2);
            assert_eq!(plane, &[a[i].as_slice(), b[i].as_slice()].concat());
        }
        assert_eq!(stats.min, other.min);
        assert_eq!(stats.max, other.max);
        assert_eq!(
            stats.vectors.geojson(&e.frame(), &e.planet),
            other.vectors.geojson(&e.frame(), &e.planet)
        );
    }
    #[test]
    fn ocean_fast_path() {
        let w = World::parse(
            r#"{"schema_version":1,"master_seed":"atlas","overrides":{"planet.ocean_frac":0.95}}"#,
        )
        .unwrap();
        let mut e = Engine::new(w, false);
        for _ in 0..4 {
            e.advance()
        }
        let id = TileId::at(V::geo(24.2, 18.4), e.planet.phys.levels[3]).0;
        // Warm the required parent, then measure just the requested Stage 5 tile.
        let key = e.world.key(5, false, Some(id));
        e.cache.tile(&e.world, &e.planet, 5, id);
        let (_, tile) = e.cache.entries.remove(&key).unwrap();
        e.cache.used -= tile.len();
        let start = std::time::Instant::now();
        let data = e.cache.tile(&e.world, &e.planet, 5, id);
        eprintln!("Marine tile with cached parent {:?}", start.elapsed());
        assert_eq!(data, tile);
        for pixel in data.as_chunks::<30>().0.iter().step_by(113) {
            let s = Sample::unpack(pixel);
            assert_eq!(s.v[BIO], 0.);
            assert_eq!(s.v[S], 2.);
            assert!(s.v[WATER] > 200.);
        }
    }
}
