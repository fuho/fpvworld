// Infrastructure world assets.

import * as THREE from 'three';
import { makeRng, range, threeToPhys, mesh, MAT, catenaryY } from './_kit.js';

// ---------------------------------------------------------------------------
// Internal helpers — do NOT export (keep the public API surface unchanged)
// ---------------------------------------------------------------------------

/**
 * True catenary (hyperbolic cosine) height at normalised parameter t ∈ [0,1].
 *
 * The catenary hangs between `from` and `to` in 3-D. We work in the vertical
 * plane that contains both endpoints. The shape is:
 *
 *   y(s) = a·cosh(s / a) + k
 *
 * where s is horizontal arc-length in that plane. `sag` is the maximum
 * midpoint drop below the chord connecting the two endpoints — we solve for `a`
 * numerically so the cosh curve droops by exactly that amount at the midpoint.
 *
 * Endpoint heights are honoured exactly: the returned y-value at t=0 equals
 * from[1] and at t=1 equals to[1].
 *
 * @param {number[]} from  [x,y,z] world position of the wire's start (three.js frame)
 * @param {number[]} to    [x,y,z] world position of the wire's end
 * @param {number}   sag   Midpoint drop below the straight chord, in metres (≥ 0)
 * @param {number}   t     Parameter in [0,1]
 * @returns {number}  y coordinate (height) at parameter t
 */
function catenaryCoshY(from, to, sag, t) {
  // Horizontal span in 3-D (XZ plane distance). Use the same `t` as horizontal
  // parameter along the chord — this is the "parabolic" parametrisation but
  // the vertical profile now follows a true cosh curve.
  const dx = to[0] - from[0];
  const dz = to[2] - from[2];
  const horizSpan = Math.sqrt(dx * dx + dz * dz) || 1e-6; // avoid /0

  // Horizontal position in the cable-plane at parameter t: [0, L]
  const s = t * horizSpan;
  const halfL = horizSpan * 0.5;

  // For the true catenary  y(s) = a·cosh((s - halfL)/a) + k
  //   • At the midpoint (s = halfL): y = a + k  (minimum, since cosh(0)=1)
  //   • At the ends (s = 0 or L):   y = a·cosh(halfL/a) + k
  //
  // When sag = 0 we degrade to a straight chord (no numeric issues).
  if (sag <= 0) {
    // Linear interpolation of heights along the chord
    return from[1] + (to[1] - from[1]) * t;
  }

  // The midpoint of the chord has height chordMid.
  const chordMid = (from[1] + to[1]) * 0.5;
  // The lowest point of the catenary (at s = halfL for a level span) sits
  // at chordMid - sag.
  // For an unequal-height span the midpoint of the chord is still the
  // reference; sag is defined relative to the chord midpoint.
  //
  // We need to find `a` such that:
  //   a·cosh(halfL/a) - a = sag
  //   i.e. a·(cosh(halfL/a) - 1) = sag
  //
  // Solve with Newton-Raphson on f(a) = a·(cosh(L/2a) - 1) - sag = 0.
  // For large `a` the wire is almost straight; for small `a` it sags more.
  // Initial guess: from the parabola approximation, sag ≈ L²/(8a) → a ≈ L²/(8·sag).

  let a = (horizSpan * horizSpan) / (8 * sag);
  // Clamp to a sensible range so cosh doesn't overflow.
  a = Math.max(a, 0.01);

  for (let iter = 0; iter < 30; iter++) {
    const u = halfL / a;
    const coshu = Math.cosh(u);
    const sinhu = Math.sinh(u);
    const f  = a * (coshu - 1) - sag;
    const df = (coshu - 1) - u * sinhu; // d/da [a*(cosh(L/2a)-1)]
    if (Math.abs(df) < 1e-14) break;
    const da = -f / df;
    a = Math.max(a + da, 0.001);
    if (Math.abs(da) < 1e-9) break;
  }

  // catenary height in local cable-plane frame (origin at midpoint of span,
  // hanging downward from the chord midpoint):
  //   h_local(s) = a·cosh((s - halfL)/a) - a
  // Maps to:
  //   h_local(0) = h_local(L) = a·cosh(halfL/a) - a  = sag
  //   h_local(halfL) = 0   (at the chord midpoint, no extra drop here yet)
  //
  // We want the catenary to drop BELOW the chord, so:
  //   y_catenary(t) = chord_y(t) - [sag - h_local(s)]
  //                 = chord_y(t) - sag + a·cosh((s - halfL)/a) - a
  const chordY = from[1] + (to[1] - from[1]) * t;
  const localH = a * Math.cosh((s - halfL) / a) - a;
  // localH goes from sag (at the ends, t=0 and t=1) to 0 (at mid).
  // "sag - localH" gives the extra drop below the chord at each point.
  return chordY - (sag - localH);
}

// ---------------------------------------------------------------------------
// Rust-streak helper — adds a seeded drip-streak decal (flat thin box) on a
// surface, oriented vertically. Visual only; no colliders.
// ---------------------------------------------------------------------------
function addRustStreaks(group, rng, count, xRange, yBase, yTop, z, rustColor) {
  const mat = new THREE.MeshLambertMaterial({
    color: rustColor ?? 0x7a4020,
    transparent: true,
    opacity: 0.45,
  });
  for (let i = 0; i < count; i++) {
    const sx = range(rng, xRange[0], xRange[1]);
    const sh = range(rng, 0.15, 0.6);
    const sy = range(rng, yBase, yTop - sh);
    const streak = mesh(new THREE.BoxGeometry(range(rng, 0.03, 0.07), sh, 0.01), mat,
      sx, sy + sh / 2, z);
    group.add(streak);
  }
}

// Bolt-head detail — a ring of small cylinder studs radially around a vertical Y-axis cylinder.
function addBoltRing(group, mat, count, radius, y, z = 0, boltR = 0.025, boltH = 0.04) {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const bx = Math.cos(a) * radius;
    const bz = Math.sin(a) * radius + z;
    const bolt = mesh(new THREE.CylinderGeometry(boltR, boltR, boltH, 5), mat, bx, y, bz);
    bolt.rotation.order = 'YXZ';
    bolt.rotation.y = -a;
    bolt.rotation.z = Math.PI / 2; // point cylinder axis radially outward
    group.add(bolt);
  }
}

// --- 3. power pole + wire span -----------------------------------------------

export function createPowerPole(seed = 1, { height = 9 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const r = 0.12;

  // Pole body — more segments, slight taper
  group.add(mesh(new THREE.CylinderGeometry(r * 0.7, r, height, 10), MAT.wood, 0, height / 2, 0));

  // Base collar — prevents the pole from "floating" out of the ground
  const collarMat = new THREE.MeshLambertMaterial({ color: 0x5a4030 });
  group.add(mesh(new THREE.CylinderGeometry(r * 1.4, r * 1.6, 0.3, 8), collarMat, 0, 0.15, 0));

  // Primary cross-arm
  const armW = range(rng, 1.6, 2.2);
  const armY = height - 0.5;
  group.add(mesh(new THREE.BoxGeometry(armW, 0.12, 0.12), MAT.wood, 0, armY, 0));

  // Secondary lower cross-arm (narrower — neutral/ground wires)
  const arm2W = armW * 0.65;
  const arm2Y = armY - 1.1;
  group.add(mesh(new THREE.BoxGeometry(arm2W, 0.10, 0.10), MAT.wood, 0, arm2Y, 0));

  // Support braces angled cleanly from the pole shaft up to the cross-arm ends
  const braceMat = new THREE.MeshLambertMaterial({ color: 0x7a5c35 });
  for (const xs of [-1, 1]) {
    // Primary arm brace
    const brace = mesh(new THREE.BoxGeometry(0.06, 0.56, 0.06), braceMat,
      xs * armW * 0.20, armY - 0.22, 0);
    brace.rotation.z = -xs * 0.72;
    group.add(brace);
    // Secondary arm brace
    const brace2 = mesh(new THREE.BoxGeometry(0.05, 0.42, 0.05), braceMat,
      xs * arm2W * 0.20, arm2Y - 0.16, 0);
    brace2.rotation.z = -xs * 0.72;
    group.add(brace2);
  }

  // Insulators — tapered dark cylinders on both arms
  const insulatorMat = new THREE.MeshLambertMaterial({ color: 0x2a2a40 });
  for (const xs of [-1, 0, 1]) {
    // Primary arm insulators
    group.add(mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.18, 6), insulatorMat,
      xs * armW * 0.45, armY + 0.12, 0));
    // Insulator top cap disc
    group.add(mesh(new THREE.CylinderGeometry(0.07, 0.04, 0.04, 6), insulatorMat,
      xs * armW * 0.45, armY + 0.22, 0));
    // Insulator petticoat (lower flange, adds drama)
    group.add(mesh(new THREE.CylinderGeometry(0.065, 0.05, 0.03, 6), insulatorMat,
      xs * armW * 0.45, armY + 0.07, 0));
  }

  // Secondary arm insulators (just two — left/right)
  for (const xs of [-1, 1]) {
    group.add(mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.15, 6), insulatorMat,
      xs * arm2W * 0.45, arm2Y + 0.10, 0));
    group.add(mesh(new THREE.CylinderGeometry(0.06, 0.035, 0.03, 6), insulatorMat,
      xs * arm2W * 0.45, arm2Y + 0.18, 0));
  }

  // Metal band / hoop tying arm to pole at primary arm — suggests a real lag-bolt assembly
  const bandMat = new THREE.MeshLambertMaterial({ color: 0x888880 });
  group.add(mesh(new THREE.CylinderGeometry(r * 1.05, r * 1.05, 0.08, 8), bandMat, 0, armY, 0));
  group.add(mesh(new THREE.CylinderGeometry(r * 1.05, r * 1.05, 0.08, 8), bandMat, 0, arm2Y, 0));

  // Staple / U-bolt near base (visual grounding wire detail)
  group.add(mesh(new THREE.BoxGeometry(r * 3, 0.04, 0.03), braceMat, 0, height * 0.12, r + 0.01));

  // Rust streak drips on the south face of the pole
  addRustStreaks(group, rng, 3, [-r * 0.5, r * 0.5], height * 0.15, height * 0.6, r + 0.005);

  // Wire attachment points — tiny hook cylinder on the tip of each insulator cap
  const hookMat = new THREE.MeshLambertMaterial({ color: 0x606060 });
  for (const xs of [-1, 0, 1]) {
    group.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.06, 4), hookMat,
      xs * armW * 0.45, armY + 0.27, 0));
  }
  for (const xs of [-1, 1]) {
    group.add(mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.05, 4), hookMat,
      xs * arm2W * 0.45, arm2Y + 0.22, 0));
  }

  return {
    group,
    // wireAnchors: positions where primary wires connect — top of insulator hooks
    wireAnchors: [-armW * 0.45, 0, armW * 0.45].map((x) => [x, armY + 0.27, 0]),
    // lowerWireAnchors: secondary lower cross-arm neutral/telecom wire anchors
    lowerWireAnchors: [-arm2W * 0.45, arm2W * 0.45].map((x) => [x, arm2Y + 0.22, 0]),
    colliders: [
      { type: 'capsule', a: [0, 0, 0], b: [0, 0, height], radius: r },
      { type: 'capsule', a: threeToPhys(-armW / 2, armY, 0), b: threeToPhys(armW / 2, armY, 0), radius: 0.08 },
    ],
  };
}

// Sagging wire between two world-space points (three.js frame). Returns a
// Line plus a chain of thin capsule colliders following the catenary.
export function createWireSpan(from, to, { sag = 0.8, segments = 16 } = {}) {
  const pts = [];
  const colliders = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const x = from[0] + (to[0] - from[0]) * t;
    // True catenary (cosh) sag — replaces the parabolic catenaryY approximation.
    // The curve EXACTLY starts at from[1] (t=0) and ends at to[1] (t=1).
    const y = catenaryCoshY(from, to, sag, t);
    const z = from[2] + (to[2] - from[2]) * t;
    pts.push(new THREE.Vector3(x, y, z));
    if (i > 0) {
      const p = pts[i - 1];
      colliders.push({
        type: 'capsule',
        a: threeToPhys(p.x, p.y, p.z),
        b: threeToPhys(x, y, z),
        radius: 0.02,
      });
    }
  }
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), MAT.wire);
  return { group: line, colliders };
}

// --- 4. fence run ------------------------------------------------------------

// Post-and-rail fence along +x from the origin. length in meters.
export function createFence(seed = 1, { length = 12, height = 1.1, spacing = 2.0, groundAt = null } = {}) {
  const rng = makeRng(seed);
  const gAt = groundAt ?? (() => 0);
  const group = new THREE.Group();
  const colliders = [];
  const posts = Math.max(2, Math.round(length / spacing) + 1);
  const step = length / (posts - 1);
  const base = [];

  // Post cap mat — lighter wood tone
  const capMat = new THREE.MeshLambertMaterial({ color: 0xb0905a });
  const postMat = new THREE.MeshLambertMaterial({ color: 0x9a7a55 });
  // Rail colours — slight variation per span for a weathered look
  const railPalette = [0x9a7a55, 0x907050, 0xa48060, 0x8a6a48, 0x9e7c58];
  // Rust / grime detail material
  const grimeMat = new THREE.MeshLambertMaterial({
    color: 0x7a5535, transparent: true, opacity: 0.4,
  });
  const stapleMat = new THREE.MeshLambertMaterial({ color: 0x888880 });

  for (let i = 0; i < posts; i++) {
    const x = i * step;
    const g = gAt(x, 0);
    base.push(g);
    const lean = range(rng, -0.03, 0.03);

    // Post body
    const post = mesh(new THREE.BoxGeometry(0.09, height, 0.09), postMat,
      x, g + height / 2, 0);
    post.rotation.z = lean;
    group.add(post);

    // Decorative post cap — a small pyramid-ish bevel on top
    const capGeo = new THREE.CylinderGeometry(0.04, 0.06, 0.1, 4);
    const cap = mesh(capGeo, capMat, x, g + height + 0.05, 0);
    cap.rotation.y = Math.PI / 4;
    group.add(cap);

    // Weathering: occasional dark knot mark on post face
    if (rng() > 0.55) {
      group.add(mesh(new THREE.BoxGeometry(0.04, range(rng, 0.06, 0.12), 0.01), grimeMat,
        x + range(rng, -0.02, 0.02), g + range(rng, height * 0.3, height * 0.7), 0.046));
    }

    colliders.push({ type: 'capsule', a: [x, 0, g], b: [x, 0, g + height], radius: 0.05 });
  }

  // Rails — two per span with weathered knots suggested by colour variation.
  // Rails start and end exactly at post centres so there are NO gaps.
  for (const fy of [height * 0.55, height * 0.95]) {
    for (let i = 0; i < posts - 1; i++) {
      // Rail endpoints sit flush at post-face centres
      const x0 = i * step, x1 = (i + 1) * step;
      const y0 = base[i] + fy, y1 = base[i + 1] + fy;
      const railLen = Math.hypot(x1 - x0, y1 - y0);
      const railMat = new THREE.MeshLambertMaterial({
        color: railPalette[i % railPalette.length],
      });
      // Use BoxGeometry so rails have visible thickness (not flat)
      const rail = mesh(new THREE.BoxGeometry(railLen, 0.07, 0.04), railMat,
        (x0 + x1) / 2, (y0 + y1) / 2, 0);
      rail.rotation.z = Math.atan2(y1 - y0, x1 - x0);
      group.add(rail);

      // End connector plates — small overlapping squares where rail meets post
      const plateMat = new THREE.MeshLambertMaterial({ color: 0x888870 });
      for (const ex of [x0, x1]) {
        const ey = ex === x0 ? y0 : y1;
        group.add(mesh(new THREE.BoxGeometry(0.05, 0.09, 0.05), plateMat, ex, ey, 0));
      }

      // Occasional weathering streak on a rail span
      if (rng() > 0.6) {
        const wx = (x0 + x1) / 2 + range(rng, -step * 0.3, step * 0.3);
        const wy = (y0 + y1) / 2;
        group.add(mesh(new THREE.BoxGeometry(range(rng, 0.04, 0.1), 0.02, 0.02), grimeMat,
          wx, wy, 0.022));
      }

      colliders.push({
        type: 'capsule', a: [x0, 0, y0], b: [x1, 0, y1], radius: 0.035,
      });
    }
  }

  // Wire tension staples — tiny U shapes halfway up each post (visual only)
  for (let i = 0; i < posts; i++) {
    const x = i * step;
    const g = base[i];
    for (const fy of [height * 0.55, height * 0.95]) {
      group.add(mesh(new THREE.BoxGeometry(0.1, 0.03, 0.05), stapleMat,
        x, g + fy, 0.05));
    }
  }

  return { group, colliders };
}

// --- 10. water tower -------------------------------------------------------------

export function createWaterTower(seed = 1, { height = 14, tankR = 3 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const legR = 0.1;
  const legSpread = tankR * 0.75;
  const tankH = tankR * 1.1;
  const tankY = height - tankH / 2;
  const colliders = [];

  // Legs
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const x = Math.cos(a) * legSpread, z = Math.sin(a) * legSpread;
    const leg = mesh(new THREE.CylinderGeometry(legR, legR, height - tankH, 8), MAT.metalDark,
      x * 0.9, (height - tankH) / 2, z * 0.9);
    leg.lookAt(new THREE.Vector3(x * 0.5, height - tankH, z * 0.5));
    leg.rotateX(Math.PI / 2);
    group.add(leg);
    colliders.push({
      type: 'capsule',
      a: threeToPhys(x, 0, z),
      b: threeToPhys(x * 0.6, height - tankH, z * 0.6),
      radius: legR,
    });
  }

  // Cross bracing between legs — X-pattern at two heights
  const braceMat = new THREE.MeshLambertMaterial({ color: 0x5a6570 });
  for (let i = 0; i < 4; i++) {
    const a0 = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const a1 = ((i + 1) / 4) * Math.PI * 2 + Math.PI / 4;
    for (const hf of [0.25, 0.6]) {
      const hy = (height - tankH) * hf;
      const x0 = Math.cos(a0) * legSpread * (1 - hf * 0.4) * 0.9;
      const z0 = Math.sin(a0) * legSpread * (1 - hf * 0.4) * 0.9;
      const x1 = Math.cos(a1) * legSpread * (1 - hf * 0.4) * 0.9;
      const z1 = Math.sin(a1) * legSpread * (1 - hf * 0.4) * 0.9;
      const bLen = Math.hypot(x1 - x0, z1 - z0);
      const brace = mesh(new THREE.BoxGeometry(0.07, 0.07, bLen), braceMat,
        (x0 + x1) / 2, hy, (z0 + z1) / 2);
      brace.rotation.y = Math.atan2(x1 - x0, z1 - z0);
      group.add(brace);
    }
  }

  // Gusset plates at the top of each leg (where legs meet the tank base ring)
  const gussetMat = new THREE.MeshLambertMaterial({ color: 0x4a5560 });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const gx = Math.cos(a) * legSpread * 0.5;
    const gz = Math.sin(a) * legSpread * 0.5;
    const gy = height - tankH;
    group.add(mesh(new THREE.BoxGeometry(0.22, 0.22, 0.06), gussetMat, gx, gy, gz));
  }

  // Tank body — more cylinder segments for rounder silhouette
  const tankMat = new THREE.MeshLambertMaterial({ color: 0x9aa0a6 });
  group.add(mesh(new THREE.CylinderGeometry(tankR, tankR, tankH, 20), tankMat, 0, tankY, 0));

  // Rivet bands around the tank (3 bands)
  const rivetBandMat = new THREE.MeshLambertMaterial({ color: 0x5a6570 });
  for (let rb = 0; rb < 3; rb++) {
    const rbY = tankY - tankH / 2 + tankH * ((rb + 1) / 4);
    group.add(mesh(new THREE.CylinderGeometry(tankR + 0.04, tankR + 0.04, 0.08, 20), rivetBandMat,
      0, rbY, 0));
    // Bolt ring on each rivet band
    const boltRingMat = new THREE.MeshLambertMaterial({ color: 0x3a4550 });
    addBoltRing(group, boltRingMat, 16, tankR + 0.05, rbY, 0, 0.02, 0.05);
  }

  // Conical roof
  group.add(mesh(new THREE.CylinderGeometry(0.01, tankR, tankR * 0.5, 20), MAT.metalDark,
    0, height + tankR * 0.25, 0));

  // Vent pipe on roof
  group.add(mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.5, 6), MAT.metalDark,
    tankR * 0.3, height + tankR * 0.5 + 0.25, 0));

  // Ladder — thin rungs on one side running up the leg to the tank
  const ladderMat = new THREE.MeshLambertMaterial({ color: 0x4a5560 });
  const ladderX = legSpread * 0.9; // on the east leg
  const rungCount = Math.round(height / 0.45);
  // Ladder rails
  for (const off of [-0.12, 0.12]) {
    group.add(mesh(new THREE.BoxGeometry(0.04, height - 0.5, 0.04), ladderMat,
      ladderX + off, (height - 0.5) / 2, 0));
  }
  // Rungs
  for (let rr = 0; rr < rungCount; rr++) {
    const ry = 0.5 + rr * (height / rungCount);
    group.add(mesh(new THREE.BoxGeometry(0.28, 0.03, 0.03), ladderMat,
      ladderX, ry, 0));
  }

  // Handrail ring at tank base — TorusGeometry lies in XY by default, rotate into XZ
  const handrail = mesh(new THREE.TorusGeometry(tankR + 0.14, 0.04, 6, 24), rivetBandMat,
    0, tankY - tankH / 2 - 0.15, 0);
  handrail.rotation.x = Math.PI / 2;
  group.add(handrail);

  // Rust streaks dripping down the tank body — seeded so each instance differs
  const rustStreakCount = 3 + Math.floor(rng() * 4);
  const rustMat = new THREE.MeshLambertMaterial({
    color: 0x7a3810, transparent: true, opacity: 0.38,
  });
  for (let rs = 0; rs < rustStreakCount; rs++) {
    const ra = rng() * Math.PI * 2;
    const rx = Math.cos(ra) * (tankR + 0.01);
    const rz = Math.sin(ra) * (tankR + 0.01);
    const rh = range(rng, 0.2, 0.7);
    const ry = range(rng, tankY - tankH * 0.4, tankY + tankH * 0.3);
    const streak = mesh(new THREE.BoxGeometry(range(rng, 0.04, 0.09), rh, 0.01), rustMat,
      rx, ry, rz);
    streak.rotation.y = ra;
    group.add(streak);
  }

  colliders.push({
    type: 'capsule',
    a: [0, 0, height - tankH],
    b: [0, 0, height],
    radius: tankR,
  });
  return { group, colliders };
}

// --- 11. bridge / overpass ------------------------------------------------------

// Flat deck on two pillars, spanning along local x. The under-then-over move.
export function createBridge(seed = 1, { span = 14, deckH = 4, width = 4, groundAt = null } = {}) {
  const rng = makeRng(seed);
  const gAt = groundAt ?? (() => 0);
  const group = new THREE.Group();
  const deckT = 0.4;

  // Deck slab
  group.add(mesh(new THREE.BoxGeometry(span, deckT, width), MAT.metalDark,
    0, deckH + deckT / 2, 0));

  // Expansion joint seam detail at mid-span — a thin dark line
  const seamMat = new THREE.MeshLambertMaterial({ color: 0x1a1a1a });
  group.add(mesh(new THREE.BoxGeometry(0.05, deckT + 0.01, width + 0.02), seamMat,
    0, deckH + deckT / 2, 0));

  // Side guard rails — more visual detail: top bar + bottom bar + verticals
  const railMat = new THREE.MeshLambertMaterial({ color: 0x888890 });
  for (const zs of [-1, 1]) {
    const rz = zs * (width / 2 - 0.04);
    // Top rail
    group.add(mesh(new THREE.BoxGeometry(span, 0.08, 0.08), railMat,
      0, deckH + deckT + 0.6, rz));
    // Mid rail
    group.add(mesh(new THREE.BoxGeometry(span, 0.06, 0.06), railMat,
      0, deckH + deckT + 0.35, rz));
    // Bottom kick rail
    group.add(mesh(new THREE.BoxGeometry(span, 0.05, 0.05), MAT.metalDark,
      0, deckH + deckT + 0.08, rz));

    // Vertical balusters every 1.5 m
    const balCount = Math.round(span / 1.5);
    for (let b = 0; b <= balCount; b++) {
      const bx = -span / 2 + b * (span / balCount);
      group.add(mesh(new THREE.BoxGeometry(0.06, 0.65, 0.06), railMat,
        bx, deckH + deckT + 0.33, rz));
    }
  }

  // Under-deck steel girder truss on each side — tucked cleanly beneath deckH
  // with bottom chord and web diagonals so tall bridges never have floating struts.
  const trussH = Math.min(1.5, Math.max(0.65, deckH * 0.28));
  const trussPanels = Math.max(4, Math.round(span / 2.6));
  const panelW = span / trussPanels;
  const trussMat = new THREE.MeshLambertMaterial({ color: 0x6c747c });
  const diagLen = Math.hypot(panelW, trussH);
  const diagAngle = Math.atan2(panelW, trussH);
  for (const zs of [-1, 1]) {
    const rz = zs * (width / 2 - 0.16);
    // Lower steel chord beam running between the two concrete piers
    group.add(mesh(new THREE.BoxGeometry(span - 0.8, 0.14, 0.14), trussMat,
      0, deckH - trussH, rz));
    // Vertical stiffener posts + alternating Pratt/Warren diagonals
    for (let t = 0; t < trussPanels; t++) {
      const x0 = -span / 2 + t * panelW;
      const tx = x0 + panelW * 0.5;
      if (t > 0) {
        group.add(mesh(new THREE.BoxGeometry(0.10, trussH, 0.10), trussMat,
          x0, deckH - trussH * 0.5, rz));
      }
      const diag = mesh(new THREE.BoxGeometry(0.09, diagLen, 0.09), trussMat,
        tx, deckH - trussH * 0.5, rz);
      diag.rotation.z = t % 2 === 0 ? diagAngle : -diagAngle;
      group.add(diag);
    }
  }

  // Bolt rows on the truss chords — adds mechanical thickness/realism
  const boltMat = new THREE.MeshLambertMaterial({ color: 0x404448 });
  const boltStep = span / Math.max(trussPanels * 2, 4);
  for (let b = 0; b <= Math.round(span / boltStep); b++) {
    const bx = -span / 2 + b * boltStep;
    for (const zs of [-1, 1]) {
      const rz = zs * (width / 2 - 0.16);
      group.add(mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.07, 5), boltMat,
        bx, deckH + deckT * 0.5, rz));
    }
  }

  // Rust streaks on the underside of the deck — seeded
  const deckRustMat = new THREE.MeshLambertMaterial({
    color: 0x6a3010, transparent: true, opacity: 0.35,
  });
  const streakCount = 2 + Math.floor(rng() * 3);
  for (let rs = 0; rs < streakCount; rs++) {
    const sx = range(rng, -span * 0.4, span * 0.4);
    const sh = range(rng, 0.3, 0.9);
    const sz = range(rng, -width * 0.3, width * 0.3);
    group.add(mesh(new THREE.BoxGeometry(0.06, sh, 0.015), deckRustMat,
      sx, deckH - sh / 2, sz));
  }

  // Pillars — extend down into sloped terrain if groundAt dips below origin
  const pillarW = 0.85;
  const pillarMat = new THREE.MeshLambertMaterial({ color: 0xb0a898 });
  for (const xs of [-1, 1]) {
    const px = xs * (span / 2 - pillarW / 2);
    const localG = gAt(px, 0);
    const baseY = Math.min(0, localG - 0.8);
    const pierH = deckH - baseY;
    group.add(mesh(new THREE.BoxGeometry(pillarW, pierH, width * 0.8), pillarMat,
      px, baseY + pierH / 2, 0));
    // Pillar base plinth at ground contact
    const plinthY = Math.max(baseY, localG);
    group.add(mesh(new THREE.BoxGeometry(pillarW + 0.35, 0.3, width * 0.8 + 0.25), pillarMat,
      px, plinthY + 0.15, 0));
    // Pillar cap beam
    group.add(mesh(new THREE.BoxGeometry(pillarW + 0.25, 0.24, width + 0.12), pillarMat,
      px, deckH - 0.12, 0));
    // Pillar construction joint lines — horizontal seams suggesting poured lifts
    const jointMat = new THREE.MeshLambertMaterial({ color: 0x908880 });
    for (const jy of [deckH * 0.33, deckH * 0.66]) {
      group.add(mesh(new THREE.BoxGeometry(pillarW + 0.01, 0.04, width * 0.8 + 0.01), jointMat,
        px, jy, 0));
    }
  }

  const box = (x, y, z, hx, hy, hz) => (
    { type: 'box', center: threeToPhys(x, y, z), half: [hx, hz, hy], yaw: 0 }
  );
  return {
    group,
    colliders: [
      box(0, deckH + deckT / 2, 0, span / 2, deckT / 2, width / 2),
      box(0, deckH + deckT + 0.6, -(width / 2 - 0.04), span / 2, 0.04, 0.04),
      box(0, deckH + deckT + 0.6, width / 2 - 0.04, span / 2, 0.04, 0.04),
      box(-(span / 2 - pillarW / 2), deckH / 2, 0, pillarW / 2, deckH / 2, width * 0.4),
      box(span / 2 - pillarW / 2, deckH / 2, 0, pillarW / 2, deckH / 2, width * 0.4),
    ],
  };
}

// --- 12. pipe tunnel --------------------------------------------------------------

// Open-ended horizontal pipe along local z, big enough to fly through.
// Collider: a ring of capsules around the bore so the inside stays hollow.
export function createPipeTunnel(seed = 1, { radius = 1.6, length = 8 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const wallT = 0.12;

  // Pipe colour varies slightly — old steel tones
  const pipeColors = [0x7a7f85, 0x6f787e, 0x858a8f, 0x7a8070];
  const pipeColor = pipeColors[(seed ^ (seed >>> 4)) % pipeColors.length];
  const pipeMat = new THREE.MeshLambertMaterial({
    color: pipeColor,
    side: THREE.DoubleSide,
  });

  const geo = new THREE.CylinderGeometry(radius + wallT, radius + wallT, length, 24, 1, true);
  const pipe = new THREE.Mesh(geo, pipeMat);
  pipe.rotation.x = Math.PI / 2;
  pipe.position.y = radius + wallT;
  pipe.castShadow = true;
  group.add(pipe);

  // End flanges — flat annular rings so the pipe "connects" to something
  const flangeMat = new THREE.MeshLambertMaterial({
    color: new THREE.Color(pipeColor).multiplyScalar(0.8),
  });
  for (const ez of [-length / 2, length / 2]) {
    // Outer flange rim (openEnded: true so the tunnel bore stays completely open!)
    const flangeGeo = new THREE.CylinderGeometry(
      radius + wallT + 0.14, radius + wallT + 0.14, 0.09, 20, 1, true,
    );
    const flange = new THREE.Mesh(flangeGeo, flangeMat);
    flange.rotation.x = Math.PI / 2;
    flange.position.set(0, radius + wallT, ez);
    group.add(flange);

    // Front & back annular flange faces — RingGeometry lies in XY (normal along Z)
    const innerFlangeMat = new THREE.MeshLambertMaterial({
      color: new THREE.Color(pipeColor).multiplyScalar(0.8),
      side: THREE.DoubleSide,
    });
    const innerFlangeGeo = new THREE.RingGeometry(radius, radius + wallT + 0.14, 20);
    for (const faceOff of [-0.045, 0.045]) {
      const innerFlange = new THREE.Mesh(innerFlangeGeo, innerFlangeMat);
      innerFlange.position.set(0, radius + wallT, ez + faceOff);
      group.add(innerFlange);
    }

    // Bolt ring around the Z-aligned circular flange (in the XY plane)
    const boltFM = new THREE.MeshLambertMaterial({ color: 0x3a3a3a });
    const boltRingR = radius + wallT + 0.08;
    for (let bi = 0; bi < 12; bi++) {
      const ba = (bi / 12) * Math.PI * 2;
      const bolt = mesh(
        new THREE.CylinderGeometry(0.022, 0.022, 0.12, 5),
        boltFM,
        Math.cos(ba) * boltRingR,
        radius + wallT + Math.sin(ba) * boltRingR,
        ez,
      );
      bolt.rotation.x = Math.PI / 2; // stud axis along pipe Z
      group.add(bolt);
    }
  }

  // Reinforcing ribs — circular rings around the Z-aligned pipe (TorusGeometry is already in XY)
  const ribCount = Math.max(2, Math.floor(length / 2.2));
  const ribMat = new THREE.MeshLambertMaterial({
    color: new THREE.Color(pipeColor).multiplyScalar(0.75),
  });
  for (let ri = 0; ri <= ribCount; ri++) {
    const rz = -length / 2 + ri * (length / ribCount);
    const rib = mesh(
      new THREE.TorusGeometry(radius + wallT + 0.04, 0.055, 6, 24),
      ribMat, 0, radius + wallT, rz,
    );
    group.add(rib);
  }

  // Grime / rust streaks — darker rings near the ribs
  const pc = pipeColor;
  const grimeColor = Math.floor(
    ((pc >> 16 & 0xff) * 0.65 + 0x5a * 0.35) * 0x10000 +
    ((pc >> 8  & 0xff) * 0.65 + 0x40 * 0.35) * 0x100 +
    ((pc       & 0xff) * 0.65 + 0x30 * 0.35)
  );
  const grimeMat = new THREE.MeshLambertMaterial({
    color: grimeColor,
    transparent: true,
    opacity: 0.4,
    side: THREE.DoubleSide,
  });
  const grimeCount = 2 + Math.floor(rng() * 3);
  for (let g = 0; g < grimeCount; g++) {
    const gz = range(rng, -length / 2 + 0.3, length / 2 - 0.3);
    const gh = range(rng, 0.3, 0.8);
    const grimeGeo = new THREE.CylinderGeometry(radius + wallT + 0.01, radius + wallT + 0.01, gh, 18, 1, true);
    const grimeM = new THREE.Mesh(grimeGeo, grimeMat);
    grimeM.rotation.x = Math.PI / 2;
    grimeM.position.set(0, radius + wallT, gz);
    group.add(grimeM);
  }

  // Extra rust drip streaks on the exterior — seeded vertical drips
  const rustDripMat = new THREE.MeshLambertMaterial({
    color: 0x7a3010, transparent: true, opacity: 0.42, side: THREE.DoubleSide,
  });
  const dripCount = 2 + Math.floor(rng() * 4);
  for (let d = 0; d < dripCount; d++) {
    const da = rng() * Math.PI * 2;
    const dz = range(rng, -length / 2 + 0.5, length / 2 - 0.5);
    const dh = range(rng, 0.15, 0.5);
    const dr = radius + wallT + 0.015;
    const dripGeo = new THREE.CylinderGeometry(0.025, 0.01, dh, 4, 1, true);
    const drip = new THREE.Mesh(dripGeo, rustDripMat);
    drip.rotation.x = Math.PI / 2;
    drip.rotation.z = da;
    drip.position.set(Math.cos(da) * dr, (radius + wallT) + Math.sin(da) * dr, dz);
    group.add(drip);
  }

  const colliders = [];
  const n = 12;
  const cy = radius + wallT;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const x = Math.cos(a) * (radius + wallT / 2);
    const y = cy + Math.sin(a) * (radius + wallT / 2);
    colliders.push({
      type: 'capsule',
      a: threeToPhys(x, y, -length / 2),
      b: threeToPhys(x, y, length / 2),
      radius: (Math.PI * radius) / n,
    });
  }
  return { group, colliders, boreCenterHeight: cy };
}

// --- signpost: "LAUNCH PAD ↑" arrow post at the pad edge ------------------
export function createLaunchSignpost(seed = 1, { postH = 2.2 } = {}) {
  const group = new THREE.Group();
  const postMat = new THREE.MeshLambertMaterial({ color: 0x888880 });
  const boardMat = new THREE.MeshLambertMaterial({ color: 0x22aa44 });
  const arrowMat = new THREE.MeshLambertMaterial({ color: 0xf0f0e8 });
  const boltMat = new THREE.MeshLambertMaterial({ color: 0x555550 });

  // Post (vertical cylinder) — more segments + slight taper
  group.add(new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.08, postH, 8),
    postMat,
  ).translateY(postH / 2));

  // Post base flange
  group.add(new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.14, 0.06, 8),
    postMat,
  ).translateY(0.03));

  // Sign board (flat box at the top of the post)
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.28, 0.06), boardMat);
  board.position.set(0, postH - 0.05, 0);
  group.add(board);

  // Board border (slightly darker frame)
  const borderMat = new THREE.MeshLambertMaterial({ color: 0x186830 });
  const border = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.32, 0.04), borderMat);
  border.position.set(0, postH - 0.05, -0.01);
  group.add(border);

  // Bolts at board corners
  for (const xs of [-1, 1]) for (const ys of [-1, 1]) {
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.06, 5), boltMat);
    bolt.rotation.x = Math.PI / 2;
    bolt.position.set(xs * 0.26, postH - 0.05 + ys * 0.1, 0.06);
    group.add(bolt);
  }

  // Arrow (thin vertical triangle pointing up in local space)
  const arrowGeo = new THREE.ConeGeometry(0.1, 0.22, 4);
  const arrow = new THREE.Mesh(arrowGeo, arrowMat);
  arrow.position.set(0, postH - 0.05, 0.065);
  arrow.rotation.x = Math.PI / 2;
  group.add(arrow);

  return {
    group,
    colliders: [
      { type: 'capsule', a: [0, 0, 0], b: [0, 0, postH], radius: 0.08 },
    ],
  };
}

// --- 13. streetlight ---------------------------------------------------------------

export function createStreetlight(seed = 1, { height = 6 } = {}) {
  const rng = makeRng(seed);
  const group = new THREE.Group();
  const r = 0.07;

  // Fluted pole base — slightly tapered cone at the bottom
  const baseMat = new THREE.MeshLambertMaterial({ color: 0x505055 });
  group.add(mesh(new THREE.CylinderGeometry(r * 1.8, r * 2.5, 0.6, 8), baseMat, 0, 0.3, 0));
  group.add(mesh(new THREE.CylinderGeometry(r, r * 1.8, 0.4, 8), baseMat, 0, 0.8, 0));

  // Main pole — more segments for rounder silhouette
  group.add(mesh(new THREE.CylinderGeometry(r * 0.75, r, height - 1.0, 10), MAT.metalDark,
    0, 1.0 + (height - 1.0) / 2, 0));

  // Curved arm — two angled segments for a swept look
  const arm1 = mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.9, 6), MAT.metalDark,
    0.3, height + 0.25, 0);
  arm1.rotation.z = -1.0;
  group.add(arm1);
  const arm2 = mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.5, 6), MAT.metalDark,
    0.75, height + 0.55, 0);
  arm2.rotation.z = -0.3;
  group.add(arm2);

  // Lamp housing — more detailed elongated box with visor
  const lampHousingMat = new THREE.MeshLambertMaterial({ color: 0x808080 });
  const head = mesh(new THREE.BoxGeometry(0.65, 0.15, 0.28), lampHousingMat,
    0.95, height + 0.6, 0);
  group.add(head);

  // Lamp visor / shade (slightly darker overhang)
  const visorMat = new THREE.MeshLambertMaterial({ color: 0x606060 });
  group.add(mesh(new THREE.BoxGeometry(0.72, 0.04, 0.32), visorMat,
    0.95, height + 0.69, 0));

  // Emissive lamp face — glowing warm sodium yellow
  const lampGlowMat = new THREE.MeshBasicMaterial({ color: 0xffe680 });
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.05, 0.2), lampGlowMat);
  lamp.position.set(0.95, height + 0.54, 0);
  group.add(lamp);

  // Lamp end cap (small cylinder)
  group.add(mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 6), lampHousingMat,
    0.62, height + 0.6, 0));

  return {
    group,
    colliders: [
      { type: 'capsule', a: [0, 0, 0], b: [0, 0, height], radius: r },
      { type: 'capsule', a: threeToPhys(0, height, 0), b: threeToPhys(1.1, height + 0.55, 0), radius: 0.08 },
    ],
  };
}
