import { understory } from './understory.js';
import { tree, foliageMaterial } from './forest.js';
import { trimAtlas, windowPanel } from './trim.js';
import { ribbons } from './roads.js';
import { tunnels } from './tunnels.js';
import { location } from './analysis.js';
import { bridgePlan, foundationPlan } from './structures.js';
import * as T from 'three';
import { sample } from './recipe.js';

function tuft() {
  const blades = [];
  for (let i = 0; i < 18; i++) {
    const a = 2.4 * i,
      x = (0.14 + 0.04 * i) * Math.cos(a),
      z = (0.14 + 0.04 * i) * Math.sin(a);
    blades.push(
      x - z * 0.092,
      -0.25,
      z + x * 0.092,
      x + z * 0.092,
      -0.25,
      z - x * 0.092,
      x * 1.47,
      0.67 + 0.33 * Math.sin(i * 9),
      z * 1.47,
    );
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(blades, 3));
  geo.computeVertexNormals();
  return geo;
}

function gable() {
  // Ridge along local X. Each triangle has its own normal for sharp eaves.
  const p = [
    [-0.5, 0, -0.5],
    [-0.5, 0, 0.5],
    [-0.5, 1, 0],
    [0.5, 0, -0.5],
    [0.5, 0, 0.5],
    [0.5, 1, 0],
  ];
  const g = new T.BufferGeometry();
  const faces = [0, 1, 2, 3, 5, 4, 0, 2, 5, 0, 5, 3, 1, 4, 5, 1, 5, 2, 0, 3, 4, 0, 4, 1];
  g.setAttribute(
    'position',
    new T.Float32BufferAttribute(
      faces.flatMap((i) => p[i]),
      3,
    ),
  );
  g.setAttribute(
    'uv',
    new T.Float32BufferAttribute(
      faces.flatMap((i) => [0.505 + 0.49 * (p[i][0] + 0.5), p[i][1]]),
      2,
    ),
  );
  g.computeVertexNormals();
  return g;
}
// Group by topology, then by forest tile. Matrices stay in world space,
// so both detail levels and colliders use exactly the same tree origins.
export function solidBox(x, y, z, width, height, depth, yaw) {
  // Three scales are width, height, depth. Physics is east, north, up.
  return { type: 'box', center: [x, y, z], half: [width / 2, depth / 2, height / 2], yaw };
}
function batches(groups, brush, wind, recipe) {
  // Construct only the geometry used by this bake.
  const shapes = {
    box: () => new T.BoxGeometry(),
    roof: gable,
    panel: windowPanel,
    grass: tuft,
    rock: () => new T.DodecahedronGeometry(1, 0),
    flower: () => new T.OctahedronGeometry(1),
  };
  const specs = {};
  const buildings = {},
    infrastructure = {},
    distant = {};
  const tiles = new Map();
  let data = buildings;
  function forestTile(x, z) {
    const cx = Math.floor(x / 128) * 128 + 64,
      cz = Math.floor(z / 128) * 128 + 64;
    const key = cx + cz * 1024;
    if (!tiles.has(key)) tiles.set(key, { cx, cz, near: {}, close: {}, far: distant });
    return tiles.get(key);
  }
  function target(batch = buildings) {
    data = batch;
  }

  const dummy = new T.Object3D();
  function put(type, x, h, z, w, t, d, color, yaw = 0, tilt = 0) {
    dummy.position.set(x, h, z);
    dummy.scale.set(w, t, d);
    dummy.rotation.set(0, yaw, tilt, 'YXZ');
    dummy.updateMatrix();
    (data[type] ??= []).push([dummy.matrix.clone(), new T.Color(color)]);
  }
  function build() {
    const mat = new T.MeshLambertMaterial({ flatShading: true, side: T.DoubleSide });
    const trim = mat.clone();
    if (buildings.roof || buildings.panel) trim.map = trimAtlas();
    const grass = mat.clone();
    grass.onBeforeCompile = (shader) => {
      shader.uniforms.extent = { value: new T.Vector2(recipe.width, recipe.depth) };
      shader.uniforms.paintMap = { value: brush };
      shader.uniforms.breeze = wind;
      shader.vertexShader =
        'uniform vec2 extent;uniform sampler2D paintMap; uniform vec3 breeze;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
        vec3 base=instanceMatrix[3].xyz;
        vec4 paint=texture2D(paintMap,vec2(base.x,-base.z)/extent+.5);
        float visible=1.-smoothstep(68.,108.,distance(base,cameraPosition));
        if(paint.a>.4)visible=0.;
        transformed.xz+=breeze.xy*max(0.,position.y)*sin(breeze.z+dot(base.xz,vec2(.24,.18)))*.28;
        transformed.y=(position.y+.25)*visible-.25;
        if(visible==0.)transformed=vec3(0.);
      `,
        );
    };
    let foliage, impostor;
    function attach(parent, batch) {
      for (const [type, list] of Object.entries(batch)) {
        const mesh = new T.InstancedMesh(
          (specs[type] ??=
            shapes[type]?.() ??
            tree(
              type === 'shrub' ? 'oak' : type.replace('far-', ''),
              type === 'shrub' || type.startsWith('far-'),
            )),
          type === 'roof' || type === 'panel'
            ? trim
            : type === 'grass'
              ? grass
              : type.startsWith('far-')
                ? (impostor ??= foliageMaterial(wind, true, recipe.detail))
                : specs[type].attributes.color
                  ? (foliage ??= foliageMaterial(wind, false, recipe.detail))
                  : mat,
          list.length,
        );
        list.forEach(([matrix, color], i) => {
          mesh.setMatrixAt(i, matrix);
          mesh.setColorAt(i, color);
        });
        // The coarse silhouette casts for all distances, even during a fade.
        mesh.castShadow = type === 'box' || type === 'roof' || type.startsWith('far-');
        mesh.receiveShadow = true;
        parent.add(mesh);
      }
    }
    attach(groups.buildings, buildings);
    attach(groups.roads, infrastructure);
    attach(groups.trees, distant);
    for (const { cx, cz, near, close } of tiles.values()) {
      for (const [batchData, distLimit] of [
        [near, recipe.detail],
        [close, recipe.detail * 0.61],
      ]) {
        if (!Object.keys(batchData).length) continue;
        const lod = new T.LOD();
        lod.position.set(cx, 42, cz);
        for (const [batch, dist] of [
          [batchData, 0],
          [{}, distLimit],
        ]) {
          const level = new T.Group();
          level.position.copy(lod.position).negate();
          attach(level, batch);
          lod.addLevel(level, dist, 0.1);
        }
        (batchData === close ? groups.cover : groups.trees).add(lod);
      }
    }
  }
  return { put, build, forestTile, target, infrastructure };
}
export function scenery(bake, recipe, brush, grain, streets) {
  const group = new T.Group();
  const angle = (recipe.direction * Math.PI) / 180;
  const breeze = {
    value: new T.Vector3(recipe.wind * Math.cos(angle), -recipe.wind * Math.sin(angle), 0),
  };
  // Group the generated features for immediate feedback during a rebuild.
  const groups = {};
  for (const key of ['roads', 'buildings', 'trees', 'cover']) {
    const child = new T.Group();
    child.name = key;
    groups[key] = child;
    group.add(child);
  }
  const { put, build, forestTile, target, infrastructure } = batches(groups, brush, breeze, recipe);
  const colliders = [];
  const at = (x, y) => sample(bake.ground, x, y);
  const { trees, plan, cover } = bake;
  const cleared = new Set(plan.fields.filter((f) => f.type !== 'woodland').flatMap((f) => f.cells));
  for (const field of plan.fields)
    for (const [x, y] of field.trees) {
      const base = at(x, y),
        tile = forestTile(x, -y);
      for (const far of [false, true]) {
        target(far ? tile.far : tile.near);
        put(far ? 'far-oak' : 'oak', x, base, -y, 3.8, 4.2, 3.8, 0x679343, x + y);
      }
      colliders.push({ type: 'capsule', a: [x, y, base], b: [x, y, base + 3], radius: 0.09 });
    }
  for (let i = 0; i < cover.length; i += 4) {
    const x = cover[i],
      y = cover[i + 1],
      h = cover[i + 2],
      seed = cover[i + 3];
    if (cleared.has(location(bake.grid, x, y))) continue;
    target(forestTile(x, -y).close);
    const col = new T.Color().setHSL(0.19 + seed * 0.065, 0.49, 0.212 + seed * 0.142);
    const z = at(x, y);
    put('grass', x, z, -y, 1.18, h, 1.18, col, seed * 6.28);
    if (seed < 0.3)
      put(
        'flower',
        x + 0.19,
        z + h * 0.7,
        -y + 0.11,
        0.068,
        0.054,
        0.068,
        seed < 0.12 ? 0xffdc58 : 0xf5ebca,
      );
    if (seed > 0.87) put('shrub', x, z, -y, 1.8, h * 2.7, 1.8, col, seed * 43);
  }
  for (let i = 0; i < trees.length; i += 6) {
    const [x, y, kind, seed, exposure, fertility] = trees.subarray(i, i + 6);
    if (cleared.has(location(bake.grid, x, y))) continue;
    const base = at(x, y);
    const tile = forestTile(x, -y);
    target(tile.near);
    const type = kind === 3 ? 'fir' : kind === 4 ? 'willow' : kind === 5 ? 'pine' : 'oak';
    const h =
      (kind === 5 ? 5 : kind === 3 ? 13 : kind === 4 ? 8 : 9) *
      (0.65 + 0.66 * seed) *
      (0.88 + fertility * 0.24);
    const angle = seed * 452,
      lean = Math.sin(angle * 5.7) * 0.078 + exposure * 0.055;
    const tint = new T.Color().setHSL(
      (kind === 3 ? 0.303 : kind === 4 ? 0.208 : 0.231) +
        0.039 * Math.sin(angle) +
        0.044 * (fertility - 0.5),
      0.44,
      (kind === 3 ? 0.102 : 0.16) + seed * 0.063,
    );
    for (const far of [false, true]) {
      target(far ? tile.far : tile.near);
      put(
        (far ? 'far-' : '') + type,
        x,
        base,
        -y,
        h * (0.92 + 0.19 * Math.cos(angle)),
        h,
        h * 0.91,
        tint,
        angle,
        lean,
      );
    }
    const offset = -Math.sin(lean) * h * 0.72;
    colliders.push({
      type: 'capsule',
      a: [x, y, base],
      b: [x + Math.cos(angle) * offset, y + Math.sin(angle) * offset, base + h * 0.72],
      radius: h * 0.018,
    });
  }
  if (recipe.features?.cover !== false) {
    const runs = plan.roads.flatMap((r) => r.runs.flat());
    let rockSeed = recipe.seed ^ 0x327be;
    const randomRock = () =>
      (rockSeed = (Math.imul(rockSeed, 1664525) + 1013904223) >>> 0) / 4294967296;
    for (let k = 0; k < bake.ground.length / 7; k++) {
      const x = (randomRock() - 0.5) * recipe.width,
        y = (randomRock() - 0.5) * recipe.depth;
      const i =
        Math.round((recipe.depth / 2 - y) / recipe.spacing) * bake.grid.cols +
        Math.round((x + recipe.width / 2) / recipe.spacing);
      const slope = bake.layers[8 * i + 6],
        wet = bake.water[i] - bake.ground[i];
      if ((slope < 0.44 && (wet < -0.55 || wet > 0.22)) || wet > 0.5) continue;
      const r = 0.14 + 0.74 * Math.abs(Math.sin(i * 81)) * Math.min(1, slope + 0.25);
      if (
        runs.some(([a, b]) => (x - a) ** 2 + (y - b) ** 2 < 43) ||
        plan.tunnels.some(({ entry, axis, length, approaches }) => {
          const u = (x - entry[0]) * axis[0] + (y - entry[1]) * axis[1];
          return (
            u >= -approaches[0] &&
            u <= length + approaches[1] &&
            Math.abs((y - entry[1]) * axis[0] - (x - entry[0]) * axis[1]) < 8
          );
        })
      )
        continue;
      target(forestTile(x, -y).close);
      put('rock', x, at(x, y), -y, r * 1.35, r * 0.82, r, 0x928676, i, Math.cos(i));
    }
  }
  target();
  function frame([x, y], yaw) {
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const point = (u, v) => [x + u * c + v * s, y + u * s - v * c];
    function piece(type, u, h, v, w, t, d, col, solid = false) {
      const [a, b] = point(u, v);
      put(type, a, h, -b, w, t, d, col, yaw);
      if (solid) colliders.push(solidBox(a, b, h, w, t, d, yaw));
    }
    return { point, piece };
  }
  for (const house of plan.houses) {
    const { center, yaw, width: w, depth: d, seed, kind } = house;
    const { point, piece } = frame(center, yaw);
    const box = (...args) => piece('box', ...args);
    const heights = [];
    for (let a = -2; a <= 2; a++)
      for (let b = -2; b <= 2; b++) heights.push(at(...point((a * w) / 4, (b * d) / 4)));
    const floor = Math.max(...heights) + 0.18,
      bottom = Math.min(...heights) - 0.6;
    const trim = [0x49584c, 0x875741, 0x584032, 0x32565a][(seed >>> 1) % 4];
    const barn = kind === 'yard' || (house.rural && seed % 3 === 0);
    const stories =
      house.floors ??
      (barn || kind === 'outpost' || house.rural
        ? 1
        : 1 + Number(kind === 'village' && house.wealth > 0.69));
    const wall = stories * 2.85 + 0.22,
      top = floor + wall,
      pitch = kind === 'yard' ? 0.7 : house.pitch;
    const plaster =
      { brick: 0xb76c4c, limewash: 0xe9e5d7, timber: 0x98603b }[house.family] ??
      [0xead6ac, 0xece6d6, 0xc0b599, 0xba7954, 0xcca370, 0xe1caaa][seed % 6];
    const roof = [0x854333, 0x545457, 0x96432b, 0x5e4433, 0x495757][(seed >>> 3) % 5];
    const fPlan = foundationPlan(heights, floor, w, d);
    for (const blk of fPlan.blocks) {
      box(
        blk.u,
        (blk.top + blk.bottom) * 0.5,
        blk.v,
        blk.w,
        blk.top - blk.bottom,
        blk.d,
        0x756d62,
        true,
      );
      if (fPlan.mode === 'stepped' && blk.top < floor - 0.05) {
        box(
          blk.u,
          (floor + blk.top) * 0.5,
          blk.v,
          Math.max(0.4, blk.w - 0.28),
          floor - blk.top,
          Math.max(0.4, blk.d - 0.28),
          barn || kind === 'outpost' ? 0x98603b : plaster,
          true,
        );
      }
    }
    if (fPlan.retaining) {
      const rw = fPlan.retaining;
      box(rw.u, (rw.top + rw.bottom) * 0.5, rw.v, rw.w, rw.top - rw.bottom, rw.d, 0x7b756b, true);
    }
    if (fPlan.lowerStory) {
      const ls = fPlan.lowerStory;
      box(ls.u, (ls.top + ls.bottom) * 0.5, ls.v, ls.w, ls.top - ls.bottom, ls.d, plaster, true);
      piece(
        'panel',
        ls.u,
        (ls.top + ls.bottom) * 0.5,
        ls.v + ls.d * 0.5 + 0.05,
        1.3,
        1.2,
        0.14,
        0xffffff,
      );
    }
    box(0, floor + wall / 2, 0, w, wall, d, barn || kind === 'outpost' ? 0x98603b : plaster, true);
    piece('roof', 0, top, 0, w + 0.84, pitch, d + 0.86, roof);
    box(0, top + pitch, 0, w + 0.94, 0.14, 0.21, trim);
    box(0, floor + 0.12, 0, w + 0.15, 0.23, d + 0.15, trim);
    if (stories > 1) box(0, floor + 2.86, 0, w + 0.2, 0.19, d + 0.2, trim);
    if (!barn && kind !== 'outpost' && seed % 3 !== 0) {
      const u = seed % 3 === 1 ? w * 0.235 : 0;
      const v = -d / 2 - 1.6,
        wide = w * 0.51;
      const pad = Math.min(bottom, at(...point(u, v - 2.4)) - 0.45);
      box(u, (floor + pad) / 2, v, wide + 0.16, floor - pad, 4.95, 0x756d62, true);
      box(u, floor + 1.49, v, wide, 2.98, 4.9, plaster, true);
      const wing = frame(point(u, v), yaw + Math.PI / 2);
      wing.piece('roof', 0, floor + 2.98, 0, 5.75, 1.48, wide + 0.75, roof);
      colliders.push({
        type: 'box',
        center: [...point(u, v), floor + 3.46],
        half: [wide * 0.37, 2.5, 0.54],
        yaw,
      });
      for (const side of [-1, 1]) {
        box(u + side * wide * 0.5, floor + 1.54, v - 1, 0.2, 1.55, 1.48, 0xe7d1aa);
        box(u + side * (wide * 0.5 + 0.09), floor + 1.54, v - 1, 0.12, 1.26, 1.22, 0x324855);
      }
      box(u, floor + 1.22, v - 2.5, 1.52, 2.44, 0.15, trim, true);
    }
    if (house.use === 'civic') {
      box(0, floor + 2.55, d / 2 + 0.12, 2.6, 0.42, 0.19, 0x315361);
      for (const k of [-1, 0, 1])
        box(k * 0.49, floor + 2.55, d / 2 + 0.23, 0.24, 0.23, 0.05, 0xf2d185);
    }
    if (barn) box(0, floor + 1.35, d * 0.5 + 0.19, 3.8, 2.7, 0.23, 0x5b4531, true);
    if (kind === 'yard') {
      const apronZ = at(...point(0, d * 0.5 + 3.2));
      box(0, apronZ + 0.06, d * 0.5 + 3.2, w * 0.9, 0.16, 4.2, 0x8f887b, true);
    }
    if (kind === 'harbor') {
      let bestWater;
      for (let k = 0; k < 16; k++) {
        const a = (k * Math.PI) / 8;
        for (let dist = 8; dist <= 24; dist += 4) {
          const wx = center[0] + Math.cos(a) * dist;
          const wy = center[1] + Math.sin(a) * dist;
          const wh = sample(bake.water, wx, wy);
          if (wh > at(wx, wy)) {
            bestWater = { wx, wy, a, wh };
            break;
          }
        }
        if (bestWater) break;
      }
      if (bestWater) {
        const jetty = frame([bestWater.wx, bestWater.wy], bestWater.a);
        const deckZ = bestWater.wh + 0.55;
        jetty.piece('box', 0, deckZ, 0, 8, 0.22, 2.2, 0x7d5d3e, true);
        for (const px of [-3.4, 0, 3.4])
          for (const pz of [-0.9, 0.9])
            jetty.piece('box', px, deckZ - 0.9, pz, 0.2, 1.9, 0.2, 0x4d3a28, true);
      }
    }
    for (const k of [-1, 1]) {
      const u = k * w * 0.32,
        v = d * 0.5 + 1.65;
      const z = at(...point(u, v));
      box(u, z - 0.19, v, w * 0.32, 0.75, 1.52, 0x847362, true);
      box(u, z + 0.25, v, w * 0.31, 0.19, 1.39, 0x657934);
      for (let j = -1; j <= 1; j++) box(u + j * 0.67, z + 0.4, v, 0.48, 0.29, 1, 0x456637);
    }
    // An entrance path, stone threshold and side rails follow the local lot.
    for (const k of [-1, 1]) {
      const u = k * (w * 0.5 - 0.09);
      for (const v of [-1, 1]) box(u, floor + wall / 2, v * d * 0.5, 0.17, wall, 0.16, trim);
      if (seed % 3 === 1) continue;
      const fenceU = k * (w * 0.5 + 0.86);
      for (let j = 0; j < 4; j++) {
        const v = d * 0.5 - 2 + j * 1.65;
        const base = at(...point(fenceU, v));
        box(fenceU, base + 0.42, v, 0.13, 1.19, 0.13, trim);
        if (j < 3) {
          const end = at(...point(fenceU, v + 1.65));
          if (Math.abs(base - end) < 0.6)
            for (const dy of [0.4, 0.79])
              box(fenceU, (base + end) / 2 + dy, v + 0.825, 0.085, 0.12, 1.72, trim);
        }
      }
    }
    // Two nested blocks approximate the pitched roof for contact.
    for (let k = 0; k < 2; k++)
      colliders.push({
        type: 'box',
        center: [...center, top + pitch * (0.18 + 0.41 * k)],
        half: [w / 2, d * (0.42 - 0.23 * k), pitch * 0.23],
        yaw,
      });
    box(-w * 0.26, top + pitch * 0.75, -d * 0.14, 0.66, pitch + 0.55, 0.64, 0x905a44, true);
    for (const side of [-1, 1]) {
      box(0, top, side * (d / 2 + 0.24), w + 0.85, 0.19, 0.28, 0x473b32);
      for (let level = 0; level < stories; level++) {
        for (let k = -1; k <= 1; k++) {
          const u = k * w * 0.321,
            v = side * (d / 2 + 0.055),
            h = floor + level * 2.85;
          if (side === 1 && level === 0 && barn) continue;
          if (side === 1 && level === 0 && k === 0) {
            for (const sign of [-1, 1]) box(sign * 0.74, h + 1.08, v + 0.06, 0.16, 2.16, 0.4, trim);
            box(0, h + 1.08, v, 1.36, 2.16, 0.16, 0x46382c);
            box(0, h + 2.36, v + 0.54, 2.7, 0.18, 1.54, roof);
            for (const a of [-1, 1]) box(a, h + 1.15, v + 1.15, 0.12, 2.3, 0.12, 0x624935, true);
            box(0.39, h + 1.02, v + 0.116, 0.095, 0.15, 0.1, 0xdeb655);
            box(0, h + 1.65, v + 0.1, 0.82, 0.59, 0.056, 0x243b3c);
            const steps = Math.max(1, Math.min(7, Math.ceil((h - at(...point(0, v + 2))) / 0.19)));
            for (let j = 0; j < steps; j++) {
              const z = v + 0.56 + j * 0.32;
              const low = at(...point(0, z)) - 0.39;
              const high = h - j * 0.18;
              if (high > low)
                box(
                  0,
                  (high + low) * 0.5,
                  z,
                  2.4,
                  high - low,
                  j === 0 ? 1.28 : 0.67,
                  0x898378,
                  true,
                );
            }
          } else {
            piece('panel', u, h + 1.58, v, 1.42, 1.44, 0.17, 0xffffff);
            box(u, h + 2.36, v, 1.69, 0.13, 0.26, trim);
            if (seed % 2 === 0)
              for (const k of [-1, 1])
                box(u + k * 0.88, h + 1.58, v + side * 0.03, 0.31, 1.38, 0.13, trim);
            box(u, h + 0.87, v + side * 0.14, 1.56, 0.12, 0.33, 0x7d6953);
          }
        }
        for (const v of [-1, 1]) {
          const u = side * (w / 2 + 0.065),
            h = floor + level * 2.85 + 1.58,
            z = v * d * 0.234;
          piece('panel', u, h, z, 0.16, 1.42, 1.46, 0xffffff);
          box(u + side * 0.12, h - 0.72, z, 0.27, 0.12, 1.6, trim);
        }
      }
    }
    if (seed % 3 === 0) {
      const u = w * 0.5 - 1.6;
      box(u, top + 0.34, d * 0.27, 2, 0.81, 1.86, plaster);
      box(u, top + 0.36, d * 0.27 + 0.96, 1.04, 0.63, 0.1, 0x26373e);
      piece('roof', u, top + 0.74, d * 0.27, 2.32, 0.82, 2.2, roof);
    }
  }
  target(infrastructure);
  const supported = new Set();
  for (const road of plan.roads)
    for (const bridge of road.bridges) {
      const { a, b, top } = bridge;
      const halfDeck = road.width / 2,
        style = road.spec?.bridge;
      const timber = style === 'timber' || style === 'footbridge';
      const yaw = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const bp = bridgePlan(bridge, at, (x, y) => sample(bake.water, x, y));
      const { length, piers, soffitDepth } = bp;
      const { piece, point } = frame([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], yaw);
      const box = (...args) => piece('box', ...args);
      box(
        0,
        top - soffitDepth * 0.5,
        0,
        length + 0.65,
        soffitDepth,
        road.width + 0.6,
        timber ? 0x856344 : 0x636363,
        true,
      );
      for (const side of [-1, 1]) {
        box(
          0,
          top - Math.min(0.43, soffitDepth * 0.8),
          side * (halfDeck - 0.03),
          length + 0.8,
          0.5,
          0.38,
          0x514c44,
        );
        for (const dh of [0.43, 0.91])
          box(0, top + dh, side * (halfDeck + 0.06), length, 0.105, 0.15, 0xddd4ad, true);
        for (let k = 0; k <= Math.ceil(length / 3); k++)
          box(
            length * (k / Math.ceil(length / 3) - 0.5),
            top + 0.46,
            side * (halfDeck + 0.06),
            0.14,
            0.95,
            0.16,
            0x595a57,
          );
        for (const end of [-1, 1]) {
          box(
            end * (length * 0.5 - 0.3),
            top - 0.55,
            side * (halfDeck + 0.7),
            2.2,
            1.4,
            0.42,
            0x756d62,
            true,
          );
        }
        if (style === 'truss' || (!style && bp.type === 'truss')) {
          box(0, top + 2.45, side * (halfDeck + 0.06), length, 0.22, 0.22, 0x4b5859, true);
          const bays = Math.max(4, Math.ceil(length / 5));
          for (let k = 0; k <= bays; k++)
            box(
              length * (k / bays - 0.5),
              top + 1.25,
              side * (halfDeck + 0.06),
              0.2,
              2.4,
              0.2,
              0x4b5859,
              true,
            );
        }
      }
      // Two spans may meet over a lone dry sample without a graded approach.
      // Share a support at that point, including when routes overlap.
      for (const [end, u] of [
        [a, -length / 2],
        [b, length / 2],
      ]) {
        const key = String(end);
        if (!supported.has(key) && top - soffitDepth > at(...end) + 0.2) {
          piers.push(u);
          supported.add(key);
        }
      }
      for (const u of piers) {
        const low = at(...point(u, 0)) - 2;
        const h = top - soffitDepth - low;
        if (h > 0.2)
          box(
            u,
            (top - soffitDepth + low) * 0.5,
            0,
            style === 'girder' ? 1.8 : 1.13,
            h,
            road.width - 0.6,
            timber ? 0x604e35 : 0x938872,
            true,
          );
      }
    }
  for (const wall of plan.walls ?? []) {
    const length = Math.hypot(wall.b[0] - wall.a[0], wall.b[1] - wall.a[1]);
    if (length < 0.5) continue;
    const yaw = Math.atan2(wall.b[1] - wall.a[1], wall.b[0] - wall.a[0]);
    const h = Math.max(1.2, wall.top - wall.base);
    const { piece } = frame([(wall.a[0] + wall.b[0]) * 0.5, (wall.a[1] + wall.b[1]) * 0.5], yaw);
    piece('box', 0, wall.base + h * 0.5, 0, length + 0.3, h, 0.55, 0x7b756b, true);
    piece('box', 0, wall.base + h + 0.08, 0, length + 0.4, 0.16, 0.68, 0x9c968b, true);
  }
  for (const culv of plan.culverts ?? []) {
    const length = Math.hypot(culv.b[0] - culv.a[0], culv.b[1] - culv.a[1]);
    if (length < 0.5) continue;
    const yaw = Math.atan2(culv.b[1] - culv.a[1], culv.b[0] - culv.a[0]);
    const r = Math.max(0.4, culv.radius ?? 0.6);
    const { piece } = frame([(culv.a[0] + culv.b[0]) * 0.5, (culv.a[1] + culv.b[1]) * 0.5], yaw);
    for (const end of [-1, 1]) {
      const u = end * (length * 0.5 - 0.3);
      piece('box', u, culv.invert + r, 0, 0.45, r * 2.2, r * 3.4, 0x8a857b, true);
      piece(
        'box',
        u + end * 0.08,
        culv.invert + r * 0.85,
        0,
        0.36,
        r * 1.3,
        r * 1.4,
        0x1b1f21,
        false,
      );
    }
  }
  if (plan.roads.length) ribbons(bake, groups.roads, frame, grain);
  if (plan.tunnels.length) tunnels(plan, groups.roads, colliders, frame, grain);
  if (recipe.features?.cover !== false) understory(bake, groups.cover, brush, streets, breeze);
  build();
  return { group, groups, colliders, breeze };
}
