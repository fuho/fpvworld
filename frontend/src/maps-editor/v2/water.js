import * as T from 'three';
import { sample } from './recipe.js';

// Concentric edge-matched rings. The first row shares the exact samples
// of the authoring surface. Farther rows gradually lose small-scale relief.
function horizon(ground, { cols, rows, width, depth, spacing }) {
  const edges = [];
  for (let i = 0; i < cols - 1; i++) edges.push([i * spacing - width / 2, -depth / 2]);
  for (let i = 0; i < rows - 1; i++) edges.push([width / 2, i * spacing - depth / 2]);
  for (let i = 0; i < cols - 1; i++) edges.push([width / 2 - i * spacing, depth / 2]);
  for (let i = 0; i < rows - 1; i++) edges.push([-width / 2, depth / 2 - i * spacing]);
  const count = edges.length;
  const xyz = [],
    idx = [],
    colors = [];
  for (let ring = 0; ring <= 13; ring++) {
    const d = ring * ring * 9;
    for (let k = 0; k < count; k++) {
      let [x, z] = edges[k];
      const edge = sample(ground, x, -z);
      x *= 1 + (2 * d) / width;
      z *= 1 + (2 * d) / depth;
      const folds =
        Math.sin(x * 0.011 + z * 0.007) +
        0.5 * Math.sin(0.024 * x - 0.019 * z) +
        0.27 * Math.cos(z * 0.045 + x * 0.022);
      const h =
        edge * Math.exp(-d / 750) +
        (1 - Math.exp(-d / 235)) *
          (103 + folds * 56 + Math.abs(x) * 0.04 + Math.sin(x * 0.055) * Math.cos(z * 0.051) * 13);
      const i = xyz.length / 3,
        j = k === count - 1 ? i - count + 1 : i + 1;
      xyz.push(x, h, z);
      const t = 1 - Math.exp(-d / 260),
        mottled = 0.025 * Math.sin(x * 0.09 + Math.sin(z * 0.1)) * Math.cos(z * 0.036);
      colors.push(0.141 + mottled, 0.181 + t * 0.067 + mottled, 0.061 + 0.23 * t + mottled);
      if (ring) idx.push(i, j, i - count, j, j - count, i - count);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return new T.Mesh(geo, new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }));
}
export function waters({ ground, lakes, water, plan, grid }, recipe, grain) {
  const { cols: N, rows, width, depth, spacing } = grid;
  const group = new T.Group(),
    xyz = [],
    flow = [],
    idx = [];
  const add = (x, h, z, depth, dx = 0.7, dz = 0.4, foam = 0) => {
    xyz.push(x, h, z);
    flow.push(depth, dx, dz, foam);
  };
  const island = recipe.frame === 'island';
  const backdrop = island ? null : horizon(ground, grid);
  if (backdrop) group.add(backdrop);
  if (recipe.features?.water === false)
    return { lake: group, time: { value: 0 }, horizon: backdrop };
  // The receiver forest is already decomposed into spline reaches in Rust.
  // Splat those onto one shared surface. A junction has a single elevation
  // (the physics surface) and a flow vector blended by distance and discharge.
  // Union all variable-width spline strokes into one coverage atlas.
  // This retains sub-cell bank detail without intersecting ribbon faces.
  const scale = Math.min(2, 4096 / Math.max(width, depth), Math.sqrt(4194304 / (width * depth)));
  const w = Math.ceil(width * scale),
    h = Math.ceil(depth * scale);
  const mask = new Uint8Array(w * h);
  const current = new Map();
  for (const river of plan.rivers) {
    river.forEach(([x, y, , radius], k) => {
      const a = river[Math.max(0, k - 2)],
        b = river[Math.min(river.length - 1, k + 2)];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const cx = (x / width + 0.5) * w - 0.5,
        cy = (0.5 - y / depth) * h - 0.5;
      const r = radius * scale;
      for (
        let row = Math.max(0, Math.floor(cy - r - 1));
        row <= Math.min(h - 1, cy + r + 1);
        row++
      ) {
        for (
          let col = Math.max(0, Math.floor(cx - r - 1));
          col <= Math.min(w - 1, cx + r + 1);
          col++
        ) {
          const coverage = T.MathUtils.clamp(r + 0.75 - Math.hypot(col - cx, row - cy), 0, 1);
          const pixel = row * w + col;
          mask[pixel] = Math.max(mask[pixel], coverage * 255);
        }
      }
      const foam = T.MathUtils.smoothstep((a[2] - b[2]) / length, 0.035, 0.23);
      const u = (x + width / 2) / spacing,
        v = (depth / 2 - y) / spacing,
        reach = radius / spacing + 1;
      for (let j = Math.max(0, Math.ceil(v - reach)); j <= Math.min(rows - 1, v + reach); j++)
        for (let i = Math.max(0, Math.ceil(u - reach)); i <= Math.min(N - 1, u + reach); i++) {
          const d = Math.hypot(i - u, j - v) / reach;
          if (d >= 1) continue;
          const weight = (1 - d) ** 2 * radius;
          const id = j * N + i,
            f = current.get(id) ?? [0, 0, 0, 0];
          f[0] += (weight * (b[0] - a[0])) / length;
          f[1] -= (weight * (b[1] - a[1])) / length;
          f[2] += weight * foam;
          f[3] += weight;
          current.set(id, f);
        }
    });
  }
  const coverage = new T.DataTexture(mask, w, h, T.RedFormat);
  coverage.magFilter = coverage.minFilter = T.LinearFilter;
  coverage.needsUpdate = true;
  const lakeDepth = [];
  const lookup = new Uint32Array(ground.length);
  function vertex(i) {
    if (!lookup[i]) {
      lookup[i] = 1 + xyz.length / 3;
      lakeDepth.push(lakes[i] - ground[i]);
      const f = current.get(i),
        still = lakes[i] > ground[i];
      const blend = f ? 1 / (f[3] + (still ? 4 : 0)) : 0;
      add(
        (i % N) * spacing - width / 2,
        water[i],
        Math.floor(i / N) * spacing - depth / 2,
        water[i] - ground[i],
        f ? f[0] * blend : 0.7,
        f ? f[1] * blend : 0.4,
        f ? f[2] * blend : 0,
      );
    }
    return lookup[i] - 1;
  }
  for (let j = 0; j < rows - 1; j++)
    for (let k = 0; k < N - 1; k++) {
      const i = j * N + k;
      if (
        water[i] <= ground[i] &&
        water[i + 1] <= ground[i + 1] &&
        water[i + N] <= ground[i + N] &&
        water[i + N + 1] <= ground[i + N + 1]
      )
        continue;
      const a = vertex(i),
        b = vertex(i + 1),
        c = vertex(i + N),
        d = vertex(i + N + 1);
      idx.push(a, c, b, b, c, d);
    }
  if (island) {
    // Extend only outside the map, never through an inland depression.
    const edge = Math.max(3200, Math.max(width, depth) / 2 + 1500);
    for (const [x, z, u, v] of [
      [-width / 2, -depth / 2, width / 2, -depth / 2],
      [width / 2, -depth / 2, width / 2, depth / 2],
      [width / 2, depth / 2, -width / 2, depth / 2],
      [-width / 2, depth / 2, -width / 2, -depth / 2],
    ]) {
      const i = xyz.length / 3;
      lakeDepth.push(9, 9, 9, 9);
      add(x, recipe.sea, z, 9);
      add(u, recipe.sea, v, 9);
      add(Math.sign(x) * edge, recipe.sea, Math.sign(z) * edge, 9);
      add(Math.sign(u) * edge, recipe.sea, Math.sign(v) * edge, 9);
      idx.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  geo.addEventListener('dispose', () => coverage.dispose());
  geo.setAttribute('stillDepth', new T.Float32BufferAttribute(lakeDepth, 1));
  geo.setAttribute('stream', new T.Float32BufferAttribute(flow, 4));
  geo.setIndex(idx);
  const time = { value: 0 };
  group.add(
    new T.Mesh(
      geo,
      new T.ShaderMaterial({
        uniforms: {
          coverage: { value: coverage },
          dimensions: { value: new T.Vector2(width, depth) },
          grain: { value: grain },
          time,
          ...T.UniformsLib.fog,
        },
        fog: true,
        side: T.DoubleSide,
        vertexShader: `
  #include <fog_pars_vertex>
  attribute float stillDepth;varying float lake;attribute vec4 stream; varying vec4 v; varying vec3 p;
  void main(){lake=stillDepth;p=position;v=stream; vec4 mvPosition=modelViewMatrix*vec4(position,1.);
  gl_Position=projectionMatrix*mvPosition;
  #include <fog_vertex>
  }`,
        fragmentShader: `
  #include <fog_pars_fragment>
  varying float lake;uniform sampler2D coverage;uniform vec2 dimensions;varying vec4 v; varying vec3 p; uniform sampler2D grain;uniform float time;
  void main(){
   float channel=texture2D(coverage,p.xz/dimensions+.5).r;
   if(lake<-.04 && channel<.3 && length(v.yz)>.02) discard;
   vec2 along=v.yz/max(.001,length(v.yz)),across=vec2(-along.y,along.x);
   vec2 uv=p.xz-along*(.55+v.w)*time;
   vec2 wave=vec2(texture2D(grain,uv/46.).r,texture2D(grain,(p.xz+across*time*.28)/105.).r)-.5;
   vec2 tilt=along*wave.x*.24+across*wave.y*.13;
   vec3 n=normalize(vec3(tilt.x,1.,tilt.y)),eye=normalize(cameraPosition-p);
   vec3 ray=reflect(-eye,n);
   float fresnel=pow(1.-clamp(dot(n,eye),0.,1.),3.);
   vec3 sky=mix(vec3(.65,.79,.87),vec3(.12,.36,.71),smoothstep(.0,.85,ray.y));
   vec3 c=mix(vec3(.17,.46,.39),vec3(.012,.14,.196),smoothstep(.0,1.9,v.x));
   c=mix(c,sky,.12+.73*fresnel)+wave.y*.045;
   c+=vec3(1.,.89,.7)*pow(max(0.,dot(ray,normalize(vec3(-.6,.65,.4)))),160.);
   c=mix(c,vec3(.86,.95,.93),smoothstep(.19,.62,wave.x+wave.y)*(.63*v.w+.22*(1.-smoothstep(.0,.2,v.x))));
   gl_FragColor=vec4(c,1.);
   #include <tonemapping_fragment>
   #include <colorspace_fragment>
   #include <fog_fragment>
  }`,
      }),
    ),
  );
  return { lake: group, waterMesh: group.children.at(-1), time, horizon: backdrop };
}
