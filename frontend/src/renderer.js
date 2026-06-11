import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

// Physics frame: x = right/east, y = forward/north, z = up.
// Three.js frame: x = right/east, y = up, z = toward the default camera (south).
// Change of basis F maps physics (x, y, z) -> three (x, z, -y): -90deg about X.
const PHYS_TO_THREE = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
// Drones render at true physical size so visuals match the colliders.
const RENDER_SCALE = 1.0;

// Drone meshes are authored in the physics body frame, so the world rotation
// is F * q_physics (body rotation first, then change of frame).
function physicsQuatToThree(q, target) {
  return target.set(q.x, q.y, q.z, q.w).premultiply(PHYS_TO_THREE);
}

function physicsVecToThree(v, target) {
  return target.set(v.x, v.z, -v.y);
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(window.devicePixelRatio);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x87ceeb);
    // Fog reaches past the 400 m map's far corners (~566 m diagonal).
    this.scene.fog = new THREE.Fog(0x87ceeb, 200, 800);

    this.cameras = {};
    this.activeCamera = null;
    this.cameraMode = 'fpv';

    // FPV camera lens/format, per drone config (see setFpvCameraConfig).
    // 'screen' fills the window; '4:3'/'16:9' letterbox to a fixed aspect.
    this.fpvFov = 120;
    this.fpvFormat = 'screen';

    this.droneMeshes = new Map();

    this.activeDroneId = 0;
    this.targetCameraAngle = 30;
    this.currentCameraAngle = 30;

    this._setupScene();
    this._setupCameras();
    this._setupDebugView();
    this._setupTrajectoryLine();

    window.addEventListener('resize', () => this._onResize());
  }

  _setupScene() {
    // Keep ambient low so the directional light sculpts the terrain;
    // a hemisphere light adds sky/ground bounce without flattening relief.
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.25);
    this.scene.add(ambientLight);

    const hemiLight = new THREE.HemisphereLight(0xbfd8ff, 0x5d6b45, 0.45);
    this.scene.add(hemiLight);

    // Late-afternoon sun: a lower angle sculpts the terrain relief.
    const dirLight = new THREE.DirectionalLight(0xfff4e0, 1.25);
    dirLight.position.set(240, 140, 100);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 4096;
    dirLight.shadow.mapSize.height = 4096;
    // Ortho shadow frustum covers the whole 400 m playfield.
    dirLight.shadow.camera.near = 0.5;
    dirLight.shadow.camera.far = 800;
    dirLight.shadow.camera.left = -300;
    dirLight.shadow.camera.right = 300;
    dirLight.shadow.camera.top = 300;
    dirLight.shadow.camera.bottom = -300;
    this.scene.add(dirLight);

    this._addWorldAxes();
  }

  // Near-white grass-noise tile with mowing-stripe and speckle variation.
  // It multiplies the height/slope vertex colors, so it only needs luminance
  // detail: high-frequency texture is the main speed cue when flying low.
  _createGroundTexture() {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');

    // Per-pixel value noise: fine grain plus a smoother low-frequency layer.
    const coarse = 8; // low-freq lattice cells per tile edge
    const lattice = [];
    for (let i = 0; i < (coarse + 1) * (coarse + 1); i++) lattice.push(Math.random());
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        // Bilinear sample of the coarse lattice (patchy turf tones).
        const fx = (x / size) * coarse, fy = (y / size) * coarse;
        const x0 = Math.floor(fx), y0 = Math.floor(fy);
        const tx = fx - x0, ty = fy - y0;
        const l = (ix, iy) => lattice[iy * (coarse + 1) + ix];
        const low = l(x0, y0) * (1 - tx) * (1 - ty) + l(x0 + 1, y0) * tx * (1 - ty)
                  + l(x0, y0 + 1) * (1 - tx) * ty + l(x0 + 1, y0 + 1) * tx * ty;
        const grain = Math.random();
        let v = 205 + low * 28 + grain * 24; // ~0.8..1.0 luminance
        // Subtle 2x2 checker per tile (~2 m squares in-world): field stripes.
        const checker = ((x >> 7) + (y >> 7)) & 1;
        if (checker) v -= 10;
        v = Math.max(0, Math.min(255, v));
        const i = (y * size + x) * 4;
        // Slight green bias so the multiply keeps grass saturated.
        img.data[i] = v * 0.94;
        img.data[i + 1] = v;
        img.data[i + 2] = v * 0.88;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Sparse darker speckles (clumps, dirt) for extra parallax detail.
    for (let i = 0; i < 220; i++) {
      const r = 1 + Math.random() * 3;
      ctx.fillStyle = `rgba(30, 45, 20, ${0.05 + Math.random() * 0.1})`;
      ctx.beginPath();
      ctx.arc(Math.random() * size, Math.random() * size, r, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    return tex;
  }

  // The terrain mesh is displaced from the physics heightfield, serialized
  // as { size_m, spacing_m, samples, heights } with row-major heights
  // (index iy * samples + ix, x and y from -size/2 in the physics frame).
  addTerrain(terrain) {
    const { samples: n, spacing_m: spacing, size_m: size, heights } = terrain;
    const half = size / 2;

    let minH = Infinity, maxH = -Infinity;
    for (const h of heights) {
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
    }
    const baseColor = new THREE.Color(0x4d9445); // flat ground: grass green
    const lowColor = new THREE.Color(0x255c2e);  // valleys: deep green
    const highColor = new THREE.Color(0x96915a); // hilltops: dry grass

    const slopeColor = new THREE.Color(0x8a7351); // steep faces: dirt/rock

    const positions = new Float32Array(n * n * 3);
    const colors = new Float32Array(n * n * 3);
    const uvs = new Float32Array(n * n * 2);
    const color = new THREE.Color();
    for (let iy = 0; iy < n; iy++) {
      for (let ix = 0; ix < n; ix++) {
        const i = iy * n + ix;
        const x = ix * spacing - half;
        const y = iy * spacing - half;
        const h = heights[i];
        // Physics (x, y, z) -> three (x, z, -y).
        positions[i * 3] = x;
        positions[i * 3 + 1] = h;
        positions[i * 3 + 2] = -y;
        uvs[i * 2] = ix / (n - 1);
        uvs[i * 2 + 1] = iy / (n - 1);
        if (h >= 0) {
          color.lerpColors(baseColor, highColor, maxH > 0 ? h / maxH : 0);
        } else {
          color.lerpColors(baseColor, lowColor, minH < 0 ? h / minH : 0);
        }
        colors[i * 3] = color.r;
        colors[i * 3 + 1] = color.g;
        colors[i * 3 + 2] = color.b;
      }
    }

    const indices = [];
    for (let iy = 0; iy < n - 1; iy++) {
      for (let ix = 0; ix < n - 1; ix++) {
        const a = iy * n + ix;
        const b = a + 1;
        const c = a + n;
        const d = c + 1;
        // Wound for +three-y (up) normals given z = -y.
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals(); // after displacement, so shading follows the hills

    // Slope-based tint: steeper faces shift toward dirt/rock so the hills
    // read as 3D forms instead of a uniform green mass.
    const normals = geo.getAttribute('normal');
    for (let i = 0; i < n * n; i++) {
      const steep = Math.min(1, Math.max(0, (1 - normals.getY(i)) * 7));
      if (steep > 0) {
        color.setRGB(colors[i * 3], colors[i * 3 + 1], colors[i * 3 + 2]);
        color.lerp(slopeColor, steep * 0.7);
        colors[i * 3] = color.r;
        colors[i * 3 + 1] = color.g;
        colors[i * 3 + 2] = color.b;
      }
    }
    geo.getAttribute('color').needsUpdate = true;

    const groundTex = this._createGroundTexture();
    // One repeat per ~4 m regardless of map size: sub-cm grain at the mip top.
    const repeats = Math.max(1, Math.round(size / 4));
    groundTex.repeat.set(repeats, repeats);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, map: groundTex });
    const ground = new THREE.Mesh(geo, mat);
    ground.receiveShadow = true;
    this.scene.add(ground);
  }

  _addWorldAxes() {
    const axisLength = 5;
    const axisWidth = 0.05;
    
    const xMat = new THREE.LineBasicMaterial({ color: 0xff0000, linewidth: 3 });
    const yMat = new THREE.LineBasicMaterial({ color: 0x00ff00, linewidth: 3 });
    const zMat = new THREE.LineBasicMaterial({ color: 0x0000ff, linewidth: 3 });

    const xGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(axisLength, 0, 0)
    ]);
    const yGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, axisLength, 0)
    ]);
    const zGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, axisLength)
    ]);

    this.scene.add(new THREE.Line(xGeo, xMat));
    this.scene.add(new THREE.Line(yGeo, yMat));
    this.scene.add(new THREE.Line(zGeo, zMat));

    const labelSize = 0.3;
    const xLabel = this._createTextSprite('X', 0xff0000, labelSize);
    xLabel.position.set(axisLength + 0.3, 0, 0);
    this.scene.add(xLabel);

    const zLabel = this._createTextSprite('Z', 0x00ff00, labelSize);
    zLabel.position.set(0, axisLength + 0.3, 0);
    this.scene.add(zLabel);

    const yLabel = this._createTextSprite('Y', 0x0000ff, labelSize);
    yLabel.position.set(0, 0, axisLength + 0.3);
    this.scene.add(yLabel);
  }

  _createTextSprite(text, color, size) {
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

  // Gates come from the physics world (single source of truth), serialized
  // as { center: [x, y, z], yaw_rad, radius_m, tube_radius_m } in the physics
  // frame. An unrotated torus already matches yaw_rad = 0 (ring in the
  // physics x-z plane); physics yaw about z maps to three rotation about y.
  addGates(gates) {
    for (const g of gates) {
      const gateGeo = new THREE.TorusGeometry(g.radius_m, g.tube_radius_m, 8, 32);
      const gateMat = new THREE.MeshLambertMaterial({ color: 0xff4444 });
      const gate = new THREE.Mesh(gateGeo, gateMat);
      gate.position.set(g.center[0], g.center[2], -g.center[1]);
      gate.rotation.y = g.yaw_rad;
      gate.castShadow = true;
      this.scene.add(gate);
    }
  }

  _setupCameras() {
    // Near plane: a resting whoop's lens sits well under 1 cm off the ground.
    this.cameras.fpv = new THREE.PerspectiveCamera(this.fpvFov, window.innerWidth / window.innerHeight, 0.003, 1200);
    // fpvFov is a diagonal spec; derive the actual vertical FOV from it.
    this._applyFpvProjection(window.innerWidth, window.innerHeight);
    this.cameras.spv = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.01, 1200);
    this.cameras.spv.position.set(-5, 5, -5);
    this.cameras.global = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.01, 1200);
    // Start close: true-size drones vanish from the old 14 m vantage point.
    this.cameras.global.position.set(-2.5, 2, -2.5);
    this.cameras.global.lookAt(0, 0, 0);
    this.activeCamera = this.cameras.fpv;
    this.cameraOrder = ['fpv', 'spv', 'global'];
    this.cameraIndex = 0;

    // Global view: drag to orbit, wheel to zoom; the target tracks the
    // active drone. Only listens while the global camera is up.
    this.orbitControls = new OrbitControls(this.cameras.global, this.canvas);
    this.orbitControls.enableDamping = true;
    this.orbitControls.maxDistance = 600;
    this.orbitControls.enabled = false;
  }

  _setupDebugView() {
    const debugCanvas = document.getElementById('debug-canvas');
    this.debugRenderer = new THREE.WebGLRenderer({ canvas: debugCanvas, antialias: true, alpha: true });
    this.debugRenderer.setPixelRatio(window.devicePixelRatio);
    this.debugRenderer.setSize(300, 300);
    this.debugRenderer.setClearColor(0x1a1a2e, 1);

    this.debugScene = new THREE.Scene();

    this.debugCamera = new THREE.OrthographicCamera(-0.3, 0.3, 0.3, -0.3, 0.01, 10);
    this.debugCamera.position.set(0, 0, 1);
    this.debugCamera.lookAt(0, 0, 0);

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.8);
    this.debugScene.add(ambientLight);

    this.debugDroneGroup = new THREE.Group();
    this.debugScene.add(this.debugDroneGroup);

    this.debugAxesGroup = new THREE.Group();
    this.debugScene.add(this.debugAxesGroup);
    this._createDebugAxes();

    this.debugMotorCylinders = [];
    this.debugPropDiscs = [];
    this.debugMotorPositions = [];

    this.debugVelocityArrow = new THREE.ArrowHelper(
      new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 0.01), 0.1, 0x0088ff, 0.015, 0.008);
    this.debugVelocityArrow.visible = false;
    this.debugScene.add(this.debugVelocityArrow);

    this.debugThrustArrow = new THREE.ArrowHelper(
      new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, 0.01), 0.1, 0xff4400, 0.015, 0.008);
    this.debugThrustArrow.visible = false;
    this.debugScene.add(this.debugThrustArrow);
  }

  _createDebugAxes() {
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

    this.debugAxesGroup.add(new THREE.Line(xGeo, xMat));
    this.debugAxesGroup.add(new THREE.Line(yGeo, yMat));

    const xLabel = this._createTextSprite('X', 0xff4444, 0.04);
    xLabel.position.set(axisLength + 0.02, 0, 0.001);
    this.debugAxesGroup.add(xLabel);

    const yLabel = this._createTextSprite('Y', 0x44ff44, 0.04);
    yLabel.position.set(0, axisLength + 0.02, 0.001);
    this.debugAxesGroup.add(yLabel);
  }

  _initDebugDrone(config) {
    while (this.debugDroneGroup.children.length > 0) {
      this.debugDroneGroup.remove(this.debugDroneGroup.children[0]);
    }
    this.debugMotorCylinders = [];
    this.debugPropDiscs = [];
    this.debugMotorPositions = [];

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
      this.debugDroneGroup.add(arm);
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
      this.debugDroneGroup.add(motorMesh);
      this.debugMotorCylinders.push(motorMesh);

      const propGeo = new THREE.CircleGeometry(propRadius, 24);
      const propMat = new THREE.MeshBasicMaterial({ 
        color: propColors[i], 
        transparent: true, 
        opacity: 0.6,
        side: THREE.DoubleSide
      });
      const prop = new THREE.Mesh(propGeo, propMat);
      prop.position.set(physX, physY, 0.003);
      this.debugDroneGroup.add(prop);
      this.debugPropDiscs.push(prop);

      this.debugMotorPositions.push(new THREE.Vector3(physX, physY, 0));
    }

    const centerGeo = new THREE.CircleGeometry(0.006 * scale, 12);
    const centerMat = new THREE.MeshBasicMaterial({ color: 0xffff00 });
    const center = new THREE.Mesh(centerGeo, centerMat);
    center.position.set(0, 0, 0.004);
    this.debugDroneGroup.add(center);

    // Nose indicator: forward is +Y in the physics frame.
    const frontGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0.005),
      new THREE.Vector3(0, 0.02 * scale, 0.005)
    ]);
    const frontMat = new THREE.LineBasicMaterial({ color: 0xffff00, linewidth: 2 });
    const frontLine = new THREE.Line(frontGeo, frontMat);
    this.debugDroneGroup.add(frontLine);
  }

  updateDebugView(state, config) {
    // Rebuild when the active drone changes (different motor layout/prop size).
    if (!this.debugMotorCylinders.length || this._debugConfigName !== config.name) {
      this._initDebugDrone(config);
      this._debugConfigName = config.name;
    }

    for (let i = 0; i < state.motors.length; i++) {
      const motor = state.motors[i];
      const cylinder = this.debugMotorCylinders[i];
      const disc = this.debugPropDiscs[i];

      if (cylinder) {
        const maxRpm = config.battery.cell_count * config.motors[i].kv * 3.7;
        const rpmRatio = Math.min(motor.current_rpm / maxRpm, 1);
        
        const color = new THREE.Color();
        if (rpmRatio < 0.5) {
          color.setRGB(rpmRatio * 2, 1, 0);
        } else {
          color.setRGB(1, 2 - rpmRatio * 2, 0);
        }
        cylinder.material.color = color;

        const scale = 1 + rpmRatio * 0.5;
        disc.scale.set(scale, scale, 1);
        disc.material.opacity = 0.3 + rpmRatio * 0.4;
      }
    }

    // The debug scene is drawn directly in physics coordinates (x east, y north,
    // z toward the top-down camera), so the physics quaternion applies as-is.
    const q = state.orientation;
    const physicsQ = new THREE.Quaternion(q.x, q.y, q.z, q.w);
    this.debugDroneGroup.quaternion.copy(physicsQ);

    const vel = state.linear_velocity;
    const velLength = Math.sqrt(vel.x * vel.x + vel.y * vel.y + vel.z * vel.z);
    const velHorizontal = Math.sqrt(vel.x * vel.x + vel.y * vel.y);
    if (velLength > 0.01 && velHorizontal > 1e-6) {
      this.debugVelocityArrow.setDirection(new THREE.Vector3(vel.x / velHorizontal, vel.y / velHorizontal, 0));
      this.debugVelocityArrow.setLength(Math.min(velLength * 0.05, 0.15), 0.015, 0.008);
      this.debugVelocityArrow.visible = true;
    } else {
      this.debugVelocityArrow.visible = false;
    }

    let totalThrust = 0;
    for (const motor of state.motors) {
      totalThrust += motor.thrust;
    }
    if (totalThrust > 0.01) {
      const thrustDir = new THREE.Vector3(0, 0, 1).applyQuaternion(physicsQ);
      this.debugThrustArrow.setDirection(thrustDir);
      this.debugThrustArrow.setLength(Math.min(totalThrust * 0.02, 0.15), 0.015, 0.008);
      this.debugThrustArrow.visible = true;
    } else {
      this.debugThrustArrow.visible = false;
    }
  }

  renderDebug() {
    if (this.debugRenderer && this.debugScene && this.debugCamera) {
      this.debugRenderer.render(this.debugScene, this.debugCamera);
    }
  }

  // Predicted-trajectory polyline, fed each frame from the physics engine's
  // forward simulation. Line2 (instanced segment pairs) because plain
  // THREE.Line linewidth is ignored by WebGL; the segment buffers are
  // preallocated for the longest horizon and setTrajectory rewrites them
  // in place, capping instanceCount instead of reallocating.
  _setupTrajectoryLine() {
    const MAX_POINTS = 1024;
    this._trajMaxSegments = MAX_POINTS - 1;
    const geo = new LineGeometry();
    geo.setPositions(new Float32Array(MAX_POINTS * 3));
    geo.setColors(new Float32Array(MAX_POINTS * 3));
    geo.attributes.instanceStart.data.usage = THREE.DynamicDrawUsage;
    geo.attributes.instanceColorStart.data.usage = THREE.DynamicDrawUsage;
    const mat = new LineMaterial({
      vertexColors: true,
      linewidth: 2, // px
      transparent: true,
      opacity: 0.9,
    });
    mat.resolution.set(window.innerWidth, window.innerHeight);
    this.trajectoryLine = new Line2(geo, mat);
    this.trajectoryLine.frustumCulled = false; // the buffer's unused tail would skew the bounds
    this.trajectoryLine.visible = false;
    this.scene.add(this.trajectoryLine);
  }

  // points: flat [x, y, z, ...] in the physics frame (or null/empty to hide).
  // Color runs cyan (now) -> magenta (horizon) so depth along the path reads
  // even where the line overlaps itself in a tumble.
  setTrajectory(points) {
    const line = this.trajectoryLine;
    if (!points || points.length < 6) {
      line.visible = false;
      return;
    }
    const geo = line.geometry;
    const posBuf = geo.attributes.instanceStart.data; // interleaved [start|end] per segment
    const colBuf = geo.attributes.instanceColorStart.data;
    const pa = posBuf.array;
    const ca = colBuf.array;
    const count = Math.min(points.length / 3, this._trajMaxSegments + 1);
    const segs = count - 1;
    // Physics (x, y, z) -> three (x, z, -y); a hair of lift keeps a path
    // sliding along the ground from z-fighting the terrain mesh.
    const px = (i) => points[i * 3];
    const py = (i) => points[i * 3 + 2] + 0.01;
    const pz = (i) => -points[i * 3 + 1];
    for (let i = 0; i < segs; i++) {
      const o = i * 6;
      pa[o] = px(i); pa[o + 1] = py(i); pa[o + 2] = pz(i);
      pa[o + 3] = px(i + 1); pa[o + 4] = py(i + 1); pa[o + 5] = pz(i + 1);
      const t0 = i / segs;
      const t1 = (i + 1) / segs;
      ca[o] = t0; ca[o + 1] = 1 - t0; ca[o + 2] = 1;
      ca[o + 3] = t1; ca[o + 4] = 1 - t1; ca[o + 5] = 1;
    }
    posBuf.needsUpdate = true;
    colBuf.needsUpdate = true;
    geo.instanceCount = segs;
    line.visible = true;
  }

  // In FPV the true path start (the CoG) sits behind/above the lens, so the
  // line appears out of thin air overhead. Re-root the lead segment at the
  // bottom-center of the view instead, like a speedometer tail. Runs at
  // render time, after updateDrone has settled the camera for this frame.
  // Only segment 0's start vertex is touched; setTrajectory rewrites it from
  // the true path every frame, so leaving FPV restores itself.
  _anchorTrajectoryToFpv() {
    const line = this.trajectoryLine;
    if (!line.visible || this.cameraMode !== 'fpv') return;
    const cam = this.cameras.fpv;
    const ahead = 0.5; // anchor distance past the lens, m
    const halfV = THREE.MathUtils.degToRad(cam.fov) / 2;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const down = new THREE.Vector3(0, -1, 0).applyQuaternion(cam.quaternion);
    const a = cam.position
      .clone()
      .addScaledVector(fwd, ahead)
      .addScaledVector(down, Math.tan(halfV) * ahead * 0.95); // 0.95: just inside the view edge
    const posBuf = line.geometry.attributes.instanceStart.data;
    posBuf.array[0] = a.x;
    posBuf.array[1] = a.y;
    posBuf.array[2] = a.z;
    posBuf.needsUpdate = true;
  }

  switchCamera() {
    this.cameraIndex = (this.cameraIndex + 1) % this.cameraOrder.length;
    this.cameraMode = this.cameraOrder[this.cameraIndex];
    this.activeCamera = this.cameras[this.cameraMode];
    this.orbitControls.enabled = this.cameraMode === 'global';
    return this.cameraMode;
  }

  getCameraMode() {
    return this.cameraMode;
  }

  setCameraAngle(degrees) {
    this.targetCameraAngle = Math.max(-10, Math.min(50, degrees));
  }

  setActiveDrone(id) {
    this.activeDroneId = id;
  }

  // Apply a drone config's camera section ({ fov_deg, format }) to the FPV
  // camera. Tolerates undefined/partial configs (older saves) -> defaults.
  // Only the FPV camera is affected, never the orbit/global/spv views.
  setFpvCameraConfig(camera) {
    const fov = Number.isFinite(camera?.fov_deg) ? camera.fov_deg : 120;
    const format = camera?.format === '4:3' || camera?.format === '16:9'
      ? camera.format : 'screen';
    if (fov === this.fpvFov && format === this.fpvFormat) return;
    this.fpvFov = fov;
    this.fpvFormat = format;
    this._applyFpvProjection(window.innerWidth, window.innerHeight);
  }

  // config fov_deg is the DIAGONAL field of view, the way real FPV cameras
  // are specced (DJI O3 155°, analog nano cams ~160°). three.js wants the
  // vertical FOV, so convert for the current aspect:
  // tan(d/2)² = tan(h/2)² + tan(v/2)² with tan(h/2) = aspect·tan(v/2).
  _applyFpvProjection(w, h) {
    const cam = this.cameras.fpv;
    const aspect = this._fpvAspect(w, h);
    const d = THREE.MathUtils.degToRad(Math.min(this.fpvFov, 178));
    const v = 2 * Math.atan(Math.tan(d / 2) / Math.sqrt(1 + aspect * aspect));
    cam.aspect = aspect;
    cam.fov = THREE.MathUtils.radToDeg(v);
    cam.updateProjectionMatrix();
  }

  // Numeric aspect of a fixed FPV format, or null for screen-fill.
  _fpvFormatAspect() {
    if (this.fpvFormat === '4:3') return 4 / 3;
    if (this.fpvFormat === '16:9') return 16 / 9;
    return null;
  }

  _fpvAspect(w, h) {
    return this._fpvFormatAspect() ?? w / h;
  }

  addDrone(id, config) {
    const group = new THREE.Group();

    // Geometry is authored in the physics body frame: x = right, y = forward, z = up.
    const s = RENDER_SCALE;
    const wheelbase = config.frame.wheelbase_m * s;
    const propRadius = (config.props.diameter_m / 2) * s;
    const bodyW = wheelbase * 0.3;
    const bodyL = wheelbase * 0.45;
    const bodyH = wheelbase * 0.12;
    const motorRadius = wheelbase * 0.045;
    const motorHeight = bodyH;
    const propColors = [0xff3333, 0xff3333, 0x33ff33, 0x33ff33];

    for (let i = 0; i < config.motors.length; i++) {
      const motor = config.motors[i];
      // glam vectors serialize over WASM as [x, y, z] arrays.
      const physX = motor.position[0] * s;
      const physY = motor.position[1] * s;

      const armLength = Math.sqrt(physX * physX + physY * physY);
      const armGeo = new THREE.CylinderGeometry(wheelbase * 0.02, wheelbase * 0.02, armLength, 8);
      const armMat = new THREE.MeshLambertMaterial({ color: 0x333333 });
      const arm = new THREE.Mesh(armGeo, armMat);
      arm.castShadow = true;
      arm.position.set(physX / 2, physY / 2, 0);
      // Cylinder axis is +Y; spin it within the XY plane to point at the motor.
      arm.rotation.z = Math.atan2(physY, physX) - Math.PI / 2;
      group.add(arm);

      const motorGeo = new THREE.CylinderGeometry(motorRadius, motorRadius, motorHeight, 12);
      const motorMat = new THREE.MeshLambertMaterial({ color: 0x444444 });
      const motorMesh = new THREE.Mesh(motorGeo, motorMat);
      motorMesh.castShadow = true;
      motorMesh.position.set(physX, physY, motorHeight / 2);
      motorMesh.rotation.x = Math.PI / 2; // cylinder axis +Y -> +Z
      motorMesh.userData.motorIndex = i;
      group.add(motorMesh);

      const propGeo = new THREE.CircleGeometry(propRadius, 24);
      const propMat = new THREE.MeshBasicMaterial({
        color: propColors[i],
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.45,
      });
      const prop = new THREE.Mesh(propGeo, propMat); // circle already faces +Z
      prop.position.set(physX, physY, motorHeight + wheelbase * 0.015);
      prop.userData.motorIndex = i;
      group.add(prop);
    }

    const bodyGeo = new THREE.BoxGeometry(bodyW, bodyL, bodyH);
    const bodyMat = new THREE.MeshLambertMaterial({ color: 0x222222 });
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.castShadow = true;
    group.add(body);

    // FPV camera on the nose, tilted up like the real camera. The pyramid
    // depicts the field of view: apex at the lens, base opening outward.
    const camSize = wheelbase * 0.08;
    const camTilt = THREE.MathUtils.degToRad(30);
    const viewDir = new THREE.Vector3(0, Math.cos(camTilt), Math.sin(camTilt));
    const camPos = new THREE.Vector3(0, bodyL / 2, bodyH * 0.4);
    const cameraGeo = new THREE.ConeGeometry(camSize, camSize * 2, 4);
    const cameraMat = new THREE.MeshLambertMaterial({
      color: 0x3399ff,
      transparent: true,
      opacity: 0.7,
    });
    const cameraMesh = new THREE.Mesh(cameraGeo, cameraMat);
    cameraMesh.position.copy(camPos).addScaledVector(viewDir, camSize);
    cameraMesh.rotation.x = Math.PI + camTilt; // cone apex +Y -> backward into the lens
    group.add(cameraMesh);

    // Rest the model on its body bottom when the physics CoG sits at z = 0.
    group.userData.groundOffset = bodyH / 2 + wheelbase * 0.02;
    group.userData.cameraLocalPos = camPos.clone();

    this.scene.add(group);
    this.droneMeshes.set(id, group);
    this.droneConfigs = this.droneConfigs || new Map();
    this.droneConfigs.set(id, config);
  }

  removeDrone(id) {
    const mesh = this.droneMeshes.get(id);
    if (mesh) {
      this.scene.remove(mesh);
      mesh.traverse((child) => {
        if (child.geometry) child.geometry.dispose();
        if (child.material) {
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          for (const m of mats) m.dispose();
        }
      });
      this.droneMeshes.delete(id);
    }
  }

  updateDrone(id, state, config) {
    const mesh = this.droneMeshes.get(id);
    if (!mesh) return;

    const groundOffset = mesh.userData.groundOffset || 0;
    mesh.position.set(state.position.x, state.position.z + groundOffset, -state.position.y);
    physicsQuatToThree(state.orientation, mesh.quaternion);

    mesh.visible = this.cameraMode !== 'fpv' || id !== this.activeDroneId;

    // Cameras track only the drone being flown.
    if (id !== this.activeDroneId) return;

    if (this.cameraMode === 'fpv') {
      this.currentCameraAngle += (this.targetCameraAngle - this.currentCameraAngle) * 0.1;
      const cameraOffset = (mesh.userData.cameraLocalPos || new THREE.Vector3()).clone();
      cameraOffset.applyQuaternion(mesh.quaternion);
      this.cameras.fpv.position.copy(mesh.position).add(cameraOffset);

      // Body frame: forward is +Y, tilted up by the camera angle about body X.
      const rad = THREE.MathUtils.degToRad(this.currentCameraAngle);
      const lookDir = new THREE.Vector3(0, Math.cos(rad), Math.sin(rad));
      lookDir.applyQuaternion(mesh.quaternion);
      // Roll with the drone: camera up is the body's up, not the world's.
      this.cameras.fpv.up.set(0, 0, 1).applyQuaternion(mesh.quaternion);
      this.cameras.fpv.lookAt(this.cameras.fpv.position.clone().add(lookDir));
    }

    if (this.cameraMode === 'spv' && config) {
      // True-size drones are small; keep a floor on the chase distance so
      // the camera doesn't sit inside the grass.
      const droneSize = Math.max(config.frame.wheelbase_m * RENDER_SCALE * 4, 0.6);

      // Yaw-only forward (projected onto the horizontal plane) keeps the chase
      // camera horizon-aligned regardless of drone roll/pitch.
      const q = state.orientation;
      const physicsQ = new THREE.Quaternion(q.x, q.y, q.z, q.w);
      const fwd = new THREE.Vector3(0, 1, 0).applyQuaternion(physicsQ);
      fwd.z = 0;
      if (!this._spvForward) this._spvForward = new THREE.Vector3(0, 1, 0);
      if (fwd.lengthSq() > 1e-4) {
        this._spvForward.copy(fwd.normalize());
      }
      const f = this._spvForward;

      // Two drone-lengths behind, one above (computed in physics coords).
      const camPhys = new THREE.Vector3(
        state.position.x - f.x * droneSize * 2,
        state.position.y - f.y * droneSize * 2,
        state.position.z + droneSize,
      );
      const camThree = physicsVecToThree(camPhys, new THREE.Vector3());
      this.cameras.spv.position.lerp(camThree, 0.15);
      this.cameras.spv.up.set(0, 1, 0);
      this.cameras.spv.lookAt(mesh.position);
    }

    if (this.cameraMode === 'global') {
      this.orbitControls.target.lerp(mesh.position, 0.1);
    }
  }

  render() {
    if (this.orbitControls.enabled) this.orbitControls.update();
    this._anchorTrajectoryToFpv();

    const formatAspect = this._fpvFormatAspect();
    if (this.cameraMode === 'fpv' && formatAspect !== null) {
      // Fixed-format FPV feed: largest centered rect of that aspect inside
      // the canvas, with black letterbox/pillarbox bars around it.
      const w = window.innerWidth;
      const h = window.innerHeight;
      let vw = w;
      let vh = h;
      if (w / h > formatAspect) {
        vw = h * formatAspect; // window wider than format: pillarbox
      } else {
        vh = w / formatAspect; // window taller than format: letterbox
      }
      const x = (w - vw) / 2;
      const y = (h - vh) / 2;

      const r = this.renderer;
      r.setScissorTest(false);
      r.setViewport(0, 0, w, h);
      r.setClearColor(0x000000, 1);
      r.clear(); // paint the bars black across the full canvas
      r.setViewport(x, y, vw, vh);
      r.setScissor(x, y, vw, vh);
      r.setScissorTest(true);
      r.render(this.scene, this.activeCamera);
      // Restore full-canvas state for other camera modes / overlays.
      r.setScissorTest(false);
      r.setViewport(0, 0, w, h);
      r.setScissor(0, 0, w, h);
      return;
    }

    this.renderer.render(this.scene, this.activeCamera);
  }

  _onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.trajectoryLine.material.resolution.set(w, h); // px linewidth is resolution-relative
    for (const [name, cam] of Object.entries(this.cameras)) {
      if (name === 'fpv') {
        // Fixed aspect (if any) is kept — the viewport bars in render()
        // absorb the window-shape change. Vertical FOV re-derives from the
        // diagonal spec because it depends on the aspect.
        this._applyFpvProjection(w, h);
        continue;
      }
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
    }
  }
}
