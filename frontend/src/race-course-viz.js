// Race-course visualization — makes gate ORDER, NUMBER, and the PATH through
// the course obvious in-flight. Self-contained: owns its own Three.js objects
// (number labels, per-gate accent rings, a pulsing "NEXT GATE" highlight, and a
// directional arrow from the current gate toward the next) and adds them to the
// scene it's handed. The race engine (race.js) supplies the gate list and the
// live `nextGate` index; this module renders that state and nothing else — it
// never scores gates or owns lap logic, so it stays disjoint from the
// racing-line / lap work in race.js & _tickRace.
//
// Implements design research R2 "Gate Sequence & Path Visualization":
//   • floating gate-number badge above each gate (1..N in race order)
//   • next-gate highlight (bright cyan pulsing ring), shifting as you progress
//   • directional arrow from the current gate toward the next
//   • per-gate accent color (LED-style hue gradient along the course order)
//   • a show/hide toggle (wired in main.js / menu / hotkey).
//
// Frame note: gates arrive in the PHYSICS frame (x east, y north, z up). The
// scene is Three.js (y up). The mapping used everywhere in this app is
//   three = (x, z, -y)            // see renderer.addGates / runFrame
// and a physics gate's fly-through axis is n = (sin yaw, cos yaw, 0), which maps
// to the three-space direction (sin yaw, 0, -cos yaw).

import * as THREE from 'three';
import { createTextSprite } from './debug-view.js';
import { isTurnMarker, gateShape, POLYGON_SIDES } from './gate-types.js';
import { applyGateOrientation } from './gate-mesh-factory.js';

// --- Pure helpers (no THREE / DOM) — unit-tested directly ------------------

/// Map a physics-frame point [x,y,z] to a Three.js position triple {x,y,z}.
/// Single source of truth for the frame flip used by every viz object.
export function physToThree(p) {
  return { x: p[0], y: p[2], z: -p[1] };
}

/// A gate's fly-through axis in the THREE frame, as a unit-ish vector triple.
/// Physics axis (sin yaw, cos yaw, 0) → three (sin yaw, 0, -cos yaw).
export function gateForwardThree(gate) {
  const s = Math.sin(gate.yaw_rad);
  const c = Math.cos(gate.yaw_rad);
  return { x: s, y: 0, z: -c };
}

/// LED-style accent color for gate `i` of `count`, as a 0xRRGGBB int. Walks the
/// hue wheel from cyan→magenta across the course so adjacent gates differ and a
/// pilot can read rough course progress from color alone. Deterministic; pure.
export function gateAccentColor(i, count) {
  const n = Math.max(1, count);
  // Cyan (0.5) sweeping forward ~0.75 of the wheel so we end near red/magenta;
  // never wraps back to cyan, so first and last gates stay distinct.
  const hue = (0.5 + (i / n) * 0.75) % 1;
  return new THREE.Color().setHSL(hue, 0.85, 0.55).getHex();
}

/// Pulse scale in [min,max] for the next-gate highlight, from a wall clock (ms).
/// Pure so the animation curve is testable without a renderer.
export function pulseScale(nowMs, periodMs = 900, min = 1.0, max = 1.18) {
  const phase = (nowMs % periodMs) / periodMs;        // 0..1
  const tri = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2); // smooth 0..1..0
  return min + (max - min) * tri;
}

// Bright highlight color for the active "next" gate (cyan, per research).
const NEXT_COLOR = 0x33ffff;
// How high above the gate center the number badge floats (metres, three-space).
const BADGE_LIFT = 1.4;

// --- Visualization controller ---------------------------------------------

/// Owns the scene objects for one course. Build once per course (rebuild on
/// setGates), then call update(nextGateIndex, dronePosThree) each frame — it
/// only re-skins meshes when the next-gate pointer changes, and only animates
/// the cheap pulse/arrow transforms per frame.
export class RaceCourseViz {
  /// scene: THREE.Scene to attach to. gates: race-engine gate list (physics
  /// frame). visible: initial visibility.
  constructor(scene, gates = [], visible = false) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'race-course-viz';
    this.group.visible = visible;
    this._visible = visible;
    if (scene) scene.add(this.group);

    this._rings = [];     // per-gate accent ring meshes (course order)
    this._labels = [];    // per-gate number sprites
    this._lastNextGate = -1;
    this._arrow = null;    // THREE.ArrowHelper from current → next gate
    this._gates = [];

    this.setGates(gates);
  }

  /// Rebuild all per-gate objects for a new course. Disposes the old set first.
  setGates(gates) {
    this._teardown();
    this._gates = Array.isArray(gates) ? gates : [];
    const count = this._gates.length;

    this._gates.forEach((g, i) => {
      const accent = gateAccentColor(i, count);
      const center = physToThree(g.center);
      const marker = isTurnMarker(g);

      // Accent ring: a thin torus accent in the gate's accent color. For a
      // FLY-THROUGH gate it hugs the opening rim (an "LED" rim from a distance);
      // for a TURN MARKER (flag/pylon, no opening) it becomes a small horizontal
      // halo lifted to the flag-panel height so it never implies a fly-through
      // hole. Kept 1:1 with the gate list so the next-gate highlight indexes
      // cleanly. Geometry/orientation differ; the highlight logic is shared.
      const ringRadius = marker ? Math.max(g.radius_m * 0.5, 0.4) : g.radius_m * 1.06;
      const shape = gateShape(g);
      const square = shape === 'square';
      const ringGeo = new THREE.TorusGeometry(
        square ? ringRadius * Math.SQRT2 : ringRadius,
        (g.tube_radius_m || 0.1) * 0.6, 6, square ? 4 : (POLYGON_SIDES[shape] ?? 32));
      if (square) ringGeo.rotateZ(Math.PI / 4);
      const ringMat = new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.85 });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      if (marker) {
        // Lay the halo flat (around the pole) near the top of the flag.
        ring.position.set(center.x, center.y + Math.max(g.radius_m * 2, 1.5) * 0.85, center.z);
        ring.rotation.x = Math.PI / 2;
      } else {
        ring.position.set(center.x, center.y, center.z);
        applyGateOrientation(ring, g); // full yaw+roll+pitch, matches renderer.addGates
      }
      ring.userData.baseColor = accent;
      this.group.add(ring);
      this._rings.push(ring);

      // Floating number badge above the gate (1-based, in course order).
      const label = createTextSprite(String(i + 1), accent, 1.6);
      label.position.set(center.x, center.y + g.radius_m + BADGE_LIFT, center.z);
      this.group.add(label);
      this._labels.push(label);
    });

    // Directional arrow (built once, repositioned each frame). Hidden until a
    // valid next-gate is known and there's a gate to point at.
    if (count > 0) {
      this._arrow = new THREE.ArrowHelper(
        new THREE.Vector3(0, 0, 1), new THREE.Vector3(), 4, NEXT_COLOR, 1.2, 0.7,
      );
      this._arrow.visible = false;
      this.group.add(this._arrow);
    }

    this._lastNextGate = -1; // force a re-skin on the next update()
  }

  get visible() { return this._visible; }

  /// Show/hide the whole visualization. Returns the new visibility (for banners).
  setVisible(v) {
    this._visible = !!v;
    this.group.visible = this._visible;
    return this._visible;
  }

  /// Toggle helper. Returns the new visibility.
  toggle() { return this.setVisible(!this._visible); }

  /// Per-frame update. nextGateIndex is race.nextGate (the gate being chased);
  /// dronePosThree is the active drone's three-space position (optional, only
  /// used to fade the arrow when very close to the next gate). nowMs drives the
  /// pulse. Heavy work (re-skinning rings/labels) runs ONLY when the next-gate
  /// pointer changes; per-frame cost is the pulse scale + arrow transform.
  update(nextGateIndex, nowMs, dronePosThree = null) {
    if (!this._visible || this._gates.length === 0) return;

    const count = this._gates.length;
    const next = (Number.isInteger(nextGateIndex) && nextGateIndex >= 0 && nextGateIndex < count)
      ? nextGateIndex : 0;

    // Re-skin only on a progress change: dim every ring/label to its accent,
    // then make the next gate pop in the bright highlight color.
    if (next !== this._lastNextGate) {
      this._rings.forEach((ring, i) => {
        const isNext = i === next;
        ring.material.color.setHex(isNext ? NEXT_COLOR : ring.userData.baseColor);
        ring.material.opacity = isNext ? 1.0 : 0.55;
      });
      this._reaimArrow(next);
      this._lastNextGate = next;
    }

    // Pulse the next-gate ring (cheap per-frame transform only).
    const ring = this._rings[next];
    if (ring) {
      const s = pulseScale(nowMs);
      ring.scale.set(s, s, s);
    }

    // Fade the arrow out when the pilot is close enough to see the gate (<15 m),
    // per research; otherwise keep it pointing the way.
    if (this._arrow && this._arrow.visible && dronePosThree) {
      const g = physToThree(this._gates[next].center);
      const dx = g.x - dronePosThree.x, dy = g.y - dronePosThree.y, dz = g.z - dronePosThree.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      this._arrow.visible = distSq > 15 * 15;
    }
  }

  /// Position the directional arrow at the current target gate, pointing toward
  /// the gate AFTER it (the next leg of the course). On the last gate it points
  /// along that gate's own fly-through axis (toward the finish line).
  _reaimArrow(next) {
    if (!this._arrow) return;
    const count = this._gates.length;
    const here = physToThree(this._gates[next].center);
    let dir;
    const after = this._gates[next + 1];
    if (after) {
      const there = physToThree(after.center);
      dir = new THREE.Vector3(there.x - here.x, there.y - here.y, there.z - here.z);
    } else {
      const f = gateForwardThree(this._gates[next]);
      dir = new THREE.Vector3(f.x, f.y, f.z);
    }
    if (dir.lengthSq() < 1e-9) { this._arrow.visible = false; return; }
    dir.normalize();
    this._arrow.position.set(here.x, here.y, here.z);
    this._arrow.setDirection(dir);
    this._arrow.visible = true;
  }

  /// Dispose all geometry/materials/textures and detach from the scene.
  dispose() {
    this._teardown();
    if (this.scene && this.group) this.scene.remove(this.group);
  }

  _teardown() {
    for (const ring of this._rings) {
      this.group.remove(ring);
      ring.geometry.dispose();
      ring.material.dispose();
    }
    for (const label of this._labels) {
      this.group.remove(label);
      if (label.material.map) label.material.map.dispose();
      label.material.dispose();
    }
    if (this._arrow) {
      this.group.remove(this._arrow);
      this._arrow.dispose?.();
      this._arrow = null;
    }
    this._rings = [];
    this._labels = [];
    this._lastNextGate = -1;
  }
}
