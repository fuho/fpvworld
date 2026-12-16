import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { initWasm } from './wasm-bridge.js';
import {
  MicroTerrainSystem,
  MICRO_HALF_EXTENT_M,
  MICRO_STEP_M,
  sampleMacroColor,
} from './micro-terrain.js';

describe('micro-terrain', () => {
  it('bilinearly samples macro vertex colors cleanly', () => {
    // 2x2 color grid: (0,0)=red, (1,0)=green, (0,1)=blue, (1,1)=white
    const colors = new Float32Array([
      1, 0, 0,   0, 1, 0,
      0, 0, 1,   1, 1, 1,
    ]);
    const out = new Float32Array(3);
    // Exact center of 2 m × 2 m grid (x=0, y=0) → average of all 4 corners
    sampleMacroColor(colors, 2, 2, 2, 2, 2, 0, 0, out, 0);
    expect(out[0]).toBeCloseTo(0.5, 5);
    expect(out[1]).toBeCloseTo(0.5, 5);
    expect(out[2]).toBeCloseTo(0.5, 5);
  });

  it('builds a deterministic 129x129 patch from WASM and throttles rebuilds within 2 m', async () => {
    const sim = await initWasm();
    const scene = new THREE.Scene();
    const cutoutCalls = [];
    const cols = 301;
    const rows = 301;
    const colorArray = new Float32Array(cols * rows * 3).fill(0.45);
    const renderer = {
      scene,
      getTerrainMeta: () => ({
        cols,
        rows,
        widthM: 600,
        heightM: 600,
        spacingM: 2,
        sceneId: 'island',
        hasSurfaceH: false,
        colorArray,
        material: { map: null, bumpMap: null, bumpScale: 0.28 },
      }),
      setMicroTerrainCutout: (x, z, half) => cutoutCalls.push([x, z, half]),
    };

    const sys = new MicroTerrainSystem({ sim, renderer });
    expect(sys.syncTerrainMeta()).toBe(true);

    // First update builds 129x129 patch
    expect(sys.update(18.2, -11.9)).toBe(true);
    const stats1 = sys.getStats();
    expect(stats1.side).toBe(129);
    expect(stats1.originX).toBe(18.0);
    expect(stats1.originY).toBe(-12.0);
    expect(stats1.rebuildCount).toBe(1);
    expect(cutoutCalls.at(-1)[2]).toBeGreaterThan(30);

    // Small movement (< 2 m) skips rebuild completely
    expect(sys.update(18.9, -11.5)).toBe(false);
    expect(sys.getStats().rebuildCount).toBe(1);

    // Moving >= 2 m triggers a crisp snapped rebuild
    expect(sys.update(21.4, -12.1)).toBe(true);
    expect(sys.getStats().rebuildCount).toBe(2);
    expect(sys.getStats().originX).toBe(21.5);

    // Disabling clears macro cutout and hides mesh
    sys.setEnabled(false);
    expect(sys.getStats().visible).toBe(false);
    expect(cutoutCalls.at(-1)[2]).toBe(-1);

    sys.dispose();
  });

  it('skips visual patch on World Studio v2 surface_h terrains', () => {
    const cutout = vi.fn();
    const renderer = {
      scene: new THREE.Scene(),
      getTerrainMeta: () => ({
        cols: 257,
        rows: 257,
        widthM: 1024,
        heightM: 1024,
        spacingM: 4,
        sceneId: 'custom',
        hasSurfaceH: true,
        colorArray: null,
        material: null,
      }),
      setMicroTerrainCutout: cutout,
    };
    const sys = new MicroTerrainSystem({
      sim: { build_micro_terrain_patch: vi.fn() },
      renderer,
      halfExtentM: MICRO_HALF_EXTENT_M,
      stepM: MICRO_STEP_M,
    });
    expect(sys.syncTerrainMeta()).toBe(false);
    expect(sys.update(0, 0)).toBe(false);
    expect(cutout).toHaveBeenCalledWith(0, 0, -1);
  });
});
