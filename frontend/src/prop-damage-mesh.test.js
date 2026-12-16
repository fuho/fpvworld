import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import {
  computeBladeDamageStates,
  getDamagedBladeGeometry,
  createPropAssembly,
  updatePropAssembly,
} from './prop-damage-mesh.js';

describe('prop-damage-mesh', () => {
  it('progresses blades asymmetrically through chipped, bent, snapped, and missing stages', () => {
    const pristine = computeBladeDamageStates(0, 3, 0);
    expect(pristine.blades.every(b => b.stage === 0)).toBe(true);
    expect(pristine.imbalance).toBeCloseTo(0, 5);

    // Light crash chips primary blade first without damaging all blades uniformly
    const light = computeBladeDamageStates(0.18, 3, 0);
    expect(light.blades[0].stage).toBe(1);
    expect(light.blades[2].stage).toBe(0);
    expect(light.imbalance).toBeGreaterThan(0);

    // Medium crash bends/splits lead blade while others are chipped/intact
    const med = computeBladeDamageStates(0.45, 3, 1);
    expect(med.blades[1].stage).toBe(2);
    expect(Math.abs(med.blades[1].flapRad)).toBeGreaterThan(0.05);

    // Severe crash snaps blades / shears lead blade without shrinking intact blades uniformly
    const severe = computeBladeDamageStates(0.96, 3, 0);
    expect(severe.blades[0].stage).toBe(4);
    expect(severe.blades[1].stage).toBe(3);
    expect(severe.imbalance).toBeGreaterThan(0.15);
  });

  it('builds distinct cached geometries with polycarbonate stress-whitening vertex colors', () => {
    const g0 = getDamagedBladeGeometry(1, 0);
    const g1 = getDamagedBladeGeometry(1, 1);
    const g2 = getDamagedBladeGeometry(1, 2);
    const g3 = getDamagedBladeGeometry(1, 3);
    expect(g0).toBe(getDamagedBladeGeometry(1, 0));
    expect(g0).not.toBe(g1);
    expect(g1).not.toBe(g2);
    expect(g2).not.toBe(g3);

    // Stage 2 bent blade lifts tip in +Z and carries brighter stress-whitened crease vertices
    const pos2 = g2.getAttribute('position');
    const col2 = g2.getAttribute('color');
    let maxZ = -Infinity;
    let maxColor = 0;
    for (let i = 0; i < pos2.count; i++) {
      maxZ = Math.max(maxZ, pos2.getZ(i));
      maxColor = Math.max(maxColor, col2.getX(i));
    }
    expect(maxZ).toBeGreaterThan(0.1);
    expect(maxColor).toBeGreaterThan(1.3);
  });

  it('updates assembly geometry & wobble without uniformly shrinking blade scale', () => {
    const assembly = createPropAssembly({
      bladeCount: 3,
      radius: 0.065,
      direction: 1,
      colorHex: 0x2cc8b0,
      motorIndex: 0,
    });
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(0.065, 16),
      new THREE.MeshBasicMaterial({ color: 0x2cc8b0, transparent: true, opacity: 0 }),
    );

    updatePropAssembly(assembly, disc, { damage: 0.45, spinAngle: 1.2, blur: 0.2, baseColor: 0x2cc8b0 });
    // Blades keep full base radius scale (damage is geometric chips/bends, never shrinking!)
    for (const slot of assembly.blades) {
      expect(slot.mesh.scale.x).toBeCloseTo(0.065, 6);
    }
    // Hub develops eccentric 1P wobble
    expect(Math.hypot(assembly.hub.rotation.x, assembly.hub.rotation.y)).toBeGreaterThan(0.01);

    // Severe damage shears lead blade off completely while surviving blades use snapped geometry
    updatePropAssembly(assembly, disc, { damage: 0.96, spinAngle: 2.0, blur: 0.1, baseColor: 0x2cc8b0 });
    expect(assembly.blades[0].mesh.visible).toBe(false);
    expect(assembly.blades[1].mesh.visible).toBe(true);
    expect(assembly.blades[1].stage).toBe(3);

    // Resetting damage restores all blades cleanly
    updatePropAssembly(assembly, disc, { damage: 0, spinAngle: 0, blur: 0, baseColor: 0x2cc8b0 });
    expect(assembly.blades.every(s => s.mesh.visible && s.stage === 0)).toBe(true);
    expect(assembly.hub.rotation.x).toBe(0);
    expect(assembly.hub.rotation.y).toBe(0);
  });
});
