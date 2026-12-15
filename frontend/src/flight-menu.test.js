import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { readdirSync, readFileSync } from 'node:fs';
import { flightUrl, readLaunch, VENUES } from './flight-menu.js';
import { describeQuad, previewModel, framePreview } from './quad-preview.js';

describe('flight menu handoff', () => {
  it('carries scene, mode and exact craft name across venue changes', () => {
    const name = 'Pocket 3" + HD & GPS #1';
    for (const { id } of VENUES) {
      for (const mode of ['learn', 'free', 'race', 'freestyle', 'line', 'campaign']) {
        const params = new URLSearchParams(flightUrl(id, mode, name));
        expect(params.get('scene')).toBe(id);
        expect(readLaunch(params)).toEqual({ mode, name });
      }
    }
  });

  it('leaves normal boot in charge when there is no recognized launch', () => {
    for (const query of ['?scene=bando', '?craft=Whoop', '?flight=unknown']) {
      expect(readLaunch(new URLSearchParams(query))).toBeNull();
    }
  });
});

describe('loadout rendering', () => {
  const library = new URL('../drones/', import.meta.url);
  const files = readdirSync(library).filter(f => f.endsWith('.json'));
  it.each(files)('builds and frames every motor and prop of %s', file => {
    const config = JSON.parse(readFileSync(new URL(file, library), 'utf8'));
    const spec = describeQuad(config);
    expect(spec.blades).toEqual(config.props.blade_count);
    expect(spec.radius * spec.size * 2).toBeCloseTo(config.props.diameter_m);
    for (const [i, motor] of spec.motors.entries()) {
      const actual = config.motors[i];
      expect(motor.x * spec.size).toBeCloseTo(actual.position[0]);
      expect(motor.z * spec.size).toBeCloseTo(actual.position[1]);
      expect(motor.direction).toBe(Math.sign(actual.direction));
    }
    const model = previewModel(config);
    for (const [aspect, pitch, yaw] of [[1.8, 0.41, -0.55], [1, -0.72, 1.8], [2.4, 1.4, -0.9]]) {
      const camera = new THREE.PerspectiveCamera(28, aspect, 0.01, 10);
      model.rotation.set(pitch, yaw, -0.1, 'ZXY');
      framePreview(camera, model);
      const { min, max } = new THREE.Box3().setFromObject(model, true);
      for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
        const point = new THREE.Vector3(x, y, z).project(camera);
        expect(Math.max(Math.abs(point.x), Math.abs(point.y), Math.abs(point.z))).toBeLessThan(1);
      }
    }
  });
});
