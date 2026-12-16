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
export function waters({ ground, lakes, plan, grid }, recipe, grain) {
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
  const lookup = new Uint32Array(ground.length);
  function lakeVertex(i) {
    if (!lookup[i]) {
      lookup[i] = 1 + xyz.length / 3;
      add(
        (i % N) * spacing - width / 2,
        lakes[i],
        Math.floor(i / N) * spacing - depth / 2,
        lakes[i] - ground[i],
      );
    }
    return lookup[i] - 1;
  }
  for (let j = 0; j < rows - 1; j++)
    for (let k = 0; k < N - 1; k++) {
      const i = j * N + k;
      if (
        lakes[i] <= ground[i] &&
        lakes[i + 1] <= ground[i + 1] &&
        lakes[i + N] <= ground[i + N] &&
        lakes[i + N + 1] <= ground[i + N + 1]
      )
        continue;
      const a = lakeVertex(i),
        b = lakeVertex(i + 1),
        c = lakeVertex(i + N),
        d = lakeVertex(i + N + 1);
      idx.push(a, c, b, b, c, d);
    }
  if (island) {
    const i = xyz.length / 3;
    for (const z of [-3200, 3200]) for (const x of [-3200, 3200]) add(x, recipe.sea - 0.08, z, 9);
    idx.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
  }
  for (const river of plan.rivers) {
    let prev;
    river.forEach(([x, y, h, r], k) => {
      const a = river[Math.max(0, k - 2)],
        b = river[Math.min(river.length - 1, k + 2)];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1,
        dx = (b[0] - a[0]) / d,
        dy = (b[1] - a[1]) / d;
      const foam = T.MathUtils.smoothstep((a[2] - b[2]) / d, 0.035, 0.23);
      // Round open ends into the standing water and confluences.
      if (!k || k === river.length - 1) {
        const center = xyz.length / 3,
          sign = k ? 1 : -1;
        add(x, h + 0.013, -y, 0.84, dx, -dy, foam);
        for (let j = 0; j <= 12; j++) {
          const a = (j * Math.PI) / 12;
          const u = sign * Math.sin(a) * r * 0.82,
            v = Math.cos(a) * r;
          const i = xyz.length / 3;
          add(x + dx * u - dy * v, h + 0.013, -y - dy * u - dx * v, 0.08, dx, -dy, foam);
          if (j) idx.push(center, i - 1, i);
        }
      }
      const current = xyz.length / 3;
      for (const side of [-1, 0, 1]) {
        const i = xyz.length / 3;
        add(
          x - dy * r * side,
          h + 0.018,
          -y - dx * r * side,
          side ? 0.04 : 0.8 + r * 0.09,
          dx,
          -dy,
          foam,
        );
        if (k && side !== -1) idx.push(prev + side, prev + side + 1, i, prev + side, i, i - 1);
      }
      prev = current;
    });
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  geo.setAttribute('stream', new T.Float32BufferAttribute(flow, 4));
  geo.setIndex(idx);
  const time = { value: 0 };
  group.add(
    new T.Mesh(
      geo,
      new T.ShaderMaterial({
        uniforms: { grain: { value: grain }, time, ...T.UniformsLib.fog },
        fog: true,
        side: T.DoubleSide,
        vertexShader: `
  #include <fog_pars_vertex>
  attribute vec4 stream; varying vec4 v; varying vec3 p;
  void main(){p=position;v=stream; vec4 mvPosition=modelViewMatrix*vec4(position,1.);
  gl_Position=projectionMatrix*mvPosition;
  #include <fog_vertex>
  }`,
        fragmentShader: `
  #include <fog_pars_fragment>
  varying vec4 v; varying vec3 p; uniform sampler2D grain;uniform float time;
  void main(){
   vec2 along=normalize(v.yz),across=vec2(-along.y,along.x);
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
  return { lake: group, time, horizon: backdrop };
}
