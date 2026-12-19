// Standalone documentation example. See README.md for the temporary Cargo manifest.
// No code in the workbook imports this file. Read only the native solver's public outputs.
use planet_core::World;
use planet_export::Engine;
use planet_solvers::{Cache, Sample, TileData, BIO, FLOW, WATER};
use planet_topology::TileId;
use serde_json::Value;

fn observe(stage: u8, step: usize, t: &TileData) {
    let id = t.id;
    if id.face != 3 {
        return;
    }
    let print_cell = |x: usize, y: usize, label: &str| {
        let u = x as isize - (id.tx as usize * t.n) as isize;
        let v = y as isize - (id.ty as usize * t.n) as isize;
        let own = (0..t.n as isize).contains(&u) && (0..t.n as isize).contains(&v);
        let i = (v + t.apron as isize) as usize * t.side + (u + t.apron as isize) as usize;
        println!(
            "{label} tx={} apron={} ({x},{y}) owner={own} z={:.3} depth={:.3} Q={:.4} guide={:.4}",
            id.tx,
            t.apron,
            t.z(i),
            t.values[WATER][i],
            t.values[FLOW][i],
            t.guide[i]
        );
    };
    if stage == 2
        && step == usize::MAX
        && id.level == 4
        && id.ty == 7
        && [4, 5].contains(&id.tx)
        && t.n == 512
    {
        for (x, y) in [(2559, 4069), (2560, 4068)] {
            print_cell(x, y, "seam")
        }
        if id.tx == 4 {
            for (x, y) in [(2548, 4070), (2549, 4071)] {
                print_cell(x, y, "Continental")
            }
        }
    }
    if stage == 3 && step == 0 && id.level == 7 && id.tx == 39 && id.ty == 63 && t.n == 512 {
        for y in 32566..=32570 {
            for x in 20388..=20391 {
                let i = (y % 512 + t.apron) * t.side + x % 512 + t.apron;
                if t.guide[i] > 0. {
                    print_cell(x, y, "Regional")
                }
            }
        }
    }
}
fn median(mut v: Vec<f32>) -> f32 {
    if v.is_empty() {
        return f32::NAN;
    }
    v.sort_unstable_by(f32::total_cmp);
    (v[(v.len() - 1) / 2] + v[v.len() / 2]) * 0.5
}
fn section(a: &[Sample], x: usize) -> (f32, f32) {
    let mut rows = vec![];
    let mut stages = vec![];
    for y in 0..881 {
        let s = a[y * 896 + x];
        if s.v[WATER] > 0.1 && s.v[FLOW] > 20. {
            rows.push(y as f32);
            stages.push(s.height() + s.v[WATER]);
        }
    }
    (median(rows), median(stages))
}
fn main() {
    let captures: Value = serde_json::from_str(include_str!("cases.json")).unwrap();
    for id in ["13", "11", "7"] {
        let case = &captures["reports"][id];
        let w = World::parse(&case["world"].to_string()).unwrap();
        let mut e = Engine::new(w, false);
        for _ in 0..4 {
            e.advance()
        }
        println!("case {id}");
        if id == "13" {
            for (order, apron) in [([4, 5], 0.), ([5, 4], 0.), ([4, 5], 64.), ([4, 5], 112.)] {
                e.cache = Cache::default();
                e.cache.observer = Some(observe);
                if apron != 0. {
                    e.world
                        .overrides
                        .insert("topology.apron_radius_px".into(), apron);
                }
                for tx in order {
                    e.cache.tile(
                        &e.world,
                        &e.planet,
                        2,
                        TileId {
                            face: 3,
                            level: 4,
                            tx,
                            ty: 7,
                        },
                    );
                }
            }
            e.world.overrides.remove("topology.apron_radius_px");
            e.cache = Cache::default();
            e.cache.observer = Some(observe);
        }
        if id == "7" {
            for (strip, epochs) in [(true, 8), (true, 25), (false, 8), (false, 25)] {
                e.cache.interactive = strip;
                e.world.overrides.remove("detail.epoch_count");
                if epochs == 8 {
                    e.world.overrides.insert("detail.epoch_count".into(), 8.);
                }
                let s = e.stripe(5, 671, 896, 235, 1)[282];
                println!(
                    "strip={strip} epochs={epochs} z={:.3} depth={:.3}",
                    s.height(),
                    s.v[WATER]
                );
            }
            continue;
        }
        let a = e.stripe(5, 896, 881, 0, 881);
        for p in case["samples"].as_array().unwrap() {
            let x = p["x"].as_u64().unwrap() as usize;
            let y = p["y"].as_u64().unwrap() as usize;
            let s = a[y * 896 + x];
            println!(
                "sample ({x},{y}) z={:.1} recorded={} depth={:.3} Q={:.2}",
                s.height(),
                p["elevation_m"],
                s.v[WATER],
                s.v[FLOW]
            );
        }
        if id == "11" {
            let mut length = 0.0_f32;
            let start = section(&a, 100);
            let mut prev = start;
            for x in (140..=860).step_by(40) {
                let p = section(&a, x);
                length += (40.0_f32 * 1287. / 896.).hypot((p.0 - prev.0) * 1266. / 881.);
                prev = p;
            }
            println!(
                "length={length:.2} drop={:.3} grade={:.3}%",
                start.1 - prev.1,
                100. * (start.1 - prev.1) / length
            );
            e.world.overrides.insert("detail.wildfire_freq".into(), 0.);
            let b = e.stripe(5, 896, 881, 0, 881);
            let mut eligible = 0;
            let mut restored = 0;
            for (s, t) in a.iter().zip(&b) {
                if s.v[WATER] < 0.01 && t.v[WATER] < 0.01 && s.v[BIO] <= 0.01 {
                    eligible += 1;
                    if t.v[BIO] > 0.2 {
                        restored += 1
                    }
                }
            }
            println!("dry and near-bare={eligible} above 0.2 with fire off={restored}");
        }
    }
}
