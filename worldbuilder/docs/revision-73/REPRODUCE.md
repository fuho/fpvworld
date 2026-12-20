# Reproduce the 7.3 checks

Work in `worldbuilder`. Use Rust release builds, Python 3, NumPy and Pillow. Use independent build directories when compiling another revision. An overlapping build can replace Rust dependencies while rustdoc is still running.

## Final statistics and constant water

```sh
mkdir -p artifacts/fixes/final artifacts/fixes/mass
cargo build --release -p planet-export --example planet_stats
target/release/examples/planet_stats examples/river.json > artifacts/fixes/final/0.json
for i in $(seq 1 32)
do
  target/release/examples/planet_stats "$i" > "artifacts/fixes/final/$i.json"
done
```

In a disposable copy of the same workspace, apply `patch -p1 < docs/revision-73/fixed-water.patch`. Build the example again in that copy, then use its executable for the next block. Run this from the unpatched directory with `CONTROL` set to the absolute path to the patched executable. The archived results use seeds 1, 2, 3, 14 and 29. Each old depth multiplier run starts with exactly the inventory of its corresponding unmodified run.

```sh
for i in 1 2 3 14 29
do
  volume=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["water"]["total_km3"]*1e9)' "artifacts/fixes/final/$i.json")
  CONTROL_WATER_M3="$volume" "$CONTROL" "$i" > "artifacts/fixes/mass/$i.json"
done
python3 docs/revision-73/compare.py artifacts/fixes
```

The comparison script reads the 7.2 `final` rows in [global.csv](../diagnostics/global.csv) and writes `paired.csv` and `fixed-water.csv`. Atlas is the first row and excluded from medians. A row is paired by seed and age. Initial geography and the actual paths of impacts and plates can vary across generator versions.

## Dated maps

Use [the Earth grid preparation](../diagnostics/REPRODUCE.md) for `artifacts/science/earth.raw`. The 7.2 comparison images come from the [prior survey](../plates/README.md) at commit `19a2d12`. Keep them in `artifacts/plates-revised`. Use the same paths for both versions when opening the atlas later. Only the files beneath `docs` are tracked.

```sh
out=artifacts/fixes/maps
cargo build --release -p planet-solvers --example survey
target/release/examples/survey "$out" --projection
target/release/examples/survey "$out" > "$out/revised.csv"
python3 docs/diagnostics/bridges.py "$out" artifacts/science/earth.raw > docs/revision-73/bridges.csv
python3 docs/plates/render.py "$out" $(cat docs/plates/seeds.txt)
python3 docs/revision-73/atlas.py artifacts/plates-revised "$out"
```

Open `artifacts/fixes/maps/index.html` directly. The five layers are Surface, Elevation, Plates, Crust thickness and Seafloor age. The script verifies 800 maps per model and 160 new thumbnails. Values with an arrow compare 7.2 and 7.3. Other readings describe 7.3. Each map is a projection of the native Plates snapshot. Only the statistics survey above includes refined drainage.

## Glacial comparison

Use two disposable copies of the 7.2 workspace at `19a2d12`. Replace `crates/solvers/src/terrain.rs` in the second with the copy from `d0aef27`. Leave planet generation fixed. In both, copy the [terrain probe](../diagnostics/rough.rs) to `crates/export/examples/rough.rs`. For a base-only run, add `if mode != "base" { continue; }` before `std::env::set_var`. No diagnostic solver patch is needed. Run both `repeat` and `summit` to include the 1 km summit. Use a fresh maps directory for each variant.

```sh
mkdir -p maps
cargo run --release -p planet-export --example rough -- repeat
cargo run --release -p planet-export --example rough -- summit
python3 docs/diagnostics/roughness.py maps display
```

Run `python3 docs/diagnostics/profile.py OLD_MAPS NEW_MAPS > docs/revision-73/profile.svg` from the revised workspace using the two maps directories. The centre line uses row 384 of the 768² grid.

## Application

```sh
cargo test --release --workspace
npm run build
npm run dev
```

Against the development server, run `node tests/formation.mjs` and `node tests/statistics.mjs`. Set `WB_URL` when using another port. The first delays delivery of the actual first frame, checks handoff and imports three young Atlas recipes. The second checks the manual orbit, reduced motion, budgets, narrow layout, rankings, focus transfer and both interactive terrain scales. Legacy geographic fixtures marked ignored require their original generator or a separate replay.
