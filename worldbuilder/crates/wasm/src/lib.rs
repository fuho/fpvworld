mod progress;
use planet_core::*;
use planet_export::*;
use serde_json::json;
use wasm_bindgen::prelude::*;
#[cfg(feature = "parallel")]
pub use wasm_bindgen_rayon::init_thread_pool;
#[wasm_bindgen]
pub struct Studio {
    engine: Engine,
    lake_indices: Vec<u32>,
    stats: Stats,
    planes: Vec<Vec<u8>>,
    digest: blake3::Hasher,
    hashes: Vec<String>,
}
#[wasm_bindgen]
impl Studio {
    #[wasm_bindgen(constructor)]
    pub fn new(desc: &str, preview: bool) -> Result<Studio, String> {
        let mut engine = Engine::new(World::parse(desc)?, preview);
        engine.cache.persist = true;
        Ok(Self {
            engine,
            lake_indices: vec![],
            stats: Stats::default(),
            planes: vec![],
            digest: blake3::Hasher::new(),
            hashes: vec![],
        })
    }
    pub fn update(&mut self, desc: &str, preview: bool) -> Result<usize, String> {
        self.engine.configure(World::parse(desc)?, preview);
        Ok(self.engine.completed)
    }
    pub fn watch_globe(&mut self, on: bool) {
        self.engine.planet.observer = if on { Some(progress::tectonic) } else { None }
    }
    pub fn advance(&mut self) {
        self.engine.advance()
    }
    pub fn metadata(&self) -> String {
        let rocks = (0..6)
            .map(|id| {
                let r = planet_solvers::rock(id);
                [r.k, r.permeability, r.angle, r.fertility]
            })
            .collect::<Vec<_>>();
        json!({"params":PARAMS,"ids":IDS,"alternates":ALTERNATES,"names":NAMES,"stacks":planet_solvers::STACKS,"rocks":rocks}).to_string()
    }
    pub fn info(&self) -> String {
        let e = &self.engine;
        json!({"derived":DERIVED.into_iter().zip(e.world.formation()).collect::<std::collections::BTreeMap<_,_>>(),"water":e.planet.water,"cycle":e.planet.cycle,"key":e.world.key(1,e.planet.preview,None),"world":e.world,"constants":e.planet.phys,"hits":e.cache.hits,"misses":e.cache.misses,"cache":e.cache.used}).to_string()
    }
    pub fn planet_statistics(&self) -> String {
        if self.engine.completed < 4 {
            return "null".into();
        }
        planet_export::statistics::statistics(&self.engine.planet).to_string()
    }
    pub fn recent(&self) -> String {
        let p = &self.engine.planet;
        json!({"clock":self.engine.world.clock(),"history":p.history,"recent":p.recent}).to_string()
    }
    pub fn weather(&self) -> Vec<f32> {
        let t = &self.engine.planet;
        let mut data = vec![];
        for i in 0..t.z.len().min(163842) {
            let v = t.wind[i];
            data.extend([
                t.temp[i],
                t.rain[i],
                t.ice[i],
                if t.z[i] > 0. { t.lake[i] } else { 0. },
                t.cloud[i],
                t.lgm_cloud[i],
                t.lgm_rain[i],
                t.vapor[i],
                v.0 as f32,
                v.2 as f32,
                -v.1 as f32,
                t.q[i],
                t.summer[i],
                t.winter[i],
                t.basin[i] as f32,
                t.salt[i] as u8 as f32,
            ]);
        }
        data
    }
    pub fn winds(&self) -> Vec<f32> {
        let t = &self.engine.planet;
        let mut data = vec![];
        for i in (0..t.z.len().min(163842)).step_by(if t.preview { 7 } else { 59 }) {
            for v in [t.wind[i], t.mid[i], t.jet[i]] {
                data.extend([v.0 as f32, v.2 as f32, -v.1 as f32]);
            }
        }
        data
    }
    pub fn ice_cycle(&self) -> Vec<u16> {
        self.engine.planet.ice_frames.clone()
    }
    pub fn parents(&self) -> Vec<u32> {
        let g = &self.engine.planet.mesh;
        (0..g.p.len())
            .flat_map(|i| {
                if i < 163842 {
                    [i as u32; 2]
                } else {
                    g.parents[i]
                }
            })
            .collect()
    }
    pub fn strikes(&self) -> String {
        serde_json::to_string(&self.engine.planet.formation.strikes).unwrap()
    }
    pub fn impact_changes(&self) -> Vec<i32> {
        self.engine.planet.formation.changes.clone()
    }
    pub fn cooling(&self) -> Vec<f32> {
        self.engine.planet.formation.melt.clone()
    }
    pub fn lowstand(&self) -> f64 {
        self.engine.planet.lowstand
    }
    // Publish the refined receiver mesh separately. Geological history and
    // atmospheric transport remain on the parent grid.
    pub fn lake_mesh(&mut self) -> Vec<f32> {
        let (vertices, indices) = self.engine.planet.lake_mesh(&self.engine.world);
        self.lake_indices = indices;
        vertices
    }
    pub fn lake_indices(&mut self) -> Vec<u32> {
        std::mem::take(&mut self.lake_indices)
    }
    pub fn drainage_nodes(&self) -> Vec<f32> {
        let t = &self.engine.planet;
        let mut out = Vec::with_capacity(t.z.len() * 7);
        for (i, p) in t.mesh.p.iter().enumerate() {
            out.extend([
                p.0 as f32,
                p.2 as f32,
                -p.1 as f32,
                t.z[i],
                t.q[i],
                t.lake[i],
                t.salt[i] as u8 as f32,
            ]);
        }
        out
    }
    pub fn drainage_indices(&self) -> Vec<u32> {
        self.engine.planet.mesh.tris().as_flattened().to_vec()
    }
    pub fn view_spacing(&self, stage: u8, width: usize, height: usize) -> f64 {
        let p = &self.engine.planet;
        let index = (stage - 2) as usize;
        if stage == 5 && self.engine.cache.interactive {
            let lvl = self
                .engine
                .preview_level(width, height)
                .unwrap_or(p.phys.levels[2]);
            return p.phys.spacing[index] * 4. * (1u32 << (p.phys.levels[3] - lvl)) as f64;
        }
        p.phys.spacing[index] * if p.preview { 4. } else { 1. }
    }
    pub fn rivers(&self) -> Vec<f32> {
        let t = &self.engine.planet;
        let mut data = vec![];
        for &(a, b, q, _) in &t.reaches {
            if q >= 1100. {
                for p in [a, b] {
                    data.extend([p.0 as f32, p.2 as f32, -p.1 as f32, q]);
                }
            }
        }
        data
    }
    pub fn view(
        &mut self,
        stage: u8,
        width: usize,
        height: usize,
        replay: bool,
        preview_parents: bool,
    ) -> Result<Vec<f32>, String> {
        if !(2..=5).contains(&stage) || width.max(height) > 2048 {
            return Err("Invalid preview".into());
        }
        if stage == 5
            && self.engine.cache.interactive
            && self.engine.preview_level(width, height).is_none()
        {
            return Err(
                "The preview exceeds the strip budget. Reduce its span or use full bake.".into(),
            );
        }
        if !self.engine.planet.preview {
            if replay {
                self.engine.cache.replay = Some((stage, Default::default()))
            }
            if preview_parents {
                self.engine.cache.parent_observer = Some(progress::observe_parent);
            }
            progress::begin(&mut self.engine, width, height, stage)
        }
        let data = self.engine.view(stage, width, height);
        progress::end(&mut self.engine);
        Ok(data)
    }
    pub fn artifact_key(&self, stage: u8) -> String {
        let w = &self.engine.world;
        let key = w.key(stage, self.engine.planet.preview, None);
        if stage != 1 {
            return key;
        }
        // The visible globe now includes the Continental relief used for
        // lake banks. Keep this dependency out of the geology cache key.
        let mut hash = blake3::Hasher::new();
        hash.update(key.as_bytes());
        hash.update(&w.rng(2, &[]).to_le_bytes());
        hash.update(&w.get("watershed.refinement").to_le_bytes());
        hash.finalize().to_hex().to_string()
    }
    pub fn interactive(&mut self, on: bool) {
        self.engine.cache.interactive = on;
    }
    pub fn reset_export(&mut self) {
        self.engine.cache.interactive = false;
        self.stats = Stats::default();
        self.hashes.clear();
        self.digest.reset();
    }
    pub fn export_rows(&mut self, start: usize, count: usize) {
        self.planes = self.engine.export(start, count, &mut self.stats)
    }
    pub fn plane(&mut self, i: usize) -> Vec<u8> {
        std::mem::take(&mut self.planes[i])
    }
    pub fn hash(&mut self, data: &[u8]) {
        self.digest.update(data);
    }
    pub fn finish_file(&mut self) {
        self.hashes
            .push(self.digest.finalize().to_hex().to_string());
        self.digest.reset();
    }
    pub fn window_loads(&self) -> Vec<usize> {
        vec![self.stats.loads, self.stats.cold_loads]
    }
    pub fn manifest(&self) -> String {
        self.engine.manifest(&self.stats, &self.hashes).to_string()
    }
    pub fn vectors(&self) -> String {
        self.stats
            .vectors
            .geojson(&self.engine.frame(), &self.engine.planet)
            .to_string()
    }
    pub fn evicted(&self) -> String {
        self.engine
            .cache
            .evicted
            .last()
            .map(|x| x.0.clone())
            .unwrap_or_default()
    }
    pub fn take_tile(&mut self) -> Vec<u8> {
        self.engine.cache.evicted.pop().unwrap().1.as_ref().clone()
    }
    pub fn required(
        &self,
        stage: u8,
        width: usize,
        height: usize,
        start: usize,
        count: usize,
    ) -> String {
        serde_json::to_string(&self.engine.required(stage, width, height, start, count)).unwrap()
    }
    pub fn restore(&mut self, key: String, data: Vec<u8>) {
        let n = if self.engine.planet.preview { 128 } else { 512 };
        if data.len() == 30 * n * n {
            self.engine.cache.insert(key, std::sync::Arc::new(data))
        }
    }
}
