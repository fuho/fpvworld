# Reproducing the diagnostics

Run commands in `worldbuilder`. The probes use the release solver. Keep the two experimental patches in separate disposable copies of the Rust workspace. Neither patch is part of the production solver. Native tools need Rust, Python 3 and NumPy. Reading the reference grid also needs Rasterio.

## Global comparison

Use the [GMT Earth Relief](https://www.generic-mapping-tools.org/remote-datasets/earth-relief.html) gridline registered 10 arc-minute product. The survey used the [Oceania mirror](https://oceania.generic-mapping-tools.org/server/earth/earth_relief/earth_relief_10m_g.grd) SRTM15+ v2.7 grid, 52.4 km full-width filter, scale 0.5. See [Tozer et al.](https://doi.org/10.1029/2019EA000658). Track the version if the mirror changes. Rasterio returns north first. Apply the scale exactly once.

```sh
mkdir -p artifacts/science/global artifacts/science/final artifacts/science/nostretch
curl --fail --output artifacts/science/earth.grd https://oceania.generic-mapping-tools.org/server/earth/earth_relief/earth_relief_10m_g.grd
python3 - <<'PY'
import rasterio
with rasterio.open("artifacts/science/earth.grd") as d:
    assert d.shape == (1081,2161)
    (d.read(1).astype('<f4') * d.scales[0] + d.offsets[0]).astype('<f4').tofile("artifacts/science/earth.raw")
PY
cargo build --release -p planet-export --example planet_stats
target/release/examples/planet_stats --earth artifacts/science/earth.raw > artifacts/science/global/earth.json
target/release/examples/planet_stats examples/river.json > artifacts/science/final/0.json
for i in $(seq 1 32)
do
  target/release/examples/planet_stats "$i" > "artifacts/science/final/$i.json"
done
```

`0.json` uses the bundled Atlas recipe. Its global metrics also match the browser's default Atlas. Integers 1–32 select the [fixed survey order](../plates/seeds.txt) with just the 1 Gyr override in schema 3. Other paths accept normal JSON recipes. `planet_stats` bilinearly samples the Earth grid at the same k=8 vertex locations. It uses 6,371 km for Earth and the generated radius for each world.

In a **disposable copy**, apply `patch -p1 < docs/diagnostics/nostretch.patch`. Build and repeat the Atlas and integer runs, writing to `nostretch` in place of `final`. Bring that directory back under `artifacts/science`. Then run `python3 docs/diagnostics/survey.py artifacts/science > docs/diagnostics/global.csv`. The archived no-stretch run predates extra crust and lake-level fields. Blank cells mark missing measurements. The original, unchanged runs were repeated with the final panel code.

To test necks, follow the [Plates reproduction steps](../plates/README.md#reproduce) for the revised k=7 snapshots, then run

```sh
python3 docs/diagnostics/bridges.py artifacts/plates-revised artifacts/science/earth.raw > docs/diagnostics/bridges.csv
```

Each rim pass removes every land cell that touches the sea, simultaneously. Shares are normalized by surviving land. Raising the threshold to +200 m is a separate mask test with no additional erosion or water solve. The archived survey stores integer heights and crust thickness. It samples before the finer drainage solve and counts coast edges equally. The panel instead estimates coast length by summing dual-edge lengths at k=8.

## Origin

```sh
cargo build --release -p planet-solvers --example origin_probe
for i in 1 14 29
do
  target/release/examples/origin_probe "$i" > "artifacts/science/fixed-$i.csv"
done
for age in 0 0.02 0.1
do
  printf '{"schema_version":3,"master_seed":"atlas","overrides":{"planet.age_gyr":%s}}\n' "$age" > "artifacts/science/age-$age.json"
  target/release/examples/planet_stats "artifacts/science/age-$age.json" > "artifacts/science/young-$age.json"
done
```

The rows of [origin.csv](origin.csv) concatenate the three probe outputs in that order. Each comparison preserves the derived controls and the schedule of mantle integration. `none` zeroes impact relief, weakness and heat delivery together. It leaves the nominal starting ocean fraction fixed. The resulting volume may differ because the initial bathymetry changes. Plate label changes include renumbering.

## Terrain

In another **disposable copy**, run the following. The display variants write into the same folder and use distinct filenames. Allow about 1 GB of disk space. The Rust probe writes six little-endian floats per sample, in order of total elevation, bedrock, sediment, organic layer, water and discharge.

```sh
patch -p1 < docs/diagnostics/rough.patch
cp docs/diagnostics/rough.rs crates/export/examples/rough.rs
cargo build --release -p planet-export --example rough
mkdir -p maps
target/release/examples/rough
python3 docs/diagnostics/roughness.py maps > docs/diagnostics/rough.csv
mv maps native-maps
mkdir maps
for probe in display summit ice repeat deposition
do
  target/release/examples/rough "$probe"
done
python3 docs/diagnostics/roughness.py maps display > docs/diagnostics/display.csv
python3 docs/diagnostics/profile.py maps > docs/diagnostics/profile.svg
```

The first set uses 192² samples at nominal grid spacing, on the Atlas recipe in `examples/river.json`. The display set uses schema 3 Atlas at the browser dimensions. Plain, hill and high are median-elevation candidates in three bands with dry neighbours. Bank is the default extract. The peak sites are the rounded positions from Rankings. Each case clears the tile cache. Each mode changes only the named terms.

| Mode | Change |
| --- | --- |
| base | Normal solver |
| no_grain | Disable fine bed relief and mesoscale spurs from stage 4 onward |
| fixed_hardness | Set hardness to 0.7 in the fine noise amplitude only |
| no_burn | Remove the discharge-linked fine elevation subtraction |
| no_process | Skip solver passes at stages 4 and 5, keeping separate channel carving |
| no_channels | Skip the separate stage 4 channel pass |
| no_regional | Skip the regional solver, retaining parent sampling and separate channels |
| no_quarry | Skip regional glacial excavation and its deposits |
| limited_flux | Limit ice flow per edge to 12% of the ice surface height difference |
| no_talus | Disable the mesoscale slope-excess transfer |
| path | Divide glacial load among traversed cells when the path moves |
| uniform | Redistribute interior till volume uniformly over the tile as a diagnostic |
| export_till | Keep excavation and discard fresh till, deliberately breaking the local mass budget |

The 4- and 16-cell residuals use the same stencil at a larger radius. Quantiles in Python interpolate between samples. The panel chooses the lower order statistic. These differences are usually below displayed precision. Grades are percentages of rise over run, so 100% corresponds to 45°.

## Verification

Run `cargo test -p planet-export --lib` and `npm run build`. With the local Vite server running, `node tests/statistics.mjs` checks the final solve, the Origin shortcut, synthetic slopes, JSON output, ranked locations, narrow screens and Mesoscale. Set `WB_URL` to override the default loopback URL.
