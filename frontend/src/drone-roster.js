/**
 * drone-roster.js
 *
 * Drone lifecycle cluster extracted from renderer.js (T3 refactor).
 * Manages: addDrone / removeDrone / addGhostDrone / removeGhostDrone /
 *          updateGhostPose / hasGhost / _loadPropGeometry / _attachPropBlades.
 *
 * The factory receives the shared Maps from Renderer rather than owning them,
 * so external callers (photo-mode.js, renderer-terrain-sun.js) that hold a
 * reference to renderer.droneMeshes continue to see live data without any
 * getter indirection.
 *
 * @module drone-roster
 */
import * as THREE from 'three';
import { buildDroneMesh } from './drone-mesh-factory.js';

// Physics frame: x = right/east, y = forward/north, z = up.
// Three.js frame: x = right/east, y = up, z = toward the default camera (south).
// Change of basis maps physics (x, y, z) -> three (x, z, -y): -90deg about X.
// Inlined here to avoid a circular dep on renderer.js (drone-roster is imported
// by renderer.js). The authoritative export remains physicsQuatToThree in renderer.js.
const _PHYS_TO_THREE = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
function _physicsQuatToThree(q, target) {
  return target.set(q.x, q.y, q.z, q.w).premultiply(_PHYS_TO_THREE);
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * @param {THREE.Scene}   scene
 * @param {object}        gltfLoader   — THREE GLTFLoader instance
 * @param {number}        renderScale  — passed through to buildDroneMesh
 * @param {object}        deps
 * @param {Map}           deps.droneMeshes        — Renderer's live Map (mutated in-place)
 * @param {Map}           deps.droneConfigs        — Renderer's live Map (mutated in-place)
 * @param {Function}      deps.onDroneAdded        — called after add/remove to rebind FPV camera
 * @param {Function}     [deps.buildMesh]          — override factory for tests
 * @param {Map}          [deps.propGeometryCache]  — override cache for tests
 * @param {Function}     [deps.getViewport]        — () => {w, h} override for tests
 */
export function createDroneRoster(scene, gltfLoader, renderScale, deps) {
  const {
    droneMeshes,
    droneConfigs,
    onDroneAdded,
    buildMesh = null,
    propGeometryCache = null,
    getViewport = null,
  } = deps;

  // Private state owned by this closure
  let _ghostMesh = null;
  // The drone id the live ghost was cloned from. A ghost SHARES its source's
  // geometry by reference (THREE clone doesn't deep-clone BufferGeometry), so
  // removeDrone must drop the ghost before disposing that geometry.
  let _ghostSrcId = null;
  // Second ghost slot for the racing-line coach (optimal-line ghost). Fully
  // independent of the PB ghost so both can be on screen simultaneously.
  let _coachMesh = null;
  let _coachSrcId = null;
  // Third ghost slot for the P8 rival ghost (imported shared run). Magenta/pink
  // so it's visually distinct from the PB ghost (blue) and coach (amber).
  let _rivalMesh = null;
  let _rivalSrcId = null;
  const _propGeometryCache = propGeometryCache || new Map();

  // -------------------------------------------------------------------------
  // Private helpers
  // -------------------------------------------------------------------------

  /**
   * Load and cache the prop geometry for a given blade count.
   * Blade counts not in [2, 3, 4] clamp to 3 (default preset).
   */
  function _loadPropGeometry(bladeCount) {
    const n = [2, 3, 4].includes(bladeCount) ? bladeCount : 3;
    if (!_propGeometryCache.has(n)) {
      _propGeometryCache.set(n, new Promise((resolve, reject) => {
        gltfLoader.load(`/models/prop_${n}blade.glb`, (gltf) => {
          let geo = null;
          gltf.scene.updateMatrixWorld(true);
          gltf.scene.traverse((c) => {
            if (!geo && c.isMesh) {
              geo = c.geometry;
              geo.applyMatrix4(c.matrixWorld); // bake any node transform
            }
          });
          if (geo) resolve(geo);
          else reject(new Error(`no mesh in prop_${n}blade.glb`));
        }, undefined, reject);
      }));
      // Evict the entry on rejection so the next attempt retries cleanly.
      _propGeometryCache.get(n).catch(() => { _propGeometryCache.delete(n); });
    }
    return _propGeometryCache.get(n);
  }

  /**
   * Attach Blender-sourced prop blade meshes to a freshly built drone group.
   * The discs alone cover the frame until the GLB arrives; if it never does,
   * the disc fallback is kept.
   */
  async function _attachPropBlades(id, group, config) {
    // Detailed drones built by buildDroneMesh already carry synchronous
    // multi-blade damageable prop assemblies matching the Flight Menu model.
    if (group.userData?.motorVisuals?.length && group.userData.motorVisuals.every((v) => v.propAssembly)) {
      return;
    }
    const geo = await _loadPropGeometry(config.props.blade_count);
    if (droneMeshes.get(id) !== group) return; // rebuilt or removed meanwhile
    const d = config.props.diameter_m * renderScale;
    for (const v of group.userData.motorVisuals) {
      if (v.propAssembly) continue;
      const mat = new THREE.MeshLambertMaterial({
        color: v.disc.material.color,
        transparent: true,
        side: THREE.DoubleSide, // mirrored clones flip the winding order
        // depthWrite driven per-frame in updateDrone: solid blade writes depth
        // and occludes ribbon; as it dissolves into spin disc it stops writing
        // depth so the ribbon bleeds through. renderOrder 2 draws it after the ribbon.
        depthWrite: true,
      });
      const blade = new THREE.Mesh(geo, mat);
      blade.userData.sharedGeometry = true; // cache-owned: never dispose
      blade.position.copy(v.disc.position);
      // CW and CCW props are mirror-handed; flip one side across X.
      blade.scale.set(v.direction < 0 ? -d : d, d, d);
      blade.castShadow = true;
      blade.renderOrder = 2;
      group.add(blade);
      v.bladeMesh = blade;
    }
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  function addDrone(id, config) {
    const w = getViewport ? getViewport().w : (typeof window !== 'undefined' ? window.innerWidth : 800);
    const h = getViewport ? getViewport().h : (typeof window !== 'undefined' ? window.innerHeight : 600);

    const group = buildMesh
      ? buildMesh(config, renderScale, w, h)
      : buildDroneMesh(config, renderScale, w, h);

    scene.add(group);
    droneMeshes.set(id, group);
    droneConfigs.set(id, config);
    // Configurator rebuilds re-add the active drone: re-point cameras.fpv.
    onDroneAdded();

    // Discs cover the frame until the blade GLB arrives.
    _attachPropBlades(id, group, config).catch((e) => {
      console.warn('Prop blade model unavailable, keeping blur discs:', e);
    });
  }

  function removeDrone(id) {
    const mesh = droneMeshes.get(id);
    if (mesh) {
      // A ghost cloned from this drone shares its geometry by reference; tear
      // the ghost down first so the dispose() below can't free buffers the
      // still-rendered ghost points at (use-after-dispose / vanishing ghost).
      if (_ghostSrcId === id) removeGhostDrone();
      if (_coachSrcId === id) removeCoachGhost();
      if (_rivalSrcId === id) removeRivalGhost();
      scene.remove(mesh);
      mesh.traverse((child) => {
        // Blade clones reference cache-owned geometry shared across drones.
        if (child.geometry && !child.userData.sharedGeometry) child.geometry.dispose();
        if (child.material) {
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          for (const m of mats) m.dispose();
        }
      });
      droneMeshes.delete(id);
      droneConfigs.delete(id);
      // Removing the active drone takes its camera with it.
      onDroneAdded();
    }
  }

  // --- Ghost replay support (race-your-ghost) --------------------------------
  // A ghost is a translucent clone of an existing drone group, driven by a
  // recorded pose stream. Geometry is shared by reference; materials are cloned
  // per-mesh so dimming them never touches the source drone.

  function addGhostDrone(srcId, opacity = 0.28, tint = 0x44aaff) {
    const src = droneMeshes.get(srcId);
    if (!src) return false;
    removeGhostDrone();

    const ghost = src.clone(true);
    ghost.traverse((child) => {
      if (!child.material) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      child.material = mats.map((m) => {
        const c = m.clone();
        c.transparent = true;
        c.opacity = opacity;
        c.depthWrite = false; // translucent: don't occlude the live drone
        if (c.color) c.color.setHex(tint);
        if (c.emissive) c.emissive.setHex(tint);
        return c;
      });
      child.castShadow = false; // a ghost throws no shadow
    });
    ghost.userData = {};
    ghost.visible = false; // shown once playback feeds it a pose
    scene.add(ghost);
    _ghostMesh = ghost;
    _ghostSrcId = srcId; // so removeDrone(srcId) can drop the ghost first
    return true;
  }

  /**
   * Drive the ghost to a physics-frame pose { position:{x,y,z}, orientation:{x,y,z,w} }.
   * Same frame mapping as updateDrone so live + ghost agree.
   */
  function updateGhostPose(pose) {
    const ghost = _ghostMesh;
    if (!ghost || !pose) return;
    ghost.position.set(pose.position.x, pose.position.z, -pose.position.y);
    _physicsQuatToThree(pose.orientation, ghost.quaternion);
    ghost.visible = true;
  }

  function hasGhost() { return !!_ghostMesh; }

  function removeGhostDrone() {
    const ghost = _ghostMesh;
    if (!ghost) return;
    scene.remove(ghost);
    ghost.traverse((child) => {
      // Geometry is shared with the source drone: never dispose.
      // Materials are this clone's own clones, so free them.
      if (child.material) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of mats) m.dispose();
      }
    });
    _ghostMesh = null;
    _ghostSrcId = null;
  }

  // --- Coach ghost (optimal racing-line) ------------------------------------
  // A second translucent ghost, coloured distinctly (amber/gold) to distinguish
  // it from the PB-replay ghost (blue). Driven by coachPoseAt() from
  // racing-line.js, not from a recorded run buffer, so it needs no recording.

  function addCoachGhost(srcId, opacity = 0.22, tint = 0xffaa22) {
    const src = droneMeshes.get(srcId);
    if (!src) return false;
    removeCoachGhost();

    const coach = src.clone(true);
    coach.traverse((child) => {
      if (!child.material) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      child.material = mats.map((m) => {
        const c = m.clone();
        c.transparent = true;
        c.opacity = opacity;
        c.depthWrite = false;
        if (c.color) c.color.setHex(tint);
        if (c.emissive) c.emissive.setHex(tint);
        return c;
      });
      child.castShadow = false;
    });
    coach.userData = {};
    coach.visible = false;
    scene.add(coach);
    _coachMesh = coach;
    _coachSrcId = srcId;
    return true;
  }

  function updateCoachPose(pose) {
    const coach = _coachMesh;
    if (!coach || !pose) return;
    coach.position.set(pose.position.x, pose.position.z, -pose.position.y);
    _physicsQuatToThree(pose.orientation, coach.quaternion);
    coach.visible = true;
  }

  function hasCoach() { return !!_coachMesh; }

  function removeCoachGhost() {
    const coach = _coachMesh;
    if (!coach) return;
    scene.remove(coach);
    coach.traverse((child) => {
      if (child.material) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of mats) m.dispose();
      }
    });
    _coachMesh = null;
    _coachSrcId = null;
  }

  // --- Rival ghost (P8) — imported shared run, magenta/pink -------------------
  // A third translucent ghost slot, coloured distinctly (magenta 0xff44aa) from
  // the PB ghost (blue 0x44aaff) and the coach ghost (amber 0xffaa22). Driven
  // by an imported rival run blob (see ghost.js exportRunBlob / importRivalBlob).

  function addRivalGhost(srcId, opacity = 0.32, tint = 0xff44aa) {
    const src = droneMeshes.get(srcId);
    if (!src) return false;
    removeRivalGhost();

    const rival = src.clone(true);
    rival.traverse((child) => {
      if (!child.material) return;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      child.material = mats.map((m) => {
        const c = m.clone();
        c.transparent = true;
        c.opacity = opacity;
        c.depthWrite = false;
        if (c.color) c.color.setHex(tint);
        if (c.emissive) c.emissive.setHex(tint);
        return c;
      });
      child.castShadow = false;
    });
    rival.userData = {};
    rival.visible = false;
    scene.add(rival);
    _rivalMesh = rival;
    _rivalSrcId = srcId;
    return true;
  }

  function updateRivalPose(pose) {
    const rival = _rivalMesh;
    if (!rival || !pose) return;
    rival.position.set(pose.position.x, pose.position.z, -pose.position.y);
    _physicsQuatToThree(pose.orientation, rival.quaternion);
    rival.visible = true;
  }

  function hasRival() { return !!_rivalMesh; }

  function removeRivalGhost() {
    const rival = _rivalMesh;
    if (!rival) return;
    scene.remove(rival);
    rival.traverse((child) => {
      if (child.material) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of mats) m.dispose();
      }
    });
    _rivalMesh = null;
    _rivalSrcId = null;
  }

  return {
    addDrone,
    removeDrone,
    addGhostDrone,
    removeGhostDrone,
    updateGhostPose,
    hasGhost,
    addCoachGhost,
    removeCoachGhost,
    updateCoachPose,
    hasCoach,
    addRivalGhost,
    removeRivalGhost,
    updateRivalPose,
    hasRival,
  };
}
