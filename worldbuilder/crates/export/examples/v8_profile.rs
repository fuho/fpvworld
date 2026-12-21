//! Full end-to-end V8 native profiler across Disk, Global (k=7->8, 100 frames),
//! Continental, Regional, Mesoscale, and Local stages.
//! Run with: `WB_PROFILE=1 cargo run --release -p planet-export --example v8_profile`
use planet_core::World;
use planet_export::Engine;
use planet_solvers::{disk, prof, Planet, GLOBAL};
use std::time::Instant;

fn main() {
    let t_total = Instant::now();
    let seed = std::env::var("SEED").unwrap_or_else(|_| "atlas".into());
    let mut w = World::parse(r#"{"schema_version":3,"master_seed":"atlas"}"#).unwrap();
    w.master_seed = seed.clone();
    let threads = std::env::var("RAYON_NUM_THREADS").unwrap_or_else(|_| "default".into());
    println!("=== V8 Full-Resolution Profile (seed={seed}, RAYON_NUM_THREADS={threads}) ===");

    prof::reset();

    // Stage 0: Protoplanetary disk + frame packing
    let t0 = Instant::now();
    let sys = disk::simulate(&w);
    let frames_buf = sys.pack_frames();
    println!(
        "[Stage 0 disk]        {:>9.2} ms  (frames={}, floats={}, planets={})",
        t0.elapsed().as_secs_f64() * 1e3,
        sys.frames.len(),
        frames_buf.len(),
        sys.planets.len()
    );

    // Stages 1 & 2: Full-resolution global solver (k=7 -> k=8) with observer packing
    use std::sync::atomic::{AtomicUsize, Ordering};
    static OBS_FRAMES: AtomicUsize = AtomicUsize::new(0);
    static OBS_BYTES: AtomicUsize = AtomicUsize::new(0);
    fn obs(_p: &Planet, _myr: f64, data: &[u8]) {
        OBS_FRAMES.fetch_add(1, Ordering::Relaxed);
        OBS_BYTES.fetch_add(data.len(), Ordering::Relaxed);
    }
    OBS_FRAMES.store(0, Ordering::Relaxed);
    OBS_BYTES.store(0, Ordering::Relaxed);
    let mut p = Planet::new(&w, false);
    p.observer = Some(obs);
    let stage_names = ["tectonics", "geology", "climate", "drainage"];
    for (idx, pass) in GLOBAL.iter().enumerate() {
        let tp = Instant::now();
        (pass.solve)(&w, &mut p);
        println!(
            "[Global pass {idx} {:<9}] {:>9.2} ms",
            stage_names[idx],
            tp.elapsed().as_secs_f64() * 1e3
        );
    }
    p.observer = None;
    let observed_frames = OBS_FRAMES.load(Ordering::Relaxed);
    let observed_bytes = OBS_BYTES.load(Ordering::Relaxed);
    println!(
        "  observer packed: {observed_frames} frames ({:.2} MB raw), final mesh n={}",
        observed_bytes as f64 / (1024.0 * 1024.0),
        p.mesh.p.len()
    );
    // Bit-exact parity fingerprint (FNV-1a 64-bit) over final mesh elevation and plate labels.
    let mut z_hash: u64 = 0xcbf2_9ce4_8422_2325;
    let mut plate_hash: u64 = 0xcbf2_9ce4_8422_2325;
    let mut z_min = f32::INFINITY;
    let mut z_max = f32::NEG_INFINITY;
    let mut land = 0usize;
    let sea = p.water.level_m;
    for (&zv, &pl) in p.z.iter().zip(&p.plate) {
        z_hash ^= zv.to_bits() as u64;
        z_hash = z_hash.wrapping_mul(0x0100_0000_01b3);
        plate_hash ^= pl as u64;
        plate_hash = plate_hash.wrapping_mul(0x0100_0000_01b3);
        if zv < z_min {
            z_min = zv;
        }
        if zv > z_max {
            z_max = zv;
        }
        if zv > 0. {
            land += 1;
        }
    }
    let water_res = (p.water.accounted_m3() - p.water.total_m3).abs() / p.water.total_m3.max(1.);
    println!(
        "  parity: z_hash={z_hash:016x} plate_hash={plate_hash:016x} sea={sea:.2}m z=[{z_min:.1},{z_max:.1}]m land={:.2}% water_res={water_res:.2e}",
        100.0 * land as f64 / p.z.len() as f64
    );

    let global_ns = t_total.elapsed().as_nanos();
    println!(
        "\nGlobal total (Stage 0 + passes 0..4): {:.2} s",
        global_ns as f64 / 1e9
    );
    prof::report(global_ns);

    let with_stripes = std::env::args().any(|a| a == "--with-stripes");
    if !with_stripes {
        return;
    }

    // Stages 3-6: Local/regional stripe extraction via Engine (64x64 preview window)
    let mut engine = Engine::new(w, false);
    engine.planet = p;
    if let Some((a, b, _, _)) = engine.planet.reaches.iter().copied().find(|(a, b, q, st)| {
        *q > 500. && *st == 0. && {
            let m = (*a + *b).unit();
            let (tri, _) = engine.planet.mesh.locate(m);
            engine.planet.z[tri[0]] > 150.
        }
    }) {
        let [lat, lon] = (a + b).unit().ll();
        engine.world.extract.center_lat = lat;
        engine.world.extract.center_lon = lon;
    }
    for (step, label, span_m) in [
        (3u8, "Continental", 625_000.0),
        (4u8, "Regional", 80_000.0),
        (5u8, "Mesoscale", 10_000.0),
        (6u8, "Local", 1_000.0),
    ] {
        engine.world.extract.width_m = span_m;
        engine.world.extract.height_m = span_m;
        let ts = Instant::now();
        let rows = engine.stripe(step, 64, 64, 0, 64);
        println!(
            "[Stage {step} {:<11}] {:>9.2} ms  (64x64, {} samples)",
            label,
            ts.elapsed().as_secs_f64() * 1e3,
            rows.len()
        );
    }
}
