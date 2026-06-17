/**
 * builder/assembly.js — Manages placed parts and their anchor bindings.
 *
 * Does NOT import edit-core's snapToAnchor so it remains node/jsdom testable.
 * Distance math is done directly with THREE.Vector3.
 */

import * as THREE from 'three';
import { MOUNT_COMPAT, PART_TYPES } from './part-schema.js';

// ---------------------------------------------------------------------------
// Internal counter for unique part IDs
// ---------------------------------------------------------------------------

let _nextId = 0;
function _newId() { return `part_${_nextId++}`; }

// ---------------------------------------------------------------------------
// createAssembly — public factory
// ---------------------------------------------------------------------------

export function createAssembly() {
  // parts  : Map<id, { part, group, position:THREE.Vector3, rotation:THREE.Euler }>
  // bindings: Map<bindingId, { fromId, fromMountId, toId, toMountId }>
  const parts    = new Map();
  const bindings = new Map();
  let _bindSeq   = 0;

  // -------------------------------------------------------------------------
  // addPart
  // -------------------------------------------------------------------------
  function addPart(part, group, position) {
    const id  = _newId();
    const pos = position instanceof THREE.Vector3
      ? position.clone()
      : new THREE.Vector3(
          position?.x ?? position?.[0] ?? 0,
          position?.y ?? position?.[1] ?? 0,
          position?.z ?? position?.[2] ?? 0,
        );
    parts.set(id, {
      part,
      group,
      position: pos,
      rotation: new THREE.Euler(),
    });
    return id;
  }

  // -------------------------------------------------------------------------
  // removePart
  // -------------------------------------------------------------------------
  function removePart(id) {
    parts.delete(id);
    // Remove any bindings that reference this part
    for (const [bId, b] of bindings) {
      if (b.fromId === id || b.toId === id) bindings.delete(bId);
    }
  }

  // -------------------------------------------------------------------------
  // getWorldAnchors — translate a part's mountPoints by its world position
  // -------------------------------------------------------------------------
  function getWorldAnchors(partId) {
    const entry = parts.get(partId);
    if (!entry) return [];
    const { part, position } = entry;
    return part.mountPoints.map(mp => ({
      id:       mp.id,
      kind:     mp.kind,
      worldPos: new THREE.Vector3(
        position.x + mp.pos[0],
        position.y + mp.pos[1],
        position.z + mp.pos[2],
      ),
    }));
  }

  // -------------------------------------------------------------------------
  // _boundMountPairs — set of "partId:mountId" strings that are already bound
  // -------------------------------------------------------------------------
  function _boundMountPairs() {
    const used = new Set();
    for (const b of bindings.values()) {
      used.add(`${b.fromId}:${b.fromMountId}`);
      used.add(`${b.toId}:${b.toMountId}`);
    }
    return used;
  }

  // -------------------------------------------------------------------------
  // getAllFreeAnchors
  // -------------------------------------------------------------------------
  function getAllFreeAnchors() {
    const used = _boundMountPairs();
    const result = [];
    for (const [partId] of parts) {
      const anchors = getWorldAnchors(partId);
      for (const a of anchors) {
        if (!used.has(`${partId}:${a.id}`)) {
          result.push({
            partId,
            mountPoint: { id: a.id, kind: a.kind },
            worldPos: a.worldPos,
          });
        }
      }
    }
    return result;
  }

  // -------------------------------------------------------------------------
  // trySnap
  // anchors: array of { partId, mountPoint:{id,pos,kind}, worldPos:THREE.Vector3 }
  //          (caller can pass getAllFreeAnchors() or a custom list)
  // -------------------------------------------------------------------------
  function trySnap(partId, worldPos, anchors, snapRadius = 0.05) {
    const entry = parts.get(partId);
    if (!entry) return null;

    const candidateV = worldPos instanceof THREE.Vector3
      ? worldPos
      : new THREE.Vector3(worldPos.x ?? 0, worldPos.y ?? 0, worldPos.z ?? 0);

    // The part being snapped has its own mount points; find their kinds
    const partMountKinds = new Set(entry.part.mountPoints.map(mp => mp.kind));

    let best = null;
    let bestDist = Infinity;

    for (const anchor of anchors) {
      // Don't snap a part to itself
      if (anchor.partId === partId) continue;

      const dist = candidateV.distanceTo(anchor.worldPos);
      if (dist > snapRadius) continue;

      // Compatibility: anchor kind → required part type → our part type
      const requiredPartType = MOUNT_COMPAT[anchor.mountPoint.kind];
      if (requiredPartType !== entry.part.type) continue;

      if (dist < bestDist) {
        bestDist = dist;
        best = anchor;
      }
    }

    if (!best) return null;

    // Find which of our part's mount points is a "plug" for this socket kind.
    // For simplicity, use the first mount point of the part, or the anchor itself.
    // The binding records which mount on the incoming part snapped to which anchor.
    const bindingId = `b_${_bindSeq++}`;
    const binding = {
      fromId:       partId,
      fromMountId:  entry.part.mountPoints[0]?.id ?? 'root',
      toId:         best.partId,
      toMountId:    best.mountPoint.id,
      snappedPos:   best.worldPos.clone(),
    };
    bindings.set(bindingId, binding);

    // Snap the part's position to the anchor
    entry.position.copy(best.worldPos);

    return binding;
  }

  // -------------------------------------------------------------------------
  // validate
  // -------------------------------------------------------------------------
  function validate() {
    const errors = [];

    // Count part types
    const frames = [];
    const arms   = [];

    for (const [id, entry] of parts) {
      if (entry.part.type === PART_TYPES.FRAME) frames.push({ id, entry });
      if (entry.part.type === PART_TYPES.ARM)   arms.push({ id, entry });
    }

    if (frames.length !== 1) {
      errors.push(
        frames.length === 0
          ? 'Assembly must have exactly 1 frame (got 0)'
          : `Assembly must have exactly 1 frame (got ${frames.length})`,
      );
    }

    if (arms.length !== 4) {
      errors.push(`Assembly must have exactly 4 arms (got ${arms.length})`);
    }

    // Symmetry check: sum of arm positions (at motor tip) must be < 1 mm
    if (arms.length === 4) {
      let sx = 0, sy = 0, sz = 0;
      for (const { entry } of arms) {
        const p = entry.position;
        // Motor tip is at position + arm length along X (simplified: just use part position)
        sx += p.x;
        sy += p.y;
        sz += p.z;
      }
      const asymmetry = Math.hypot(sx, sy, sz);
      if (asymmetry > 0.001) {
        errors.push(
          `Arm positions are not symmetric (sum magnitude ${asymmetry.toFixed(4)} m > 1 mm)`,
        );
      }
    }

    return { valid: errors.length === 0, errors };
  }

  // -------------------------------------------------------------------------
  // Public interface
  // -------------------------------------------------------------------------
  return {
    parts,
    bindings,
    addPart,
    removePart,
    trySnap,
    validate,
    getWorldAnchors,
    getAllFreeAnchors,
  };
}
