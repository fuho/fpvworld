import * as T from 'three';
let leaves;
function leafTexture() {
  if (leaves) return leaves;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const c = canvas.getContext('2d');
  let seed = 501;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 114; i++) {
    const a = rand() * 6.28,
      r = Math.sqrt(rand()) * 100;
    const x = 128 + r * Math.cos(a),
      y = 128 + r * Math.sin(a);
    for (let j = 0; j < 22; j++) {
      const t = rand() * 6.28,
        d = rand() * 22;
      const v = Math.floor(143 + rand() * 111);
      c.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
      c.beginPath();
      c.ellipse(
        x + d * Math.cos(t),
        y + d * Math.sin(t),
        3 + rand() * 5,
        1 + rand() * 3,
        t,
        0,
        6.29,
      );
      c.fill();
    }
  }
  // Reserve one opaque texel patch for bark and twigs.
  c.fillStyle = '#fff';
  c.fillRect(0, 0, 20, 20);
  leaves = new T.CanvasTexture(canvas);
  leaves.colorSpace = T.SRGBColorSpace;
  return leaves;
}
export function foliageMaterial(wind, far, detail = 335) {
  const mat = new T.MeshLambertMaterial({
    side: T.DoubleSide,
    map: leafTexture(),
    alphaTest: 0.32,
    vertexColors: true,
  });
  mat.customProgramCacheKey = () => 'canopy' + far;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.breeze = wind;
    shader.uniforms.detail = { value: detail };
    shader.vertexShader =
      'uniform float detail;uniform vec3 breeze; varying float blend;\n' +
      shader.vertexShader
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
    vec3 anchor=instanceMatrix[3].xyz;
    blend=smoothstep(detail*.55,detail*.66,distance(cameraPosition,anchor));
    transformed.xz+=breeze.xy*position.y*position.y*.024*sin(breeze.z+dot(anchor.xz,vec2(.17,.14))+position.x*4.);
    if(${far ? 'blend<=0.' : 'blend>=1.'})transformed=vec3(0.);
  `,
        )
        .replace(
          '#include <color_vertex>',
          `#include <color_vertex>
    if(uv.x<.05&&uv.y>.95)vColor.rgb=color;
  `,
        );
    shader.fragmentShader =
      'varying float blend;\n' +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `// Crown UVs occupy a second tile. Keep the centre solid and
           // shade it with the same leaf pattern as the surrounding sprays.
           if (vMapUv.x > 1.) {
             vec4 leaf = texture2D(map, vMapUv - vec2(1.,0.));
             diffuseColor.rgb *= mix(.37, .52 + .8*leaf.r, leaf.a);
           } else {
             #include <map_fragment>
           }`,
        )
        .replace(
          '#include <alphatest_fragment>',
          `
   float threshold=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
   if(${far ? 'threshold>=blend' : 'threshold<blend'})discard;
   #include <alphatest_fragment>`,
        )
        .replace(
          '#include <normal_fragment_begin>',
          `#include <normal_fragment_begin>
   normal*=faceDirection;`,
        );
  };
  return mat;
}

// One instanced topology per habit. Branch radii and leaf clusters are
// proportions of mature height. Normals point out from each cluster.
export function tree(kind, far) {
  const pos = [],
    norm = [],
    uv = [],
    rgb = [],
    idx = [];
  const V = T.Vector3;
  const vertex = (p, n, u, v, c) => {
    pos.push(...p);
    norm.push(...n);
    uv.push(u, v);
    rgb.push(...c);
  };
  const fir = kind === 'fir',
    willow = kind === 'willow',
    coast = kind === 'pine';
  function limb(a, b, r, s, count = 4) {
    const axis = b.clone().sub(a).normalize(),
      u = new V(0, 0, 1).cross(axis).normalize(),
      v = axis.clone().cross(u);
    const start = pos.length / 3;
    for (let k = 0; k < count; k++) {
      const t = (k * Math.PI * 2) / count,
        n = u.clone().multiplyScalar(Math.cos(t)).addScaledVector(v, Math.sin(t));
      for (const [p, w] of [
        [a, r],
        [b, s],
      ])
        vertex(p.clone().addScaledVector(n, w), n, 0.033, 0.966, [0.123, 0.067, 0.031]);
      const i = start + k * 2,
        j = start + ((k + 1) % count) * 2;
      idx.push(i, j, i + 1, i + 1, j, j + 1);
    }
  }
  function cluster(center, w, h, angle, cards = 3) {
    // Give each whorl a closed, shadowed crown. Leaf sprays break up the
    // silhouette up close, but the volume is visible from every direction.
    const sides = far ? 5 : 6;
    const base = pos.length / 3;
    const radius = w * (far ? 0.84 : 0.55);
    const height = h * (far ? 0.83 : 0.56);
    const bud = (x, y, z, shade) => {
      const p = new V(x * radius, y * height, z * radius).add(center);
      // Offset UVs distinguish opaque crowns from cutout leaf sprays.
      vertex(
        p,
        new V(x, y + 0.32, z).normalize(),
        1.5 + 0.32 * x + 0.17 * z,
        0.5 + 0.32 * y + 0.13 * z,
        [shade * 0.91, shade, shade * 0.85],
      );
    };
    bud(0, -1, 0, 0.38);
    bud(0.06, 1, 0, 1.43);
    for (let i = 0; i < sides; i++) {
      const a = angle + (i * 2 * Math.PI) / sides;
      const r = 0.93 + 0.12 * Math.sin(a * 3 + center.y * 21);
      bud(
        r * Math.cos(a),
        (fir ? -0.37 : -0.08) + 0.13 * Math.cos(a * 2),
        r * Math.sin(a),
        0.73 + 0.13 * Math.sin(a),
      );
      const j = base + 2 + i,
        k = base + 2 + ((i + 1) % sides);
      idx.push(base, j, k, base + 1, k, j);
    }
    if (far) return;
    for (let k = 0; k < cards; k++) {
      const a = angle + (k * Math.PI) / cards,
        b = pos.length / 3;
      const right = new V(Math.cos(a), 0, Math.sin(a));
      const up = new V(-Math.sin(a) * 0.37, 1, Math.cos(a) * 0.37);
      for (const y of [-1, 1])
        for (const x of [-1, 1]) {
          const p = center
            .clone()
            .addScaledVector(right, x * w)
            .addScaledVector(up, h * y);
          const n = p.clone().sub(center);
          n.y += h * 0.8;
          n.normalize();
          const f = 1.05 + center.y * 0.42 + y * 0.16;
          vertex(p, n, 0.5 + x * 0.43, 0.5 + y * 0.43, [f, f, f]);
        }
      idx.push(b, b + 1, b + 3, b, b + 3, b + 2);
    }
  }
  const bottom = new V(0, -0.045, 0),
    fork = new V(coast ? 0.07 : 0.012, fir ? 0.28 : 0.39, 0.01),
    tip = new V(0, 0.82, 0);
  if (far) {
    limb(bottom, tip, 0.02, 0.009, 3);
    if (fir)
      for (let k = 0; k < 3; k++)
        cluster(new V(0, 0.4 + 0.205 * k, 0), 0.24 - 0.055 * k, 0.25, 0, 2);
    else cluster(new V(0, 0.7, 0), coast ? 0.42 : 0.37, coast ? 0.235 : 0.355, 0, 3);
  } else {
    const root = new V(0.003, 0.084, 0);
    limb(bottom, root, 0.046, 0.021, 6);
    limb(root, fork, 0.021, 0.015, 5);
    limb(fork, tip, 0.016, 0.005, 4);
    const count = fir ? 9 : 7;
    for (let j = 0; j < count; j++) {
      const a = 2.4 * j,
        t = j / count,
        dx = Math.cos(a),
        dz = Math.sin(a);
      const from = fork.clone().lerp(tip, t * 0.9);
      const span = (fir ? 0.175 : coast ? 0.265 : 0.212) * (1 - 0.53 * t);
      const elbow = from.clone().add(new V(dx * span * 0.61, fir ? 0.015 : 0.09, dz * span * 0.61));
      const end = from
        .clone()
        .add(new V(dx * span, fir ? -0.035 : willow ? 0.095 : 0.18, dz * span));
      limb(from, elbow, 0.011, 0.007, 3);
      limb(elbow, end, 0.007, 0.002, 3);
      const twig = elbow.clone().add(new V(-dz * 0.088, 0.092, dx * 0.088));
      limb(elbow, twig, 0.006, 0.001, 3);
      cluster(
        end,
        fir ? 0.14 - 0.063 * t : 0.186,
        willow ? 0.235 : fir ? 0.12 : coast ? 0.125 : 0.155,
        a,
      );
      if (willow) cluster(end.clone().add(new V(dx * 0.047, -0.16, dz * 0.047)), 0.083, 0.25, a, 2);
    }
    cluster(tip, fir ? 0.099 : 0.19, 0.203, 1);
  }
  const g = new T.BufferGeometry();
  for (const [name, data, size] of [
    ['position', pos, 3],
    ['normal', norm, 3],
    ['color', rgb, 3],
    ['uv', uv, 2],
  ])
    g.setAttribute(name, new T.Float32BufferAttribute(data, size));
  g.setIndex(idx);
  return g;
}
