import init, { WasmSimulation } from '@wasm/fpv_physics.js';
import wasmUrl from '@wasm/fpv_physics_bg.wasm?url';
import { showFatalError } from './error-overlay.js';

let wasmSim = null;
let initialized = false;
let wasmModuleReady = false;

export function markWasmReady() {
  wasmModuleReady = true;
}

export function isWasmReady() {
  return wasmModuleReady || initialized;
}

export async function initWasm() {
  if (initialized) return wasmSim;
  try {
    await init({ module_or_path: wasmUrl });
    wasmModuleReady = true;
    wasmSim = new WasmSimulation();
  } catch (e) {
    // A failed wasm fetch/compile/instantiate would otherwise leave a blank
    // screen behind the loading splash. Surface it, then rethrow so the
    // caller's boot sequence still aborts.
    showFatalError('Failed to load the physics engine', e);
    throw e;
  }
  initialized = true;
  return wasmSim;
}

export function getSim() {
  return wasmSim;
}

export function isInitialized() {
  return initialized;
}

// Preset names baked into the WASM module (static, no sim instance needed).
export function listPresets() {
  return WasmSimulation.list_presets();
}
