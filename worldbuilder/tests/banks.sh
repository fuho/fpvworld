#!/usr/bin/env bash
# Hold tectonics and the global drainage graph fixed across the V7.1 changes.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p target
work=$(mktemp -d "$PWD/target/banks.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
base=238bc51e6de645699762db638f5588605b46bd22
git archive "$base" -- Cargo.lock Cargo.toml crates examples | tar -xf - -C "$work"
source_dir=crates/solvers/src
cp tests/banks.rs "$work/crates/cli/examples/banks.rs"
variant=${1:-all}
if [[ "$variant" != baseline ]]; then
  cp "$source_dir/lakes.rs" "$work/$source_dir/"
fi
case "$variant" in
  baseline) ;;
  banks)
    # Adapt the one old call site to the new continuous lake interface.
    sed 's/value.v\[B\] -= (value.height() - storage.ceiling).max(0.);/value.v[B] += storage.bed(value.height()) - value.height();/' \
      "$work/$source_dir/tile.rs" > "$work/graded.rs"
    mv "$work/graded.rs" "$work/$source_dir/tile.rs"
    ;;
  relief) cp "$source_dir/tile.rs" "$work/$source_dir/" ;;
  all) cp "$source_dir/"{tile,terrain}.rs "$work/$source_dir/" ;;
  *) echo "Use baseline, banks, relief or all" >&2; exit 2 ;;
esac
# git archive restores commit timestamps. Mark the sources that can
# change between variants so Cargo cannot reuse a newer solver binary.
touch "$work/$source_dir/"{lakes,terrain,tile}.rs
export CARGO_TARGET_DIR="$PWD/target/banks-build"
cd "$work"
cargo run --locked --release -p planet-cli --example banks -- "$variant"
