import * as T from 'three';

export function portalCuts(material, tunnels) {
  if (!tunnels.length) return;
  const setup = material.onBeforeCompile;
  material.customProgramCacheKey = () => 'v2-bore-' + tunnels.length;
  material.onBeforeCompile = (shader) => {
    setup(shader);
    shader.uniforms.portals = {
      value: tunnels.map(({ entry: [x, y, h], length }) => new T.Vector4(x, y, h, length)),
    };
    shader.uniforms.directions = {
      value: tunnels.map(
        ({ axis: [x, y], entry, exit, length, radius }) =>
          new T.Vector4(x, y, (exit[2] - entry[2]) / length, radius),
      ),
    };
    shader.fragmentShader =
      'uniform vec4 portals[' +
      tunnels.length +
      '],directions[' +
      tunnels.length +
      '];\n' +
      shader.fragmentShader.replace(
        'vec3 n=normalize(vFace);',
        `
    for(int i=0;i<${tunnels.length};i++){
      vec4 a=portals[i], d=directions[i];
      vec2 rel=vec2(vGround.x,-vGround.z)-a.xy;
      float u=dot(rel,d.xy), v=dot(rel,vec2(-d.y,d.x));
      float z=vGround.y-a.z-u*d.z;
      if(u>=0.&&u<=a.w&&length(vec2(v,max(z-2.,0.)))<d.w+.12) discard;
    }
    vec3 n=normalize(vFace);`,
      );
  };
}

export function tunnels(plan, group, colliders, frame, grain) {
  const points = [],
    colors = [],
    sections = [];
  function quad(a, b, c, d, color) {
    const rgb = new T.Color(color);
    for (const p of [a, b, c, a, c, d]) {
      points.push(...p.slice(0, 3));
      sections.push(...p.slice(3));
      colors.push(rgb.r, rgb.g, rgb.b);
    }
  }
  for (const tunnel of plan.tunnels) {
    colliders.push({ type: 'tunnel', ...tunnel });
    const {
      entry: [x, y, h],
      exit,
      axis: [dx, dy],
      radius: r,
      length: L,
      approaches,
    } = tunnel;
    const grade = (exit[2] - h) / L;
    const p = (u, v, z) => [
      x + dx * u - dy * v,
      h + grade * u + z,
      -y - dy * u - dx * v,
      u,
      v,
      z,
      L,
    ];
    function flat(a, b, v, w, z, color) {
      quad(p(a, v, z), p(b, v, z), p(b, w, z), p(a, w, z), color);
    }
    const arc = (u, k, radius) => {
      const theta = Math.PI * T.MathUtils.clamp(k / 24, 0, 1);
      return p(u, radius * Math.cos(theta), k < 0 || k > 24 ? -0.2 : 2 + radius * Math.sin(theta));
    };
    for (let k = -1; k <= 24; k++) {
      for (const [a, b] of [
        [0, L],
        [0, 2],
        [L - 2, L],
      ]) {
        const inner = b - a > 3;
        const radius = inner ? r : r - 0.025;
        quad(
          arc(a, k, radius),
          arc(b, k, radius),
          arc(b, k + 1, radius),
          arc(a, k + 1, radius),
          inner ? (k < 0 || k === 24 ? 0x51483e : 0x393631) : 0x898273,
        );
        if (!inner) {
          const u = a === 0 ? a : b;
          quad(
            arc(u, k, radius),
            arc(u, k + 1, radius),
            arc(u, k + 1, r + 1.35),
            arc(u, k, r + 1.35),
            k % 2 ? 0xb3a68e : 0xc2b59b,
          );
          quad(
            arc(a, k, r + 1.35),
            arc(a, k + 1, r + 1.35),
            arc(b, k + 1, r + 1.35),
            arc(b, k, r + 1.35),
            0x897e70,
          );
        }
      }
    }
    for (const u of [0, L]) {
      const [a, z, b] = p(u, 0, 0);
      const { piece } = frame([a, -b], Math.atan2(dy, dx));
      for (const sign of [-1, 1]) {
        piece('box', 0, z + 2, sign * 6, 4, 4.7, 2.7, 0x897d6a, true);
        for (let i = 1; i <= 4; i++)
          piece(
            'box',
            (u ? 1 : -1) * (2 * i + 1),
            z + 1.85 - 0.43 * i,
            sign * (5.2 + 0.22 * i),
            2.05,
            5 - 0.85 * i,
            1.3,
            0x948b79,
            true,
          );
      }
    }
    flat(-approaches[0], L + approaches[1], -r, r, 0.025, 0x454646);
    for (let u = -approaches[0]; u < L + approaches[1] - 3; u += 9)
      flat(u, u + 3, -0.08, 0.08, 0.04, 0xc3bda1);
    for (const sign of [-1, 1]) {
      flat(-approaches[0], L + approaches[1], sign * 3.5, sign * 3.62, 0.04, 0xbeb9a3);
      for (let u = 3; u < L - 2; u += 7) {
        flat(u, u + 1.75, sign * 1.24, sign * 1.58, 6.03, 0xffdb8b);
        flat(u - 0.08, u + 1.83, sign * 1.14, sign * 1.68, 6.08, 0xb57036);
        const v = sign * (r - 0.04);
        quad(p(u, v, 0.45), p(u + 0.23, v, 0.45), p(u + 0.23, v, 0.93), p(u, v, 0.93), 0xffbd55);
      }
    }
  }
  if (!points.length) return;
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geo.setAttribute('section', new T.Float32BufferAttribute(sections, 4));
  const mat = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.aggregate = { value: grain };
    shader.vertexShader =
      'attribute vec4 section;varying vec4 vSection;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n vSection=section;',
      );
    shader.fragmentShader =
      'varying vec4 vSection;uniform sampler2D aggregate;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      vec3 p=vSection.xyz;
      float inside=smoothstep(.0,11.,min(p.x,vSection.w-p.x));
      float lamps=abs(mod(p.x-.375,7.)-3.5);
      float halo=exp(-.27*lamps*lamps-.24*(6.-p.z));
      float joint=1.-smoothstep(.0,.08,abs(mod(p.x,3.5)-1.75));
      float noiseTex=texture2D(aggregate,vec2(p.x,p.y+p.z)/9.).r-.5;
      if(diffuseColor.r<.68){
        diffuseColor.rgb*=1.+noiseTex*.39;
        diffuseColor.rgb*=mix(vec3(1.),vec3(.32,.31,.33)+vec3(2.,1.24,.57)*halo,inside);
        if(p.z>.1)diffuseColor.rgb*=1.-joint*.46;
        if(p.z<.1)diffuseColor.rgb+=vec3(.037,.022,.009)*inside*exp(-lamps*lamps*.22);
      }
    `,
      );
  };
  group.add(new T.Mesh(geo, mat));
}
export function approach(t, d = 10) {
  const {
    entry: [x, y, h],
    axis: [dx, dy],
    length,
    exit,
  } = t;
  return {
    x: x - d * dx,
    y: y - d * dy,
    z: h - (d * (exit[2] - h)) / length,
    yaw_rad: Math.atan2(dx, dy),
  };
}
