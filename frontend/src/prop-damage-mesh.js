/**
 * prop-damage-mesh.js — Procedural swept airfoil propeller assemblies with
 * realistic asymmetric per-blade chipping, polycarbonate stress-whitening,
 * tip bending, jagged fractures, missing blades, and 1P eccentric wobble.
 *
 * Replaces uniform prop scaling with real crash geometry:
 *   stage 0: intact swept airfoil blade (matches quad-preview.js silhouette)
 *   stage 1: chipped leading edge + scuffed/notched tip
 *   stage 2: bent & twisted polycarbonate tip with white stress crease + split edge
 *   stage 3: jagged diagonal snapped stub (~45% span)
 *   stage 4: sheared/missing blade
 */

import * as THREE from 'three';

const TAU = Math.PI * 2;
const _bladeGeoCache = new Map();

/**
 * Deterministic per-blade damage stage, bend angles, and span fraction for one
 * motor at `damage ∈ [0, 1]`. Real impacts damage blades asymmetrically so an
 * impacted prop develops visible jaggedness and 1P imbalance instead of
 * shrinking symmetrically.
 *
 * @param {number} damage - motor prop damage in [0, 1]
 * @param {number} bladeCount - 2..6
 * @param {number} motorIndex - 0..N-1 (rotates which blade took the first hit)
 * @returns {{
 *   blades: Array<{ stage: number, span: number, flapRad: number, twistRad: number, stress: number }>,
 *   maxSpan: number,
 *   imbalance: number,
 * }}
 */
export function computeBladeDamageStates(damage, bladeCount = 3, motorIndex = 0) {
  const d = Math.max(0, Math.min(1, Number.isFinite(damage) ? damage : 0));
  const n = Math.max(2, Math.min(6, Math.round(bladeCount || 3)));
  const blades = [];

  // Staggered sensitivity offsets so blade A chips/bends/snaps before blade B/C.
  const lead = ((motorIndex % n) + n) % n;
  let maxSpan = 0;
  let cx = 0;
  let cy = 0;

  for (let b = 0; b < n; b++) {
    const rank = (b - lead + n) % n; // 0 = first-hit blade, 1 = second, ...
    const stagger = rank / Math.max(1, n); // 0.0, 0.33, 0.67 for 3-blade
    // Effective damage experienced by this specific blade
    const bd = Math.max(0, Math.min(1, (d - stagger * 0.24) / (1 - stagger * 0.16)));

    let stage = 0;
    let span = 1.0;
    let flapRad = 0;
    let twistRad = 0;
    let stress = 0;

    if (d <= 0.01) {
      stage = 0;
      span = 1.0;
    } else if (bd >= 0.94 && rank === 0 && n >= 3) {
      // Sheared completely off at root on severe crash
      stage = 4;
      span = 0.14;
      stress = 1.0;
    } else if (bd >= 0.62) {
      stage = 3; // Jagged snapped stub
      span = 0.46 + (rank % 2) * 0.08;
      flapRad = (rank % 2 === 0 ? 1 : -0.7) * 0.12 * bd;
      twistRad = (rank % 2 === 0 ? -1 : 1) * 0.18 * bd;
      stress = 0.9;
    } else if (bd >= 0.32) {
      stage = 2; // Bent & split outer tip
      span = 0.84;
      flapRad = (rank % 2 === 0 ? 1 : -0.6) * (0.10 + 0.16 * (bd - 0.32));
      twistRad = (rank % 2 === 0 ? 1 : -1) * (0.14 + 0.22 * (bd - 0.32));
      stress = 0.65;
    } else if (bd >= 0.06) {
      stage = 1; // Chipped leading edge / notched tip
      span = 0.95;
      flapRad = (rank % 2 === 0 ? 1 : -1) * 0.04 * bd;
      twistRad = 0.05 * bd;
      stress = 0.3;
    }

    const angle = (b / n) * TAU;
    cx += Math.cos(angle) * span;
    cy += Math.sin(angle) * span;
    if (span > maxSpan) maxSpan = span;

    blades.push({ stage, span, flapRad, twistRad, stress });
  }

  // Normalized radial center-of-mass imbalance (0 for symmetric intact prop, up to ~0.8)
  const imbalance = Math.min(1, Math.hypot(cx, cy) / Math.max(1, n * 0.45));
  return { blades, maxSpan: Math.max(0.32, maxSpan), imbalance };
}

/**
 * Build (or retrieve cached) single-blade BufferGeometry in physics motor-hub
 * coordinates: blade extends radially along `+Y` (`r ∈ [0.08, 1.0]`), chord
 * along `X`, aerodynamic pitch & lift along `+Z`.
 *
 * Includes per-vertex `color` attribute so bent creases and jagged fracture
 * teeth show authentic chalky polycarbonate stress-whitening while intact
 * regions stay pure `(1, 1, 1)` (preserving the base prop material color).
 *
 * @param {number} direction - `+1` or `-1`
 * @param {number} stage - `0` intact, `1` chipped, `2` bent/split, `3` snapped stub
 */
export function getDamagedBladeGeometry(direction, stage = 0) {
  const dir = direction < 0 ? -1 : 1;
  const st = Math.max(0, Math.min(3, stage | 0));
  const key = `${dir}:${st}`;
  if (_bladeGeoCache.has(key)) return _bladeGeoCache.get(key);

  const sections = st === 3 ? 12 : 18;
  const maxSpan = st === 3 ? 0.48 : (st === 2 ? 0.88 : (st === 1 ? 0.95 : 1.0));
  const points = [];
  const colors = [];
  const indices = [];

  for (let i = 0; i <= sections; i++) {
    const u = i / sections;       // 0..1 along surviving blade
    const t = u * maxSpan;        // normalized radial position 0..1
    const sweep = dir * (0.18 * t * t - 0.13 * t);
    let halfWidth = (0.044 + 0.095 * Math.sin(t * Math.PI * 0.82)) *
      (1 - 0.9 * Math.pow(t, 12));
    let pitch = dir * (0.55 - 0.31 * t);
    let zBend = 0;
    let tipJag = 0;
    let stressWhite = 0;

    if (st === 1) {
      // Stage 1: sharp leading-edge chip notch at t ∈ [0.64, 0.86] + rough tip edge
      if (t > 0.62 && t < 0.87) {
        const nt = (t - 0.62) / 0.25;
        const bite = Math.sin(nt * Math.PI);
        stressWhite = Math.max(stressWhite, bite * 0.55);
      }
      if (u > 0.88) {
        zBend += 0.018 * (u - 0.88) / 0.12;
        stressWhite = Math.max(stressWhite, (u - 0.88) / 0.12 * 0.45);
      }
    } else if (st === 2) {
      // Stage 2: polycarbonate tip folded/bent upward past t = 0.58 + crease whitening
      if (t > 0.55) {
        const bt = (t - 0.55) / (maxSpan - 0.55);
        zBend += 0.15 * bt * bt;
        pitch += dir * 0.42 * bt;
        halfWidth *= 1.0 - 0.26 * bt;
        // Crease line right around t = 0.58..0.72 turns chalky polycarbonate white
        const crease = Math.exp(-Math.pow((t - 0.60) / 0.08, 2));
        stressWhite = Math.max(stressWhite, crease * 0.85, bt * 0.4);
      }
    } else if (st === 3) {
      // Stage 3: snapped polycarbonate stub — jagged sawtooth fracture at outer rim
      if (u > 0.72) {
        const ft = (u - 0.72) / 0.28;
        stressWhite = Math.max(stressWhite, ft * 0.92);
        zBend += 0.04 * ft;
      }
    }

    for (let j = -2; j <= 2; j++) {
      const chord = j * 0.5; // -1 (trailing) .. +1 (leading)
      let cMod = chord;
      let localWhite = stressWhite;
      let radialJag = 0;

      // Leading-edge chip cutout on Stage 1 (only eats leading side, NOT shrinking blade)
      if (st === 1 && t > 0.63 && t < 0.86 && chord > 0) {
        const nt = (t - 0.63) / 0.23;
        const notch = Math.sin(nt * Math.PI) * 0.68;
        cMod = Math.max(-0.15, chord - notch);
        localWhite = Math.max(localWhite, notch * 0.95);
      }
      // Trailing-edge split tear on Stage 2
      if (st === 2 && t > 0.66 && chord < 0) {
        const split = ((t - 0.66) / (maxSpan - 0.66)) * 0.55;
        cMod = Math.min(0.1, chord + split);
        localWhite = Math.max(localWhite, split * 0.9);
      }
      // Jagged diagonal fracture teeth on Stage 3 snapped tip
      if (st === 3 && u > 0.76) {
        const jagWave = Math.sin((j + 2) * 2.4 + dir) * 0.045 + chord * 0.065;
        radialJag = jagWave * ((u - 0.76) / 0.24);
      } else if (st === 1 && u > 0.92) {
        tipJag = Math.sin((j + 2) * 3.1) * 0.025 * ((u - 0.92) / 0.08);
      }

      const x = cMod * halfWidth;
      const r = 0.08 + t * 0.92 + radialJag + tipJag;
      const z = x * pitch + (1 - chord * chord) * 0.017 + 0.016 * t * t + zBend;

      // Physics hub coords: X = chord/sweep, Y = radial span, Z = up
      points.push(sweep + x, r, z);

      // Pure white (1,1,1) preserves base color; stress-whitening pushes toward pale chalk
      const w = Math.min(1, localWhite);
      colors.push(1 + w * 0.65, 1 + w * 0.65, 1 + w * 0.65);

      if (j === 2 || i === sections) continue;
      const k = i * 5 + j + 2;
      indices.push(k, k + 5, k + 1, k + 1, k + 5, k + 6);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  _bladeGeoCache.set(key, geo);
  return geo;
}

/**
 * Create a spinning multi-blade propeller hub group for one motor in physics
 * body coordinates (`+Z` spin axis). Each blade can independently chip, bend,
 * snap, or shear off without shrinking the whole prop.
 */
export function createPropAssembly({ bladeCount, radius, direction, colorHex, motorIndex = 0 }) {
  const n = Math.max(2, Math.min(6, Math.round(bladeCount || 3)));
  const dir = direction < 0 ? -1 : 1;
  const hub = new THREE.Group();
  hub.name = `PropHub_${motorIndex}`;

  const material = new THREE.MeshLambertMaterial({
    color: colorHex,
    vertexColors: true,
    transparent: true,
    opacity: 1,
    side: THREE.DoubleSide,
    depthWrite: true,
  });

  const blades = [];
  const intactGeo = getDamagedBladeGeometry(dir, 0);
  const phaseOffset = 0.2 + motorIndex * 0.72;

  for (let b = 0; b < n; b++) {
    const pivot = new THREE.Group();
    pivot.rotation.z = (b / n) * TAU + phaseOffset;

    const mesh = new THREE.Mesh(intactGeo, material);
    mesh.scale.setScalar(radius);
    mesh.castShadow = true;
    mesh.renderOrder = 2;
    mesh.userData.sharedGeometry = true; // never dispose cached blade geometry
    pivot.add(mesh);
    hub.add(pivot);

    blades.push({ pivot, mesh, stage: 0 });
  }

  return {
    hub,
    material,
    blades,
    bladeCount: n,
    direction: dir,
    radius,
    motorIndex,
    lastDamageKey: -1,
  };
}

/**
 * Update a motor's multi-blade prop assembly + blur disc for current `damage`,
 * `spinAngle`, and `blur` (`0` = stationary crisp blades, `1` = full blur disc).
 */
export function updatePropAssembly(assembly, disc, { damage = 0, spinAngle = 0, blur = 0, baseColor }) {
  const d = Math.max(0, Math.min(1, Number.isFinite(damage) ? damage : 0));
  const { hub, material, blades, bladeCount, direction, radius, motorIndex } = assembly;

  // Quantize damage updates to 1% steps to avoid redundant work when pristine/steady
  const dmgKey = Math.round(d * 100);
  if (dmgKey !== assembly.lastDamageKey) {
    assembly.lastDamageKey = dmgKey;
    const state = computeBladeDamageStates(d, bladeCount, motorIndex);
    assembly._cachedState = state;

    for (let b = 0; b < blades.length; b++) {
      const slot = blades[b];
      const bs = state.blades[b];
      if (bs.stage >= 4) {
        slot.mesh.visible = false;
      } else {
        slot.mesh.visible = true;
        if (slot.stage !== bs.stage) {
          slot.mesh.geometry = getDamagedBladeGeometry(direction, bs.stage);
          slot.stage = bs.stage;
        }
        // Physical blade bend & twist — NEVER uniform shrinking!
        slot.mesh.rotation.set(bs.flapRad, bs.twistRad, 0);
        slot.mesh.scale.setScalar(radius);
      }
    }

    // Subtle scuff desaturation toward polycarbonate grey-white (not dark charcoal)
    const base = baseColor ?? 0x2cc8b0;
    const br = (base >> 16) & 0xff;
    const bg = (base >> 8) & 0xff;
    const bb = base & 0xff;
    const scuff = d * 0.24;
    const nr = Math.round(br + (0xc8 - br) * scuff);
    const ng = Math.round(bg + (0xcc - bg) * scuff);
    const nb = Math.round(bb + (0xd2 - bb) * scuff);
    const finalHex = (nr << 16) | (ng << 8) | nb;
    material.color.setHex(finalHex);
    if (disc?.material?.color) disc.material.color.setHex(finalHex);
  }

  const st = assembly._cachedState || { maxSpan: 1, imbalance: 0 };

  // Spin hub + authentic 1P eccentric wobble when damaged/imbalanced
  hub.rotation.z = spinAngle;
  if (d > 0.04) {
    const wobbleAmp = (0.025 + 0.085 * st.imbalance) * d;
    hub.rotation.x = Math.sin(spinAngle) * wobbleAmp;
    hub.rotation.y = Math.cos(spinAngle) * wobbleAmp;
  } else {
    hub.rotation.x = 0;
    hub.rotation.y = 0;
  }

  // Keep damaged blades slightly more visible at speed so the jagged flicker reads
  const ghostFloor = 0.15 + 0.18 * d;
  material.opacity = Math.max(ghostFloor, 1 - (1 - ghostFloor) * blur);
  material.depthWrite = blur < 0.5;

  // Blur disc tracks the surviving max blade tip (only narrows when ALL blades snap!)
  // and shifts slightly off-center with eccentric 1P flutter when unbalanced.
  if (disc) {
    const spanScale = st.maxSpan;
    disc.scale.set(spanScale, spanScale, 1);
    if (d > 0.08 && blur > 0.05) {
      const flutter = 1 - 0.25 * d * (0.5 + 0.5 * Math.sin(spinAngle * 2.0));
      disc.material.opacity = 0.45 * blur * flutter;
    }
  }
}
