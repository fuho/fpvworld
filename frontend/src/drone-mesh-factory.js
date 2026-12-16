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
import { previewModel } from './quad-preview.js';
import { createPropAssembly } from './prop-damage-mesh.js';
export { bodyBoxHeight } from './drone-mesh-helpers.js';

// ---------------------------------------------------------------------------
// Main factory
// ---------------------------------------------------------------------------

/**
 * Build a THREE.Group representing one drone — using the same detailed frame,
 * ducts, motors, battery, antenna, and camera assembly shown in the Flight Menu,
 * paired with damageable individual-blade propellers, motion-blur discs, and
 * the FPV gimbal camera — ready to be added to the scene.
 *
 * userData populated:
 *   .gimbal             — Group carrying cameraMesh + fpvCamera
 *   .coneMesh           — visual FPV cone mesh
 *   .fpvCamera          — THREE.PerspectiveCamera for this drone
 *   .fpvHiddenMeshes    — visual nose/canopy meshes hidden only in own FPV view
 *   .targetCameraAngle  — initial camera angle (degrees)
 *   .currentCameraAngle — (same as target at build time)
 *   .motorVisuals       — Array<{disc, bladeMesh, propAssembly, direction, maxRpm,
 *                                spinAngle, baseColor, propScale}>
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
  const contactL = bodyBoxLength(config) * s;
  const bodyL = Math.min(wheelbase * 0.45, contactL * 0.9);
  const bodyH = bodyBoxHeight(config) * s;

  // Mount the exact Flight Menu 3D quad chassis (arms, wires, zip-ties, copper
  // motor bells, rolled ducts on whoops/cinewhoops, stack, battery/canopy,
  // rear T-antenna, camera cage) mapped cleanly into physics body frame.
  const chassis = previewModel(config, { includeProps: false, inGame: true });
  chassis.name = 'DetailedDroneChassis';
  // previewModel is authored in normalized wheelbase units with +Y up, +Z fwd;
  // ZYX Euler applies Rx(+pi/2) first then Rz(pi), mapping (px, py, pz) -> (-px, +pz, +py) = physics (X, Y, Z).
  chassis.rotation.order = 'ZYX';
  chassis.rotation.set(Math.PI / 2, 0, Math.PI);
  chassis.scale.setScalar(wheelbase);
  const bottomLocalY = chassis.userData.bottomLocalY ?? -0.0725;
  const propHubLocalY = chassis.userData.propHubLocalY ?? 0.102;
  const chassisOffsetZ = -bodyH * 0.5 - bottomLocalY * wheelbase;
  chassis.position.set(0, 0, chassisOffsetZ);
  group.add(chassis);

  const propColorHex = chassis.userData.propColorHex ?? 0x2cc8b0;
  const propZ = chassisOffsetZ + propHubLocalY * wheelbase;
  const bladeCount = Math.max(2, Math.min(6, Math.round(config.props?.blade_count || 3)));
  const motorVisuals = [];

  for (let i = 0; i < config.motors.length; i++) {
    const motor = config.motors[i];
    // glam vectors serialize over WASM as [x, y, z] arrays.
    const physX = motor.position[0] * s;
    const physY = motor.position[1] * s;
    const dir = Math.sign(motor.direction) || 1;

    // Multi-blade swept airfoil propeller with realistic per-blade chipping,
    // polycarbonate bending/stress-whitening, jagged snaps, and 1P wobble.
    const propAssembly = createPropAssembly({
      bladeCount,
      radius: propRadius,
      direction: dir,
      colorHex: propColorHex,
      motorIndex: i,
    });
    propAssembly.hub.position.set(physX, physY, propZ);
    propAssembly.hub.userData.motorIndex = i;
    group.add(propAssembly.hub);

    // The disc is the motion-blur layer: invisible at rest, fading in as
    // the motor spools while the individual blades dissolve into a shimmer.
    const propGeo = new THREE.CircleGeometry(propRadius, 48);
    const propMat = new THREE.MeshBasicMaterial({
      color: propColorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const prop = new THREE.Mesh(propGeo, propMat); // circle already faces +Z
    prop.position.set(physX, physY, propZ + wheelbase * 0.004);
    prop.userData.motorIndex = i;
    prop.renderOrder = 2;
    group.add(prop);

    motorVisuals.push({
      disc: prop,
      bladeMesh: null, // kept null on initial build; propAssembly renders detailed blades
      propAssembly,
      direction: dir,
      // Floor at 1 to guard the rpm-ratio divide against kv:0 / cell_count:0.
      maxRpm: Math.max(1, (config.battery?.cell_count ?? 4) * motor.kv * 3.7),
      spinAngle: 0,
      baseColor: propColorHex,
      propScale: config.props.diameter_m * renderScale,
    });
  }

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
  group.userData.fpvHiddenMeshes = chassis.userData.fpvHiddenMeshes || [];
  group.userData.targetCameraAngle = camAngleDeg;
  group.userData.currentCameraAngle = camAngleDeg;
  group.userData.motorVisuals = motorVisuals;

  return group;
}
