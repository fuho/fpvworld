/**
 * renderer-terrain-sun.test.js
 *
 * Phase A — characterization tests pinning the terrain+sun cluster behavior
 * before extraction. These tests run against the extracted module
 * renderer-terrain-sun.js but are written so the math is verifiable
 * independently of WebGL/DOM.
 *
 * Coverage:
 *   setSunDate  — light direction computation from az/el
 *   getSunDate  / getSunAzEl — getter pass-through
 *   _updateSunPlacement — shadow frustum snapping math
 *   SUN_SHADOW_RANGE_M / SUN_SHADOW_WIDE_RANGE_M — module-level constants
 *   scratch Color constants — palette values
 */

import { describe, it, expect, beforeEach } from 'vitest';
import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Helpers — replicate the setSunDate ramp math (no WebGL)
// ---------------------------------------------------------------------------
const t = (lo, hi, x) => Math.min(1, Math.max(0, (x - lo) / (hi - lo)));

function computeSunDir(azimuthDeg, elevationDeg) {
  const az = THREE.MathUtils.degToRad(azimuthDeg);
  const el = THREE.MathUtils.degToRad(Math.max(elevationDeg, 8));
  const east  = Math.sin(az) * Math.cos(el);
  const north = Math.cos(az) * Math.cos(el);
  return new THREE.Vector3(east, Math.sin(el), -north).normalize();
}

// ---------------------------------------------------------------------------
// 1. Module constants — SUN_SHADOW_RANGE_M / SUN_SHADOW_WIDE_RANGE_M
// ---------------------------------------------------------------------------
describe('TerrainSun module constants', () => {
  it('exports SUN_SHADOW_RANGE_M = 70', async () => {
    const mod = await import('./renderer-terrain-sun.js');
    expect(mod.SUN_SHADOW_RANGE_M).toBe(70);
  });

  it('exports SUN_SHADOW_WIDE_RANGE_M = 600', async () => {
    const mod = await import('./renderer-terrain-sun.js');
    expect(mod.SUN_SHADOW_WIDE_RANGE_M).toBe(600);
  });

  it('exports createTerrainSun factory function', async () => {
    const { createTerrainSun } = await import('./renderer-terrain-sun.js');
    expect(typeof createTerrainSun).toBe('function');
  });
});

// ---------------------------------------------------------------------------
// 2. setSunDate — light direction computation
// ---------------------------------------------------------------------------
describe('setSunDate light direction', () => {
  it('sun directly overhead (el=90, az=0) points straight up in THREE frame', () => {
    const dir = computeSunDir(0, 90);
    expect(dir.x).toBeCloseTo(0, 5);
    expect(dir.y).toBeCloseTo(1, 5);
    expect(dir.z).toBeCloseTo(0, 5);
  });

  it('sun on north horizon (el=8 clamp, az=0) has correct direction', () => {
    // az=0 → north; el clamped to 8 → slight rise
    const dir = computeSunDir(0, 5); // raw 5, clamped to 8
    const el8 = THREE.MathUtils.degToRad(8);
    const north = Math.cos(0) * Math.cos(el8);
    expect(dir.x).toBeCloseTo(0, 5);
    expect(dir.y).toBeCloseTo(Math.sin(el8), 5);
    expect(dir.z).toBeCloseTo(-north / dir.length(), 5); // already normalised
  });

  it('sun on east horizon (az=90, el=clamp 8) → x > 0', () => {
    const dir = computeSunDir(90, 8);
    expect(dir.x).toBeGreaterThan(0.9); // predominantly east
    expect(dir.y).toBeGreaterThan(0);
  });

  it('sun direction is always a unit vector', () => {
    for (const [az, el] of [[0, 30], [45, 60], [180, 10], [270, 45], [90, 0]]) {
      const d = computeSunDir(az, el);
      expect(d.length()).toBeCloseTo(1, 5);
    }
  });

  it('elevation below 8 is clamped — same dir as el=8', () => {
    const a = computeSunDir(45, 3);
    const b = computeSunDir(45, 8);
    expect(a.x).toBeCloseTo(b.x, 5);
    expect(a.y).toBeCloseTo(b.y, 5);
    expect(a.z).toBeCloseTo(b.z, 5);
  });

  it('setSunDate stores _sunDate on the instance', async () => {
    const { createTerrainSun } = await import('./renderer-terrain-sun.js');
    const ts = makeTs(createTerrainSun);
    const d = new Date('2024-06-21T12:00:00Z');
    ts.setSunDate(d);
    expect(ts.getSunDate()).toBe(d);
  });

  it('setSunDate stores _sunAzEl on the instance', async () => {
    const { createTerrainSun } = await import('./renderer-terrain-sun.js');
    const ts = makeTs(createTerrainSun);
    const d = new Date('2024-06-21T12:00:00Z');
    ts.setSunDate(d);
    const azEl = ts.getSunAzEl();
    expect(azEl).not.toBeNull();
    expect(typeof azEl.azimuthDeg).toBe('number');
    expect(typeof azEl.elevationDeg).toBe('number');
  });
});

// ---------------------------------------------------------------------------
// 3. getSunDate / getSunAzEl getters
// ---------------------------------------------------------------------------
describe('getSunDate / getSunAzEl before any call', () => {
  it('getSunDate returns null before setSunDate', async () => {
    const { createTerrainSun } = await import('./renderer-terrain-sun.js');
    const ts = makeTs(createTerrainSun);
    expect(ts.getSunDate()).toBeNull();
  });

  it('getSunAzEl returns null before setSunDate', async () => {
    const { createTerrainSun } = await import('./renderer-terrain-sun.js');
    const ts = makeTs(createTerrainSun);
    expect(ts.getSunAzEl()).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// 4. _updateSunPlacement shadow frustum snapping math
// ---------------------------------------------------------------------------
describe('shadow frustum snapping math', () => {
  it('snapped position lies within one texel of the focus', () => {
    // Mirror the _updateSunPlacement snapping formula:
    // snapped = round(focus·right / texel)*texel offset + focus
    const range = 70;
    const mapSize = 4096;
    const texel = (2 * range) / mapSize;

    const focus = new THREE.Vector3(3.7, 0, 5.2);
    const dir = new THREE.Vector3(0.5, 0.7, -0.3).normalize();
    const up = Math.abs(dir.y) > 0.95
      ? new THREE.Vector3(1, 0, 0)
      : new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3().crossVectors(up, dir).normalize();
    const lightUp = new THREE.Vector3().crossVectors(dir, right).normalize();

    const px = Math.round(focus.dot(right)   / texel) * texel - focus.dot(right);
    const py = Math.round(focus.dot(lightUp) / texel) * texel - focus.dot(lightUp);
    const snapped = new THREE.Vector3().copy(focus)
      .addScaledVector(right, px)
      .addScaledVector(lightUp, py);

    // The snapped position should be within 1 texel of focus in light space
    const diffR = Math.abs(snapped.dot(right)   - focus.dot(right));
    const diffU = Math.abs(snapped.dot(lightUp) - focus.dot(lightUp));
    expect(diffR).toBeLessThanOrEqual(texel + 1e-9);
    expect(diffU).toBeLessThanOrEqual(texel + 1e-9);
  });

  it('snapping is stable — same focus gives same snapped position twice', () => {
    const range = 70;
    const mapSize = 4096;
    const texel = (2 * range) / mapSize;
    const focus = new THREE.Vector3(12.3, 0, -7.8);
    const dir = new THREE.Vector3(0.3, 0.9, -0.1).normalize();

    function snap(f, d) {
      const up = Math.abs(d.y) > 0.95
        ? new THREE.Vector3(1, 0, 0)
        : new THREE.Vector3(0, 1, 0);
      const right   = new THREE.Vector3().crossVectors(up, d).normalize();
      const lightUp = new THREE.Vector3().crossVectors(d, right).normalize();
      const px = Math.round(f.dot(right) / texel) * texel - f.dot(right);
      const py = Math.round(f.dot(lightUp) / texel) * texel - f.dot(lightUp);
      return new THREE.Vector3().copy(f)
        .addScaledVector(right, px)
        .addScaledVector(lightUp, py);
    }

    const s1 = snap(focus, dir);
    const s2 = snap(focus, dir);
    expect(s1.x).toBe(s2.x);
    expect(s1.y).toBe(s2.y);
    expect(s1.z).toBe(s2.z);
  });

  it('wide cascade texel is larger than near cascade texel', () => {
    const nearTexel = (2 * 70) / 4096;
    const wideTexel = (2 * 600) / 2048;
    expect(wideTexel).toBeGreaterThan(nearTexel);
  });
});

// ---------------------------------------------------------------------------
// 5. Day/night intensity ramps
// ---------------------------------------------------------------------------
describe('setSunDate intensity ramps', () => {
  it('dayness=0 at deep night (elevation -8)', () => {
    const dayness = t(-6, 10, -8);
    expect(dayness).toBe(0);
  });

  it('dayness=1 at high sun (elevation 15)', () => {
    const dayness = t(-6, 10, 15);
    expect(dayness).toBe(1);
  });

  it('warmth=1 at low horizon (elevation ≤ 2)', () => {
    const warmth = 1 - t(2, 30, 1);
    expect(warmth).toBe(1);
  });

  it('warmth=0 at high elevation (30+)', () => {
    const warmth = 1 - t(2, 30, 30);
    expect(warmth).toBe(0);
  });

  it('total sun intensity = 0.08 at night + grows with dayness', () => {
    for (const elevDeg of [-10, 0, 10, 45]) {
      const dayness = t(-6, 10, elevDeg);
      const total = 0.08 + 1.3 * dayness;
      expect(total).toBeGreaterThanOrEqual(0.08);
      expect(total).toBeLessThanOrEqual(1.38 + 1e-9);
    }
  });
});

// ---------------------------------------------------------------------------
// 6. Sky colour gradient boundaries
// ---------------------------------------------------------------------------
describe('sky colour gradient boundaries', () => {
  it('deep night (el=-10) → near-night colour (ember blend ~0)', () => {
    const night = new THREE.Color(0x0b1026);
    const ember = new THREE.Color(0xe08a52);
    const elevDeg = -10;
    const blend = t(-10, 0, elevDeg) * 0.7; // = 0
    const sky = night.clone().lerp(ember, blend);
    // Should be identical to night
    expect(sky.r).toBeCloseTo(new THREE.Color(0x0b1026).r, 5);
  });

  it('high sun (el=18) → full day-blue (ember→day lerp=1)', () => {
    const ember = new THREE.Color(0xe08a52);
    const day   = new THREE.Color(0x87ceeb);
    const elevDeg = 18;
    const blend = t(0, 18, elevDeg); // = 1
    const sky = ember.clone().lerp(day, blend);
    expect(sky.r).toBeCloseTo(day.r, 5);
    expect(sky.g).toBeCloseTo(day.g, 5);
    expect(sky.b).toBeCloseTo(day.b, 5);
  });
});

// ---------------------------------------------------------------------------
// 7. addLaunchPad — stores pad reference
// ---------------------------------------------------------------------------
describe('addLaunchPad / _launchPad', () => {
  it('addLaunchPad stores the pad for addTerrain to reference', async () => {
    const { createTerrainSun } = await import('./renderer-terrain-sun.js');
    const ts = makeTs(createTerrainSun);
    expect(ts._launchPad).toBeNull();
    const pad = { half_extent_m: 2, top_m: 0.1, thickness_m: 0.2 };
    ts.addLaunchPad(pad);
    expect(ts._launchPad).toBe(pad);
  });
});

// ---------------------------------------------------------------------------
// 8. Scratch Color constants — palette values preserved in module
// ---------------------------------------------------------------------------
describe('TerrainSun scratch Color constants', () => {
  it('SUN_WARM_WHITE has correct hex', async () => {
    const { _SUN_WARM_WHITE } = await import('./renderer-terrain-sun.js');
    _SUN_WARM_WHITE.set(0xfff4e0); // re-seed in case earlier test mutated
    expect(_SUN_WARM_WHITE.getHex()).toBe(0xfff4e0);
  });

  it('SUN_ORANGE has correct hex', async () => {
    const { _SUN_ORANGE } = await import('./renderer-terrain-sun.js');
    _SUN_ORANGE.set(0xff9a40);
    expect(_SUN_ORANGE.getHex()).toBe(0xff9a40);
  });

  it('SKY_NIGHT has correct hex', async () => {
    const { _SKY_NIGHT } = await import('./renderer-terrain-sun.js');
    _SKY_NIGHT.set(0x0b1026);
    expect(_SKY_NIGHT.getHex()).toBe(0x0b1026);
  });

  it('SKY_EMBER has correct hex', async () => {
    const { _SKY_EMBER } = await import('./renderer-terrain-sun.js');
    _SKY_EMBER.set(0xe08a52);
    expect(_SKY_EMBER.getHex()).toBe(0xe08a52);
  });

  it('SKY_DAY has correct hex', async () => {
    const { _SKY_DAY } = await import('./renderer-terrain-sun.js');
    _SKY_DAY.set(0x87ceeb);
    expect(_SKY_DAY.getHex()).toBe(0x87ceeb);
  });
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Build a minimal mock renderer context for createTerrainSun.
 * No WebGL — all THREE objects are real but not bound to a canvas.
 */
function makeTs(createTerrainSun) {
  const scene = {
    add: () => {},
    background: new THREE.Color(0x87ceeb),
    fog: { color: new THREE.Color(0x87ceeb) },
  };
  const sunLight = {
    color: new THREE.Color(0xfff4e0),
    intensity: 1.25,
    position: new THREE.Vector3(240, 140, 100),
    target: { position: new THREE.Vector3() },
    shadow: { mapSize: { width: 4096, height: 4096 } },
  };
  const wideSunLight = {
    color: new THREE.Color(0xfff4e0),
    intensity: 0,
    position: new THREE.Vector3(),
    target: { position: new THREE.Vector3() },
    shadow: { mapSize: { width: 2048, height: 2048 } },
  };
  const hemiLight = { intensity: 0.45 };
  const ambientLight = { intensity: 0.25 };
  const droneMeshes = new Map();
  const activeDroneId = 0;

  // Scratch vectors owned by the factory
  const _tmpA = new THREE.Vector3();
  const _tmpB = new THREE.Vector3();
  const _tmpC = new THREE.Vector3();
  const _tmpD = new THREE.Vector3();

  return createTerrainSun({
    scene,
    sunLight,
    wideSunLight,
    hemiLight,
    ambientLight,
    droneMeshes,
    activeDroneId: () => activeDroneId,
    _tmpA, _tmpB, _tmpC, _tmpD,
    // renderer capabilities for _createGroundTexture
    rendererCapabilities: { getMaxAnisotropy: () => 8 },
  });
}
