#!/bin/bash
set -eu
# Keep the worker scripts as ES modules so worker URLs also work in production.
bindgen="$(command -v wasm-bindgen || true)"
for base in "$HOME/Library/Caches" "$HOME/.cache"; do
  if [[ -z "$bindgen" && -x "$base/.wasm-pack/wasm-bindgen-cargo-install-0.2.122/wasm-bindgen" ]]; then
    bindgen="$base/.wasm-pack/wasm-bindgen-cargo-install-0.2.122/wasm-bindgen"
  fi
done
if [[ -z "$bindgen" ]]; then echo "Install wasm-bindgen-cli 0.2.122"; exit 1; fi
build() {
  local dir="public/$1"
  shift
  cargo build --locked --release --target wasm32-unknown-unknown -p planet-wasm "$@"
  "$bindgen" --target web --out-dir "$dir" target/wasm32-unknown-unknown/release/planet_wasm.wasm
}
build single
if [[ "${1:-}" != "--single" ]]; then
  export RUSTC_BOOTSTRAP=1
  export RUSTFLAGS='-C target-feature=+atomics,+bulk-memory,+mutable-globals -C link-arg=--max-memory=1932525568 -C link-arg=--shared-memory -C link-arg=--import-memory -C link-arg=--export=__wasm_init_tls -C link-arg=--export=__tls_size -C link-arg=--export=__tls_align -C link-arg=--export=__tls_base -C link-arg=--export=__heap_base'
  build threaded -Z build-std=std,panic_abort --features parallel
  node -e "const fs=require('node:fs');for(const d of fs.readdirSync('public/threaded/snippets')){const p='public/threaded/snippets/'+d+'/src/workerHelpers.js';if(fs.existsSync(p))fs.writeFileSync(p,fs.readFileSync(p,'utf8').replace(\"import('../../..')\",\"import('../../../planet_wasm.js')\"))}"
fi
