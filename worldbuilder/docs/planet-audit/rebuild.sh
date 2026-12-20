#!/bin/sh
# Run from worldbuilder. Use JOBS=2 for machines with limited memory.
set -eu
test -s artifacts/science/earth.raw || {
    echo 'Prepare artifacts/science/earth.raw using docs/diagnostics/REPRODUCE.md first.' >&2
    exit 1
}
dir=docs/planet-audit
out=artifacts/planet-audit
mkdir -p "$out"
cargo build --release --locked --offline -p planet-export --example planet_audit --example planet_stats --example audit_detail
target/release/examples/planet_stats --earth artifacts/science/earth.raw > "$out/earth.json"
(cd "$out" && ../../target/release/examples/planet_audit --lookup)
python3 -B "$dir/run.py" --jobs "${JOBS:-5}"
python3 -B "$dir/detail.py"
python3 -B "$dir/detail.py" follow
python3 -B "$dir/rivers.py"
python3 -B "$dir/measure.py"
python3 -B "$dir/controls.py"
python3 -B "$dir/atlas.py"
python3 -B "$dir/verify.py"
