/**
 * debug-view.js
 *
 * Factory for the top-down drone-orientation debug panel.
 * Extracted from renderer.js (T3 — renderer-debug-view-extract).
 *
 * Usage:
 *   import { createDebugView, createTextSprite, brightenColor } from './debug-view.js';
 *   const dv = createDebugView(document.getElementById('debug-canvas'));
 *   // each frame:
 *   dv.update(state, config);
 *   dv.render();
 *
 * The factory owns the WebGLRenderer, Scene, Camera, and all debug meshes.
 * When `canvas` is null the renderer is omitted (headless / test mode).
 */

import * as THREE from 'three';

// Physics frame: x = right/east, y = forward/north, z = up.
// The debug scene is drawn directly in physics coordinates (x east, y north,
// z toward the top-down camera), so the physics quaternion applies as-is.

// ---------------------------------------------------------------------------
// brightenColor — lerp a packed 0xRRGGBB color toward white by `t`.
// Re-exported so renderer.js can continue using it for prop-rim styling.
// ---------------------------------------------------------------------------
export function brightenColor(hex, t) {
  const r = (hex >> 16) & 0xff;
  const g = (hex >> 8) & 0xff;
  const b = hex & 0xff;
  const nr = Math.round(r + (255 - r) * t);
  const ng = Math.round(g + (255 - g) * t);
  const nb = Math.round(b + (255 - b) * t);
  return (nr << 16) | (ng << 8) | nb;
}

// ---------------------------------------------------------------------------
// createTextSprite — canvas-based text label sprite.
// Exported so Renderer can reuse it for its main-scene axis labels.
// ---------------------------------------------------------------------------
export function createTextSprite(text, color, size) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  canvas.width = 64;
  canvas.height = 64;
  context.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
  context.font = 'Bold 48px Arial';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText(text, 32, 32);

  const texture = new THREE.CanvasTexture(canvas);
  const material = new THREE.SpriteMaterial({ map: texture });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(size, size, 1);
  return sprite;
}

// ---------------------------------------------------------------------------
// createDebugView(canvas) → debugView object
//
// canvas  — HTMLCanvasElement for the bottom-right debug panel, or null for
//            headless / unit-test mode (renderer is not created).
// ---------------------------------------------------------------------------
export function createDebugView(canvas) {
  // ---- Scene ---------------------------------------------------------------
  const scene = new THREE.Scene();

  // ---- Camera (orthographic, top-down) -------------------------------------
  const camera = new THREE.OrthographicCamera(-0.3, 0.3, 0.3, -0.3, 0.01, 10);
  camera.position.set(0, 0, 1);
  camera.lookAt(0, 0, 0);

  // ---- WebGL renderer (skipped in headless mode) ---------------------------
  let renderer = null;
  if (canvas) {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.setSize(300, 300);
    renderer.setClearColor(0x1a1a2e, 1);
  }

  // ---- Lighting ------------------------------------------------------------
  const ambientLight = new THREE.AmbientLight(0xffffff, 0.8);
  scene.add(ambientLight);

  // ---- Drone group (arms + motors + props, rebuilt per-config) -------------
  const droneGroup = new THREE.Group();
  scene.add(droneGroup);

  // ---- Axes group (static X/Y reference lines + labels) -------------------
  const axesGroup = new THREE.Group();
  scene.add(axesGroup);
  _buildDebugAxes(axesGroup);

  // ---- Motor/prop tracking arrays (rebuilt by initDrone) ------------------
  let motorCylinders = [];
  let propDiscs = [];
  let propRims = [];
  let motorPositions = [];

  // ---- Velocity & thrust arrows -------------------------------------------
  const velocityArrow = new THREE.ArrowHelper(
    new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 0.01), 0.1, 0x0088ff, 0.015, 0.008);
  velocityArrow.visible = false;
  scene.add(velocityArrow);

  const thrustArrow = new THREE.ArrowHelper(
    new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, 0.01), 0.1, 0xff4400, 0.015, 0.008);
  thrustArrow.visible = false;
  scene.add(thrustArrow);

  // ---- Per-frame scratch objects (eliminates per-frame heap alloc) --------
  const scratchQuat = new THREE.Quaternion();
  const scratchVec = new THREE.Vector3();

  // ---- Active config name (cache-buster for drone mesh rebuild) -----------
  let activeConfigName = null;

  // ==========================================================================
  // Private helpers
  // ==========================================================================

  /** Build X and Y axis reference lines + labels into the axes group. */
  function _buildDebugAxes(group) {
    const axisLength = 0.25;
    const xMat = new THREE.LineBasicMaterial({ color: 0xff4444, linewidth: 2 });
    const yMat = new THREE.LineBasicMaterial({ color: 0x44ff44, linewidth: 2 });

    const xGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0.001),
      new THREE.Vector3(axisLength, 0, 0.001)
    ]);
    const yGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0.001),
      new THREE.Vector3(0, axisLength, 0.001)
    ]);

    group.add(new THREE.Line(xGeo, xMat));
    group.add(new THREE.Line(yGeo, yMat));

    const xLabel = createTextSprite('X', 0xff4444, 0.04);
    xLabel.position.set(axisLength + 0.02, 0, 0.001);
    group.add(xLabel);

    const yLabel = createTextSprite('Y', 0x44ff44, 0.04);
    yLabel.position.set(0, axisLength + 0.02, 0.001);
    group.add(yLabel);
  }

  // ==========================================================================
  // Public API
  // ==========================================================================

  /**
   * Rebuild the debug-drone mesh for the given drone config.
   * Called automatically by update() when the active config name changes.
   */
  function initDrone(config) {
    while (droneGroup.children.length > 0) {
      const child = droneGroup.children[0];
      // Release GPU resources before detaching. Without this, every config
      // switch leaks the prior build's geometries/materials (matching the
      // dispose-on-remove convention used elsewhere in renderer.js).
      child.geometry?.dispose();
      child.material?.dispose();
      droneGroup.remove(child);
    }
    motorCylinders = [];
    propDiscs = [];
    propRims = [];
    motorPositions = [];

    const scale = 3.0;
    const armMat = new THREE.LineBasicMaterial({ color: 0x888888, linewidth: 2 });

    for (let i = 0; i < config.motors.length; i++) {
      const motor = config.motors[i];
      const physX = motor.position[0] * scale;
      const physY = motor.position[1] * scale;

      const armGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0.001),
        new THREE.Vector3(physX, physY, 0.001)
      ]);
      const arm = new THREE.Line(armGeo, armMat);
      droneGroup.add(arm);
    }

    const propRadius = (config.props.diameter_m / 2) * scale;
    const propColors = [0xff4444, 0xff4444, 0x44ff44, 0x44ff44];

    for (let i = 0; i < config.motors.length; i++) {
      const motor = config.motors[i];
      const physX = motor.position[0] * scale;
      const physY = motor.position[1] * scale;

      const motorRadius = 0.008 * scale;
      const motorGeo = new THREE.CircleGeometry(motorRadius, 16);
      const motorMat = new THREE.MeshBasicMaterial({ color: 0x00ff00 });
      const motorMesh = new THREE.Mesh(motorGeo, motorMat);
      motorMesh.position.set(physX, physY, 0.002);
      droneGroup.add(motorMesh);
      motorCylinders.push(motorMesh);

      const propGeo = new THREE.CircleGeometry(propRadius, 48);
      const propMat = new THREE.MeshBasicMaterial({
        color: propColors[i],
        transparent: true,
        opacity: 0.6,
        side: THREE.DoubleSide
      });
      const prop = new THREE.Mesh(propGeo, propMat);
      prop.position.set(physX, physY, 0.003);
      droneGroup.add(prop);
      propDiscs.push(prop);

      // Bright rim marking the prop's full swept disc. It tracks RPM (like the
      // fill) but ignores damage, so a chipped prop reads as a shrunken fill
      // sitting inside an intact rim — the gap is the lost blade.
      const rimGeo = new THREE.RingGeometry(propRadius * 0.9, propRadius, 48);
      const rimMat = new THREE.MeshBasicMaterial({
        color: brightenColor(propColors[i], 0.55),
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      });
      const rim = new THREE.Mesh(rimGeo, rimMat);
      rim.position.set(physX, physY, 0.0032); // just above the fill disc
      droneGroup.add(rim);
      propRims.push(rim);

      motorPositions.push(new THREE.Vector3(physX, physY, 0));
    }

    const centerGeo = new THREE.CircleGeometry(0.006 * scale, 12);
    const centerMat = new THREE.MeshBasicMaterial({ color: 0xffff00 });
    const center = new THREE.Mesh(centerGeo, centerMat);
    center.position.set(0, 0, 0.004);
    droneGroup.add(center);

    // Nose indicator: forward is +Y in the physics frame.
    const frontGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0.005),
      new THREE.Vector3(0, 0.02 * scale, 0.005)
    ]);
    const frontMat = new THREE.LineBasicMaterial({ color: 0xffff00, linewidth: 2 });
    const frontLine = new THREE.Line(frontGeo, frontMat);
    droneGroup.add(frontLine);
  }

  /**
   * Update the debug panel for the current sim state and drone config.
   * Automatically rebuilds the drone mesh when the config name changes.
   */
  function update(state, config) {
    // Rebuild when the active drone changes (different motor layout/prop size).
    if (!motorCylinders.length || activeConfigName !== config.name) {
      initDrone(config);
      activeConfigName = config.name;
    }

    const propDamage = state.prop_damage || [0, 0, 0, 0];
    for (let i = 0; i < state.motors.length; i++) {
      const motor = state.motors[i];
      const cylinder = motorCylinders[i];
      const disc = propDiscs[i];
      const rim = propRims[i];

      if (cylinder) {
        // Floor at 1 so a config with kv:0 / cell_count:0 can't divide to
        // NaN/Infinity and blank the prop visuals. Note Math.max(1, NaN) === NaN,
        // so a missing/NaN kv or cell_count would otherwise slip a NaN maxRpm
        // through; coerce the product to a finite number before the floor.
        const rawMaxRpm = config.battery.cell_count * config.motors[i].kv * 3.7;
        const maxRpm = Math.max(1, Number.isFinite(rawMaxRpm) ? rawMaxRpm : 0);
        const rpmRatioRaw = motor.current_rpm / maxRpm;
        const rpmRatio = Number.isFinite(rpmRatioRaw) ? Math.min(rpmRatioRaw, 1) : 0;

        if (rpmRatio < 0.5) {
          cylinder.material.color.setRGB(rpmRatio * 2, 1, 0);
        } else {
          cylinder.material.color.setRGB(1, 2 - rpmRatio * 2, 0);
        }

        // RPM drives the swept-disc size; the bright rim marks that full
        // extent. Damage shrinks only the inner fill, so the rim-to-fill gap
        // grows as a prop chips away (0 damage = fill meets rim).
        const rpmScale = 1 + rpmRatio * 0.5;
        const dmg = Math.min(Math.max(propDamage[i] || 0, 0), 1);
        const fillScale = rpmScale * (1 - dmg);
        disc.scale.set(fillScale, fillScale, 1);
        disc.material.opacity = 0.3 + rpmRatio * 0.4;
        if (rim) {
          rim.scale.set(rpmScale, rpmScale, 1);
          rim.material.opacity = 0.35 + rpmRatio * 0.5;
        }
      }
    }

    // The debug scene is drawn directly in physics coordinates (x east, y north,
    // z toward the top-down camera), so the physics quaternion applies as-is.
    const q = state.orientation;
    const physicsQ = scratchQuat.set(q.x, q.y, q.z, q.w);
    droneGroup.quaternion.copy(physicsQ);

    const vel = state.linear_velocity;
    const velLength = Math.sqrt(vel.x * vel.x + vel.y * vel.y + vel.z * vel.z);
    const velHorizontal = Math.sqrt(vel.x * vel.x + vel.y * vel.y);
    if (velLength > 0.01 && velHorizontal > 1e-6) {
      velocityArrow.setDirection(scratchVec.set(vel.x / velHorizontal, vel.y / velHorizontal, 0));
      velocityArrow.setLength(Math.min(velLength * 0.05, 0.15), 0.015, 0.008);
      velocityArrow.visible = true;
    } else {
      velocityArrow.visible = false;
    }

    let totalThrust = 0;
    for (const m of state.motors) {
      totalThrust += m.thrust;
    }
    if (totalThrust > 0.01) {
      const thrustDir = scratchVec.set(0, 0, 1).applyQuaternion(physicsQ);
      thrustArrow.setDirection(thrustDir);
      thrustArrow.setLength(Math.min(totalThrust * 0.02, 0.15), 0.015, 0.008);
      thrustArrow.visible = true;
    } else {
      thrustArrow.visible = false;
    }
  }

  /**
   * Resize the debug panel to fit its container. Keeps the ortho frustum
   * square-true so the drone never stretches.
   */
  function resize(w, h) {
    if (w < 1 || h < 1) return;
    if (renderer) renderer.setSize(w, h, false);
    const half = 0.3;
    const aspect = w / h;
    if (aspect >= 1) {
      camera.left = -half * aspect; camera.right = half * aspect;
      camera.top = half; camera.bottom = -half;
    } else {
      camera.left = -half; camera.right = half;
      camera.top = half / aspect; camera.bottom = -half / aspect;
    }
    camera.updateProjectionMatrix();
  }

  /** Render the debug scene into the debug canvas. No-op in headless mode. */
  function render() {
    if (renderer) {
      renderer.render(scene, camera);
    }
  }

  // Expose internal state for characterization tests. Prefixed with _ to
  // signal that these are not part of the public API contract.
  return {
    resize,
    initDrone,
    update,
    render,
    // test-visible internals
    get _motorCylinders() { return motorCylinders; },
    get _propDiscs() { return propDiscs; },
    get _propRims() { return propRims; },
    get _motorPositions() { return motorPositions; },
    get _droneGroup() { return droneGroup; },
    get _axesGroup() { return axesGroup; },
    get _velocityArrow() { return velocityArrow; },
    get _thrustArrow() { return thrustArrow; },
    get _camera() { return camera; },
    get _scene() { return scene; },
  };
}
