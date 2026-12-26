import * as T from "three";
import { noise, uniforms, release } from "./shared";

const common = `
uniform sampler2D topo,soil,materialMap,deltaA,deltaB;
uniform float timeMix,cut,clock,bottom,rangeM,relief;
uniform vec4 scale;
uniform vec2 pixel;
uniform int pass,edge,layer;
uniform bool water,ghost,plainSlope;
varying vec3 world;
varying vec2 st;
vec4 delta(vec2 pos){return mix(texture2D(deltaA,pos),texture2D(deltaB,pos),timeMix);}
vec4 elevation(vec2 pos){
 vec4 z=texture2D(topo,pos);vec4 d=delta(pos);
 z.xyz+=d.xyz;z.y=max(0.,z.y);return z;
}`;
const vs =
  common +
  `
void main(){
 st=vec2(uv.x,1.-uv.y);
 st.y*=cut;
 if(edge==1)st=vec2(uv.x,0.);
 if(edge==2)st=vec2(uv.x,cut);
 if(edge==3)st=vec2(0.,uv.x*cut);
 if(edge==4)st=vec2(1.,uv.x*cut);
 vec4 z=elevation(st);
 float bed=(z.x-scale.z)*scale.w;
 float h=bed;
 if(pass==1)h+=min(.46,z.y*scale.w)+.0001;
 if(edge>0){
    float cap=bed+(water?min(.46,z.y*scale.w):0.);
    h=mix(bottom,cap,uv.y);
 }
 world=vec3((st.x-.5)*scale.x,h,(st.y-.5)*scale.y);
 gl_Position=projectionMatrix*modelViewMatrix*vec4(world,1.);
}`;
const fs =
  common +
  noise +
  `
uniform vec3 tint;
uniform float season;
// Approximate horizon angle along four terrain rays. Distances are
// measured in the displayed frame. Diagnostic layers bypass this pass.
float horizon(vec2 dir,float z){
    float rise=0.;
    for(int k=0;k<3;k++){
        vec2 d=dir*pixel*float(2<< (2*k));
        float h=(elevation(st+d).x-z)*scale.w;
        rise=max(rise,h/max(1e-8,length(d*scale.xy)));
    }
    return atan(rise*4.);
}
void main(){
 vec4 z=elevation(st),s=texture2D(soil,st),m=texture2D(materialMap,st);
 float packedCell=floor(texture2D(materialMap,(floor(st/pixel)+.5)*pixel).w+.5);
 float code=mod(packedCell,1000.);
 float moisture=s.x, fertility=s.y, insolation=s.z, cover=max(0.,s.w+delta(st).w);
 float q=m.x,waterTable=m.y;
 float flow=clamp(log(1.+q)*.22,0.,1.);
 vec3 col;
 float alpha=1.;
 if(edge>0){
    float depth=z.x-(world.y/scale.w+scale.z);
    float strata=z.x-depth+m.z;
    float thickness=32.*max(1.,ceil(.015/(32.*scale.w)));
    // Use the same era stacks as the Rust lithology lookup. Province
    // and hazard IDs use nearest sampling while fold depth stays continuous.
    const int eras[40]=int[40](ROCK_STACKS);
    int province=int(clamp(mod(floor(code+.5),10.),0.,4.));
    float band=float(eras[province*8+int(mod(floor(strata/thickness),8.))]);
    col=mix(vec3(.29,.215,.17),vec3(.69,.46,.31),.5+.47*sin(band*9.));
    col*=.86+.09*noise3(world*85.)+.09*fract(strata/thickness);
    float phase=strata/thickness*6.2831853;
    col+=vec3(.09,.077,.055)*(sin(phase*4.)+.7*sin(phase*9.));
    col*=.83+.18*smoothstep(-.4,.16,world.y);
    float line=max(.002/scale.w,.012);
    if(depth<z.w+z.z)col=vec3(.65,.48,.32);
    if(depth<max(z.z,line*1.35))col=vec3(.15,.105,.07);
    if(abs(depth-waterTable)<line*.65 && fract((st.x+st.y)*64.)<.56)col=vec3(.24,.84,1.);
    if(depth<0. && water){col=vec3(.08,.51,.73);alpha=.82;}
 }else{
    vec2 dx=vec2(pixel.x,0.),dy=vec2(0.,pixel.y);
    vec2 grad=vec2(elevation(st+dx).r-elevation(st-dx).r,elevation(st+dy).r-elevation(st-dy).r)*scale.w/(2.*pixel*scale.xy);
    // Separate broad hill shading from fine-grained surface normals.
    vec2 aspect=vec2(elevation(st+dx*4.).r-elevation(st-dx*4.).r,elevation(st+dy*4.).r-elevation(st-dy*4.).r)*scale.w/(8.*pixel*scale.xy);
    vec3 n=normalize(vec3(-grad.x,1.,-grad.y));float slope=1.-n.y;
    float grain=fb(world*45.),fine=noise3(world*470.);
    vec3 view=normalize(cameraPosition-world);
    // The short and broad stencils see the same incline on a plane.
    // Blend their estimates so it contributes once. Limit relief contrast
    // on flat sites and use the shorter axis for rotated strip extracts.
    float contrast=clamp(.05*min(scale.x,scale.y)/max(1e-8,scale.w*rangeM),1.,2.);
    vec2 hill=plainSlope?grad:mix(grad,aspect,.6)*contrast;
    float light=.48+.83*max(0.,dot(normalize(vec3(-hill.x,1.,-hill.y)),normalize(vec3(-.76,.72,.28))));
    if(pass==1){
        float stream=smoothstep(.04,1.,q)*smoothstep(.0,.015,z.y);
        if(z.y<.055 && stream<.15)discard;
        vec2 vel=normalize(-grad+vec2(.0001));
        float waves=sin(dot(world.xz,vel)*713.+grain*8.-clock*(1.+flow*6.));
        float fresnel=pow(1.-max(0.,view.y),4.);
        col=mix(vec3(.035,.18,.27),vec3(.14,.64,.67),exp(-z.y*.33));
        col=mix(col,vec3(.55,.79,.92)*tint,.09+fresnel*.7);
        col+=waves*.025+smoothstep(.78,.97,fine)*.09;
        if(z.y<.19)col+=.09;
        alpha=clamp(.27+z.y*.44+stream*.35,.27,.98);
    }else{
        float bio=clamp(cover*(.8+moisture*.32+fertility*.18+.24*grain),0.,1.);
        if(layer==0){
            col=mix(vec3(.74,.59,.395),vec3(.4,.51,.23),smoothstep(.04,.4,bio));
            col=mix(col,vec3(.145,.345,.19),smoothstep(.36,.8,bio));
            vec3 triplanar=abs(n);triplanar/=dot(triplanar,vec3(1.));
            float rock=dot(triplanar,vec3(noise3(world.yzz*150.),noise3(world.xzz*150.),noise3(world.xyy*150.)));
            float exposed=smoothstep(.04,.27,slope+grain*.05)*(1.-smoothstep(.2,3.,z.w));
            float bedding=(z.x-z.w-z.z+m.z)/32.;
            float resolved=1.-smoothstep(.1,.45,fwidth(bedding));
            float seam=resolved*(1.-smoothstep(.015,.085,abs(fract(bedding)-.5)));
            float facet=resolved*sin(bedding*6.283185)*.22;
            vec3 normal=plainSlope?n:normalize(vec3(-hill.x,1.,-hill.y)+exposed*vec3(fine*.075,facet,rock*.12));
            float sky=horizon(vec2(1,0),z.x)+horizon(vec2(-1,0),z.x)+horizon(vec2(0,1),z.x)+horizon(vec2(0,-1),z.x);
            sky+=horizon(vec2(1,1),z.x)+horizon(vec2(-1,1),z.x)+horizon(vec2(1,-1),z.x)+horizon(vec2(-1,-1),z.x);
            float ao=.32+.68*exp(-.11*sky);
            float key=max(0.,dot(normal,normalize(vec3(-.84,.56,.27))));
            vec3 skyFill=vec3(.40,.47,.55)*(.75+.25*normal.y);
            vec3 bounce=vec3(.22,.16,.11)*max(0.,dot(normal,normalize(vec3(.72,-.15,-.34))))*(1.-ao*.45);
            vec3 sunlight=vec3(1.12,1.05,.94)*key;
            col*=(skyFill+sunlight+bounce)/max(.01,.45+1.10*key);
            light=(.45+1.10*key)*ao;
            vec3 cliff=mix(vec3(.39,.326,.27),vec3(.83,.729,.59),.42+.3*rock+.17*sin(3.14*bedding)*resolved);
            col=mix(col,cliff*(1.-seam*.45),exposed);
            float rubble=max(step(8.,floor(code/10.)),smoothstep(.07,.32,slope)*smoothstep(.18,1.,z.w));
            col=mix(col,vec3(.56,.506,.46)*(.78+.46*fine),rubble*.85);
            light=mix(light,.62*ao+.3*light,.4*rubble);
            col=mix(col,vec3(.73,.56,.3),bio*max(0.,-season)*.55);
            col.g+=.08*bio*max(0.,season);
            float ridge=smoothstep(-.4,.48,(z.x-scale.z)/rangeM);
        col*=.73+.24*grain+.065*fine+.21*ridge;
        float riparian=exp(-max(waterTable,0.)*.6)*smoothstep(.15,.55,moisture);
        col=mix(col,col*vec3(.62,.95,.8),.64*riparian);
        col+=vec3(.13,.11,.08)*smoothstep(.1,.65,ridge)*(1.-bio);
            col=mix(col,vec3(.115,.087,.07),clamp(z.z*.4,.0,.52));
            if(z.x<0.)col=mix(vec3(.58,.50,.39),vec3(.21,.17,.15),smoothstep(.0,4100.,-z.x))*(.8+grain*.4);
            float bank=clamp(smoothstep(.002,.17,z.y+fine*.012)+.5*flow*exp(-waterTable),0.,1.);
            vec3 gravel=mix(vec3(.76,.64,.445),vec3(.34,.303,.235),smoothstep(.02,.35,z.y+grain*.055));
            if(z.x>0.)col=mix(col,gravel*(.88+.21*fine),bank*(1.-bio*.76));
            if(water)col*=1.-.15*bank;
        }
        if(layer==1)col=mix(vec3(.12,.27,.37),vec3(.94,.77,.41),smoothstep(-.5,.5,(z.x-scale.z)/rangeM));
        if(layer==2)col=mix(vec3(.18,.16,.135),vec3(.18,.89,1.),clamp(flow+.4*step(.01,z.y),0.,1.));
        if(layer==3)col=mix(vec3(.44,.22,.11),vec3(.51,.91,.39),fertility);
        if(layer==4)col=mix(vec3(.74,.52,.32),vec3(.16,.063,.03),clamp(z.z*3.,0.,1.));
        if(layer==5)col=mix(vec3(.13,.72,.92),vec3(.64,.36,.15),smoothstep(0.,10.,waterTable));
        if(layer==6)col=mix(vec3(.17,.14,.4),vec3(1.,.79,.21),insolation);
        if(layer==7)col=mix(vec3(.22,.6,.36),vec3(.92,.24,.12),clamp(degrees(atan(length(grad)/relief))/48.,0.,1.));
        if(layer==9)col=mix(vec3(.62,.44,.27),vec3(.21,.83,.59),cover);
        if(layer==10)col=mix(vec3(.67,.41,.23),vec3(.22,.74,1.),moisture);
        const float erodibility[6]=float[6](ROCK_K); if(layer==11)col=mix(vec3(.48,.54,.60),vec3(.94,.47,.31),erodibility[int(floor(packedCell/1000.))]/MAX_K);
        if(layer==12)col=mix(vec3(.38,.29,.24),vec3(.98,.86,.54),clamp(z.w/3.,0.,1.));
        if(layer==8){col=vec3(.25,.28,.26);float flags=floor(code/10.);if(flags>.5)col=mod(flags,2.)>=1.?vec3(.1,.56,.95):flags>=4.?vec3(1.,.33,.16):vec3(.3,1.,.78);}
        if(!water && ghost && abs(z.x)<fwidth(z.x))col=vec3(.8,1.,.97);
        col*=layer==0?light*tint:vec3(clamp(.86+.14*light,.88,1.08));
    }
 }
 gl_FragColor=vec4(col,alpha);
}`;
function texture(data: Float32Array, w: number, h: number) {
  const tex = new T.DataTexture(
    data as Float32Array<ArrayBuffer>,
    w,
    h,
    T.RGBAFormat,
    T.FloatType,
  );
  tex.minFilter = tex.magFilter = T.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
export class Terrain {
  lithology: Record<string, string> = {};
  setRocks(stacks: number[][], rocks: number[][]) {
    this.lithology = {
      ROCK_K: rocks.map((r) => r[0].toFixed(6)).join(","),
      MAX_K: Math.max(...rocks.map((r) => r[0])).toFixed(6),
      ROCK_STACKS: stacks.flat().join(","),
    };
  }
  group = new T.Group();
  u = uniforms({
    clock: 0,
    water: true,
    ghost: true,
    plainSlope: false,
    layer: 0,
    cut: 1,
    scale: new T.Vector4(),
    bottom: -0.4,
    rangeM: 1,
    relief: 1,
    tint: new T.Vector3(1, 1, 1),
    pixel: new T.Vector2(),
    timeMix: 0,
    season: 0,
    topo: null,
    soil: null,
    materialMap: null,
    deltaA: null,
    deltaB: null,
  });
  history: T.DataTexture[] = [];
  textures: T.DataTexture[] = [];
  domain: any;
  spacing = 0;
  reduced = false;
  w = 0;
  h = 0;
  data = new Float32Array();
  range = [0, 0];
  factor = 1;
  relief = 1;
  clear() {
    release(this.group);
    this.textures.forEach((t) => t.dispose());
    this.data = new Float32Array();
    this.spacing = 0;
    this.reduced = false;
    this.textures = [];
    this.history = [];
  }
  show(d: any, domain: any, frames: any[]) {
    this.clear();
    this.domain = domain;
    const { w, h, vertices: v } = d;
    this.spacing = d.spacing || 0;
    this.reduced = !!(d.strip || d.preview);
    this.w = w;
    this.h = h;
    this.data = v;
    const x = domain.width_m,
      y = domain.height_m,
      length = Math.max(x, y);
    let min = Infinity,
      max = -Infinity;
    const a = new Float32Array(w * h * 4),
      b = new Float32Array(w * h * 4),
      c = new Float32Array(w * h * 4);
    // Erodibility coefficients in planet_solvers::rock, scaled by 100.

    for (let i = 0, k = 0; i < v.length; i += 16, k += 4) {
      a[k] = v[i + 15];
      a[k + 1] = v[i + 3];
      a[k + 2] = v[i + 2];
      a[k + 3] = v[i + 1];
      b[k] = v[i + 6];
      b[k + 1] = v[i + 7];
      b[k + 2] = v[i + 8];
      b[k + 3] = v[i + 9];
      c[k] = v[i + 4];
      c[k + 1] = v[i + 5];
      c[k + 2] = v[i + 12];
      c[k + 3] = v[i + 13] + 10 * v[i + 11] + 1000 * v[i + 10];
      min = Math.min(min, a[k]);
      max = Math.max(max, a[k]);
    }
    this.range = [min, max];
    this.textures = [texture(a, w, h), texture(b, w, h), texture(c, w, h)];
    this.history = frames.map((f) => texture(f.vertices, f.w, f.h));
    if (!this.history.length)
      this.history.push(texture(new Float32Array(4), 1, 1));
    this.textures.push(...this.history);
    const u = this.u;
    u.rangeM.value = Math.max(max - min, 8);
    u.topo.value = this.textures[0];
    u.soil.value = this.textures[1];
    u.materialMap.value = this.textures[2];
    u.pixel.value.set(1 / w, 1 / h);
    u.scale.value.set(
      (2 * x) / length,
      (2 * y) / length,
      (max + min) / 2,
      2 / length,
    );
    this.factor = (u.scale.value.w * length) / 2;
    const g = new T.PlaneGeometry(1, 1, w - 1, h - 1);
    for (let i = 0; i < 6; i++) {
      const edge = Math.max(0, i - 1);
      const mesh = new T.Mesh(
        i < 2 ? g : new T.PlaneGeometry(1, 1, Math.max(w, h) - 1, 1),
        new T.ShaderMaterial({
          defines: this.lithology,
          uniforms: {
            ...u,
            pass: { value: i === 1 ? 1 : 0 },
            edge: { value: edge },
          },
          vertexShader: vs,
          fragmentShader: fs,
          transparent: i !== 0,
          side: T.DoubleSide,
          depthWrite: i !== 1,
        }),
      );
      mesh.frustumCulled = false;
      mesh.renderOrder = i === 1 ? 3 : 1;
      this.group.add(mesh);
    }
    this.update(1, 0, false, 1);
  }
  height(u: number, v: number) {
    const i = Math.max(0, Math.min(this.w - 1, Math.round(u * (this.w - 1)))),
      j = Math.max(0, Math.min(this.h - 1, Math.round(v * (this.h - 1))));
    const k = 16 * (j * this.w + i),
      s = this.u.scale.value;
    return (
      (this.data[k + 15] - s.z) * s.w +
      (this.u.water.value ? Math.min(0.46, this.data[k + 3] * s.w) : 0)
    );
  }
  update(t: number, clock: number, cut: boolean, slice: number) {
    if (!this.history.length) return;
    const u = this.u,
      k = t * (this.history.length - 1);
    u.deltaA.value = this.history[Math.floor(k)];
    u.deltaB.value = this.history[Math.ceil(k)];
    u.timeMix.value = k % 1;
    u.scale.value.w =
      ((this.factor * 2) /
        Math.max(this.domain.width_m, this.domain.height_m)) *
      this.relief;
    u.bottom.value =
      -0.5 * (this.range[1] - this.range[0]) * u.scale.value.w - 0.25;
    u.relief.value = this.relief;
    u.clock.value = clock;
    u.cut.value = cut ? slice : 1;
    this.group.children.forEach(
      (v, i) =>
        (v.visible = i === 0 || (i === 1 && u.water.value) || (i > 1 && cut)),
    );
  }
}
