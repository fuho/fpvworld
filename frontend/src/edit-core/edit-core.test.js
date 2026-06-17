/**
 * edit-core.test.js — unit tests for the shared editing primitives.
 *
 * Tests cover the pure helpers (snapToGrid, snapToAnchor, ndcFromEvent) and
 * the pick() NDC math without requiring a live WebGL context.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as THREE from 'three';

// We test the pure functions directly by importing them.
// THREE scene / renderer integration is not tested here (needs canvas).
import {
  snapToGrid,
  snapToAnchor,
  ndcFromEvent,
  pick,
} from './edit-core.js';

// ---------------------------------------------------------------------------
// snapToGrid
// ---------------------------------------------------------------------------
describe('snapToGrid', () => {
  it('snaps to nearest grid point — positive quadrant', () => {
    const v = new THREE.Vector3(1.3, 2.7, 0.5);
    snapToGrid(v, 1);
    expect(v.x).toBe(1);
    expect(v.y).toBe(3);
    expect(v.z).toBe(1);
  });

  it('snaps to nearest grid point — negative quadrant', () => {
    const v = new THREE.Vector3(-1.6, -0.4, -3.9);
    snapToGrid(v, 1);
    expect(v.x).toBe(-2);
    expect(v.y).toBeCloseTo(0); // Math.round(-0.4)*1 === -0; use toBeCloseTo
    expect(v.z).toBe(-4);
  });

  it('snaps to coarser grid', () => {
    const v = new THREE.Vector3(3.1, 6.9, 10.0);
    snapToGrid(v, 2);
    expect(v.x).toBe(4);
    expect(v.y).toBe(6);
    expect(v.z).toBe(10);
  });

  it('returns the same vector reference', () => {
    const v = new THREE.Vector3(1, 2, 3);
    expect(snapToGrid(v, 1)).toBe(v);
  });

  it('is a no-op when step <= 0', () => {
    const v = new THREE.Vector3(1.7, 2.3, 3.9);
    snapToGrid(v, 0);
    expect(v.x).toBeCloseTo(1.7);
  });

  it('handles fractional step', () => {
    const v = new THREE.Vector3(1.13, 0, 0);
    snapToGrid(v, 0.25);
    expect(v.x).toBeCloseTo(1.25);
  });

  it('exact grid point is unchanged', () => {
    const v = new THREE.Vector3(4, 8, -4);
    snapToGrid(v, 4);
    expect(v.x).toBe(4);
    expect(v.y).toBe(8);
    expect(v.z).toBe(-4);
  });
});

// ---------------------------------------------------------------------------
// snapToAnchor
// ---------------------------------------------------------------------------
describe('snapToAnchor', () => {
  const anchors = [
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(5, 0, 0),
    new THREE.Vector3(10, 0, 0),
  ];

  it('snaps to the nearest anchor within radius', () => {
    const pos = new THREE.Vector3(4.8, 0, 0);
    const result = snapToAnchor(pos, anchors, 1);
    expect(result.x).toBe(5);
  });

  it('returns a clone of pos when no anchor is within radius', () => {
    const pos = new THREE.Vector3(2.5, 0, 0);
    const result = snapToAnchor(pos, anchors, 1);
    expect(result.x).toBeCloseTo(2.5);
  });

  it('does not mutate the original pos', () => {
    const pos = new THREE.Vector3(4.9, 0, 0);
    snapToAnchor(pos, anchors, 1);
    expect(pos.x).toBeCloseTo(4.9);
  });

  it('returns a clone (different reference) in both snap and no-snap cases', () => {
    const pos = new THREE.Vector3(0.1, 0, 0);
    expect(snapToAnchor(pos, anchors, 1)).not.toBe(pos);

    const pos2 = new THREE.Vector3(3, 0, 0);
    expect(snapToAnchor(pos2, anchors, 1)).not.toBe(pos2);
  });

  it('picks the CLOSEST anchor when two are within radius', () => {
    const close = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.5, 0, 0),
    ];
    const pos = new THREE.Vector3(0.6, 0, 0);
    const result = snapToAnchor(pos, close, 1);
    expect(result.x).toBeCloseTo(0.5); // 0.1 away vs 0.6 away
  });

  it('handles empty anchor list gracefully', () => {
    const pos = new THREE.Vector3(1, 2, 3);
    const result = snapToAnchor(pos, [], 10);
    expect(result.x).toBe(1);
    expect(result.y).toBe(2);
    expect(result.z).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// ndcFromEvent
// ---------------------------------------------------------------------------
describe('ndcFromEvent', () => {
  function makeEl(left, top, width, height) {
    return {
      getBoundingClientRect: () => ({ left, top, width, height }),
    };
  }

  it('top-left corner → (-1, +1)', () => {
    const el = makeEl(0, 0, 800, 600);
    const ndc = ndcFromEvent({ clientX: 0, clientY: 0 }, el);
    expect(ndc.x).toBeCloseTo(-1);
    expect(ndc.y).toBeCloseTo(1);
  });

  it('bottom-right corner → (+1, -1)', () => {
    const el = makeEl(0, 0, 800, 600);
    const ndc = ndcFromEvent({ clientX: 800, clientY: 600 }, el);
    expect(ndc.x).toBeCloseTo(1);
    expect(ndc.y).toBeCloseTo(-1);
  });

  it('center → (0, 0)', () => {
    const el = makeEl(0, 0, 800, 600);
    const ndc = ndcFromEvent({ clientX: 400, clientY: 300 }, el);
    expect(ndc.x).toBeCloseTo(0);
    expect(ndc.y).toBeCloseTo(0);
  });

  it('accounts for element offset on the page', () => {
    const el = makeEl(100, 50, 400, 300);
    const ndc = ndcFromEvent({ clientX: 300, clientY: 200 }, el);
    // clientX=300 → (300-100)/400*2-1 = 0
    // clientY=200 → -((200-50)/300*2-1) = 0
    expect(ndc.x).toBeCloseTo(0);
    expect(ndc.y).toBeCloseTo(0);
  });

  it('returns plain {x,y} object', () => {
    const el = makeEl(0, 0, 100, 100);
    const ndc = ndcFromEvent({ clientX: 25, clientY: 75 }, el);
    expect(typeof ndc.x).toBe('number');
    expect(typeof ndc.y).toBe('number');
  });
});

// ---------------------------------------------------------------------------
// pick() — tests the pure NDC-based ray setup without a real WebGL context.
// We verify that pick() calls rc.setFromCamera and rc.intersectObjects,
// and returns the first hit or null.
// ---------------------------------------------------------------------------
describe('pick', () => {
  it('returns the first intersection when one exists', () => {
    const fakeHit = { object: {}, point: new THREE.Vector3(1, 0, 0), distance: 5 };
    const mockRc = {
      setFromCamera: vi.fn(),
      intersectObjects: vi.fn(() => [fakeHit]),
    };
    const camera = new THREE.PerspectiveCamera();
    const result = pick({ x: 0, y: 0 }, camera, [], mockRc);
    expect(result).toBe(fakeHit);
    expect(mockRc.setFromCamera).toHaveBeenCalledOnce();
    expect(mockRc.intersectObjects).toHaveBeenCalledOnce();
  });

  it('returns null when no intersections', () => {
    const mockRc = {
      setFromCamera: vi.fn(),
      intersectObjects: vi.fn(() => []),
    };
    const camera = new THREE.PerspectiveCamera();
    const result = pick({ x: 0.5, y: -0.5 }, camera, [], mockRc);
    expect(result).toBeNull();
  });

  it('returns null for null eventOrNdc', () => {
    const mockRc = {
      setFromCamera: vi.fn(),
      intersectObjects: vi.fn(() => []),
    };
    const camera = new THREE.PerspectiveCamera();
    const result = pick(null, camera, [], mockRc);
    expect(result).toBeNull();
  });

  it('converts MouseEvent coordinates via ndcFromEvent', () => {
    // Supply a mock event with clientX/Y and a currentTarget with getBoundingClientRect
    const mockRc = {
      setFromCamera: vi.fn(),
      intersectObjects: vi.fn(() => []),
    };
    const camera = new THREE.PerspectiveCamera();
    const mockEl = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) };
    const fakeEvent = { clientX: 400, clientY: 300, currentTarget: mockEl };
    pick(fakeEvent, camera, [], mockRc);
    const [ndcArg] = mockRc.setFromCamera.mock.calls[0];
    expect(ndcArg.x).toBeCloseTo(0);
    expect(ndcArg.y).toBeCloseTo(0);
  });
});
