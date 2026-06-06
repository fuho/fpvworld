import init, { WasmSimulation } from '@wasm/fpv_physics.js';
import wasmUrl from '@wasm/fpv_physics_bg.wasm?url';

let wasmSim = null;
let initialized = false;

export async function initWasm() {
  if (initialized) return wasmSim;
  await init({ module_or_path: wasmUrl });
  wasmSim = new WasmSimulation();
  initialized = true;
  return wasmSim;
}

export function getSim() {
  return wasmSim;
}

export function isInitialized() {
  return initialized;
}
