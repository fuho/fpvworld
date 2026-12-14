// _truss.js — Shared node-and-member 3D truss builder.
//
// Structural joints (3D coordinates) are computed ONCE and every chord,
// diagonal, cross-tie, and gusset is generated strictly endpoint-to-endpoint.
// This guarantees mathematically that no brace or web member can ever float
// disconnected from its parent legs or chords.
//
// Uses plain scalar math + Quaternion.setFromUnitVectors so it runs cleanly in
// both real Three.js and minimal Node test mocks.

import * as THREE from 'three';
import { MAT } from './_kit.js';

const UP_Y = new THREE.Vector3(0, 1, 0);

function toArr(p) {
  return Array.isArray(p) ? p : [p.x, p.y, p.z];
}

export function lerpPt(a, b, t) {
  const A = toArr(a), B = toArr(b);
  return [
    A[0] + (B[0] - A[0]) * t,
    A[1] + (B[1] - A[1]) * t,
    A[2] + (B[2] - A[2]) * t,
  ];
}

/**
 * Connect two exact 3D points `a` and `b` with a cylindrical or square-section
 * structural strut. Returns `{ mesh, a, b, len }` or null if degenerate.
 */
export function addStrut(group, a, b, {
  radius = 0.04,
  mat = MAT.metalDark,
  radialSegments = 6,
  square = false,
  overhang = 0,
  castShadow = true,
} = {}) {
  const A = toArr(a), B = toArr(b);
  const dx = B[0] - A[0], dy = B[1] - A[1], dz = B[2] - A[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) return null;
  const fullLen = len + overhang * 2;
  const geo = square
    ? new THREE.BoxGeometry(radius * 2, fullLen, radius * 2)
    : new THREE.CylinderGeometry(radius, radius, fullLen, radialSegments);
  const m = new THREE.Mesh(geo, mat);
  m.position.set((A[0] + B[0]) * 0.5, (A[1] + B[1]) * 0.5, (A[2] + B[2]) * 0.5);
  const q = new THREE.Quaternion().setFromUnitVectors(
    UP_Y,
    new THREE.Vector3(dx / len, dy / len, dz / len),
  );
  m.quaternion.copy(q);
  m.castShadow = castShadow;
  group.add(m);
  return { mesh: m, a: A, b: B, len };
}

/**
 * Place a compact joint gusset/collar cube at node `pt` so intersecting bars
 * meet cleanly without visible bevel gaps.
 */
export function addGusset(group, pt, { size = 0.14, mat = MAT.metalDark } = {}) {
  const P = toArr(pt);
  const m = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), mat);
  m.position.set(P[0], P[1], P[2]);
  m.castShadow = true;
  group.add(m);
  return m;
}

/**
 * Build one 4-sided 3D lattice bay between 4 bottom nodes and 4 top nodes.
 * Every chord, horizontal perimeter tie, and face diagonal references the exact
 * node arrays so joints are watertight on both straight and tapered towers.
 */
export function addLatticeBay(group, botQuad, topQuad, {
  legRadius = 0.06,
  braceRadius = 0.028,
  tieRadius = 0.035,
  legMat = MAT.metalDark,
  braceMat = MAT.metalDark,
  includeLegs = true,
  includeBotTie = false,
  includeTopTie = true,
  pattern = 'x', // 'x' | 'single' | 'none'
  gussetSize = 0,
  squareLegs = false,
  members = null,
} = {}) {
  const emit = (rec) => { if (rec && members) members.push(rec); };
  const n = botQuad.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const p0 = botQuad[i], p1 = botQuad[j];
    const q0 = topQuad[i], q1 = topQuad[j];
    if (includeLegs) {
      emit(addStrut(group, p0, q0, { radius: legRadius, mat: legMat, square: squareLegs, overhang: legRadius * 0.3 }));
    }
    if (includeBotTie) {
      emit(addStrut(group, p0, p1, { radius: tieRadius, mat: braceMat }));
    }
    if (includeTopTie) {
      emit(addStrut(group, q0, q1, { radius: tieRadius, mat: braceMat }));
    }
    if (pattern === 'x') {
      emit(addStrut(group, p0, q1, { radius: braceRadius, mat: braceMat }));
      emit(addStrut(group, p1, q0, { radius: braceRadius, mat: braceMat }));
    } else if (pattern === 'single') {
      emit(addStrut(group, i % 2 === 0 ? p0 : p1, i % 2 === 0 ? q1 : q0, { radius: braceRadius, mat: braceMat }));
    }
    if (gussetSize > 0) {
      addGusset(group, q0, { size: gussetSize, mat: legMat });
    }
  }
}

/**
 * Build a multi-bay straight or tapered 4-leg lattice tower from base corners
 * to top corners. Guarantees continuous exact joint alignment across all bays.
 */
export function addTaperedTower(group, baseQuad, topQuad, {
  bays = 4,
  legRadius = 0.07,
  braceRadius = 0.028,
  tieRadius = 0.036,
  legMat = MAT.metalDark,
  braceMat = MAT.metalDark,
  pattern = 'x',
  gussetSize = 0,
  includeBaseTie = false,
} = {}) {
  const members = [];
  const level = (f) => baseQuad.map((b, i) => lerpPt(b, topQuad[i], f));
  for (let s = 0; s < bays; s++) {
    const bot = level(s / bays);
    const top = level((s + 1) / bays);
    addLatticeBay(group, bot, top, {
      legRadius,
      braceRadius,
      tieRadius,
      legMat,
      braceMat,
      includeLegs: true,
      includeBotTie: includeBaseTie && s === 0,
      includeTopTie: true,
      pattern,
      gussetSize,
      members,
    });
  }
  return { members };
}

/**
 * Build a 3D box-section or triangular-section girder truss along local X from
 * `xStart` to `xEnd`, with top plane at `yTop` and bottom plane at `yTop - depth`.
 *
 * `triangular = false` (4 chords: top-left, top-right, bot-left, bot-right — bridges)
 * `triangular = true`  (3 chords: 1 center top apex + 2 bottom outer rails — crane jibs)
 */
export function addGirderTruss(group, {
  xStart,
  xEnd,
  yTop,
  depth = 1.2,
  width = 2.0,
  panels = 6,
  chordRadius = 0.06,
  webRadius = 0.04,
  chordMat = MAT.metalDark,
  webMat = MAT.metalDark,
  triangular = false,
  includeTopChords = true,
  includeBottomLateral = true,
  verticals = true,
  gussetSize = 0,
} = {}) {
  const members = [];
  const emit = (rec) => { if (rec) members.push(rec); };
  const n = Math.max(2, Math.round(panels));
  const halfW = width * 0.5;
  const yBot = yTop - depth;

  const topL = [], topR = [], botL = [], botR = [];
  for (let i = 0; i <= n; i++) {
    const x = xStart + ((xEnd - xStart) * i) / n;
    topL.push([x, yTop, triangular ? 0 : -halfW]);
    topR.push([x, yTop, triangular ? 0 : halfW]);
    botL.push([x, yBot, -halfW]);
    botR.push([x, yBot, halfW]);
  }

  // Longitudinal chords (continuous endpoint-to-endpoint)
  if (includeTopChords) {
    emit(addStrut(group, topL[0], topL[n], { radius: chordRadius, mat: chordMat, square: true }));
    if (!triangular) {
      emit(addStrut(group, topR[0], topR[n], { radius: chordRadius, mat: chordMat, square: true }));
    }
  }
  emit(addStrut(group, botL[0], botL[n], { radius: chordRadius, mat: chordMat, square: true }));
  emit(addStrut(group, botR[0], botR[n], { radius: chordRadius, mat: chordMat, square: true }));

  // Per-panel webs, verticals, and transverse ties
  for (let i = 0; i <= n; i++) {
    if (verticals) {
      emit(addStrut(group, botL[i], topL[i], { radius: webRadius, mat: webMat }));
      emit(addStrut(group, botR[i], topR[i], { radius: webRadius, mat: webMat }));
    }
    // Bottom transverse tie connecting left & right bottom chords at every panel joint
    if (includeBottomLateral) {
      emit(addStrut(group, botL[i], botR[i], { radius: webRadius * 0.9, mat: webMat }));
    }
    if (gussetSize > 0) {
      addGusset(group, botL[i], { size: gussetSize, mat: chordMat });
      addGusset(group, botR[i], { size: gussetSize, mat: chordMat });
    }
    if (i < n) {
      // Alternating Warren diagonals on both sides, connected strictly joint-to-joint
      const even = i % 2 === 0;
      emit(addStrut(group, even ? botL[i] : topL[i], even ? topL[i + 1] : botL[i + 1], { radius: webRadius, mat: webMat }));
      emit(addStrut(group, even ? botR[i] : topR[i], even ? topR[i + 1] : botR[i + 1], { radius: webRadius, mat: webMat }));
      // Bottom wind-bracing diagonal across the span width
      if (includeBottomLateral) {
        emit(addStrut(group, even ? botL[i] : botR[i], even ? botR[i + 1] : botL[i + 1], { radius: webRadius * 0.8, mat: webMat }));
      }
    }
  }

  return { topL, topR, botL, botR, members };
}
