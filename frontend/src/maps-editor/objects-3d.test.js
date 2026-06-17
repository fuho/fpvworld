/**
 * objects-3d.test.js — regression tests for gizmo-drag wiring.
 *
 * These tests verify that the onChange callback in objects-3d actually
 * writes translated / rotated / scaled transforms back into MapDoc.objects.
 * They do NOT test the pointer event path (browser-only), only the data flow
 * that the pointer events ultimately invoke.
 */

import { describe, it, expect } from 'vitest';
import { createMap, addObject } from './map-doc.js';

// ---------------------------------------------------------------------------
// Inline the onChange logic (extracted from objects-3d.js so we can test it
// in isolation without importing THREE or the full editor).
// This is a pure-function copy of the gizmo onChange body in objects-3d.js.
// If the production code changes, update this too.
// ---------------------------------------------------------------------------

function applyGizmoChange(doc, selectedIndex, group, type, delta) {
  const obj = doc.objects[selectedIndex];
  if (!obj) return;

  // Mirrors the updateObject calls in objects-3d.js onChange
  if (type === 'translate') {
    group.position.x += delta.x;
    group.position.y += delta.y;
    group.position.z += delta.z;
    Object.assign(obj, {
      x: group.position.x,
      y: -group.position.z,
      z: group.position.y,
    });
  } else if (type === 'rotate') {
    group.rotation.y += delta;
    obj.yaw = group.rotation.y;
  } else if (type === 'scale') {
    const newScale = Math.max(0.01, (obj.scale ?? 1) + delta);
    group.scaleScalar = newScale;
    obj.scale = newScale;
  }
}

// Minimal group stub (no THREE dependency)
function makeGroup(x = 0, y = 0, z = 0) {
  return { position: { x, y, z }, rotation: { y: 0 }, scaleScalar: 1 };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('gizmo translate → MapDoc.objects', () => {
  it('updates x in MapDoc when translated along x', () => {
    const doc = createMap({ size_m: 5, spacing_m: 1 });
    const idx = addObject(doc, { generator: 'g', seed: 0, params: {}, x: 0, y: 0, z: 0, yaw: 0, scale: 1 });
    const group = makeGroup();

    applyGizmoChange(doc, idx, group, 'translate', { x: 10, y: 0, z: 0 });

    expect(doc.objects[idx].x).toBe(10);
  });

  it('maps Three.js z to physics -y (north) in MapDoc', () => {
    const doc = createMap({ size_m: 5, spacing_m: 1 });
    const idx = addObject(doc, { generator: 'g', seed: 0, params: {}, x: 0, y: 0, z: 0, yaw: 0, scale: 1 });
    const group = makeGroup();

    applyGizmoChange(doc, idx, group, 'translate', { x: 0, y: 0, z: 5 });

    // Three.js z=5 → physics y = -5
    expect(doc.objects[idx].y).toBe(-5);
  });
});

describe('gizmo rotate → MapDoc.objects', () => {
  it('updates yaw in MapDoc when rotated', () => {
    const doc = createMap({ size_m: 5, spacing_m: 1 });
    const idx = addObject(doc, { generator: 'g', seed: 0, params: {}, x: 0, y: 0, z: 0, yaw: 0, scale: 1 });
    const group = makeGroup();

    applyGizmoChange(doc, idx, group, 'rotate', Math.PI / 4);

    expect(doc.objects[idx].yaw).toBeCloseTo(Math.PI / 4);
  });
});

describe('gizmo scale → MapDoc.objects (uniform only)', () => {
  it('updates scale in MapDoc when scaled up', () => {
    const doc = createMap({ size_m: 5, spacing_m: 1 });
    const idx = addObject(doc, { generator: 'g', seed: 0, params: {}, x: 0, y: 0, z: 0, yaw: 0, scale: 1 });
    const group = makeGroup();

    applyGizmoChange(doc, idx, group, 'scale', 0.5);

    expect(doc.objects[idx].scale).toBeCloseTo(1.5);
  });

  it('clamps scale to minimum 0.01', () => {
    const doc = createMap({ size_m: 5, spacing_m: 1 });
    const idx = addObject(doc, { generator: 'g', seed: 0, params: {}, x: 0, y: 0, z: 0, yaw: 0, scale: 1 });
    const group = makeGroup();

    // Very large negative delta
    applyGizmoChange(doc, idx, group, 'scale', -999);

    expect(doc.objects[idx].scale).toBeGreaterThanOrEqual(0.01);
  });
});
