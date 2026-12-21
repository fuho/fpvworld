// The solver runs in a dedicated worker. Rendering observations are kept
// separate from solver state and never participate in a cache key.
use planet_export::{Engine, Frame};
use planet_solvers::{Planet, TileData};

use std::cell::RefCell;
use wasm_bindgen::prelude::*;
#[wasm_bindgen(
    inline_js = "export function due(){return globalThis.frameDue?.()??false} export function frame(s,k,w,h,a){globalThis.tileFrame?.(s,k,w,h,a.slice())} export function orbit(y,w,a,b,c,d){globalThis.orbitFrame?.(y,w,a.slice(),b.slice(),c.slice(),d.slice())}"
)]
extern "C" {
    fn due() -> bool;
    fn frame(stage: u8, k: usize, w: usize, h: usize, data: &[f32]);
    fn orbit(year: f64, budget: &str, data: &[u8], points: &[f32], tri: &[u32], plumes: &[f32]);
}
struct Snapshot {
    f: Frame,
    w: usize,
    h: usize,
    vertices: Vec<f32>,
    level: Vec<(u8, u8)>,
    target: u8,
    indices: Vec<(usize, usize)>,
    history: Vec<Vec<f32>>,
}
thread_local! {static ACTIVE:RefCell<Option<Snapshot>>=const{RefCell::new(None)};}
pub fn begin(engine: &mut Engine, width: usize, height: usize, target: u8) {
    let w = width.min(128);
    let h = height.min(128);
    let f = engine.frame();
    let mut vertices = vec![0.; 16 * w * h];
    let p = &engine.planet;
    for (i, pixel) in vertices.as_chunks_mut::<16>().0.iter_mut().enumerate() {
        let pt = f.pixel((i % w) as f64, (i / w) as f64, w, h);
        let (tri, wt) = p.mesh.locate(pt);
        let (fold, province) = p.fold_at(pt, tri, wt);
        for k in 0..3 {
            pixel[15] += p.z[tri[k]] * wt[k] as f32;
            pixel[14] += p.temp[tri[k]] * wt[k] as f32;
        }
        pixel[0] = pixel[15];
        pixel[12] = fold as f32;
        pixel[13] = province as f32;
    }
    ACTIVE.with(|a| {
        *a.borrow_mut() = Some(Snapshot {
            f,
            target,
            indices: vec![],
            history: vec![],
            w,
            h,
            vertices,
            level: vec![(0, 0); w * h],
        })
    });
    engine.cache.observer = Some(observe);
}
pub fn end(engine: &mut Engine) {
    engine.cache.observer = None;
    engine.cache.parent_observer = None;
    engine.cache.replay = None;
    ACTIVE.with(|a| {
        if let Some(s) = a.borrow_mut().take() {
            for (i, data) in s.history.iter().enumerate() {
                frame(s.target, 1000 + i, s.w, s.h, data)
            }
            if !s.history.is_empty() {
                frame(
                    s.target,
                    1000 + s.history.len(),
                    s.w,
                    s.h,
                    &vec![0.; s.w * s.h * 4],
                );
            }
        }
    });
}
fn observe(stage: u8, step: usize, t: &TileData) {
    publish(stage, step, t, true);
}
pub fn observe_parent(stage: u8, step: usize, t: &TileData) {
    publish(stage, step, t, false);
}
fn publish(stage: u8, step: usize, t: &TileData, record: bool) {
    let emit = due();
    if !record && !emit {
        return;
    }

    ACTIVE.with(|a| {
        let mut active = a.borrow_mut();
        let Some(s) = active.as_mut() else { return };
        if record && stage == s.target && stage >= 2 {
            if step == 0 {
                s.indices.clear();
                for i in 0..s.w * s.h {
                    let pt = s.f.pixel((i % s.w) as f64, (i / s.w) as f64, s.w, s.h);
                    let (id, x, y) = s.f.cube.at(pt, t.id.level);
                    if id != t.id {
                        continue;
                    }
                    let col = ((x * t.n as f64) as usize).min(t.n - 1) + t.apron;
                    let row = ((y * t.n as f64) as usize).min(t.n - 1) + t.apron;
                    s.indices.push((i * 4, row * t.side + col));
                }
            }
            // Store deltas relative to this tile's final state, preserving
            // high frequency detail in the full-size displacement texture.
            if step == usize::MAX {
                for data in &mut s.history {
                    for &(i, j) in &s.indices {
                        data[i] -= t.z(j);
                        data[i + 1] -= t.values[3][j];
                        data[i + 2] -= t.values[2][j];
                        data[i + 3] -= t.values[9][j];
                    }
                }
            } else {
                while s.history.len() <= step {
                    s.history.push(vec![0.; s.w * s.h * 4]);
                }
                for &(i, j) in &s.indices {
                    s.history[step][i..i + 4].copy_from_slice(&[
                        t.z(j),
                        t.values[3][j],
                        t.values[2][j],
                        t.values[9][j],
                    ]);
                }
            }
        }
        if !emit && step != usize::MAX {
            return;
        }
        let mut visible = false;
        for (i, pixel) in s.vertices.as_chunks_mut::<16>().0.iter_mut().enumerate() {
            if s.level[i] > (stage, t.id.level) {
                continue;
            }
            let pt = s.f.pixel((i % s.w) as f64, (i / s.w) as f64, s.w, s.h);
            let (id, x, y) = s.f.cube.at(pt, t.id.level);
            if id != t.id {
                continue;
            }
            let ix = ((x * t.n as f64) as usize).min(t.n - 1) + t.apron;
            let iy = ((y * t.n as f64) as usize).min(t.n - 1) + t.apron;
            let val = t.sample(iy * t.side + ix);
            pixel[..10].copy_from_slice(&val.v);
            pixel[10] = val.rock as f32;
            pixel[11] = val.flags as f32;
            pixel[15] = val.height();
            s.level[i] = (stage, t.id.level);
            visible = true;
        }
        if visible && emit {
            frame(
                stage,
                if step == usize::MAX { 0 } else { step },
                s.w,
                s.h,
                &s.vertices,
            )
        }
    })
}
pub fn tectonic(t: &Planet, year: f64, data: &[u8]) {
    let mut meta = serde_json::to_value(t.water).unwrap();
    meta["spin_per_myr"] = t.spin_per_myr.into();
    meta["continental_km3"] = t.continental_km3.into();
    meta["environment"] = serde_json::json!(&t.environment);
    meta["cover"] = t.history.cover.into();
    meta["runoff"] = t.history.runoff_m3_s.into();
    meta["mantle"] = serde_json::json!(&t.thermal);
    meta["heat"] = t.history.mantle.heat.into();
    meta["rms"] = t.history.mantle.rms_mm_yr.into();
    if year == 0. {
        meta["formation"] = serde_json::json!(&t.cooling_layers);
    }
    meta["flux"] = t.epoch[0].into();
    meta["mean_temp_c"] = t.epoch[1].into();
    meta["melt_frac"] = t.melt_frac.into();
    meta["liquid_frac"] = t.liquid_frac.into();
    meta["core_progress"] = t.core_progress.into();
    meta["plate_mobility"] = t.plate_mobility.into();
    meta["regime"] = t.tectonic_regime.into();
    meta["surface_temp_c"] = t.surface_temp_c.into();
    meta["impacts_so_far"] = t.impacts_so_far.into();
    meta["craton_area_frac"] = t.history.craton_area_frac.into();
    if let Some((pt, rad, hit_myr)) = t.last_strike {
        meta["last_strike_point"] = pt.into();
        meta["last_strike_radius"] = rad.into();
        meta["last_strike_myr"] = hit_myr.into();
    }
    // Express the instantaneous Euler poles in the same basis as the globe.
    // These are renderer observations only, never inputs to the solver.
    meta["vent_phase"] = serde_json::json!(&t.vent_phase);
    meta["poles"] = serde_json::json!(t
        .plates
        .iter()
        .map(|p| [p.omega.0 as f32, p.omega.2 as f32, -p.omega.1 as f32])
        .collect::<Vec<_>>());
    let budget = meta.to_string();
    if year == 0. {
        let points: Vec<_> = t
            .mesh
            .p
            .iter()
            .flat_map(|p| [p.0 as f32, p.2 as f32, -p.1 as f32])
            .collect();
        let plumes: Vec<_> = t
            .hotspots
            .iter()
            .flat_map(|p| [p.0 as f32, p.2 as f32, -p.1 as f32])
            .collect();
        orbit(
            year,
            &budget,
            data,
            &points,
            t.mesh.tris().as_flattened(),
            &plumes,
        );
    } else {
        orbit(year, &budget, data, &[], &[], &[]);
    }
}
