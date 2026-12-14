import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { addStrut, addTaperedTower, addGirderTruss } from './_truss.js';

function dist3(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

describe('shared node-and-member truss system (_truss.js)', () => {
  it('places every tapered-tower brace endpoint strictly on its corner leg lines', () => {
    const group = new THREE.Group();
    const base = [[2, 0, 2], [-2, 0, 2], [-2, 0, -2], [2, 0, -2]];
    const top  = [[1, 10, 1], [-1, 10, 1], [-1, 10, -1], [1, 10, -1]];
    const { members } = addTaperedTower(group, base, top, { bays: 4, pattern: 'x' });
    expect(members.length).toBeGreaterThan(20);

    // Every member endpoint must lie on one of the 4 exact leg rays
    const onAnyLeg = (p) => {
      const f = p[1] / 10;
      return base.some((b, i) => {
        const expected = [
          b[0] + (top[i][0] - b[0]) * f,
          p[1],
          b[2] + (top[i][2] - b[2]) * f,
        ];
        return dist3(p, expected) < 1e-6;
      });
    };
    for (const m of members) {
      expect(onAnyLeg(m.a)).toBe(true);
      expect(onAnyLeg(m.b)).toBe(true);
      expect(m.len).toBeGreaterThan(0);
    }
  });

  it('welds every girder truss chord, diagonal, and cross-tie strictly to panel joints', () => {
    const group = new THREE.Group();
    const res = addGirderTruss(group, {
      xStart: -10, xEnd: 10, yTop: 8, depth: 1.4, width: 3.6, panels: 6,
    });
    const allNodes = [...res.topL, ...res.topR, ...res.botL, ...res.botR];
    const isNode = (p) => allNodes.some((n) => dist3(p, n) < 1e-6);
    expect(res.members.length).toBeGreaterThan(30);
    for (const m of res.members) {
      expect(isNode(m.a)).toBe(true);
      expect(isNode(m.b)).toBe(true);
      // Check real mesh transforms as well as the joint metadata.
      for (const [sign, node] of [[-1, m.a], [1, m.b]]) {
        const end = m.mesh.localToWorld(new THREE.Vector3(0, sign * m.mesh.geometry.parameters.height / 2, 0));
        expect(dist3(end.toArray(), node)).toBeLessThan(1e-6);
      }
    }
  });

  it('connects triangular jib trusses with 1 top apex chord and 2 lower rails', () => {
    const group = new THREE.Group();
    const res = addGirderTruss(group, {
      xStart: -4, xEnd: 12, yTop: 20, depth: 1.0, width: 1.0, panels: 8, triangular: true,
    });
    expect(res.topL.every((p) => p[2] === 0)).toBe(true);
    expect(res.botL.every((p) => p[2] === -0.5)).toBe(true);
    expect(res.botR.every((p) => p[2] === 0.5)).toBe(true);
  });

  it('ignores degenerate zero-length struts safely', () => {
    const group = new THREE.Group();
    expect(addStrut(group, [1, 2, 3], [1, 2, 3])).toBeNull();
  });
});
