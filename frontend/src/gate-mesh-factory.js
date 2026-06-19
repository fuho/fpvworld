// gate-mesh-factory.js — build a Three.js mesh for a gate, branching on the
// gate's SHAPE/TYPE (gate-types.js). One factory the renderer + editor share so
// square vs round vs shaped fly-through gates and flag/pylon turn markers all
// read distinctly in-flight.
//
// Contract every branch upholds so existing callers keep working:
//   • returns a single THREE.Object3D whose `.material` has a `.color`
//     (gate-editor.highlightSelection() tints `mesh.material.color`), and whose
//     children (if any) hang off it so one scene.add / one _gateMeshes entry
//     covers the whole gate. Caller sets position / rotation.y / castShadow.
//   • the object is oriented like the original torus path: the renderer adds the
//     gate straight to the scene with only position + rotation.y (NO X-basis
//     rotation), relying on THREE.TorusGeometry's default — a ring in the local
//     X-Y plane whose normal is local +Z. So we build everything in that frame:
//     a fly-through opening lies in the local X-Y plane, and local +Y is world
//     up (used by the flag pole). The caller then applies position + rotation.y.

import * as THREE from 'three';
import { gateShape } from './gate-types.js';

// Default gate frame color (the long-standing red). Turn markers get their own.
const GATE_COLOR = 0xff4444;
const FLAG_POLE_COLOR = 0xdddddd;
// Flag panel color keyed off the required side so it reads at a glance which way
// to round it: round it keeping the panel on that side.
const FLAG_LEFT_COLOR = 0x33ccff;  // cyan-ish: keep on your LEFT
const FLAG_RIGHT_COLOR = 0xffcc33; // amber-ish: keep on your RIGHT

/// Build a regular-N-gon torus (knot of `sides` segments) for the DRL shaped
/// fly-through gates. radialSegments low so the silhouette reads as straight
/// edges (a triangle/pentagon/hexagon), not a smooth ring.
function ngonTorus(radius, tube, sides) {
  // TorusGeometry tubularSegments == polygon edges ⇒ visible flat sides.
  return new THREE.TorusGeometry(radius, tube, 6, Math.max(3, sides));
}

/// Build a square-frame fly-through gate: four box bars around the opening, all
/// children of a small central hub mesh that sits at the gate center (origin).
/// The hub + all bars share ONE material, so gate-editor's `.material.color`
/// tint recolors the whole frame uniformly. Bars lie in the local X-Y plane so
/// the opening normal is local +Z, matching the old torus path.
function squareFrame(radius, tube) {
  const mat = new THREE.MeshLambertMaterial({ color: GATE_COLOR });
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

/// Build a flag / pylon TURN MARKER: a vertical pole with a flag panel near the
/// top, NO opening. Color-coded by required pass side. The pole base sits at the
/// gate center; it extends upward (local +y after the renderer basis = world up).
function flagMarker(gate) {
  const poleHeight = Math.max(gate.radius_m * 2, 1.5);
  const poleR = Math.max(gate.tube_radius_m, 0.04);
  const poleMat = new THREE.MeshLambertMaterial({ color: FLAG_POLE_COLOR });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(poleR, poleR, poleHeight, 8), poleMat);
  // Cylinder is centered on its axis; raise it so the base sits at local y = 0
  // (the gate center). Local +y is world up (no X-basis rotation on gates), so
  // the pole stands upright on the ground at the marker center.
  pole.position.set(0, poleHeight / 2, 0);

  const side = String(gate.side).toLowerCase() === 'right' ? 'right' : 'left';
  const panelMat = new THREE.MeshLambertMaterial({
    color: side === 'right' ? FLAG_RIGHT_COLOR : FLAG_LEFT_COLOR,
    side: THREE.DoubleSide,
  });
  const panelW = Math.max(gate.radius_m, 0.5);
  const panelH = panelW * 0.6;
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(panelW, panelH), panelMat);
  // Hang the panel off one side of the pole near the top.
  panel.position.set(panelW / 2 + poleR, poleHeight - panelH / 2, 0);
  pole.add(panel);
  return pole;
}

/// Build the gate mesh for `gate`. Returns a THREE.Object3D in the gate's local
/// frame (caller applies position + rotation.y + castShadow).
export function createGateMesh(gate) {
  const shape = gateShape(gate);
  switch (shape) {
    case 'flag':
      return flagMarker(gate);
    case 'square': {
      return squareFrame(gate.radius_m, gate.tube_radius_m);
    }
    case 'tri':
    case 'penta':
    case 'hexa': {
      const sides = shape === 'tri' ? 3 : shape === 'penta' ? 5 : 6;
      const geo = ngonTorus(gate.radius_m, gate.tube_radius_m, sides);
      return new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: GATE_COLOR }));
    }
    case 'round':
    default: {
      // Round / hoop: the classic smooth torus (also the safe fallback).
      const geo = new THREE.TorusGeometry(gate.radius_m, gate.tube_radius_m, 8, 32);
      return new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: GATE_COLOR }));
    }
  }
}
