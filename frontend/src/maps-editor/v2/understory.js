import * as T from 'three';

// A small camera-relative grid of crossed cards. Grid snapping and hashing
// keep each patch rooted in world space without a CPU rebuild on movement.
let atlas;
function meadow() {
  if (atlas) return atlas;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d');
  for (let k = 0; k < 4; k++) {
    ctx.save();
    ctx.translate(k * 128 + 64, 124);
    for (let j = 0; j < 68; j++) {
      const v = Math.sin(j * 40.71),
        x = 40 * Math.sin(j * 4.2),
        h = 71 + 31 * v;
      const dx = Math.cos(j * 2.7) * 20;
      ctx.fillStyle = ['#a6ab4d', '#798b35', '#638543', '#bdb36e'][j % 4];
      ctx.beginPath();
      ctx.moveTo(x - 2, 0);
      ctx.quadraticCurveTo(x, -h * 0.64, x + dx, -h);
      ctx.lineTo(x + 2, 0);
      ctx.fill();
      if (k === 1 && j % 9 === 1) {
        ctx.fillStyle = j % 2 ? '#ffcd48' : '#fff4d8';
        ctx.beginPath();
        ctx.arc(x + dx, -h, 3.8, 0, Math.PI * 2);
        ctx.fill();
      }
      if (k === 2 && j % 6 === 0) {
        ctx.fillStyle = '#82a643';
        for (let i = 1; i <= 9; i++) {
          ctx.beginPath();
          ctx.ellipse(x + (dx * i) / 10, (-h * i) / 10, 14 - i, 3.4, v, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }
  atlas = new T.CanvasTexture(c);
  atlas.colorSpace = T.SRGBColorSpace;
  return atlas;
}
export function understory(bake, group, brush, streets, wind) {
  const { width, depth, cols, rows, spacing } = bake.grid;
  const data = new Float32Array(cols * rows * 4);
  for (let i = 0; i < bake.ground.length; i++) {
    data[i * 4] = bake.ground[i];
    data[i * 4 + 1] = bake.water[i] - bake.ground[i];
    data[i * 4 + 2] = bake.layers[i * 8 + 1];
    data[i * 4 + 3] = bake.layers[i * 8 + 7];
  }
  const field = new T.DataTexture(data, cols, rows, T.RGBAFormat, T.FloatType);
  field.needsUpdate = true;
  const geo = new T.InstancedBufferGeometry();
  geo.setAttribute(
    'position',
    new T.Float32BufferAttribute(
      [-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0, 0, 0, -0.5, 0, 0, 0.5, 0, 1, 0.5, 0, 1, -0.5],
      3,
    ),
  );
  geo.setAttribute(
    'uv',
    new T.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1], 2),
  );
  geo.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  geo.instanceCount = 64 * 64;
  const material = new T.MeshBasicMaterial({
    side: T.DoubleSide,
    color: 0xb4be94,
    map: meadow(),
    alphaTest: 0.48,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      field: { value: field },
      extent: { value: new T.Vector2(width, depth) },
      spacing: { value: spacing },
      paths: { value: streets },
      brush: { value: brush },
      wind,
    });
    shader.vertexShader =
      'uniform vec2 extent;uniform float spacing;uniform sampler2D field,paths,brush;uniform vec3 wind;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
    vec2 grid=floor(cameraPosition.xz)+vec2(gl_InstanceID%64,gl_InstanceID/64)-32.;
    vec2 jitter=fract(sin(mod(grid,257.)*vec2(13.13,71.73)+grid.yx*.97)*1563.7);
    vec2 p=clamp(grid+jitter,-extent*.5+.1,extent*.5-.1);
    vec2 tc=vec2(p.x,-p.y)/extent+.5;
    vec2 st=(p+extent*.5)/spacing;
    ivec2 ij=ivec2(floor(st));
    vec2 f=fract(st);
    vec4 a=texelFetch(field,ij,0),b=texelFetch(field,ij+ivec2(1,0),0),c=texelFetch(field,ij+ivec2(0,1),0),d=texelFetch(field,ij+ivec2(1),0);
    vec4 soil=f.x+f.y<=1.?a*(1.-f.x-f.y)+b*f.x+c*f.y:d*(f.x+f.y-1.)+b*(1.-f.y)+c*(1.-f.x);
    vec4 edit=texture2D(brush,tc);
    float cover=1.-smoothstep(19.,31.,distance(cameraPosition,vec3(p.x,soil.x,p.y)));
    if(any(greaterThan(abs(p),extent*.5-.2))||soil.y>-.025||soil.z<.24||fract(dot(jitter,vec2(17.,31.)))>soil.z||texture2D(paths,tc).a>.09||edit.a>.45)cover=0.;
    float kind=soil.w>3.5?3.:jitter.y<.11?1.:jitter.y>.82?2.:0.;
    vMapUv.x=(kind+uv.x)*.25;
    float height=(.22+.33*jitter.y)*(kind==3.?2.2:1.);
    vec3 transformed=vec3(p.x,soil.x-.085,p.y)+position*vec3(.77,height,.77)*cover;
    transformed.xz+=wind.xy*.085*sin(wind.z+p.x*.72+p.y*.46)*position.y*cover;
   `,
      );
  };
  const mesh = new T.Mesh(geo, material);
  mesh.frustumCulled = false;
  group.add(mesh);
  material.addEventListener('dispose', () => field.dispose());
}
