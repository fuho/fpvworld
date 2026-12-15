import { portalCuts } from './tunnels.js';
import { waters } from './water.js';
import * as T from 'three';
import { N, SIZE, HALF, palette, surface } from './recipe.js';

export const overlays = [
  'Landscape',
  'Elevation',
  'Hardness',
  'Flow',
  'Moisture',
  'Fertility',
  'Suitability',
  'Road cost',
];
function grainMap() {
  const noise = new Uint8Array(256 * 256);
  let v = 9067;
  for (let i = 0; i < noise.length; i++) {
    v = (Math.imul(v, 1664525) + 1013904223) >>> 0;
    noise[i] = v >>> 24;
  }
  const tex = new T.DataTexture(noise, 256, 256, T.RedFormat);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.minFilter = T.LinearMipmapLinearFilter;
  tex.magFilter = T.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function atlas(size) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.scale(size / SIZE, size / SIZE);
  ctx.translate(HALF, HALF);
  ctx.lineJoin = ctx.lineCap = 'round';
  const tex = new T.CanvasTexture(canvas);
  tex.anisotropy = 4;
  return { ctx, tex };
}
function line(ctx, points, color, width) {
  if (!points.length) return;
  ctx.beginPath();
  ctx.moveTo(points[0][0], -points[0][1]);
  for (const [x, y] of points) ctx.lineTo(x, -y);
  if (points.length === 1) ctx.lineTo(points[0][0] + 0.01, -points[0][1]);
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
}
function roads(ctx, plan) {
  // Dirt paths and shoulders only. Asphalt and paint live on draped ribbons.
  for (const house of plan.houses) {
    const {
      center: [x, y],
      yaw,
    } = house;
    line(
      ctx,
      [
        [x, y],
        [x + Math.sin(yaw) * 10, y - Math.cos(yaw) * 10],
      ],
      '#800000',
      2.2,
    );
  }
  for (const { entry, exit, axis, approaches } of plan.tunnels) {
    const from = axis.map((d, i) => entry[i] - d * approaches[0]);
    const to = axis.map((d, i) => exit[i] + d * approaches[1]);
    line(ctx, [from, entry], '#ff0000', 10);
    line(ctx, [exit, to], '#ff0000', 10);
  }
  for (const road of [...plan.roads].sort((a, b) => a.width - b.width)) {
    for (const pts of road.runs) {
      line(ctx, pts, '#ff0000', road.width + 1.1);
    }
  }
}
// A single shared detail field, projected in world metres. Thin paint and
// roads use a higher resolution than the four-metre geology samples.
const uniformsGLSL = `
 uniform sampler2D grain, streets, brush;
 uniform int layer;
 uniform vec3 cursor;
 varying vec3 vGround;
 varying vec4 vSoil,vStudy;
 varying vec3 vFace;
 float noiseAt(vec2 uv){return texture2D(grain,uv).r-.5;}
`;
const splat = `
 vec3 n=normalize(vFace);
 vec3 w=pow(abs(n),vec3(5.)); w/=dot(w,vec3(1.));
 vec2 p=vGround.xz;
 vec2 coords=vec2(p.x,-p.y)/1024.+.5;
 float fine=w.y*noiseAt(p/17.)+w.x*noiseAt(vGround.yz/17.)+w.z*noiseAt(vGround.xy/17.);
 float coarse=noiseAt(p/660.)*.13+noiseAt(p/2480.)*.22;
 float cliff=smoothstep(.12,.52,1.-n.y+coarse*.42);
 float fertile=vSoil.y;
 vec3 grass=mix(vec3(.39,.31,.115),vec3(.113,.238,.062),fertile);
 vec3 meadow=vec3(.31,.38,.091);
 vec3 gravel=vec3(.28,.266,.22);
 vec3 sand=vec3(.67,.485,.25);
 vec3 mud=vec3(.198,.105,.054);
 vec3 rock=vec3(.192,.176,.152)+.022*sin(vGround.y*.76+p.x*.041+coarse*8.)+coarse*.34;
 vec3 albedo=mix(grass,meadow,smoothstep(.39,.85,fertile+coarse*3.)*.72);
 albedo=mix(albedo,mud,smoothstep(.59,.95,vSoil.x+coarse));
 albedo=mix(albedo,gravel,smoothstep(.46,.79,vSoil.w+coarse));
 albedo=mix(albedo,sand,1.-smoothstep(.85,3.8,vGround.y+coarse*6.));
 albedo=mix(albedo,rock,cliff);
 float wet=smoothstep(-.64,-.08,vSoil.z+coarse);
 albedo=mix(albedo,mix(vec3(.41,.32,.19),vec3(.133,.118,.091),smoothstep(-.25,.25,vSoil.z)),wet);
 vec4 road=texture2D(streets,coords);
 vec4 edit=texture2D(brush,coords);
 vec3 roadbed=vec3(.39,.298,.164);
 albedo=mix(albedo,roadbed,road.a);
 albedo=mix(albedo,pow(edit.rgb,vec3(2.2)),edit.a);
 albedo*=1.+fine*.47+coarse*(1.15-road.a*.92);
 if(layer!=0){
 float t=layer==1?vGround.y/130.:layer==2?vStudy.x:layer==3?vStudy.y:layer==4?vSoil.x:layer==5?vSoil.y:layer==6?vStudy.z:vStudy.w;
 albedo=mix(vec3(.017,.036,.105),vec3(.016,.54,.48),smoothstep(.0,.56,t));
 albedo=mix(albedo,vec3(1.,.51,.08),smoothstep(.48,.97,t));
 }
 if(cursor.z>0.){
   float d=distance(p,cursor.xy);
   float aaRing=max(.08,fwidth(d));
   float ring=1.-smoothstep(.0,aaRing*1.6,abs(d-cursor.z));
   albedo=mix(albedo,vec3(.39,1.,.75),max(ring,.17*(1.-step(cursor.z,d))));
 }
 float border=smoothstep(478.,512.,max(abs(p.x),abs(p.y)));
 diffuseColor.rgb=layer==0?mix(albedo,vec3(.141,.181,.061),border*.84):albedo;
`;
let template;
function grid(h) {
  template ??= new T.PlaneGeometry(SIZE, SIZE, N - 1, N - 1).rotateX(-Math.PI / 2);
  const geo = template.clone();
  const pos = geo.attributes.position;
  for (let i = 0; i < h.length; i++) pos.setY(i, h[i]);
  geo.computeVertexNormals();
  return geo;
}
export function previewMesh(h) {
  return new T.Mesh(grid(h), new T.MeshLambertMaterial({ color: 0xb6b593, flatShading: true }));
}
export function terrain(bake, recipe) {
  const { ground, water, layers, flow, hardness } = bake;
  const geo = grid(ground);
  const soil = new Float32Array(ground.length * 4),
    study = soil.slice();
  for (let i = 0; i < ground.length; i++) {
    const j = i * 4,
      k = i * 8;
    soil[j] = layers[k];
    soil[j + 1] = layers[k + 1];
    soil[j + 2] = water[i] - ground[i];
    soil[j + 3] = layers[k + 6];
    study[j] = hardness[i];
    study[j + 1] = Math.log1p(flow[i]) / 9;
    study[j + 2] = layers[k + 4];
    study[j + 3] = Math.min(1, (layers[k + 5] - 1) / 5);
  }
  geo.setAttribute('soil', new T.BufferAttribute(soil, 4));
  geo.setAttribute('study', new T.BufferAttribute(study, 4));
  const streets = atlas(768),
    brush = atlas(1024),
    grain = grainMap();
  roads(streets.ctx, bake.plan);
  function paint(s) {
    if (!surface(s)) return;
    brush.ctx.globalCompositeOperation = s.layer === 'erase' ? 'destination-out' : 'source-over';
    line(brush.ctx, s.points, palette[s.layer], s.radius * 2);
    brush.tex.needsUpdate = true;
  }
  function repaint(strokes) {
    brush.ctx.clearRect(-HALF, -HALF, SIZE, SIZE);
    for (const s of strokes) paint(s);
    brush.tex.needsUpdate = true;
  }
  repaint(recipe.strokes);
  const layer = { value: 0 };
  const cursor = new T.Vector3();
  const mat = new T.MeshLambertMaterial();
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      layer,
      cursor: { value: cursor },
      streets: { value: streets.tex },
      brush: { value: brush.tex },
      grain: { value: grain },
    });
    shader.vertexShader =
      'attribute vec4 soil,study; varying vec4 vSoil,vStudy; varying vec3 vGround,vFace;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n vGround=position;vFace=normal;vSoil=soil;vStudy=study;',
      );
    shader.fragmentShader =
      uniformsGLSL + shader.fragmentShader.replace('#include <color_fragment>', splat);
  };
  portalCuts(mat, bake.plan.tunnels);
  const land = new T.Mesh(geo, mat);
  land.receiveShadow = true;
  return {
    ...waters(bake, recipe, grain),
    land,
    grain,
    brushTexture: brush.tex,
    streets: streets.tex,

    layer,
    cursor,
    paint,
    repaint,
    dispose() {
      streets.tex.dispose();
      brush.tex.dispose();
      grain.dispose();
    },
  };
}
