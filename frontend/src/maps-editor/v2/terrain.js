import { distantIndices, dirtyTiles } from './detail.js';
import { portalCuts } from './tunnels.js';
import { waters } from './water.js';
import * as T from 'three';
import { atlasSize, gridSpec, palette, surface } from './recipe.js';

export const overlays = [
  'Landscape',
  'Elevation',
  'Hardness',
  'Flow',
  'Moisture',
  'Fertility',
  'Suitability',
  'Road cost',
  'Flood risk',
  'Slope',
  'Sunlight',
  'Wind exposure',
  'Water depth',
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

function atlas({ width, depth }, density) {
  const canvas = document.createElement('canvas');
  const size = atlasSize({ width, depth }, density);
  canvas.width = size.width;
  canvas.height = size.depth;
  const ctx = canvas.getContext('2d');
  ctx.scale(canvas.width / width, canvas.height / depth);
  ctx.translate(width / 2, depth / 2);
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
  for (const field of plan.fields) {
    ctx.fillStyle = {
      crop: '#b49946',
      woodland: '#435830',
      orchard: '#719242',
      pasture: '#94a652',
    }[field.type];
    ctx.beginPath();
    for (const [x, y] of field.points) ctx.lineTo(x, -y);
    ctx.closePath();
    ctx.fill();
  }
  // Dirt paths and shoulders only. Asphalt and paint live on draped ribbons.
  for (const house of plan.houses) {
    line(ctx, house.access, '#800000', 2.2);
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
 uniform sampler2D grain, streets, brush, catchment;
 uniform int layer;uniform float showRoads;varying vec2 vClimate;uniform vec2 extent,origin;uniform float metreGrid,frequency,dip,textureScale,showCatchment;varying float vRisk;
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
 vec2 coords=vec2(p.x,-p.y)/extent+.5;
 float fine=w.y*noiseAt(p*textureScale/17.)+w.x*noiseAt(vGround.yz*textureScale/17.)+w.z*noiseAt(vGround.xy*textureScale/17.);
 float coarse=noiseAt(p/660.)*.13+noiseAt(p/2480.)*.22;
 float cliff=smoothstep(.12,.52,1.-n.y+coarse*.42);
 float fertile=vSoil.y;
 vec3 grass=mix(vec3(.39,.31,.115),vec3(.113,.238,.062),fertile);
 vec3 meadow=vec3(.31,.38,.091);
 vec3 gravel=vec3(.28,.266,.22);
 vec3 sand=vec3(.67,.485,.25);
 vec3 mud=vec3(.198,.105,.054);
 vec3 rock=vec3(.192,.176,.152)+.022*sin((vGround.y+(p.x-origin.x)*dip-(p.y+origin.y)*.028)*frequency+coarse*8.)+coarse*.34;
 vec3 albedo=mix(grass,meadow,smoothstep(.39,.85,fertile+coarse*3.)*.72);
 albedo=mix(albedo,mud,smoothstep(.59,.95,vSoil.x+coarse));
 albedo=mix(albedo,gravel,smoothstep(.46,.79,vSoil.w+coarse));
 albedo=mix(albedo,sand,1.-smoothstep(.85,3.8,vGround.y+coarse*6.));
 albedo=mix(albedo,rock,cliff);
 float wet=smoothstep(-.64,-.08,vSoil.z+coarse);
 albedo=mix(albedo,mix(vec3(.41,.32,.19),vec3(.133,.118,.091),smoothstep(-.25,.25,vSoil.z)),wet);
 vec4 road=texture2D(streets,coords);
 // The atlas also contains fields. Only shoulders and driveways use the red mask.
 if(road.g<=.01)road.a*=showRoads;
 vec4 edit=texture2D(brush,coords);
 vec3 roadbed=vec3(.39,.298,.164);
 albedo=mix(albedo,road.g>.01?road.rgb:roadbed,road.a);
 albedo=mix(albedo,pow(edit.rgb,vec3(2.2)),edit.a);
 albedo*=1.+fine*.47+coarse*(1.15-road.a*.92);
 if(layer!=0){
 float t=layer==1?vGround.y/130.:layer==2?vStudy.x:layer==3?vStudy.y:layer==4?vSoil.x:layer==5?vSoil.y:layer==6?vStudy.z:layer==7?vStudy.w:layer==8?vRisk:layer==9?vSoil.w:layer==10?vClimate.x:layer==11?vClimate.y:vSoil.z/10.;
 albedo=mix(vec3(.017,.036,.105),vec3(.016,.54,.48),smoothstep(.0,.56,t));
 albedo=mix(albedo,vec3(1.,.51,.08),smoothstep(.48,.97,t));
 }
 if(cursor.z>0.){
   float d=distance(p,cursor.xy);
   float aaRing=max(.08,fwidth(d));
   float ring=1.-smoothstep(.0,aaRing*1.6,abs(d-cursor.z));
   albedo=mix(albedo,vec3(.39,1.,.75),max(ring,.17*(1.-step(cursor.z,d))));
 }
 vec2 margin=extent*.5-abs(p);
 float border=1.-smoothstep(0.,34.,min(margin.x,margin.y));
 if(metreGrid>0.){
 vec2 lines=abs(fract((p+extent*.5)/metreGrid+.5)-.5)*metreGrid/max(fwidth(p),vec2(.01));
 albedo=mix(albedo,vec3(.77,.96,1.),.55*(1.-smoothstep(.2,1.,min(lines.x,lines.y))));
 }
 if(showCatchment>.5&&texture2D(catchment,vec2(coords.x,1.-coords.y)).r>.5){
 albedo=mix(albedo,vec3(.12,.76,.95),.38);
 }
 diffuseColor.rgb=layer==0?mix(albedo,vec3(.141,.181,.061),border*.84):albedo;
`;
function grid(h, spec) {
  const { width, depth, cols, rows } = gridSpec(spec);
  const geo = new T.PlaneGeometry(width, depth, cols - 1, rows - 1).rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < h.length; i++) pos.setY(i, h[i]);
  geo.computeVertexNormals();
  return geo;
}
export function previewMesh(h, spec) {
  return new T.Mesh(
    grid(h, spec),
    new T.MeshLambertMaterial({ color: 0xb6b593, flatShading: true }),
  );
}
export function terrain(bake, recipe) {
  const { ground, water, layers, flow, hardness } = bake;
  const geo = grid(ground, recipe);
  const climate = new Float32Array(ground.length * 2);
  const soil = new Float32Array(ground.length * 4),
    study = soil.slice();
  for (let i = 0; i < ground.length; i++) {
    const j = i * 4,
      k = i * 8;
    climate[2 * i] = layers[k + 2];
    climate[2 * i + 1] = layers[k + 3];
    soil[j] = layers[k];
    soil[j + 1] = layers[k + 1];
    soil[j + 2] = water[i] - ground[i];
    soil[j + 3] = layers[k + 6];
    study[j] = hardness[i];
    study[j + 1] = Math.log1p(flow[i]) / 9;
    study[j + 2] = layers[k + 4];
    study[j + 3] = Math.min(1, (layers[k + 5] - 1) / 5);
  }
  geo.setAttribute('climate', new T.BufferAttribute(climate, 2));
  geo.setAttribute('soil', new T.BufferAttribute(soil, 4));
  geo.setAttribute('study', new T.BufferAttribute(study, 4));
  geo.setAttribute('risk', new T.BufferAttribute(bake.risk, 1));
  const empty = { width: 1, depth: 1 };
  const streets = recipe.features?.roads === false ? atlas(empty, 1) : atlas(recipe, 0.75),
    brush = atlas(recipe, recipe.brushResolution),
    cover = atlas(recipe.features?.cover === false ? empty : recipe, 1),
    grain = grainMap();
  const { cols, rows, spacing } = bake.grid;
  const catchmentData = new Uint8Array(cols * rows);
  const catchmentTex = new T.DataTexture(
    catchmentData,
    cols,
    rows,
    T.RedFormat,
    T.UnsignedByteType,
  );
  catchmentTex.magFilter = T.LinearFilter;
  catchmentTex.minFilter = T.LinearFilter;
  catchmentTex.needsUpdate = true;
  const showCatchment = { value: 0 };
  if (bake.plan.roads.length) roads(streets.ctx, bake.plan);
  const scratch = document.createElement('canvas'),
    source = new T.CanvasTexture(scratch);
  function upload(tex, s, renderer) {
    const c = tex.image;
    if (!renderer || !s || c.width * c.height < 524288) {
      tex.needsUpdate = true;
      return;
    }
    const { left, top, w, h, dstY } = dirtyTiles(s, recipe, c);
    if (w * h > (c.width * c.height) / 3) {
      tex.needsUpdate = true;
      return;
    }
    if (w <= 0 || h <= 0) return;
    if (scratch.width !== w) scratch.width = w;
    if (scratch.height !== h) scratch.height = h;
    const ctx = scratch.getContext('2d');
    ctx.globalCompositeOperation = 'copy';
    ctx.drawImage(c, left, top, w, h, 0, 0, w, h);
    renderer.copyTextureToTexture(source, tex, null, new T.Vector2(left, dstY));
  }
  function draw(s) {
    if (s.hidden || !surface(s)) return;
    brush.ctx.globalCompositeOperation = s.layer === 'erase' ? 'destination-out' : 'source-over';
    line(brush.ctx, s.points, palette[s.layer], s.radius * 2);
    if (s.clearCover && recipe.features?.cover !== false) {
      line(cover.ctx, s.points, '#ffffff', s.radius * 2);
    }
  }
  function paint(s, renderer) {
    if (!surface(s)) return;
    draw(s);
    upload(brush.tex, s, renderer);
    if (s.clearCover) upload(cover.tex, s, renderer);
  }
  function repaint(strokes, s, renderer) {
    brush.ctx.clearRect(-recipe.width / 2, -recipe.depth / 2, recipe.width, recipe.depth);
    cover.ctx.clearRect(-recipe.width / 2, -recipe.depth / 2, recipe.width, recipe.depth);
    for (const stroke of strokes) draw(stroke);
    if (!s || s.clearCover) upload(cover.tex, s, renderer);
    upload(brush.tex, s, renderer);
  }
  repaint(recipe.strokes);
  const showRoads = { value: 1 };
  const layer = { value: 0 },
    metreGrid = { value: 0 };
  const cursor = new T.Vector3();
  const mat = new T.MeshLambertMaterial();
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      layer,
      showRoads,
      metreGrid,
      extent: { value: new T.Vector2(recipe.width, recipe.depth) },
      origin: { value: new T.Vector2(...recipe.origin) },
      textureScale: { value: recipe.texture },
      frequency: { value: (Math.PI * 6) / recipe.band },
      dip: { value: recipe.dip },
      cursor: { value: cursor },
      streets: { value: streets.tex },
      brush: { value: brush.tex },
      grain: { value: grain },
      catchment: { value: catchmentTex },
      showCatchment,
    });
    shader.vertexShader =
      'attribute vec2 climate; varying vec2 vClimate; attribute float risk; varying float vRisk;attribute vec4 soil,study; varying vec4 vSoil,vStudy; varying vec3 vGround,vFace;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n vClimate=climate;vRisk=risk;vGround=position;vFace=normal;vSoil=soil;vStudy=study;',
      );
    shader.fragmentShader =
      uniformsGLSL + shader.fragmentShader.replace('#include <color_fragment>', splat);
  };
  portalCuts(mat, bake.plan.tunnels);
  // Frustum-cull tiles independently. Full-resolution borders and shared normals
  // keep render triangles identical to collision triangles on both sides.
  const land = new T.Group();
  // Keep an overview from turning into tens of thousands of draw calls.
  const stride = Math.max(
    Math.ceil(Math.sqrt(bake.grid.cells / 4096)),
    Math.round(recipe.chunk / spacing),
  );
  for (let row = 0; row < rows - 1; row += stride)
    for (let col = 0; col < cols - 1; col += stride) {
      const tile = new T.BufferGeometry();
      for (const [key, attribute] of Object.entries(geo.attributes))
        tile.setAttribute(key, attribute);
      const indices = [],
        box = new T.Box3(),
        point = new T.Vector3();
      for (let j = row; j <= Math.min(rows - 1, row + stride); j++)
        for (let i = col; i <= Math.min(cols - 1, col + stride); i++) {
          const k = j * cols + i;
          box.expandByPoint(point.fromBufferAttribute(geo.attributes.position, k));
          if (j > row && i > col) indices.push(k - cols - 1, k - 1, k - cols, k - 1, k, k - cols);
        }
      const far = distantIndices(bake, row, col, stride);
      const simplify = far.length < indices.length;
      tile.setIndex(simplify ? indices.concat(far) : indices);
      tile.setDrawRange(0, indices.length);
      tile.boundingBox = box;
      tile.boundingSphere = box.getBoundingSphere(new T.Sphere());
      const mesh = new T.Mesh(tile, mat);
      if (simplify) {
        const nearCount = indices.length,
          farCount = far.length;
        const choose = (camera) => {
          if (!layer.value && box.distanceToPoint(camera.position) > recipe.detail)
            tile.setDrawRange(nearCount, farCount);
          else tile.setDrawRange(0, nearCount);
        };
        mesh.onBeforeRender = (_renderer, _scene, camera) => choose(camera);
        mesh.onBeforeShadow = (_renderer, _mesh, camera) => choose(camera);
        // Picking always uses the same full-resolution triangles as physics.
        mesh.raycast = function (ray, hits) {
          tile.setDrawRange(0, nearCount);
          T.Mesh.prototype.raycast.call(this, ray, hits);
        };
      }
      mesh.receiveShadow = true;
      land.add(mesh);
    }
  return {
    ...waters(bake, recipe, grain),
    coverTexture: cover.tex,
    land,
    grain,
    brushTexture: brush.tex,
    streets: streets.tex,

    layer,
    showRoads,
    metreGrid,
    showCatchment,
    cursor,
    paint,
    repaint,
    setCatchment(mask) {
      if (mask && mask.length === catchmentData.length) {
        catchmentData.set(mask);
        catchmentTex.needsUpdate = true;
        showCatchment.value = 1;
      } else {
        catchmentData.fill(0);
        catchmentTex.needsUpdate = true;
        showCatchment.value = 0;
      }
    },
    dispose() {
      source.dispose();
      streets.tex.dispose();
      brush.tex.dispose();
      cover.tex.dispose();
      grain.dispose();
      catchmentTex.dispose();
    },
  };
}
