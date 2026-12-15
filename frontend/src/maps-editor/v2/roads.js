import * as T from 'three';
import { sample } from './recipe.js';

// Split each ribbon quad at the three families of heightfield edges.
// Every resulting face is coplanar with the ground, even at sharp crests.
function drape(poly, emit, axis = 0) {
  if (axis === 3) return emit(poly);
  const coord = (p) => (axis === 2 ? p[0] - p[1] : p[axis]);
  const split = 4 * Math.ceil((Math.min(...poly.map(coord)) + 0.00001) / 4);
  if (Math.max(...poly.map(coord)) <= split + 0.00001) return drape(poly, emit, axis + 1);
  const left = [],
    right = [];
  let a = poly.at(-1),
    u = coord(a) - split;
  for (const b of poly) {
    const v = coord(b) - split;
    if (u * v < 0) {
      const p = a.map((x, j) => x + ((b[j] - x) * u) / (u - v));
      left.push(p);
      right.push(p);
    }
    if (v <= 0) left.push(b);
    if (v >= 0) right.push(b);
    a = b;
    u = v;
  }
  drape(left, emit, axis + 1);
  drape(right, emit, axis);
}

export function ribbons(bake, group, frame, grain) {
  const xyz = [],
    uv = [],
    idx = [];
  const at = (x, y) => sample(bake.ground, x, y);
  for (const road of bake.plan.roads) {
    let s = 0;
    function strip(run, top, runIndex) {
      const deck = top != null;
      const half = road.width / 2;
      let prev, prevAbutment;
      for (let i = 0; i < run.length; i++) {
        const [x, y] = run[i],
          a = run[i - 1] ?? run[i],
          b = run[i + 1] ?? run[i];
        const abutment = deck
          ? null
          : i === 0
            ? road.bridges[runIndex - 1]
            : i === run.length - 1
              ? road.bridges[runIndex]
              : null;
        const angle = abutment
          ? Math.atan2(abutment.b[1] - abutment.a[1], abutment.b[0] - abutment.a[0])
          : Math.atan2(b[1] - a[1], b[0] - a[0]);
        if (i) s += Math.hypot(x - a[0], y - a[1]);
        const { piece, point } = frame([x, y], angle);
        const edge = (sign) => [...point(0, half * sign), sign, s, abutment ? 1 : 0];
        const pair = [edge(-1), edge(1)];
        const town =
          !deck && bake.plan.houses.some(({ center: [u, v] }) => (x - u) ** 2 + (y - v) ** 2 < 460);
        if (prev) {
          const bridgeTop = abutment?.top ?? prevAbutment?.top ?? null;
          const emit = (poly, walk = false) => {
            const first = xyz.length / 3;
            for (const [u, v, t, d, ramp] of poly) {
              const g = at(u, v);
              const surface =
                top ?? (bridgeTop != null && ramp > 0 ? g + ramp * Math.max(0, bridgeTop - g) : g);
              xyz.push(u, surface + (walk ? 0.115 : 0.019), -v);
              uv.push(walk ? 3 + t * 0.25 : t, d);
            }
            for (let j = 2; j < poly.length; j++) idx.push(first, first + j - 1, first + j);
          };
          const poly = [...prev, pair[1], pair[0]];
          if (deck) emit(poly);
          else drape(poly, emit);
          if (town)
            for (const sign of [-1, 1]) {
              const j = sign > 0 ? 1 : 0;
              const outer = edge(sign * (1 + 1.24 / half));
              const start = prev[j].map((x, k) => (k < 2 ? x + outer[k] - pair[j][k] : x));
              drape([prev[j], start, outer, pair[j]], (poly) => emit(poly, true));
            }
        }
        prev = pair;
        prevAbutment = abutment;
        if (deck || !i || i === run.length - 1) continue;
        for (const sign of [-1, 1]) {
          const v = sign * (half + 0.64),
            h = at(...point(0, v));
          const box = (z, w, t, d, c, solid = false, lateral = v) =>
            piece('box', 0, h + z, lateral, w, t, d, c, solid);
          if (town) {
            if (i % 8 === 3 && sign === 1) {
              box(2.25, 0.13, 4.7, 0.13, 0x354443, true);
              box(4.5, 0.14, 0.12, 1.32, 0x354443, false, v - 0.5);
              box(4.38, 0.46, 0.15, 0.69, 0xffdb91, false, v - 1);
            }
          } else if (at(...point(0, sign * 10)) < h - 2.2) {
            box(0.36, 0.2, 1.2, 0.2, 0x64513c, true);
            box(0.78, 4.32, 0.19, 0.16, 0x977044, true);
          } else if (i % 15 === 5 && sign === -1) {
            box(3, 0.19, 6.65, 0.19, 0x775739, true);
            box(6, 0.2, 0.17, 2, 0x5e493d);
          }
        }
      }
    }
    road.runs.forEach((run, i) => {
      strip(run, undefined, i);
      const bridge = road.bridges[i];
      if (bridge) strip([bridge.a, bridge.b], bridge.top);
    });
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new T.MeshLambertMaterial({
    side: T.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.aggregate = { value: grain };
    shader.vertexShader =
      'varying vec2 lane;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n lane=uv;');
    shader.fragmentShader =
      'varying vec2 lane;uniform sampler2D aggregate;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
   float x=abs(lane.x),aa=max(.002,fwidth(lane.x)*.5);
   float dash=1.-smoothstep(1.48,1.6,abs(mod(lane.y,8.)-4.));
   float paint=max(dash*(1.-smoothstep(.024-aa,.024+aa,x)),1.-smoothstep(.015-aa,.015+aa,abs(x-.927)));
   float grit=texture2D(aggregate,lane*vec2(.52,.15)).r-.5;
   vec3 base=vec3(.078,.087,.094)+grit*.069+.012*cos(x*14.);
   diffuseColor.rgb=x>1.5?vec3(.42,.397,.34)*(.85+.15*smoothstep(.0,.04,fract(lane.y*.6))+grit*.22):mix(base,vec3(.82,.77,.6),paint*.91);
  `,
      );
  };
  const mesh = new T.Mesh(geo, mat);
  mesh.receiveShadow = true;
  group.add(mesh);
}
