/**
 * drone-mesh-factory.js
 *
 * Pure THREE.js mesh builder for a drone.  No renderer state (`this`).
 * Extracted from renderer.js `addDrone` (build block only; scene registration
 * and async prop loading remain in the renderer).
 *
 * @module drone-mesh-factory
 */
import * as THREE from 'three';
import { normalizeCameraConfig, makeFpvCamera } from './fpv-camera-helpers.js';
import { bodyBoxHeight, bodyBoxLength } from './drone-mesh-helpers.js';
export { bodyBoxHeight } from './drone-mesh-helpers.js';

// ---------------------------------------------------------------------------
// Main factory
// ---------------------------------------------------------------------------

/**
 * Build a THREE.Group representing one drone — arms, motors, spin-blur discs,
 * body box, and FPV gimbal — ready to be added to the scene.
 *
 * userData populated:
 *   .gimbal             — Group carrying cameraMesh + fpvCamera
 *   .coneMesh           — visual FPV cone mesh
 *   .fpvCamera          — THREE.PerspectiveCamera for this drone
 *   .targetCameraAngle  — initial camera angle (degrees)
 *   .currentCameraAngle — (same as target at build time)
 *   .motorVisuals       — Array<{disc, bladeMesh, direction, maxRpm, spinAngle,
 *                                baseColor, propScale}>
 *
 * Blade geometry is NOT attached here (async GLB load); the renderer's
 * `_attachPropBlades` handles that after addDrone returns.
 *
 * @param {object} config      - full drone config (frame, motors, props, battery, camera)
 * @param {number} renderScale - world-units per metre (typically 1.0)
 * @param {number} vw          - viewport width in pixels (for FPV camera aspect)
 * @param {number} vh          - viewport height in pixels
 * @returns {THREE.Group}
 */
export function buildDroneMesh(config, renderScale, vw, vh) {
  const group = new THREE.Group();

  // Geometry is authored in the physics body frame: x = right, y = forward, z = up.
  const s = renderScale;
  const wheelbase = config.frame.wheelbase_m * s;
  const propRadius = (config.props.diameter_m / 2) * s;
  // Body height mirrors the physics contact box (solved from the drag
  // silhouettes in drone.rs body_box_m), so a resting craft stands on its
  // visual bottom plate exactly where the contact solver puts it.
  const bodyW = wheelbase * 0.3;
  const contactL = bodyBoxLength(config) * s;
  const bodyL = Math.min(wheelbase * 0.45, contactL * 0.9);
  const bodyH = bodyBoxHeight(config) * s;
  const motorRadius = wheelbase * 0.045;
  const motorHeight = wheelbase * 0.12;
  const propColors = [0xff3333, 0xff3333, 0x33ff33, 0x33ff33];
  const motorVisuals = [];

  for (let i = 0; i < config.motors.length; i++) {
    const motor = config.motors[i];
    // glam vectors serialize over WASM as [x, y, z] arrays.
    const physX = motor.position[0] * s;
    const physY = motor.position[1] * s;

    const armLength = Math.sqrt(physX * physX + physY * physY);
    const armGeo = new THREE.CylinderGeometry(wheelbase * 0.02, wheelbase * 0.02, armLength, 16);
    const armMat = new THREE.MeshLambertMaterial({ color: 0x333333 });
    const arm = new THREE.Mesh(armGeo, armMat);
    arm.castShadow = true;
    arm.position.set(physX / 2, physY / 2, 0);
    // Cylinder axis is +Y; spin it within the XY plane to point at the motor.
    arm.rotation.z = Math.atan2(physY, physX) - Math.PI / 2;
    group.add(arm);

    const motorGeo = new THREE.CylinderGeometry(motorRadius, motorRadius, motorHeight, 24);
    const motorMat = new THREE.MeshLambertMaterial({ color: 0x444444 });
    const motorMesh = new THREE.Mesh(motorGeo, motorMat);
    motorMesh.castShadow = true;
    motorMesh.position.set(physX, physY, motorHeight / 2);
    motorMesh.rotation.x = Math.PI / 2; // cylinder axis +Y -> +Z
    motorMesh.userData.motorIndex = i;
    group.add(motorMesh);

    // The disc is the motion-blur layer: invisible at rest, fading in as
    // the motor spools while the blade mesh (attached async below)
    // dissolves — real props vanish into a shimmer within a few k rpm.
    const propGeo = new THREE.CircleGeometry(propRadius, 64);
    const propMat = new THREE.MeshBasicMaterial({
      color: propColors[i],
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      // The spin disc is a translucent blur, not a solid wall: it doesn't
      // write depth, so it blends *over* whatever's behind (the trajectory
      // ribbon, gates, …) rather than fully hiding it — you see through the
      // rotating prop in proportion to the disc's alpha. renderOrder 2 keeps
      // it drawn after the ribbon so the blend lands on top of it.
      depthWrite: false,
    });
    const prop = new THREE.Mesh(propGeo, propMat); // circle already faces +Z
    prop.position.set(physX, physY, motorHeight + wheelbase * 0.015);
    prop.userData.motorIndex = i;
    prop.renderOrder = 2;
    group.add(prop);

    motorVisuals.push({
      disc: prop,
      bladeMesh: null, // filled by _attachPropBlades once the glb lands
      direction: Math.sign(motor.direction) || 1,
      // Floor at 1 to guard the rpm-ratio divide against kv:0 / cell_count:0.
      maxRpm: Math.max(1, config.battery.cell_count * motor.kv * 3.7),
      spinAngle: 0,
      baseColor: propColors[i], // pristine colour for damage lerp
      propScale: config.props.diameter_m * renderScale, // full blade scale
    });
  }

  const bodyGeo = new THREE.BoxGeometry(bodyW, bodyL, bodyH);
  const bodyMat = new THREE.MeshLambertMaterial({ color: 0x222222 });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.castShadow = true;
  group.add(body);

  // FPV camera rig on the nose: a gimbal pivot at the lens carries both
  // the cone "actor" (apex at the lens, base — the field of view —
  // opening outward) and this drone's own camera, so the depicted tilt,
  // the rendered view, and any future per-drone lens effects always agree.
  const camSize = wheelbase * 0.08;
  const camAngleDeg = normalizeCameraConfig(config.camera).angleDeg;
  const gimbal = new THREE.Group();
  gimbal.position.set(0, bodyL / 2, bodyH * 0.4);
  gimbal.rotation.x = THREE.MathUtils.degToRad(camAngleDeg);
  const cameraGeo = new THREE.ConeGeometry(camSize, camSize * 2, 4);
  const cameraMat = new THREE.MeshLambertMaterial({
    color: 0x3399ff,
    transparent: true,
    opacity: 0.7,
  });
  const cameraMesh = new THREE.Mesh(cameraGeo, cameraMat);
  cameraMesh.position.set(0, camSize, 0);
  cameraMesh.rotation.x = Math.PI; // cone apex +Y -> backward into the lens
  gimbal.add(cameraMesh);

  // The lens sits at 40% of body height above the centre. Leave the entire
  // near rectangle inside the contact hull, even with generous tilt and FOV.
  const clearance = Math.min(bodyH * 0.1, (contactL - bodyL) / 2);
  const fpvCamera = makeFpvCamera(config.camera, vw, vh, clearance);
  // three.js cameras look down -Z with +Y up; the body-frame view is +Y
  // (forward) with +Z (body up) up.
  fpvCamera.rotation.x = Math.PI / 2;
  gimbal.add(fpvCamera);
  group.add(gimbal);

  group.userData.gimbal = gimbal;
  group.userData.coneMesh = cameraMesh;
  group.userData.fpvCamera = fpvCamera;
  group.userData.targetCameraAngle = camAngleDeg;
  group.userData.currentCameraAngle = camAngleDeg;
  group.userData.motorVisuals = motorVisuals;

  return group;
}
