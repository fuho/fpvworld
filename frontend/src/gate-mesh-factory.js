// gate-mesh-factory.js — build a Three.js mesh for a gate, branching on the
// gate's SHAPE/TYPE (gate-types.js). One factory the renderer + editor share so
// square vs round vs shaped fly-through gates and flag/pylon turn markers all
// read distinctly in-flight.
//
// LED look (race-design "iconic tracks"): fly-through frames are emissive,
// accent-coloured LED rings/frames that bloom in the cine cam's post-fx and
// still read bright when bloom is off; flag/pylon panels glow in their
// side-colour; the `finish` gate gets a HERO treatment (bigger opening +
// double-bright white-hot LED) so the finish line is unmistakable. Emissive
// intensity is matched to post-fx.js's bloomThreshold (0.85) so the frames
// actually glow rather than just look flat-bright.
//
// Contract every branch upholds so existing callers keep working:
//   • returns a single THREE.Object3D whose `.material` has a `.color`
//     (gate-editor.highlightSelection() tints `mesh.material.color`/`.emissive`),
//     and whose children (if any) hang off it so one scene.add / one _gateMeshes
//     entry covers the whole gate. Caller sets position / rotation.y / castShadow.
//   • the resolved accent colour is stashed on `mesh.userData.accentColor` so the
//     editor can restore the LED glow after de-selecting a gate.
//   • the object is oriented like the original torus path: the renderer adds the
//     gate straight to the scene with only position + rotation.y (NO X-basis
//     rotation), relying on THREE.TorusGeometry's default — a ring in the local
//     X-Y plane whose normal is local +Z. So we build everything in that frame:
//     a fly-through opening lies in the local X-Y plane, and local +Y is world
//     up (used by the flag pole). The caller then applies position + rotation.y.

import * as THREE from 'three';
import { gateShape } from './gate-types.js';

/// Orient a built gate mesh from its FULL physics-frame orientation — yaw, and
/// (P6) the banked/tilted roll + pitch — keeping the mesh's local +Z opening
/// normal aligned with race.js's gateNormal so what you SEE matches what SCORES.
///
/// We build the gate's local basis in the physics frame (the same intrinsic
/// yaw→pitch→roll as gateNormal): local +X = the gate's "right" (east) axis,
/// local +Y = its "up", local +Z = its forward/opening normal. Then we map each
/// physics vector into Three space (physics (x,y,z) → three (x, z, −y), matching
/// renderer.addGates's position map) and set the mesh quaternion from that basis.
/// A flat (yaw-only) gate reduces to the old rotation.y = yaw, so existing
/// courses render byte-identically.
export function applyGateOrientation(mesh, gate) {
  const yaw = Number.isFinite(gate.yaw_rad) ? gate.yaw_rad : 0;
  const pitch = Number.isFinite(gate.pitch_rad) ? gate.pitch_rad : 0;
  const roll = Number.isFinite(gate.roll_rad) ? gate.roll_rad : 0;

  const sy = Math.sin(yaw), cy = Math.cos(yaw);
  // After yaw: forward f=(sy,cy,0), right r=(cy,-sy,0), up u=(0,0,1).
  let fx = sy, fy = cy, fz = 0;
  let rx = cy, ry = -sy, rz = 0;
  let ux = 0, uy = 0, uz = 1;

  // Pitch about the local right axis r: f' = f·cosθ + u·sinθ, u' = -f·sinθ + u·cosθ.
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  let nfx = fx * cp + ux * sp, nfy = fy * cp + uy * sp, nfz = fz * cp + uz * sp;
  let nux = -fx * sp + ux * cp, nuy = -fy * sp + uy * cp, nuz = -fz * sp + uz * cp;
  fx = nfx; fy = nfy; fz = nfz; ux = nux; uy = nuy; uz = nuz;

  // Roll about the (now tilted) forward axis f: r'' = r·cosφ + u·sinφ,
  // u'' = -r·sinφ + u·cosφ. The normal f is unchanged (matches gateNormal).
  const cr = Math.cos(roll), sr = Math.sin(roll);
  let nrx = rx * cr + ux * sr, nry = ry * cr + uy * sr, nrz = rz * cr + uz * sr;
  let nux2 = -rx * sr + ux * cr, nuy2 = -ry * sr + uy * cr, nuz2 = -rz * sr + uz * cr;
  rx = nrx; ry = nry; rz = nrz; ux = nux2; uy = nuy2; uz = nuz2;

  // Map a physics-frame vector to Three space: (x, y, z) → (x, z, −y).
  const toThree = (vx, vy, vz) => new THREE.Vector3(vx, vz, -vy);
  const xAxis = toThree(rx, ry, rz);   // mesh local +X
  const yAxis = toThree(ux, uy, uz);   // mesh local +Y
  const zAxis = toThree(fx, fy, fz);   // mesh local +Z (opening normal)
  const m = new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis);
  mesh.quaternion.setFromRotationMatrix(m);
}

// Default fly-through accent (a bright LED cyan) for any gate/course that names
// no colour. Turn-marker side colours are kept distinct (see below).
const DEFAULT_ACCENT = 0x33ddff;
const FLAG_POLE_COLOR = 0x888888;
// Flag panel colour keyed off the required side so it reads at a glance which way
// to round it: round it keeping the panel on that side. These also glow.
const FLAG_LEFT_COLOR = 0x33ccff;  // cyan-ish: keep on your LEFT
const FLAG_RIGHT_COLOR = 0xffcc33; // amber-ish: keep on your RIGHT
// The hero finish gate's white-hot LED look — read as a bright finish line.
const FINISH_ACCENT = 0xffffff;

// Emissive intensity for a normal LED frame. post-fx.js extracts pixels whose
// luminance exceeds bloomThreshold = 0.85; a unit-bright emissive colour at
// this intensity clears that threshold so the frame blooms, while still looking
// like a lit LED (not blown-out) when bloom is off.
const LED_EMISSIVE_INTENSITY = 1.6;
// The hero finish gate is deliberately brighter so it out-glows every fly-through
// gate and the pilot can never miss the line.
const FINISH_EMISSIVE_INTENSITY = 2.4;

/// Resolve a gate's LED accent colour as a 0xRRGGBB int. Precedence (most
/// specific wins), all optional & backward-compatible:
///   1. explicit colour on the gate (`gate.accent` or `gate.color`)
///   2. the course's theme colour (opts.themeColor)
///   3. a hue-gradient along course order (opts.index / opts.count) so adjacent
///      gates differ and a pilot reads rough progress from colour alone
///   4. the default LED cyan
/// The `finish` gate ALWAYS uses the white-hot hero colour, ignoring 1–3, so the
/// finish line is unmistakable regardless of the course's theme.
/// Pure (no scene state) and exported for unit testing.
export function resolveGateAccent(gate, opts = {}) {
  if (isFinishGate(gate)) return FINISH_ACCENT;
  const explicit = gate && (gate.accent ?? gate.color);
  if (explicit != null) return new THREE.Color(explicit).getHex();
  if (opts.themeColor != null) return new THREE.Color(opts.themeColor).getHex();
  const { index, count } = opts;
  if (Number.isInteger(index) && Number.isInteger(count) && count > 0) {
    return gateOrderHue(index, count);
  }
  return DEFAULT_ACCENT;
}

/// LED hue along the course: cyan → magenta over the field so first/last gates
/// stay visually distinct and never wrap back to cyan. 0xRRGGBB int. Pure.
export function gateOrderHue(index, count) {
  const n = Math.max(1, count);
  const hue = (0.5 + (index / n) * 0.75) % 1;
  return new THREE.Color().setHSL(hue, 0.9, 0.6).getHex();
}

/// True if this gate is the HERO finish gate (drives the distinct treatment).
/// Exported so renderer/editor/tests share one definition.
export function isFinishGate(gate) {
  return !!gate && gate.type === 'finish';
}

/// Build the emissive LED material for a fly-through frame in `accent`. Uses
/// MeshStandardMaterial so the frame still takes a little scene light (reads as a
/// physical bar) while the emissive term drives the glow/bloom.
function ledMaterial(accent, { intensity = LED_EMISSIVE_INTENSITY } = {}) {
  return new THREE.MeshStandardMaterial({
    color: accent,
    emissive: accent,
    emissiveIntensity: intensity,
    metalness: 0.1,
    roughness: 0.35,
  });
}

/// Build a regular-N-gon torus (knot of `sides` segments) for the DRL shaped
/// fly-through gates. radialSegments low so the silhouette reads as straight
/// edges (a triangle/pentagon/hexagon), not a smooth ring.
function ngonTorus(radius, tube, sides) {
  // TorusGeometry tubularSegments == polygon edges ⇒ visible flat sides.
  return new THREE.TorusGeometry(radius, tube, 6, Math.max(3, sides));
}

/// Build a square-frame fly-through gate: four box bars around the opening, all
/// children of a small central hub mesh that sits at the gate center (origin).
/// The hub + all bars share ONE material, so gate-editor's `.material` tint
/// recolours the whole frame uniformly. Bars lie in the local X-Y plane so the
/// opening normal is local +Z, matching the old torus path.
function squareFrame(radius, tube, mat) {
  const half = radius;
  const thick = Math.max(tube, 0.04) * 2; // bar cross-section
  const len = half * 2 + thick;           // overlap at the corners

  // Hub: a tiny box at the center so the returned object's own geometry is at
  // the gate origin; the four bars hang off it as children sharing `mat`.
  const hub = new THREE.Mesh(new THREE.BoxGeometry(thick, thick, thick), mat);
  const mkBar = (w, h, x, y) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, thick), mat);
    m.position.set(x, y, 0);
    return m;
  };
  hub.add(
    mkBar(len, thick, 0, half),   // top
    mkBar(len, thick, 0, -half),  // bottom
    mkBar(thick, len, -half, 0),  // left
    mkBar(thick, len, half, 0),   // right
  );
  return hub;
}

/// Build the HERO finish gate: a white-hot, double-bright square LED frame with
/// extra corner "node" cubes so it reads as a distinct finish portal, not just a
/// brighter square. Shares ONE material (so the editor tint still works) plus a
/// second checker material for the alternating corner nodes — both disposed by
/// renderer.clearGates's subtree walk.
function finishGate(radius, tube) {
  const ledMat = ledMaterial(FINISH_ACCENT, { intensity: FINISH_EMISSIVE_INTENSITY });
  const frame = squareFrame(radius, tube, ledMat);

  // Alternating checker-coloured corner nodes (white / accent) for the classic
  // LED finish look. A second emissive material, distinct from the frame's, so
  // the contrast reads from a distance.
  const nodeMat = new THREE.MeshStandardMaterial({
    color: 0x111111,
    emissive: 0x111111,
    emissiveIntensity: 0.2,
    metalness: 0.1,
    roughness: 0.5,
  });
  const node = Math.max(tube, 0.04) * 3.2;
  const half = radius;
  const corners = [[-half, half], [half, half], [half, -half], [-half, -half]];
  corners.forEach(([x, y], i) => {
    const cube = new THREE.Mesh(
      new THREE.BoxGeometry(node, node, node),
      i % 2 === 0 ? ledMat : nodeMat,
    );
    cube.position.set(x, y, 0);
    frame.add(cube);
  });
  return frame;
}

/// Build a flag / pylon TURN MARKER: a vertical pole with a glowing flag panel
/// near the top, NO opening. Colour-coded by required pass side. The pole base
/// sits at the gate center; it extends upward (local +y = world up).
function flagMarker(gate) {
  const poleHeight = Math.max(gate.radius_m * 2, 1.5);
  const poleR = Math.max(gate.tube_radius_m, 0.04);
  const poleMat = new THREE.MeshStandardMaterial({
    color: FLAG_POLE_COLOR, metalness: 0.3, roughness: 0.6,
  });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(poleR, poleR, poleHeight, 8), poleMat);
  // Cylinder is centered on its axis; raise it so the base sits at local y = 0
  // (the gate center). Local +y is world up (no X-basis rotation on gates), so
  // the pole stands upright on the ground at the marker center.
  pole.position.set(0, poleHeight / 2, 0);

  const side = String(gate.side).toLowerCase() === 'right' ? 'right' : 'left';
  const sideColor = side === 'right' ? FLAG_RIGHT_COLOR : FLAG_LEFT_COLOR;
  // The PANEL is the gate's primary `.material` (so the editor's tint + the
  // accent stash live on the object the renderer pushes). The pole hangs off it.
  const panelMat = new THREE.MeshStandardMaterial({
    color: sideColor,
    emissive: sideColor,
    emissiveIntensity: LED_EMISSIVE_INTENSITY,
    metalness: 0.0,
    roughness: 0.4,
    side: THREE.DoubleSide,
  });
  const panelW = Math.max(gate.radius_m, 0.5);
  const panelH = panelW * 0.6;
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(panelW, panelH), panelMat);
  // Hang the glowing panel off one side of the pole near the top. The POLE is
  // the returned primary object; the panel is its child so one scene.add covers
  // the whole marker. NOTE: the editor tints `mesh.material.color` — for a flag
  // the primary material is the pole's (grey), so the side-colour glow lives on
  // the panel child. highlightSelection tints the pole grey→green; the panel's
  // emissive glow stays, which still reads as a selected marker.
  panel.position.set(panelW / 2 + poleR, poleHeight - panelH / 2, 0);
  pole.add(panel);
  // Stash the side colour as the marker's accent so callers can read the glow.
  pole.userData.sideColor = sideColor;
  return pole;
}

/// Build the gate mesh for `gate`. Returns a THREE.Object3D in the gate's local
/// frame (caller applies position + rotation.y + castShadow).
///
/// `opts` (all optional, backward-compatible) drives the LED accent colour:
///   { index, count }  — position in course order, for the hue gradient
///   { themeColor }    — a per-course theme colour (overrides the gradient)
/// A gate may also carry its own `gate.accent`/`gate.color`. See resolveGateAccent.
export function createGateMesh(gate, opts = {}) {
  const shape = gateShape(gate);

  // Turn markers carry no fly-through accent; their side colour is the accent.
  if (shape === 'flag') {
    const mesh = flagMarker(gate);
    mesh.userData.accentColor = mesh.userData.sideColor;
    return mesh;
  }

  // The hero finish gate ignores the gradient/theme and uses its own treatment.
  if (isFinishGate(gate)) {
    const mesh = finishGate(gate.radius_m, gate.tube_radius_m);
    mesh.userData.accentColor = FINISH_ACCENT;
    return mesh;
  }

  const accent = resolveGateAccent(gate, opts);
  let mesh;
  switch (shape) {
    case 'square':
      mesh = squareFrame(gate.radius_m, gate.tube_radius_m, ledMaterial(accent));
      break;
    case 'tri':
    case 'penta':
    case 'hexa': {
      const sides = shape === 'tri' ? 3 : shape === 'penta' ? 5 : 6;
      mesh = new THREE.Mesh(ngonTorus(gate.radius_m, gate.tube_radius_m, sides), ledMaterial(accent));
      break;
    }
    case 'round':
    default: {
      // Round / hoop: the classic smooth torus (also the safe fallback).
      const geo = new THREE.TorusGeometry(gate.radius_m, gate.tube_radius_m, 8, 32);
      mesh = new THREE.Mesh(geo, ledMaterial(accent));
      break;
    }
  }
  mesh.userData.accentColor = accent;
  return mesh;
}
