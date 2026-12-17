use planet_core::*;
use planet_export::*;
use std::{
    fs,
    io::{Read, Seek, Write},
    path::Path,
};
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<_> = std::env::args().collect();
    if args.len() != 3 {
        return Err("Usage: planet-cli WORLD.json OUTPUT_DIRECTORY".into());
    }
    let w = World::parse(&fs::read_to_string(&args[1])?)?;
    let dir = Path::new(&args[2]);
    fs::create_dir(dir)?;
    let [width, height] = w.extract.grid();
    let mut engine = Engine::new(w, false);
    let mut stats = Stats::default();
    let mut files = vec![];
    for name in FILES {
        files.push(fs::File::create(dir.join(name))?)
    }
    for pass in &IDS[1..5] {
        let t = std::time::Instant::now();
        engine.advance();
        eprintln!("{pass} {:?}", t.elapsed());
    }
    for start in (0..height).step_by(128) {
        let now = std::time::Instant::now();
        let planes = engine.export(start, 128.min(height - start), &mut stats);
        let mut offsets = [0; 3];
        for (plane, (_, _, stride, index)) in planes.iter().zip(PLANES) {
            let file = &mut files[index];
            file.seek(std::io::SeekFrom::Start(
                (offsets[index] + start * width * stride) as u64,
            ))?;
            file.write_all(plane)?;
            offsets[index] += height * width * stride;
        }
        eprintln!(
            "Row {start}/{height} {:?} tiles {:?}",
            now.elapsed(),
            engine.cache.misses
        );
    }
    let mut hashes = vec![];
    for name in FILES {
        let mut f = fs::File::open(dir.join(name))?;
        let mut h = blake3::Hasher::new();
        let mut buf = vec![0; 65536];
        loop {
            let n = f.read(&mut buf)?;
            if n == 0 {
                break;
            }
            h.update(&buf[..n]);
        }
        hashes.push(h.finalize().to_hex().to_string())
    }
    for (name, v) in [
        ("manifest.json", engine.manifest(&stats, &hashes)),
        (
            "hydrology_vectors.geojson",
            stats.vectors.geojson(&engine.frame(), &engine.planet),
        ),
        (
            "sparse_3d_volumes.json",
            serde_json::json!({"version":1,"volumes":[]}),
        ),
    ] {
        fs::write(dir.join(name), serde_json::to_string_pretty(&v)?)?;
    }
    Ok(())
}
