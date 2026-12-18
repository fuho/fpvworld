# Reproduce the 5.3 baseline and record a later result

[Findings and priorities](README.md) · [River evidence](rivers.md) · [Relief and fire](terrain.md)

## Identity and scope

Work in the `worldbuilder-v5` directory of the `codex/worldbuilder-v5` worktree. The base commit was `a94ca4f91f89e17016fff2184682d352eec9b4bd` with uncommitted changes. The commit alone cannot reproduce the experiment. [cases.json](cases.json) records SHA-256 fingerprints of the solver, UI, Observatory and built WASM files present during the audit. They identify content and do not archive a dirty checkout. #1 lacks capture build metadata. The other reports identify this base with a dirty suffix. None of those labels proves a byte-identical build.

The manifest contains the input worlds, focus chain, original camera, viewport, display options, domain, geographic stroke, saved samples and complete stage and orbit keys. SHA-256 fields identify the original report JSON and JPEG objects held by Observatory. `strokeLatLon` is a list of latitude/longitude pairs for successful picks only. The stripped manifest is for analysis, not for importing as a wand report. For a complete replay retain Observatory's database and content store together. The [workbook guide](../../README.md) describes backup with the service stopped.

All ten CLI replay stage keys matched. Nine comparisons displayed 0.00% of pixels changed by more than 24/255 in at least one component, rounded to two decimals. #1 has ink and no known cloud time. Its original thread records 106 matching geographic picks. Matching keys identify inputs at a stage. The keys omit part of the visual and spatial context, and pixel comparisons alone cannot validate physics.

## Replay in Observatory

Start `npm run dev` on loopback port 4515. In a second terminal in the same V5 directory run the commands below. The original IDs apply to this local database. Membership can grow, so use individual case IDs for an exact baseline.

```sh
npm run issues -- list
npm run issues -- show 8
for id in 1 3 4 5 6 7 10 11 12 13
do
  npm run issues -- check "$id"
done
```

Use `npm run issues -- download 13 /path/to/new-file.json` to retain a complete capture. Use a fresh filename. Keep encoded images out of log output. The original local activity is indexed below.

| Investigation | Evidence events |
|---|---|
| [#2](http://127.0.0.1:4515/?issue=2) | 17–18 coasts, 32 inland |
| [#8](http://127.0.0.1:4515/?issue=8) | 19–21 drainage and depth, 29 sequence, 39–41 new rivers and seam |
| [#9](http://127.0.0.1:4515/?issue=9) | 22 original fire comparison, 42 second seed |

## Independent native checks

The standalone [probe](probe.rs) reads the local Rust crates and [capture manifest](cases.json). It checks the #13 seam with two request orders and three apron sizes, samples the Regional staircase before erosion, reads #11 and #13 at the saved locations, repeats the #11 grade and fire intervention and runs the #7 depth matrix. The broader coast, ridge, mask and donor measurements are documented separately. This example stays outside the simulator build. It needs a Rust toolchain and cached dependencies for the offline build. The baseline used Apple Silicon, Rust 1.100.1 and Node 26.15.0.

Run from the V5 directory with Bash or Zsh. The build and new output stay in a fresh temporary directory. `diff` exits with status 1 when values change. Review changes against the proposed physical checks before updating any reference.

```sh
(
set -eu
dir=$(mktemp -d)
cp docs/terrain-5.3/{probe.rs,cases.json} "$dir/"
cp Cargo.lock "$dir/"
cat > "$dir/Cargo.toml" <<EOF
[package]
name = "terrain-audit"
version = "0.1.0"
edition = "2021"
[[bin]]
name = "terrain-audit"
path = "probe.rs"
[dependencies]
planet-core = {path = "$PWD/crates/core"}
planet-export = {path = "$PWD/crates/export"}
planet-solvers = {path = "$PWD/crates/solvers"}
planet-topology = {path = "$PWD/crates/topology"}
serde_json = "1"
EOF
echo "$dir"
cargo run --release --offline --quiet --manifest-path "$dir/Cargo.toml" > "$dir/observed.txt"
diff -u docs/terrain-5.3/observed.txt "$dir/observed.txt"
)
```

[observed.txt](observed.txt) is the measured diagnostic output. It includes known failures. In the seam rows x and y are face-wide indices, `owner` identifies the tile interior, and `guide` is inherited discharge. Bed and water depth are metres, Q is m³/s. The probe assumes the 5.3 face layout and cell indices. On a topology change first project the retained geographic locations onto the new lattice. Report when a previously measured channel has moved.

## Comparing a candidate fix

1. Save the revision, dirty state, relevant file hashes, solver IDs and cache namespace. Pin the same world and domain. Record the active simulation tier, actual model spacing, screen grid, epoch count, camera and time. A changed input or cache key is a reason to explain the comparison.
2. Compare the first stage that differs, then its descendants. With a moving channel, use both fixed geographic points and a matched reach or catchment. Check feature connectivity, cross-section, total storage and flux before comparing colours.
3. For fixed inputs and solver versions, repeat with cold and warm caches, both tile orders, overlapping rotated footprints, face seams, native and single/threaded WASM. Compare like-for-like numeric outputs. For different spacings compare resampled physical fields, convergence and conservation. Record any tolerances and their units before accepting the change.
4. Keep the original evidence. Add a new dated entry with before/after figures, measurements and counterexamples. Link the revision and remaining uncertainty to the relevant investigation. Use Observatory review only after an actual fix. Fuho verifies and closes cases individually.

| Date | Revision and scope | Evidence | Decision |
|---|---|---|---|
| 2026-12-17 | 5.3 dirty, #1 and #3–7 | Coasts, trunk, junction, fire and depth experiments | Baseline, no fix |
| 2026-12-18 | Same base, #10–13 | Inland control, second fire seed, slope, staircase and tile overlap | Expanded baseline, no fix |

