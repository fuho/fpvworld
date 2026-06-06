import * as THREE from 'three';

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
    this.scene.fog = new THREE.Fog(0x87ceeb, 50, 200);

    this.cameras = {};
    this.activeCamera = null;
    this.cameraMode = 'fpv';

    this.droneMeshes = new Map();

    this._setupScene();
    this._setupCameras();

    window.addEventListener('resize', () => this._onResize());
  }

  _setupScene() {
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
    this.scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
    dirLight.position.set(20, 40, 20);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 2048;
    dirLight.shadow.mapSize.height = 2048;
    dirLight.shadow.camera.near = 0.5;
    dirLight.shadow.camera.far = 100;
    dirLight.shadow.camera.left = -30;
    dirLight.shadow.camera.right = 30;
    dirLight.shadow.camera.top = 30;
    dirLight.shadow.camera.bottom = -30;
    this.scene.add(dirLight);

    const groundGeo = new THREE.PlaneGeometry(200, 200);
    const groundMat = new THREE.MeshLambertMaterial({ color: 0x3a7d3a });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    const gridHelper = new THREE.GridHelper(200, 100, 0x2a5d2a, 0x2a5d2a);
    gridHelper.position.y = 0.01;
    this.scene.add(gridHelper);

    this._addGates();
  }

  _addGates() {
    const gatePositions = [
      { x: 10, y: 3, z: 0 },
      { x: 20, y: 4, z: 10 },
      { x: 15, y: 2.5, z: -8 },
    ];

    for (const pos of gatePositions) {
      const gateGeo = new THREE.TorusGeometry(1.5, 0.08, 8, 32);
      const gateMat = new THREE.MeshLambertMaterial({ color: 0xff4444 });
      const gate = new THREE.Mesh(gateGeo, gateMat);
      gate.position.set(pos.x, pos.y, pos.z);
      gate.rotation.y = Math.PI / 2;
      gate.castShadow = true;
      this.scene.add(gate);
    }
  }

  _setupCameras() {
    this.cameras.fpv = new THREE.PerspectiveCamera(120, window.innerWidth / window.innerHeight, 0.01, 500);
    this.cameras.spv = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.01, 500);
    this.cameras.spv.position.set(-5, 5, -5);
    this.activeCamera = this.cameras.fpv;
  }

  switchCamera() {
    if (this.cameraMode === 'fpv') {
      this.cameraMode = 'spv';
      this.activeCamera = this.cameras.spv;
    } else {
      this.cameraMode = 'fpv';
      this.activeCamera = this.cameras.fpv;
    }
    return this.cameraMode;
  }

  getCameraMode() {
    return this.cameraMode;
  }

  addDrone(id, config) {
    const group = new THREE.Group();

    const armLength = config.frame.arm_length_m;
    const armMat = new THREE.MeshLambertMaterial({ color: 0x333333 });

    for (let i = 0; i < config.motors.length; i++) {
      const motor = config.motors[i];
      const armGeo = new THREE.CylinderGeometry(0.005, 0.005, armLength, 8);
      const arm = new THREE.Mesh(armGeo, armMat);
      arm.castShadow = true;

      const midX = motor.position.x / 2;
      const midY = motor.position.y / 2;
      arm.position.set(midX, midY, 0);

      const angle = Math.atan2(motor.position.y, motor.position.x);
      arm.rotation.z = -(Math.PI / 2 - angle);

      group.add(arm);
    }

    const centerGeo = new THREE.BoxGeometry(0.06, 0.06, 0.015);
    const centerMat = new THREE.MeshLambertMaterial({ color: 0x222222 });
    const center = new THREE.Mesh(centerGeo, centerMat);
    center.castShadow = true;
    group.add(center);

    const propRadius = config.props.diameter_m / 2;
    const propColors = [0xff0000, 0xff0000, 0x00ff00, 0x00ff00];

    for (let i = 0; i < config.motors.length; i++) {
      const motor = config.motors[i];
      const propGeo = new THREE.RingGeometry(propRadius * 0.3, propRadius, 24);
      const propMat = new THREE.MeshBasicMaterial({
        color: propColors[i],
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.6,
      });
      const prop = new THREE.Mesh(propGeo, propMat);
      prop.position.set(motor.position.x, motor.position.y, 0.01);
      prop.userData.motorIndex = i;
      group.add(prop);
    }

    const cameraGeo = new THREE.BoxGeometry(0.02, 0.02, 0.02);
    const cameraMat = new THREE.MeshLambertMaterial({ color: 0x111111 });
    const cameraMesh = new THREE.Mesh(cameraGeo, cameraMat);
    cameraMesh.position.set(0.04, 0, 0.01);
    group.add(cameraMesh);

    group.rotation.x = -Math.PI / 2;

    this.scene.add(group);
    this.droneMeshes.set(id, group);
  }

  removeDrone(id) {
    const mesh = this.droneMeshes.get(id);
    if (mesh) {
      this.scene.remove(mesh);
      this.droneMeshes.delete(id);
    }
  }

  updateDrone(id, state) {
    const mesh = this.droneMeshes.get(id);
    if (!mesh) return;

    mesh.position.set(state.position.x, state.position.y, state.position.z);

    const q = state.orientation;
    const threeQ = new THREE.Quaternion(q.x, q.y, q.z, q.w);
    const baseRotation = new THREE.Quaternion();
    baseRotation.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    threeQ.premultiply(baseRotation);
    mesh.quaternion.copy(threeQ);

    if (this.cameraMode === 'fpv' && this.droneMeshes.size > 0) {
      const fpvMesh = this.droneMeshes.get(id);
      if (fpvMesh) {
        const offset = new THREE.Vector3(0.04, 0, 0.02);
        offset.applyQuaternion(mesh.quaternion);
        this.cameras.fpv.position.copy(mesh.position).add(offset);
        const lookDir = new THREE.Vector3(1, 0, 0);
        lookDir.applyQuaternion(mesh.quaternion);
        this.cameras.fpv.lookAt(mesh.position.clone().add(lookDir));
      }
    }

    if (this.cameraMode === 'spv') {
      const targetPos = mesh.position.clone().add(new THREE.Vector3(-5, 5, -5));
      this.cameras.spv.position.lerp(targetPos, 0.05);
      this.cameras.spv.lookAt(mesh.position);
    }
  }

  render() {
    this.renderer.render(this.scene, this.activeCamera);
  }

  _onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h);
    for (const cam of Object.values(this.cameras)) {
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
    }
  }
}
