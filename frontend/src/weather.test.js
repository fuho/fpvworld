// Tests for weather.js. Runs in the Node vitest environment; the global
// document/localStorage stubs come from test-setup.js. THREE is real, but the
// 2D canvas used for the cloud texture is stubbed per-test so initWeather() can
// run headlessly.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as THREE from 'three';

// A Proxy 2D-context that swallows every drawing call and hands back an object
// with addColorStop for the gradient calls. Enough for makeCloudTexture().
const ctx2dStub = new Proxy({}, { get: () => vi.fn(() => ({ addColorStop: vi.fn() })) });

function installCanvas() {
  const orig = global.document.createElement;
  global.document.createElement = vi.fn((tag) => {
    if (tag === 'canvas') {
      return { tagName: 'CANVAS', width: 256, height: 256, style: {}, getContext: vi.fn(() => ctx2dStub) };
    }
    return orig(tag);
  });
}

function makeRenderer(bg = 0x87ceeb) {
  const scene = {
    background: new THREE.Color(bg),
    fog: { near: 200, far: 800, color: new THREE.Color(bg) },
    children: [],
  };
  scene.add = vi.fn((o) => scene.children.push(o));
  return { scene, activeCamera: { position: new THREE.Vector3(0, 5, 0) } };
}

async function freshWeather() {
  vi.resetModules();
  global.window = {};
  global.localStorage.clear();
  installCanvas();
  return import('./weather.js');
}

describe('weather presets', () => {
  let mod;
  beforeEach(async () => { mod = await freshWeather(); });

  it('cycleWeather wraps through all presets and back to Clear', () => {
    mod.setPreset(0);
    const seq = [];
    for (let i = 0; i < 7; i++) seq.push(mod.cycleWeather());
    expect(seq).toEqual(['Hazy', 'Overcast', 'Light Rain', 'Storm', 'Sea Fog', 'Clear', 'Hazy']);
  });

  it('setPreset normalizes out-of-range indices', () => {
    mod.setPreset(7); // 7 % 6 = 1 -> Hazy
    expect(mod.getWeatherWindSpeed()).toBe(2.0);
  });
});

describe('weather persistence', () => {
  it('REGRESSION: a corrupt out-of-range presetIndex from storage must not survive load()', async () => {
    // Simulate a forward-incompatible / corrupt localStorage entry: a
    // presetIndex past the end of PRESETS (e.g. saved by a future build that
    // shipped more presets, or a tampered value). load() validated only that it
    // was an integer, not that it was in range, so the stale index leaked into
    // state. The first weather cycle then jumped to an arbitrary preset
    // (cycleWeather: (99 + 1) % 6 = 4 -> Storm) instead of advancing sanely, and
    // opening the panel would dereference PRESETS[99].name and crash syncPanel.
    global.localStorage.clear();
    global.localStorage.setItem('fpv_weather_v1', JSON.stringify({
      presetIndex: 99, haze: 0, cloud: 0, rain: 0,
      tint: 0xbfd0e0, windSpeed: 0, windDir: 0, turbulence: 0.15,
    }));
    vi.resetModules();
    global.window = {};
    installCanvas();
    const mod = await import('./weather.js');
    mod.initWeather(makeRenderer());

    // After load+init, the active preset must be either Custom (-1) or a valid
    // in-range index — never the corrupt 99. We observe it through cycleWeather:
    // from a sanitized Custom state, cycling deterministically lands on Clear
    // (index 0) — NOT the arbitrary Storm that the un-sanitized 99 produced via
    // (99 + 1) % 6 = 4.
    const name = mod.cycleWeather();
    expect(name).toBe('Clear');
  });

  it('a valid persisted presetIndex round-trips', async () => {
    global.localStorage.clear();
    global.localStorage.setItem('fpv_weather_v1', JSON.stringify({
      presetIndex: 2, haze: 0.45, cloud: 0.75, rain: 0,
      tint: 0x9aa3ab, windSpeed: 3.5, windDir: 0, turbulence: 0.35,
    }));
    vi.resetModules();
    global.window = {};
    installCanvas();
    const mod = await import('./weather.js');
    mod.initWeather(makeRenderer());
    // Overcast (index 2) wind is 3.5 m/s.
    expect(mod.getWeatherWindSpeed()).toBe(3.5);
  });
});
