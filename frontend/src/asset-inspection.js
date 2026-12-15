import * as THREE from 'three';

export const SHAPES = {
  box: '#54eacf', cylinder: '#ffbc63', capsule: '#74bcff', sphere: '#f39adf',
};
const material = Object.fromEntries(Object.entries(SHAPES).map(([key, color]) => [
  key, new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.8, wireframe: true, depthTest: false, depthWrite: false,
  }),
]));

const toThree = ([x, y, z]) => new THREE.Vector3(x, z, -y);
function cylinderMesh(shape, length) {
  const { radius, inner_radius: inner } = shape;
  if (!inner) return new THREE.CylinderGeometry(radius, radius, length, 16);
  const h = length / 2;
  const profile = [[inner, -h], [radius, -h], [radius, h], [inner, h], [inner, -h]];
  return new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 32);
}
const up = new THREE.Vector3(0, 1, 0);

// Each preview mesh corresponds to one analytic Rust solid. Keep in the
// original local frame, including rotations already baked into the shape.
export function buildColliderGroup(colliders = []) {
  const group = new THREE.Group();
  for (const c of colliders) {
    let mesh;
    const mat = material[c.type];
    if (c.type === 'box') {
      const [x, y, z] = c.half;
      mesh = new THREE.Mesh(new THREE.BoxGeometry(x * 2, z * 2, y * 2), mat);
      mesh.position.copy(toThree(c.center));
      mesh.rotation.y = c.yaw ?? 0;
    } else if (c.type === 'sphere') {
      mesh = new THREE.Mesh(new THREE.SphereGeometry(c.radius, 12, 8), mat);
      mesh.position.copy(toThree(c.center));
    } else if (c.type === 'capsule' || c.type === 'cylinder') {
      const a = toThree(c.a), b = toThree(c.b);
      const length = a.distanceTo(b);
      const geo = c.type === 'cylinder'
        ? cylinderMesh(c, length)
        : new THREE.CapsuleGeometry(c.radius, length, 3, 8);
      mesh = new THREE.Mesh(geo, mat);
      mesh.position.lerpVectors(a, b, 0.5);
      if (length > 0) mesh.quaternion.setFromUnitVectors(up, b.sub(a).normalize());
    } else throw new Error('Unknown collider ' + c.type);
    mesh.name = c.type;
    mesh.renderOrder = 100;
    group.add(mesh);
  }
  return group;
}

// Count submitted geometry, including repeated instances, distinct from
// component nodes and shared materials. A wire is a component with no faces.
export function meshStats(root) {
  let triangles = 0, vertices = 0, components = 0, instances = 0;
  const materials = new Set();
  root.traverse(o => {
    if (!o.isMesh && !o.isLine && !o.isPoints) return;
    components++;
    const count = o.isInstancedMesh ? o.count : 1;
    instances += count;
    const geo = o.geometry;
    const n = geo.attributes.position.count;
    vertices += n * count;
    const available = (geo.index?.count ?? n) - geo.drawRange.start;
    if (o.isMesh) triangles += Math.max(0, Math.floor(Math.min(available, geo.drawRange.count) / 3)) * count;
    for (const mat of [o.material].flat()) materials.add(mat);
  });
  return { triangles, vertices, components, instances, materials: materials.size };
}

export function inspectAsset(model, overlay) {
  const types = {};
  for (const o of overlay.children) types[o.name] = (types[o.name] ?? 0) + 1;
  const bounds = new THREE.Box3().setFromObject(model, true);
  const solids = new THREE.Box3().setFromObject(overlay, true);
  const excess = solids.isEmpty() ? 0 : Math.max(0,
    ...solids.max.clone().sub(bounds.max).toArray(), ...bounds.min.clone().sub(solids.min).toArray());
  return { bounds, types, excess, model: meshStats(model), overlay: meshStats(overlay) };
}
