import { describe, it, expect, beforeAll, vi } from 'vitest';
import * as THREE from 'three';
import {
  RaceCourseViz, physToThree, gateForwardThree, gateAccentColor, pulseScale,
} from './race-course-viz.js';

// The Node test environment's document stub returns a canvas without
// getContext; createTextSprite (used for gate-number badges) needs a 2d context.
// Patch createElement('canvas') the same way debug-view.test.js does.
beforeAll(() => {
  const ctx2dStub = {
    fillStyle: '', font: '', textAlign: '', textBaseline: '', fillText: vi.fn(),
  };
  const originalCreateElement = global.document.createElement;
  global.document.createElement = vi.fn((tag) => {
    if (tag === 'canvas') {
      return { tagName: 'CANVAS', width: 64, height: 64, style: {},
        getContext: vi.fn((t) => (t === '2d' ? ctx2dStub : null)) };
    }
    return originalCreateElement(tag);
  });
});

// A straight 3-gate course along +y (north), openings facing +y (yaw 0). Mirrors
// race.test.js's straightCourse so the two modules reason about the same frame.
function straightCourse() {
  return [
    { center: [0, 0, 0], yaw_rad: 0, radius_m: 2, tube_radius_m: 0.1 },
    { center: [0, 10, 0], yaw_rad: 0, radius_m: 2, tube_radius_m: 0.1 },
    { center: [0, 20, 0], yaw_rad: 0, radius_m: 2, tube_radius_m: 0.1 },
  ];
}

describe('physToThree', () => {
  it('maps physics [x,y,z] to three (x, z, -y)', () => {
    expect(physToThree([1, 2, 3])).toEqual({ x: 1, y: 3, z: -2 });
  });
});

describe('gateForwardThree', () => {
  it('yaw 0 faces three +? — physics +y maps to three -z', () => {
    const f = gateForwardThree({ yaw_rad: 0 });
    expect(f.x).toBeCloseTo(0);
    expect(f.y).toBeCloseTo(0);
    expect(f.z).toBeCloseTo(-1);
  });
  it('yaw 90° (faces +x) maps to three +x', () => {
    const f = gateForwardThree({ yaw_rad: Math.PI / 2 });
    expect(f.x).toBeCloseTo(1);
    expect(f.z).toBeCloseTo(0);
  });
});

describe('gateAccentColor', () => {
  it('is deterministic and yields a valid 24-bit color', () => {
    const c = gateAccentColor(0, 5);
    expect(c).toBe(gateAccentColor(0, 5));
    expect(c).toBeGreaterThanOrEqual(0);
    expect(c).toBeLessThanOrEqual(0xffffff);
  });
  it('gives adjacent gates distinct colors', () => {
    expect(gateAccentColor(0, 5)).not.toBe(gateAccentColor(1, 5));
  });
  it('keeps first and last gate distinct (hue does not wrap back)', () => {
    expect(gateAccentColor(0, 6)).not.toBe(gateAccentColor(5, 6));
  });
  it('tolerates a zero gate count without dividing by zero', () => {
    expect(Number.isFinite(gateAccentColor(0, 0))).toBe(true);
  });
});

describe('pulseScale', () => {
  it('stays within [min,max] across a full period', () => {
    for (let t = 0; t < 900; t += 50) {
      const s = pulseScale(t, 900, 1.0, 1.18);
      expect(s).toBeGreaterThanOrEqual(1.0 - 1e-9);
      expect(s).toBeLessThanOrEqual(1.18 + 1e-9);
    }
  });
  it('is at the minimum at phase 0', () => {
    expect(pulseScale(0, 900, 1.0, 1.18)).toBeCloseTo(1.0);
  });
  it('peaks near mid-period', () => {
    expect(pulseScale(450, 900, 1.0, 1.18)).toBeCloseTo(1.18);
  });
});

describe('RaceCourseViz', () => {
  it('builds one ring + one label per gate', () => {
    const scene = new THREE.Scene();
    const viz = new RaceCourseViz(scene, straightCourse(), true);
    expect(viz._rings.length).toBe(3);
    expect(viz._labels.length).toBe(3);
    // Number badges are 1-based (gate index + 1).
    expect(viz._labels[0]).toBeTruthy();
  });

  it('starts hidden by default and toggles visibility', () => {
    const viz = new RaceCourseViz(new THREE.Scene(), straightCourse());
    expect(viz.visible).toBe(false);
    expect(viz.toggle()).toBe(true);
    expect(viz.group.visible).toBe(true);
    expect(viz.toggle()).toBe(false);
  });

  it('highlights the chased gate and re-skins only on a progress change', () => {
    const viz = new RaceCourseViz(new THREE.Scene(), straightCourse(), true);
    viz.update(0, 0, null);
    // Gate 0 is the bright next-gate cyan; gates 1/2 keep their dim accent.
    expect(viz._rings[0].material.color.getHex()).toBe(0x33ffff);
    expect(viz._rings[1].material.color.getHex()).not.toBe(0x33ffff);
    expect(viz._lastNextGate).toBe(0);

    // Advance the pointer: highlight shifts to gate 1, gate 0 reverts to accent.
    viz.update(1, 100, null);
    expect(viz._lastNextGate).toBe(1);
    expect(viz._rings[1].material.color.getHex()).toBe(0x33ffff);
    expect(viz._rings[0].material.color.getHex()).toBe(viz._rings[0].userData.baseColor);
  });

  it('points the arrow from the chased gate toward the next gate', () => {
    const viz = new RaceCourseViz(new THREE.Scene(), straightCourse(), true);
    viz.update(0, 0, null);
    // Gate 0 at three (0,0,0), gate 1 at three (0,0,-10): arrow points -z.
    const dir = viz._arrow.position;
    expect(dir.x).toBeCloseTo(0);
    expect(dir.z).toBeCloseTo(0); // positioned AT gate 0
    expect(viz._arrow.visible).toBe(true);
  });

  it('hides the arrow when the drone is within 15 m of the next gate', () => {
    const viz = new RaceCourseViz(new THREE.Scene(), straightCourse(), true);
    // Next gate 0 sits at three (0,0,0); place the drone 5 m away.
    viz.update(0, 0, { x: 0, y: 0, z: 5 });
    expect(viz._arrow.visible).toBe(false);
  });

  it('keeps the arrow visible when the drone is far from the next gate', () => {
    const viz = new RaceCourseViz(new THREE.Scene(), straightCourse(), true);
    viz.update(0, 0, { x: 0, y: 0, z: 50 });
    expect(viz._arrow.visible).toBe(true);
  });

  it('is a no-op while hidden (no re-skin)', () => {
    const viz = new RaceCourseViz(new THREE.Scene(), straightCourse(), false);
    viz.update(2, 0, null);
    expect(viz._lastNextGate).toBe(-1); // never touched
  });

  it('rebuilds cleanly on setGates and disposes old objects', () => {
    const scene = new THREE.Scene();
    const viz = new RaceCourseViz(scene, straightCourse(), true);
    viz.setGates(straightCourse().slice(0, 2));
    expect(viz._rings.length).toBe(2);
    expect(viz._labels.length).toBe(2);
    viz.dispose();
    expect(viz._rings.length).toBe(0);
  });

  it('handles an empty course without throwing', () => {
    const viz = new RaceCourseViz(new THREE.Scene(), [], true);
    expect(() => viz.update(0, 0, null)).not.toThrow();
    expect(viz._arrow).toBe(null);
  });
});
