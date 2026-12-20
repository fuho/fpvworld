import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const wasmPath = path.join(
  __dirname,
  'target/wasm32-unknown-unknown/release/living_world_phase0.wasm',
);
const bytes = fs.readFileSync(wasmPath);
const { instance } = await WebAssembly.instantiate(bytes, {});
const ex = instance.exports;

function readDigest() {
  const ptr = ex.wasm_digest_ptr();
  const buf = new Uint8Array(ex.memory.buffer, ptr, 32);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

const t0 = performance.now();
const atlasPopX100 = ex.wasm_run_atlas_r3_10kyr();
const atlasMs = performance.now() - t0;
const atlasDigest = readDigest();

const t1 = performance.now();
const globe10kPopX100 = ex.wasm_run_10k_globe_r3_10kyr();
const globe10kMs = performance.now() - t1;
const globe10kDigest = readDigest();

const result = {
  wasmBytes: bytes.length,
  atlas: {
    nodes: 2007,
    elapsedMs: Number(atlasMs.toFixed(2)),
    finalPop: Number(atlasPopX100) / 100,
    blake3: atlasDigest,
  },
  globe10k: {
    nodes: 10000,
    elapsedMs: Number(globe10kMs.toFixed(2)),
    finalPop: Number(globe10kPopX100) / 100,
    blake3: globe10kDigest,
  },
};

console.log(JSON.stringify(result, null, 2));

if (process.argv[2] && process.argv[2] !== atlasDigest) {
  console.error(`ATLAS BLAKE3 MISMATCH! native=${process.argv[2]} wasm=${atlasDigest}`);
  process.exit(1);
}
if (process.argv[3] && process.argv[3] !== globe10kDigest) {
  console.error(`10K GLOBE BLAKE3 MISMATCH! native=${process.argv[3]} wasm=${globe10kDigest}`);
  process.exit(1);
}
