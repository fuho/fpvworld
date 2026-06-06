import init, { WasmSimulation } from '@wasm/fpv_physics.js';

let wasmSim = null;
let initialized = false;

export async function initWasm() {
  if (initialized) return wasmSim;
  await init();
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
