#!/usr/bin/env bash
# Run the pinned geography without checking out another branch or opening a report.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p target
reference=$(mktemp -d "$PWD/target/reference.XXXXXXXX")
trap 'rm -rf -- "$reference"' EXIT
git -C .. archive 6105c91811d387d5d7b43d71121ecc00219864a6:worldbuilder-v5 | tar -xf - -C "$reference"
export CARGO_TARGET_DIR="$PWD/target/reference-build"
cd "$reference"
cargo test --release -p planet-export --test shore --test terrain --test continuity --no-fail-fast -- --ignored --nocapture --test-threads=2
