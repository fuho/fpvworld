// Loadout viewer only. Build from the same configs as the simulation, with
// presentation detail that costs no draw calls while the pilot is flying.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const TAU = Math.PI * 2;

export function describeQuad(config) {
  const size = config.frame.wheelbase_m;
  const radius = config.props.diameter_m / (2 * size);
  const ducted = /whoop|air65|cinelog/i.test(config.name || '');
  return {
    size, radius, ducted,
    blades: Math.max(2, Math.min(6, Math.round(config.props.blade_count || 3))),
    motors: config.motors.map(({ position: [x, y], direction }) => ({
      x: x / size, z: y / size, direction: Math.sign(direction) || 1,
    })),
  };
}

// A swept, twisted prop blade. The leading edge rises towards the hub,
// mirrored on counter-rotating motors. Y is up, the camera faces +Z.
export function buildSweptBladeGeometry(direction, sections = 22) {
  const points = [], indices = [];
  for (let i = 0; i <= sections; i++) {
    const t = i / sections;
    const sweep = direction * (0.18 * t * t - 0.13 * t);
    const halfWidth = (0.044 + 0.095 * Math.sin(t * Math.PI * 0.82)) *
      (1 - 0.9 * Math.pow(t, 12));
    const pitch = direction * (0.55 - 0.31 * t);
    for (let j = -2; j <= 2; j++) {
      const chord = j * 0.5;
      const x = chord * halfWidth;
      points.push(sweep + x, x * pitch + (1 - chord * chord) * 0.017 + 0.016 * t * t, 0.08 + t * 0.92);
      if (j === 2 || i === sections) continue;
      const k = i * 5 + j + 2;
      indices.push(k, k + 5, k + 1, k + 1, k + 5, k + 6);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function blade(direction) {
  return buildSweptBladeGeometry(direction, 22);
}

export function previewModel(config, { includeProps = true, inGame = false } = {}) {
  const { motors, radius, ducted, blades, size } = describeQuad(config);
  const tiny = size < 0.1;
  const group = new THREE.Group();
  const fpvHiddenMeshes = [];
  const cylSegs = inGame ? 14 : 32;
  const ductSegs = inGame ? 32 : 72;
  const lensSegs = inGame ? 16 : 48;
  const tubeSegs = inGame ? 10 : 18;
  const tubeRadSegs = inGame ? 5 : 7;
  const boxSegs = inGame ? 1 : 2;
  function finish(color, metalness = 0.28, roughness = 0.42, extra = {}) {
    // In-game scene uses sun + hemisphere light without a studio PMREM cube map,
    // so temper high metalness slightly so carbon/aluminum read crisply instead of dark.
    const m = inGame ? metalness * 0.45 : metalness;
    const r = inGame ? Math.min(0.85, roughness + 0.08) : roughness;
    return new THREE.MeshStandardMaterial({ color, metalness: m, roughness: r, ...extra });
  }
  const carbon = finish(inGame ? 0x222a34 : 0x171d24, 0.4);
  const black = finish(inGame ? 0x131a23 : 0x080e14, 0.2, 0.28);
  const strap = finish(0x222932, 0.08, 0.76);
  const metal = finish(0x8e9ba6, 0.85, 0.27);
  const copper = finish(0xe5854b, 0.8, 0.24);
  const paint = finish(tiny ? 0xf0f6fb : 0x3f4f63, 0.32, 0.24);
  const accent = finish(ducted ? 0xff6138 : 0x38ddc1, 0.25, 0.28);
  const lens = finish(0x0b5582, 0.65, 0.11);
  const green = finish(0xbaffdc, 0.2, 0.35, { emissive: 0x00ffa8, emissiveIntensity: 1.9 });
  const propColorHex = ducted ? 0xff5124 : 0x2cc8b0;
  const prop = finish(propColorHex, 0.31, 0.25, { side: THREE.DoubleSide });
  const bladeGeometries = new Map();
  function mesh(geo, material, x, y, z, parent = group) {
    const obj = new THREE.Mesh(geo, material);
    obj.position.set(x, y, z);
    if (inGame) obj.castShadow = true;
    parent.add(obj);
    return obj;
  }
  function block(mat, x, y, z, w, h, d, radius = 0.007, parent) {
    const geo = radius ? new RoundedBoxGeometry(w, h, d, boxSegs, radius) : new THREE.BoxGeometry(w, h, d);
    return mesh(geo, mat, x, y, z, parent);
  }
  function cylinder(mat, x, y, z, radius, height, parent, segments = cylSegs) {
    return mesh(new THREE.CylinderGeometry(radius, radius, height, segments), mat, x, y, z, parent);
  }
  function cable(mat, points, width) {
    const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
    return mesh(new THREE.TubeGeometry(curve, tubeSegs, width, tubeRadSegs, false), mat, 0, 0, 0);
  }
  function bolt(x, y, z, parent) {
    cylinder(metal, x, y, z, 0.014, 0.008, parent, inGame ? 6 : 12);
    cylinder(black, x, y + 0.005, z, 0.007, 0.003, parent, 6);
  }

  for (const [i, { x: rawX, z, direction }] of motors.entries()) {
    // In-game chassis mounts with Rx(+pi/2) + Rz(pi) which maps (px, py, pz) -> (-px, +pz, +py),
    // so negating px aligns every asymmetric motor arm identically with physics (physX, physY).
    const x = inGame ? -rawX : rawX;
    const armYaw = Math.atan2(x, z);
    const length = Math.hypot(x, z);
    const arm = block(carbon, x / 2, -0.035, z / 2, 0.082, 0.034, length, 0.009);
    arm.rotation.y = armYaw;
    for (const offset of [-0.015, 0, 0.015]) {
      const wire = block(offset ? black : accent, x / 2, -0.012, z / 2, 0.012, 0.012, length - 0.01, 0.005);
      wire.rotation.y = armYaw;
      wire.translateX(offset);
    }
    block(strap, x * 0.64, -0.026, z * 0.64, 0.089, 0.055, 0.05).rotation.y = armYaw;

    // Bell, windings and bearing. The motors remain individually positioned
    // for stretched frames and asymmetric layouts.
    const r = tiny ? 0.071 : 0.056;
    cylinder(carbon, x, -0.035, z, r * 1.12, 0.04);
    cylinder(accent, x, -0.004, z, r, 0.022);
    cylinder(copper, x, 0.013, z, r * 0.93, 0.016);
    cylinder(black, x, 0.043, z, r, 0.048);
    cylinder(metal, x, 0.068, z, r * 0.87, 0.006);
    cylinder(carbon, x, 0.076, z, r * 0.87, 0.012);
    if (!inGame) {
      for (let k = 0; k < 8; k++) {
        const a = k * TAU / 8;
        const vent = block(black, x + Math.sin(a) * r * 0.62, 0.082, z + Math.cos(a) * r * 0.62,
          r * 0.19, 0.004, r * 0.34, 0.002);
        vent.rotation.y = a + 0.48;
      }
    }

    if (ducted) {
      // Rolled lips and a hollow wall leave the entire swept disk visible.
      const outer = radius + 0.03;
      const section = [
        [outer - 0.015, -0.048], [outer - 0.008, -0.058], [outer, -0.049],
        [outer, 0.114], [outer + 0.003, 0.129], [outer - 0.006, 0.14],
        [outer - 0.02, 0.126], [outer - 0.016, 0.06], [outer - 0.015, -0.048],
      ].map(p => new THREE.Vector2(...p));
      const wall = mesh(new THREE.LatheGeometry(section, ductSegs), paint, x, 0, z);
      wall.material.side = THREE.DoubleSide;
      for (let k = 0; k < 3; k++) {
        const a = k * TAU / 3 + armYaw;
        const spoke = block(carbon, x + Math.sin(a) * radius / 2, -0.033,
          z + Math.cos(a) * radius / 2, 0.022, 0.023, outer, 0.005);
        spoke.rotation.y = a;
      }
      for (const y of [-0.016, -0.038]) {
        const band = mesh(new THREE.CylinderGeometry(outer + 0.002, outer + 0.002,
          y < -0.02 ? 0.008 : 0.02, ductSegs, 1, true, armYaw - 1.1, 2.2), carbon, x, y, z);
        band.material.side = THREE.DoubleSide;
      }
      for (let k = -1; k <= 1; k++) {
        mesh(new THREE.CylinderGeometry(outer + 0.003, outer + 0.003, 0.044, 6, 1,
          true, armYaw + k * 0.102, 0.062), accent, x, 0.04, z);
      }
    } else {
      block(accent, x, -0.056, z, 0.137, 0.033, 0.135, 0.015).rotation.y = armYaw;
    }
    if (includeProps) {
      if (!bladeGeometries.has(direction)) bladeGeometries.set(direction, blade(direction));
      for (let n = 0; n < blades; n++) {
        const paddle = mesh(bladeGeometries.get(direction), prop, x, 0.102, z);
        paddle.scale.setScalar(radius);
        paddle.rotation.y = (n / blades) * TAU + 0.2 + i * 0.72;
      }
    }
    cylinder(accent, x, 0.099, z, 0.041, 0.035);
    cylinder(metal, x, 0.12, z, 0.023, 0.014, undefined, 6);
    cylinder(black, x, 0.129, z, 0.012, 0.005, undefined, 6);
  }


  // Flight stack and camera cage.
  block(carbon, 0, -0.052, 0, 0.254, 0.032, 0.52, 0.014);
  block(carbon, 0, 0.112, -0.04, 0.23, 0.024, 0.43);
  for (const y of [0.006, 0.051]) {
    block(finish(0x115e50), 0, y, -0.02, 0.2, 0.013, 0.23);
    block(black, 0, y + 0.012, -0.04, 0.11, 0.015, 0.12);
  }
  for (const side of [-1, 1]) {
    for (const z of [-0.208, 0.118]) {
      cylinder(accent, side * 0.09, 0.031, z, 0.019, 0.151);
      bolt(side * 0.09, 0.127, z);
    }
    const cage = block(carbon, side * 0.114, 0.059, 0.191, 0.025, 0.2, 0.134, 0.012);
    const guard = block(accent, side * 0.116, 0.03, 0.217, 0.028, 0.143, 0.033);
    guard.rotation.x = 0.32;
    const screw = cylinder(metal, side * 0.13, 0.095, 0.178, 0.022, 0.015);
    screw.rotation.z = Math.PI / 2;
    fpvHiddenMeshes.push(cage, guard, screw);
    block(green, side * 0.106, 0.066, -0.052, 0.014, 0.02, 0.038);
    cable(black, [[0, 0, -0.14], [side * 0.1, 0.069, -0.245], [side * 0.088, 0.259, -0.34]], 0.009);
  }
  cylinder(black, 0, 0.258, -0.34, 0.014, 0.25).rotation.z = Math.PI / 2;
  const eye = new THREE.Group();
  eye.position.set(0, 0.094, 0.183);
  eye.rotation.x = -THREE.MathUtils.degToRad(Math.min(40, Math.max(12, config.camera?.angle_deg ?? 25)));
  group.add(eye);
  fpvHiddenMeshes.push(eye);
  block(carbon, 0, 0, 0, 0.204, 0.19, 0.14, 0.029, eye);
  for (const [mat, r, z, length] of [
    [black, 0.081, 0.075, 0.076], [metal, 0.079, 0.101, 0.012],
    [black, 0.073, 0.115, 0.032], [accent, 0.064, 0.13, 0.006], [black, 0.059, 0.133, 0.008],
  ]) cylinder(mat, 0, 0, z, r, length, eye, lensSegs).rotation.x = Math.PI / 2;
  mesh(new THREE.SphereGeometry(0.054, inGame ? 16 : 40, inGame ? 10 : 20), lens, 0, 0, 0.135, eye).scale.z = 0.42;
  for (const x of [-0.077, 0.077]) {
    for (const y of [-0.07, 0.07]) cylinder(metal, x, y, 0.07, 0.009, 0.005, eye, 6).rotation.x = Math.PI / 2;
  }
  if (tiny) {
    // Moulded protective canopy and underslung 1S pack.
    const canopy = mesh(new THREE.SphereGeometry(1, inGame ? 18 : 44, inGame ? 12 : 28), paint, 0, 0.117, -0.019);
    canopy.scale.set(0.161, 0.183, 0.232);
    fpvHiddenMeshes.push(canopy);
    block(black, 0, -0.11, -0.025, 0.149, 0.089, 0.56, 0.022);
    for (const side of [-1, 1]) {
      block(accent, 0, -0.112, side * 0.133, 0.156, 0.092, 0.051);
      for (let i = 0; i < 4; i++) {
        const z = -0.104 + i * 0.043;
        const x = 0.156 * Math.sqrt(1 - ((z + 0.019) / 0.232) ** 2);
        const slot = block(black, side * x, 0.153, z, 0.008, 0.066, 0.021, 0.004);
        slot.rotation.x = 0.32;
        fpvHiddenMeshes.push(slot);
      }
    }
    const arch = cable(accent, [[0, 0.1, -0.253], [0, 0.275, -0.14], [0, 0.292, 0.05], [0, 0.213, 0.176]], 0.018);
    fpvHiddenMeshes.push(arch);
  } else {
    // Top mount with cell seams, a bright lead and two fabric straps.
    const cells = Math.min(config.battery?.cell_count ?? 4, 8);
    const depth = 0.39;
    const h = Math.min(0.17, 0.076 + 0.015 * cells);
    const y = 0.132 + h / 2;
    const batt = block(black, 0, y, -0.044, 0.19, h, depth, 0.026);
    fpvHiddenMeshes.push(batt);
    for (let i = 1; i < cells; i++) {
      fpvHiddenMeshes.push(block(carbon, 0, 0.14 + i * (h - 0.016) / cells, -0.044, 0.191, 0.003, depth - 0.042, 0));
    }
    for (const z of [-0.154, 0.052]) {
      fpvHiddenMeshes.push(block(strap, 0, y - 0.01, z, 0.203, h + 0.045, 0.053, 0.02));
      fpvHiddenMeshes.push(block(accent, 0, y + 0.5 * h + 0.013, z, 0.139, 0.005, 0.021));
    }
    for (const side of [-1, 1]) {
      fpvHiddenMeshes.push(cable(side > 0 ? accent : black, [[side * 0.037, y, -0.22], [side * 0.048, y + 0.03, -0.33],
        [side * 0.069, 0.08, -0.36], [side * 0.066, 0.044, -0.2]], 0.015));
    }
  }
  group.userData.fpvHiddenMeshes = fpvHiddenMeshes;
  group.userData.propColorHex = propColorHex;
  group.userData.bottomLocalY = tiny ? -0.155 : (ducted ? -0.058 : -0.0725);
  group.userData.propHubLocalY = 0.102;
  return group;
}

function disposeModel(object) {
  const materials = new Set(), geometries = new Set();
  object.traverse(node => {
    if (node.geometry) geometries.add(node.geometry);
    if (node.material) materials.add(node.material);
  });
  geometries.forEach(geo => geo.dispose());
  materials.forEach(mat => mat.dispose());
}

// Reframe on rotate as well as selection. Use the nearest possible depth
// for the bounds, so even the front edge of a prop guard stays in view.
export function framePreview(camera, model) {
  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(model, true);
  const size = bounds.getSize(new THREE.Vector3());
  bounds.getCenter(camera.position);
  const height = Math.max(size.y, size.x / camera.aspect);
  camera.position.z = bounds.max.z + height * 0.53 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

// Separate transparent surface. Renders on demand while the menu is open.
// The sim canvas, physics meshes and pilot camera never need to be reparented.
export function mountPreview(canvas) {
  const gl = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.01, 10);
  const generator = new THREE.PMREMGenerator(gl);
  const studio = new RoomEnvironment();
  const map = generator.fromScene(studio, 0.032);
  scene.environment = map.texture;
  scene.environmentIntensity = 0.87;
  studio.dispose();
  generator.dispose();
  const lights = [
    [0xffedd7, 2.45, -2, 4, 3],
    [0xc1f7ff, 3.2, 1, 3, -4],
    [0x93e2ff, 1.15, 3, 0.4, 1],
  ];
  for (const [color, strength, ...position] of lights) {
    const lamp = new THREE.DirectionalLight(color, strength);
    lamp.position.set(...position);
    scene.add(lamp);
  }

  let model;
  let yaw = -0.55, tilt = 0.41;
  let frame = null;
  let dragging = false;
  function paint() {
    frame = null;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!model || !w || !h) return;
    if (gl.domElement.width !== Math.round(w * gl.getPixelRatio()) || gl.domElement.height !== Math.round(h * gl.getPixelRatio())) {
      gl.setSize(w, h, false);
    }
    camera.aspect = w / h;
    model.rotation.set(tilt, yaw, -0.1, 'ZXY');
    framePreview(camera, model);
    gl.render(scene, camera);
  }
  function draw() { frame ??= requestAnimationFrame(paint); }
  gl.setPixelRatio(Math.min(2, Math.max(1.5, window.devicePixelRatio || 1)));
  canvas.onpointerdown = e => {
    dragging = true;
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onlostpointercapture = () => { dragging = false; };
  canvas.onpointermove = e => {
    if (!dragging) return;
    yaw += e.movementX * 0.012;
    tilt = THREE.MathUtils.clamp(tilt + e.movementY * 0.009, -0.72, 1.4);
    draw();
  };
  canvas.onkeydown = e => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') yaw += e.key === 'ArrowLeft' ? -0.22 : 0.22;
    else tilt = THREE.MathUtils.clamp(tilt + (e.key === 'ArrowUp' ? -0.1 : 0.1), -0.72, 1.4);
    draw();
  };
  const observer = new ResizeObserver(draw);
  observer.observe(canvas);
  return {
    show(config) {
      if (model) { scene.remove(model); disposeModel(model); }
      model = previewModel(config);
      scene.add(model);
      draw();
    },
    dispose() {
      if (frame !== null) cancelAnimationFrame(frame);
      observer.disconnect();
      if (model) disposeModel(model);
      map.dispose();
      gl.dispose();
      gl.forceContextLoss();
    },
  };
}
