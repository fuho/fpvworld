mod progress;
use planet_core::*;
use planet_export::*;
use planet_living::{LivingWorldConfig, LivingWorldEngine, V7MacroView};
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
    living: LivingWorldEngine,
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
            living: LivingWorldEngine::new(),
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
        let mut derived: std::collections::BTreeMap<&str, f64> =
            DERIVED.into_iter().zip(e.world.formation()).collect();
        if e.active_planet.is_some() {
            for k in DERIVED {
                derived.insert(k, e.effective_world.get(k));
            }
            for k in [
                "planet.mass_earth",
                "orbit.distance_au",
                "orbit.eccentricity",
                "origins.impactor",
                "origins.angle",
                "origins.energy",
                "origins.bombardment",
            ] {
                derived.insert(k, e.effective_world.get(k));
            }
        }
        json!({"derived":derived,"active_planet":e.active_planet,"water":e.planet.water,"cycle":e.planet.cycle,"key":e.effective_world.key(1,e.planet.preview,None),"world":e.world,"constants":e.planet.phys,"hits":e.cache.hits,"misses":e.cache.misses,"cache":e.cache.used}).to_string()
    }
    pub fn disk_summary(&mut self) -> String {
        let sys = self.engine.disk_system();
        serde_json::to_string(sys).unwrap_or_else(|_| "null".into())
    }
    pub fn disk_frames(&mut self) -> Vec<f32> {
        self.engine.disk_system().pack_frames()
    }
    pub fn planet_statistics(&self) -> String {
        if self.engine.completed < 4 {
            return "null".into();
        }
        planet_export::statistics::statistics(&self.engine.planet).to_string()
    }
    pub fn recent(&self) -> String {
        let p = &self.engine.planet;
        json!({"clock":self.engine.effective_world.clock(),"history":p.history,"recent":p.recent})
            .to_string()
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
        let w = &self.engine.effective_world;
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

    // --- Additive Living World (`planet-living`) APIs (zero edits to V7.1 contracts) ---

    pub fn living_default_config(&self) -> String {
        LivingWorldConfig::default_json()
    }

    pub fn run_living_macro(&mut self, cfg_json: &str) -> Result<String, String> {
        if self.engine.completed < 4 {
            return Err("Complete Stages 1-4 before running Living World".into());
        }
        let cfg = LivingWorldConfig::parse_or_default(cfg_json)?;
        let view = V7MacroView::new(
            &self.engine.world,
            &self.engine.planet,
            cfg.evolution.macro_k,
        );
        let summary = self.living.run_macro(&view, cfg)?;
        serde_json::to_string(summary).map_err(|e| e.to_string())
    }

    pub fn living_topology_positions(&self) -> Vec<f32> {
        let Some(cur) = &self.living.current else {
            return vec![];
        };
        let mut out = Vec::with_capacity(cur.positions.len() * 3);
        for p in &cur.positions {
            // Exact V7.1 Three.js Y-up swizzle matching `drainage_nodes()`.
            out.extend([p.0 as f32, p.2 as f32, -p.1 as f32]);
        }
        out
    }

    pub fn living_topology_meta(&self) -> Vec<f32> {
        let Some(cur) = &self.living.current else {
            return vec![];
        };
        cur.meta.as_flattened().to_vec()
    }

    pub fn living_topology_ico_ids(&self) -> Vec<u32> {
        self.living
            .current
            .as_ref()
            .map(|c| c.ico_ids.clone())
            .unwrap_or_default()
    }

    pub fn living_topology_ico_to_node(&self) -> Vec<i32> {
        self.living
            .current
            .as_ref()
            .map(|c| c.ico_to_node.clone())
            .unwrap_or_default()
    }

    pub fn living_topology_triangles(&self) -> Vec<u32> {
        self.living
            .current
            .as_ref()
            .map(|c| c.triangles.as_flattened().to_vec())
            .unwrap_or_default()
    }

    pub fn living_sea_level_curve(&self) -> Vec<f32> {
        let Some(cur) = &self.living.current else {
            return vec![];
        };
        cur.sea_level_curve.as_flattened().to_vec()
    }

    pub fn living_keyframe_bytes(&self, frame_idx: u32) -> Vec<u8> {
        self.living
            .current
            .as_ref()
            .map(|c| c.keyframe_bytes(frame_idx as usize).to_vec())
            .unwrap_or_default()
    }

    pub fn living_corridors(&self, frame_idx: u32, max_segs: u32) -> Vec<f32> {
        let Some(cur) = &self.living.current else {
            return vec![];
        };
        let segs = cur.corridors_for_frame(frame_idx as usize, max_segs as usize);
        let mut out = Vec::with_capacity(segs.len() * 8);
        for s in segs {
            let a = cur.positions[s.a_node as usize];
            let b = cur.positions[s.b_node as usize];
            out.extend([
                a.0 as f32,
                a.2 as f32,
                -a.1 as f32,
                b.0 as f32,
                b.2 as f32,
                -b.1 as f32,
                s.flux_norm,
                s.kind as f32,
            ]);
        }
        out
    }

    pub fn living_price_field(&self, frame_idx: u32, material_id: u8) -> Vec<f32> {
        self.living
            .current
            .as_ref()
            .map(|c| c.price_field(frame_idx as usize, material_id))
            .unwrap_or_default()
    }

    pub fn living_pin_baseline(&mut self) -> Result<String, String> {
        self.living.pin_baseline()
    }

    pub fn living_clear_baseline(&mut self) {
        self.living.clear_baseline();
    }

    pub fn living_diff_overlay(&mut self, alt_cfg_json: &str) -> Result<Vec<f32>, String> {
        if self.engine.completed < 4 {
            return Err("Complete Stages 1-4 before diffing Living World".into());
        }
        let cfg = LivingWorldConfig::parse_or_default(alt_cfg_json)?;
        let view = V7MacroView::new(
            &self.engine.world,
            &self.engine.planet,
            cfg.evolution.macro_k,
        );
        let (overlay, _) = self.living.compute_diff(&view, cfg)?;
        Ok(overlay)
    }

    pub fn living_diff_summary(&self) -> String {
        self.living
            .last_diff_summary
            .as_ref()
            .and_then(|s| serde_json::to_string(s).ok())
            .unwrap_or_default()
    }

    pub fn living_center_detail(
        &mut self,
        lat: f64,
        lon: f64,
        radius_m: f64,
    ) -> Result<Vec<u8>, String> {
        let detail = self.living.solve_center_detail(
            &self.engine.world,
            &self.engine.planet,
            &mut self.engine.cache,
            lat,
            lon,
            radius_m,
        )?;
        Ok(detail.bundle.encode())
    }

    pub fn living_export_mapdoc(
        &mut self,
        lat: f64,
        lon: f64,
        span_m: f64,
    ) -> Result<String, String> {
        self.living.export_mapdoc_v2(
            &self.engine.world,
            &self.engine.planet,
            &mut self.engine.cache,
            lat,
            lon,
            span_m,
        )
    }

    pub fn living_export_colliders(
        &mut self,
        lat: f64,
        lon: f64,
        span_m: f64,
    ) -> Result<String, String> {
        self.living.export_colliders_v1(
            &self.engine.world,
            &self.engine.planet,
            &mut self.engine.cache,
            lat,
            lon,
            span_m,
        )
    }
}
