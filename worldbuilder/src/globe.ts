import { Section, cutShader, mantleShader } from "./section";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import * as T from "three";
import { noise, uniforms, release } from "./shared";

import { RefinedGlobe, vertexFetch } from "./refined";
import type { EpochStore } from "./archive";
const vs =
  "vec3 palette(float id);\n" +
  vertexFetch +
  `
uniform float timeMix,ice,transition,lowstand,iceMix;
uniform int pass;
vec3 palette(float id){return .51+.33*cos(6.28318*(vec3(.03,.34,.64)+id*.618));}
varying vec3 p;
varying vec4 rock,c,h,w;
varying vec3 plateColor;varying float lakeDepth;
void main(){
  #ifdef REFINED
  vec4 eraA=lookupPair(eraAMap),eraB=lookupPair(eraBMap),climate=lookupPair(climateMap),humidity=lookupPair(humidityMap),weather=lookupPair(weatherMap);
  vec2 advances=lookupPair(advancesMap).xy, ages=lookupPair(agesMap).xy;
  #endif
  rock=mix(eraA,eraB,timeMix);
  rock.z=mix(ages.x,ages.y,timeMix);
  // Interpolate colors rather than treating integer plate IDs as a scalar.
  #ifdef REFINED
  plateColor=mix(parentColors(eraAMap),parentColors(eraBMap),timeMix);
  #else
  plateColor=mix(palette(eraA.z),palette(eraB.z),timeMix);
  #endif
  #ifdef REFINED
  rock.x=mix(hydro.x,rock.x,geologic); if(geologic==0.){climate.w=hydro.x>0.?hydro.z:0.;}
  #endif
  lakeDepth=0.;
  c=climate;c.z=mix(advances.x,advances.y,iceMix);h=humidity;w=weather;
  p=position;
  float r=1.;
  if(pass==1)r+=.0002;
  if(pass==2)r-=rock.y*.00085;
  if(pass>=3)r+=.003+float(pass-3)*.004;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position*r,1.);
}`;
const fs =
  noise +
  `
varying vec3 p;
varying vec4 rock,c,h,w;
varying vec3 plateColor;varying float lakeDepth;
uniform int pass,layer;
uniform bool grid,cut,ghost,water,dryWorld;
uniform vec4 impact;
uniform float shock,timeMix;
uniform sampler2D climateA,climateB;
uniform float molten,ice,coolingC,opacity,season,clock,clouds,lowstand,geologic,meanTemp,lapse,thermalGradient;
uniform vec3 tint;
${cutShader}
uniform float solid;
void main(){
 vec3 n=normalize(p),eye=normalize(cameraPosition-p);
 if(cut && removed(n))discard;
 vec3 L=normalize(vec3(-.57,.60,.68)),N=mat3(viewMatrix)*n;
 float sun=dot(N,L),rim=1.-max(0.,dot(n,eye));
 float light=.35+.77*smoothstep(-.4,.94,sun);
 vec3 col;
 float alpha=opacity;
 if(pass==2){
    col=mix(vec3(.29,.11,.08),vec3(.99,.48,.21),rock.y/68.);
    gl_FragColor=vec4(col*light,opacity*.72);return;
 }
 vec4 past=vec4(0.);
 if(geologic>0.){
   vec2 uv=vec2(.5+atan(-n.z,n.x)/6.2831853,.5+asin(clamp(n.y,-1.,1.))/3.14159265);
   past=mix(texture2D(climateA,uv),texture2D(climateB,uv),timeMix);
 }
 float humid=mix(mix(h.x,h.y,ice),past.a,geologic);
 if(pass>=3 && pass<=5){
    float z=float(pass-3);
    vec3 warp=n.yzx*9.+vec3(clock*.002+z*.016,0.,z*.02);
    float bands=fb(warp+fb(n*8.)*.9);
    float cells=fb(n*52.+bands*3.+z*.23);
    float vapor=pass==3?min(mix(h.w,past.a,geologic)*.2,.36):pass==4?humid:humid*.57;
    float alphaCloud=smoothstep(.56,.99,cells*.55+bands*.42+vapor*.31);
    gl_FragColor=vec4(mix(vec3(.65,.75,.81),vec3(1.),cells)*light,alphaCloud*clouds*.82);return;
 }
 float z=rock.x;
 float rough=clamp(fwidth(z)*.001,0.,1.);
 float large=smoothstep(-2500.,2200.,z);
 float detail=rough-.35;
 vec3 accretion=vec3(0.);
 if(pass==0 && layer==0 && molten>=0.){
    // Basaltic-slag cooling crust floating over convecting magma ocean fissures.
    float cells=fb(n*6.+fb(n.zxy*3.6+molten*.6)*1.8);
    float fissure=fb(n*26.+cells*3.4+molten*.4);
    float fine=fb(n*62.+fissure*2.2);
    float cracks=smoothstep(.42,.78,abs(cells-.5)*2.05+fissure*.38);
    float openLava=clamp(molten*1.05-.22*cells-.30*cracks,0.,1.);
    float crust=smoothstep(.08,.52,.58-molten*0.58+z*.00009+.52*(cells-.5)+.34*(fissure-.5));
    float heat=clamp(openLava*.92+.28*fine,0.,1.);
    vec3 magma=mix(vec3(.34,.04,.01),vec3(.92,.24,.03),smoothstep(.0,.55,heat));
    magma=mix(magma,vec3(1.,.64,.18),smoothstep(.58,.98,heat));
    vec3 slag=vec3(.13,.10,.095)*light*(.55+.55*fine+.35*cells+detail);
    accretion=mix(magma,slag,crust);
 }
 float sea=lowstand;
 float depth=max(sea-z,0.);
 float temp=c.x+mix(w.x-c.x,c.x-w.y,step(season,0.))*season*sign(n.y)-ice*coolingC;
 temp=mix(temp,meanTemp+(.30-n.y*n.y)*thermalGradient-max(z,0.)*lapse,geologic);
 float rain=mix(mix(c.y,h.z,ice),past.r*2500.,geologic);
 float sheet=mix(c.z,past.b*3200.,geologic);
 float moisture=clamp(rain/1730.+detail*.37,0.,1.);
 float frost=smoothstep(0.,1.,clamp((-temp+detail*9.)*.052,0.,1.)+sheet*.002);
 if(dryWorld)frost=0.;
 if(pass==1 || pass==6){
    if(pass==6)depth=lakeDepth;
    if(depth<=0.)discard;
    if(pass==6 && layer==7){
      gl_FragColor=vec4(mix(vec3(.15,.55,.88),vec3(1.,.52,.16),w.w),1.);
      return;
    }
    vec3 shelf=mix(vec3(.12,.58,.61),vec3(.055,.32,.49),smoothstep(.0,320.,depth));
    col=mix(vec3(.018,.079,.17),shelf,exp(-depth*.00054));
    col+=.045*detail+vec3(.013,.029,.045)*large;
    if(layer==1)col=mix(vec3(.09,.15,.37),vec3(.21,.78,.85),exp(-depth/2500.));
    float spec=pow(max(0.,dot(reflect(-L,N),normalize(mat3(viewMatrix)*eye))),31.);
    col+=tint*spec*(.16+.27*rough)+vec3(.04,.1,.17)*pow(rim,3.);
    col=mix(col,vec3(.73,.88,.92),smoothstep(12.,29.,-temp+detail*13.));
    // Shallow bottom light decays with depth. A discrete 20 m cutoff
    // drew an extra polygonal contour inside the simulated shoreline.
    col+=.065*exp(-depth/20.);
 }else{
    vec3 dry=mix(vec3(.47,.40,.27),vec3(.88,.71,.46),smoothstep(-2.,28.,temp));
    vec3 wet=mix(vec3(.34,.45,.21),vec3(.055,.25,.16),smoothstep(.2,.94,moisture));
    col=mix(dry,wet,smoothstep(.04,.49,moisture));
    float mountain=smoothstep(.20,1.,z/2900.+detail*.93);
    col=mix(col,mix(dry,wet,past.g),.65*geologic);
    col=mix(col,vec3(.47,.425,.36),mountain);
    col*=.78+detail*.46+large*.41;
    col=mix(col,vec3(.89,.94,.95),frost);
    if(z<sea)col=mix(vec3(.65,.55,.42),vec3(.17,.13,.125),smoothstep(0.,6000.,depth))+.15*detail;
    if(layer==1)col=z<sea?mix(vec3(.09,.15,.37),vec3(.21,.78,.85),exp(-depth/2500.)):mix(mix(vec3(.19,.46,.32),vec3(.85,.65,.36),smoothstep(0.,1800.,z)),vec3(1.),smoothstep(1700.,4300.,z));
    if(layer==2){
       col=plateColor;
       if(rock.w>0.)col=mix(col,vec3(1.,.51,.19),min(1.,rock.w*2.));
    }
    if(layer==3)col=mix(vec3(.1,.18,.27),vec3(1.,.63,.32),smoothstep(5.,58.,rock.y));
    if(layer==4)col=mix(mix(vec3(.75,.49,.21),vec3(.16,.71,.60),smoothstep(0.,1000.,rain)),vec3(.09,.23,.75),smoothstep(1000.,3700.,rain));
    if(layer==5)col=mix(vec3(.04,.15,.39),vec3(.99,.4,.16),smoothstep(-24.,38.,temp));
    if(layer==6)col=mix(col,vec3(.47,.92,1.),smoothstep(0.,1200.,sheet));
    if(water && !dryWorld && layer>=2 && layer<=6 && z<sea)col=mix(col,vec3(.04,.18,.36),.23*solid);
    if(layer==8){
       vec3 basalt=mix(vec3(1.,.34,.12),vec3(.11,.77,.71),smoothstep(0.,75.,rock.z));
       basalt=mix(basalt,vec3(.07,.16,.41),smoothstep(75.,180.,rock.z));
       col=mix(basalt,vec3(.49,.46,.41),smoothstep(17.,21.,rock.y));
    }
    if(ghost && !water)col=mix(col,vec3(.78,1.,.95),1.-smoothstep(.2,1.3,abs(z-sea)/max(fwidth(z),1.)));
    float hgt=rock.x*.00095;
    float rel=clamp(dot(vec2(dFdx(hgt),dFdy(hgt)),-L.xy)*1.6,-.31,.34);
    col*=1.+rel;
 }
 if(pass==0 && layer==0 && molten>=0.)col=mix(accretion/max(light,.1),col,solid);
 // The pulse marks the most recent impact. Its lifetime is deliberately
 // stretched for playback. Excavation comes from the Rust impact record.
 if(pass==0 && layer==0 && molten>=0. && shock>0.){
    float d=distance(n,impact.xyz)/max(.001,impact.w);
    float ring=d-(1.-shock)*1.8;
    col+=vec3(1.,.51,.13)*shock*(1.9*exp(-2.2*d*d)+exp(-68.*ring*ring));
 }
 if(grid){
    vec2 uv=vec2(atan(n.z,n.x),asin(n.y))*3.81971863;
    vec2 line=abs(fract(uv+.5)-.5)/max(fwidth(uv),vec2(.0001));
    col=mix(col,vec3(.76,.92,1.),.29*(1.-smoothstep(.15,.95,min(line.x,line.y))));
 }
 col*=light*tint;
 col+=vec3(.155,.46,.78)*pow(rim,3.)*light;
 col+=vec3(.28,.65,.99)*pow(rim,13.);
 gl_FragColor=vec4(col,alpha);
}`;

function volume() {
  const data = new Uint8Array(32 * 16 * 11).fill(128);
  const texture = new T.Data3DTexture(data, 32, 16, 11);
  texture.format = T.RedFormat;
  texture.minFilter = texture.magFilter = T.LinearFilter;
  texture.wrapS = T.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}
function environment() {
  const texture = new T.DataTexture(new Uint8Array(32 * 16 * 4), 32, 16);
  texture.minFilter = texture.magFilter = T.LinearFilter;
  texture.wrapS = T.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}
type Budget = {
  vent_phase?: number[];
  environment: Uint8Array;
  cover: number;
  runoff: number;
  mantle: Uint8Array;
  formation?: number[][];
  rms: number;
  heat: number;
  poles: number[][];
  spin_per_myr: number;
  continental_km3: number;
  mean_temp_c: number;
  flux: number;
  coverage: number;
  level_m: number;
  land_ice_m3: number;
  snow_m3: number;
  ocean_m3: number;
  lake_m3: number;
  steam_m3?: number;
  total_m3: number;
  melt_frac?: number;
  liquid_frac?: number;
  core_progress?: number;
  plate_mobility?: number;
  regime?: number;
  surface_temp_c?: number;
  impacts_so_far?: number;
  craton_area_frac?: number;
};
export class Globe {
  group = new T.Group();
  archive?: EpochStore;
  refined?: RefinedGlobe;
  strikes: {
    at: number;
    time_myr?: number;
    point: number;
    radius: number;
    energy?: number;
    end: number;
  }[] = [];
  changes = new Int32Array();
  impactHeight = new Int32Array();
  impactCount = 0;
  cooling = new Float32Array();
  genesis = -1;
  formationFraction = 1;
  liveMelt = 0;
  liveLiquid = 1;
  liveCore = 1;
  liveMobility = 1;
  liveRegime = 3;
  liveTemp = 15;
  liveSteamFrac = 0;
  liveAgeMyr = 0;
  surface = new T.BufferGeometry();
  u = uniforms({
    climateA: environment(),
    climateB: environment(),
    thermalA: volume(),
    thermalB: volume(),
    outerCore: 0.54,
    thermalMix: 0,
    timeMix: 0,
    ice: 0,
    coolingC: 0,
    iceMix: 0,
    lowstand: 0,
    dryWorld: false,
    molten: -1,
    impact: new T.Vector4(),
    shock: 0,
    solid: 1,
    eraAMap: null,
    eraBMap: null,
    climateMap: null,
    humidityMap: null,
    weatherMap: null,
    advancesMap: null,
    agesMap: null,
    geologic: 0,
    meanTemp: 15,
    lapse: 0.0065,
    thermalGradient: 51,
    season: 0,
    clouds: 0.58,
    clock: 0,
    cut: false,
    grid: false,
    water: true,
    ghost: true,
    layer: 0,
    tint: new T.Vector3(1, 1, 1),
    transition: 0.1,
    wedge: new T.Matrix3(),
    wideCut: false,
  });
  shells: T.Mesh<T.BufferGeometry, T.ShaderMaterial>[] = [];
  frames: { year: number; data: Uint8Array; budget: Budget }[] = [];
  beforeYears = 0;
  livingClimate?: { level: number; ice: number; thematic: boolean };
  recent: { before_yr: number; ice: number; rain: number; cover: number }[] =
    [];
  history?: {
    age_myr: number;
    surface_steps: number;
    activity: number;
    mantle: { steps: number; max_relative_error: number };
  };
  iceAt(years: number) {
    const list = this.recent;
    if (!list.length) return 0;
    let lo = 0,
      hi = list.length - 1;
    while (hi - lo > 1) {
      const mid = (hi + lo) >> 1;
      if (list[mid].before_yr > years) lo = mid;
      else hi = mid;
    }
    const a = list[lo],
      b = list[hi];
    const f = T.MathUtils.clamp(
      (a.before_yr - years) / Math.max(1e-8, a.before_yr - b.before_yr),
      0,
      1,
    );
    return a.ice + (b.ice - a.ice) * f;
  }
  budgets: Budget[] = [];
  previewSea = 0;
  // Interpolate the reservoirs with the same time weight as the mesh.
  budget(step: number, t: number) {
    const climate = step === 2;
    const source = climate ? this.budgets : this.frames;
    if (!source.length) return;
    const year = t * (this.frames.at(-1)?.year ?? 0);
    const x = (1 - t) * (source.length - 1);
    const j = climate
      ? Math.ceil(x)
      : Math.max(
          0,
          this.frames.findIndex((f) => f.year >= year),
        );
    const i = Math.max(0, j - 1);
    const a = climate ? this.budgets[i] : this.frames[i].budget;
    const b = climate ? this.budgets[j] : this.frames[j].budget;
    const f = climate
      ? x - i
      : (year - this.frames[i].year) /
        Math.max(1e-8, this.frames[j].year - this.frames[i].year);
    const mix = (
      k: Exclude<
        keyof Budget,
        | "formation"
        | "mantle"
        | "environment"
        | "poles"
        | "vent_phase"
        | "spin_per_myr"
        | "continental_km3"
        | "steam_m3"
        | "melt_frac"
        | "liquid_frac"
        | "core_progress"
        | "plate_mobility"
        | "regime"
        | "surface_temp_c"
        | "impacts_so_far"
        | "craton_area_frac"
      >,
    ) => a[k] + (b[k] - a[k]) * f;
    const mixOpt = (aVal: number | undefined, bVal: number | undefined, fb: number) =>
      (aVal ?? fb) + ((bVal ?? fb) - (aVal ?? fb)) * f;
    return {
      speed: climate ? 0 : mix("rms"),
      cover: climate ? 0 : mix("cover"),
      runoff: climate ? 0 : mix("runoff"),
      mean: climate ? 0 : mix("mean_temp_c"),
      flux: climate ? 0 : mix("flux"),
      coverage: mix("coverage"),
      level: mix("level_m") - (this.budgets[0]?.level_m ?? 0),
      ice: mix("land_ice_m3"),
      snow: mix("snow_m3"),
      ocean: mix("ocean_m3"),
      lakes: mix("lake_m3"),
      steam: mixOpt(a.steam_m3, b.steam_m3, 0),
      melt: mixOpt(a.melt_frac, b.melt_frac, 0),
      liquid: mixOpt(a.liquid_frac, b.liquid_frac, 1),
      core: mixOpt(a.core_progress, b.core_progress, 1),
      mobility: mixOpt(a.plate_mobility, b.plate_mobility, 1),
      regime: Math.round(mixOpt(a.regime, b.regime, 3)),
      surfaceTemp: climate
        ? 0
        : mixOpt(a.surface_temp_c, b.surface_temp_c, mix("mean_temp_c")),
      total: a.total_m3,
    };
  }
  points = new Float32Array();
  weather?: Float32Array;
  plumes = new Float32Array();
  private conduits: {
    point: number;
    source: number;
    phase: T.Vector2;
    a: T.Vector3;
    b: T.Vector3;
  }[] = [];
  interior = new T.Group();
  air = new T.Group();
  rivers = new T.Group();
  drainage = new T.Group();
  lakes = new T.Group();
  nodes: Float32Array = new Float32Array();
  section = new Section();
  motion = new T.Group();
  vectors = true;
  meanSpeed = 0;
  slabs = new T.Group();
  mode = 0;
  step = 1;
  last = "";
  climateReady = false;
  opacity = [0.1, 0.19, 0.28, 0.64];
  constants: any;
  wind = true;
  windBands = 1;
  clouds = true;
  rain = false;
  cycle = new Uint16Array();
  prevIce = -1;

  constructor() {
    this.u.wedge.value = this.section.basis;
    this.group.add(
      this.interior,
      this.air,
      this.rivers,
      this.drainage,
      this.lakes,
      this.section.walls,
      this.motion,
      this.slabs,
    );
    for (let i = 0; i < 6; i++) {
      const mat = new T.ShaderMaterial({
        vertexShader: vs,
        fragmentShader: fs,
        uniforms: { ...this.u, pass: { value: i }, opacity: { value: 1 } },
        transparent: true,
        depthWrite: i < 2,
      });
      const mesh = new T.Mesh(this.surface, mat);
      mesh.renderOrder = [6, 7, 5, 8, 9, 10][i];
      this.group.add(mesh);
      this.shells.push(mesh);
    }
    const halo = new T.Mesh(
      new T.SphereGeometry(1.11, 128, 80),
      new T.ShaderMaterial({
        uniforms: this.u,
        vertexShader: `varying vec3 v,localPt;void main(){localPt=position;v=(modelViewMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*vec4(v,1.);}`,
        fragmentShader:
          `${cutShader} uniform bool cut; varying vec3 v,localPt;void main(){if(cut && removed(localPt))discard;float d=length(cross(normalize(v),cameraPosition));gl_FragColor=vec4(.18,.54,1.,.62*exp(-max(0.,d-1.)*47.)*smoothstep(.994,1.,d));}`.replace(
            "cameraPosition",
            "vec3(0.,0.,length(cameraPosition))",
          ),
        side: T.BackSide,
        transparent: true,
        blending: T.AdditiveBlending,
        depthWrite: false,
      }),
    );
    halo.renderOrder = 12;
    this.group.add(halo);
  }
  addFrame(d: any, constants: any) {
    if (d.points.length) {
      this.constants = constants;
      this.points = d.points;
      this.u.outerCore.value = constants.outer_core;
      this.recent = [];
      this.frames = [];
      this.budgets = [];
      this.u.dryWorld.value = d.budget.total_m3 === 0;
      this.plumes = d.plumes;
      this.weather = undefined;
      this.cooling = new Float32Array();
      this.strikes = [];
      this.changes = new Int32Array();
      this.impactCount = 0;
      this.impactHeight = new Int32Array(this.points.length / 3);
      this.climateReady = false;
      this.refined?.dispose();
      this.refined = undefined;
      this.shells.forEach((shell) => {
        shell.material.defines = {};
        shell.material.needsUpdate = true;
      });
      release(this.lakes);
      this.surface.dispose();
      this.surface = new T.BufferGeometry();
      this.shells.forEach((m) => (m.geometry = this.surface));
      this.surface.setIndex(new T.BufferAttribute(d.indices, 1));
      for (const field of ["advances", "ages"])
        this.surface.setAttribute(
          field,
          new T.BufferAttribute(
            new Float32Array((this.points.length / 3) * 2),
            2,
          ),
        );
      this.prevIce = -1;
      this.cycle = new Uint16Array();
      this.surface.setAttribute(
        "position",
        new T.BufferAttribute(this.points, 3),
      );
      for (const key of ["eraA", "eraB", "climate", "humidity", "weather"])
        this.surface.setAttribute(
          key,
          new T.BufferAttribute(
            new Float32Array((this.points.length / 3) * 4),
            4,
          ),
        );
      this.last = "";
      this.u.transition.value = constants.transition_km / constants.radius_km;
      this.buildInterior();
    }
    d.budget.environment = new Uint8Array(d.budget.environment);
    d.budget.mantle = new Uint8Array(d.budget.mantle);
    this.frames.push(d);
  }
  setClimate(d: any, c: any) {
    if (!this.points.length || d.climate.length / 16 !== this.points.length / 3)
      return;
    this.constants = c;
    this.weather = d.climate;
    this.climateReady = true;
    this.budgets = d.budgets;
    this.recent = d.recent;
    this.history = d.history;
    this.u.dryWorld.value = d.budgets[0]?.total_m3 === 0;
    this.cycle = d.cycle;
    this.prevIce = -1;
    for (const [key, offset] of [
      ["climate", 0],
      ["humidity", 4],
      ["weather", 12],
    ] as const) {
      const attr = this.surface.getAttribute(key);
      for (let j = 0, i = offset; j < attr.count; j++, i += 16)
        attr.setXYZW(
          j,
          d.climate[i],
          d.climate[i + 1],
          d.climate[i + 2],
          d.climate[i + 3],
        );
      attr.needsUpdate = true;
    }
    release(this.lakes);
    if (d.lakes.length) {
      // Only shoreline triangles and wetted interiors travel to the GPU.
      // Interpolate signed head, then intersect with the actual zero contour.
      const grid = new T.BufferGeometry();
      grid.setIndex(new T.BufferAttribute(d.lakeIndices, 1));
      const data = new T.InterleavedBuffer(d.lakes, 8);
      grid.setAttribute(
        "position",
        new T.InterleavedBufferAttribute(data, 3, 0),
      );
      grid.setAttribute("head", new T.InterleavedBufferAttribute(data, 1, 3));
      grid.setAttribute("air", new T.InterleavedBufferAttribute(data, 4, 4));
      const lakes = new T.Mesh(
        grid,
        new T.ShaderMaterial({
          uniforms: { ...this.u, pass: { value: 6 }, opacity: { value: 1 } },
          vertexShader: `attribute float head;
          varying vec3 plateColor;varying float lakeDepth;
          varying vec3 p;
          varying vec4 rock,c,h,w;
          attribute vec4 air;
          void main(){
            p=position;
            plateColor=vec3(0.);lakeDepth=head;
            rock=h=vec4(0.);
            c=vec4(air.x,0.,0.,0.);
            w=vec4(air.yz,0.,air.w);
            // Occlude the submerged endpoints of the symbolic reach lines.
            gl_Position=projectionMatrix*modelViewMatrix*vec4(position*1.0008,1.);
          }`,
          fragmentShader: fs,
          transparent: true,
        }),
      );
      lakes.renderOrder = 7;
      this.lakes.add(lakes);
    }
    release(this.drainage);
    this.nodes = d.nodes;
    if (this.nodes.length) {
      // Render actual receiver cells. Interpolating discharge on the history
      // mesh would discard narrow channels and confuse neighbouring sinks.
      const grid = new T.BufferGeometry();
      const data = new T.InterleavedBuffer(this.nodes, 7);
      grid.setAttribute(
        "position",
        new T.InterleavedBufferAttribute(data, 3, 0),
      );
      grid.setAttribute("hydro", new T.InterleavedBufferAttribute(data, 4, 3));
      grid.setIndex(new T.BufferAttribute(d.indices, 1));
      this.refined?.dispose();
      this.strikes = d.strikes;
      this.changes = d.changes;
      this.last = "";
      this.cooling = d.cooling;
      this.formationFraction = d.clock.origin / 100;
      const refined = (this.refined = new RefinedGlobe(
        this.surface,
        grid,
        d.parents,
        this.u,
      ));
      this.shells.forEach((shell, i) => {
        if (i > 1) return;
        shell.geometry = refined.geometry;
        shell.material.defines = { REFINED: 1 };
        shell.material.needsUpdate = true;
      });
      const map = new T.Mesh(
        grid,
        new T.ShaderMaterial({
          uniforms: this.u,
          vertexShader: `attribute vec4 hydro; varying vec4 h;varying vec3 loc;
        void main(){
          loc=position;h=vec4(hydro.x, log(1.+hydro.y),hydro.zw);
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
          fragmentShader: `varying vec4 h;varying vec3 loc; uniform bool water,dryWorld,grid; uniform float lowstand;
        void main(){
          float relief = clamp((dFdx(h.x)-dFdy(h.x))*.001,-.28,.25);
          vec3 col=mix(vec3(.13,.25,.24),vec3(.85,.73,.52),smoothstep(0.,3200.,h.x));
          col*=1.+relief;
          if(water && !dryWorld){

            if(h.x<lowstand)col=mix(vec3(.07,.34,.49),vec3(.025,.085,.17),smoothstep(0.,4200.,lowstand-h.x));
          }
          if(grid){
            vec3 n=normalize(loc);
            vec2 uv=vec2(atan(n.z,n.x),asin(n.y))*3.81971863;
            vec2 line=abs(fract(uv+.5)-.5)/max(fwidth(uv),vec2(.0001));
            col=mix(col,vec3(.76,.92,1.),.29*(1.-smoothstep(.15,.95,min(line.x,line.y))));
          }
          gl_FragColor=vec4(col,1.);
        }`,
        }),
      );
      this.drainage.add(map);
    }
    release(this.rivers);
    release(this.air);
    const gusts: number[] = [],
      phases: number[] = [],
      rain: number[] = [];
    // Symbolize subpixel channels by discharge. Never interpolate flow
    // across a whole drainage triangle, which paints false parallel banks.
    const bins: number[][] = [[], [], [], []];
    for (let i = 0; i < d.rivers.length; i += 8) {
      const q = d.rivers[i + 3];
      const path = bins[q < 2500 ? 0 : q < 6000 ? 1 : q < 15000 ? 2 : 3];
      for (const k of [0, 4])
        for (let c = 0; c < 3; c++) path.push(d.rivers[i + k + c] * 1.0006);
    }
    bins.forEach((path, i) => {
      if (!path.length) return;
      const flow = new LineSegments2(
        new LineSegmentsGeometry().setPositions(path),
        new LineMaterial({
          color: 0x63def5,
          linewidth: [1.2, 1.85, 2.65, 3.8][i],
          transparent: true,
          opacity: 0.92,
          depthWrite: false,
        }),
      );
      flow.renderOrder = 8;
      this.rivers.add(flow);
    });
    for (let band = 0; band < 3; band++) {
      gusts.length = 0;
      phases.length = 0;
      for (
        let i = 0, j = 0;
        i < this.points.length / 3;
        i += this.points.length > 50000 ? 59 : 7, j++
      ) {
        const p = this.at(i),
          v = new T.Vector3().fromArray(d.winds, 9 * j + band * 3);
        for (let k = 0; k < 8; k++) {
          gusts.push(
            ...p
              .clone()
              .addScaledVector(v, k * 0.004)
              .normalize()
              .multiplyScalar(1.015 + band * 0.003)
              .toArray(),
          );
          phases.push(i * 0.127 + k * 0.07);
        }
        if (band === 0 && d.climate[16 * i + 1] > 1300)
          rain.push(
            ...p.clone().multiplyScalar(1.014).toArray(),
            ...p.clone().multiplyScalar(1.001).toArray(),
          );
      }
      const g = new T.BufferGeometry();
      g.setAttribute("position", new T.Float32BufferAttribute(gusts, 3));
      g.setAttribute("phase", new T.Float32BufferAttribute(phases, 1));
      const winds = new T.Points(
        g,
        new T.ShaderMaterial({
          uniforms: this.u,
          transparent: true,
          depthWrite: false,
          vertexShader: `attribute float phase;uniform float clock;varying float a;void main(){a=pow(fract(phase-clock*.64),3.);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_PointSize=1.65;}`,
          fragmentShader: `varying float a;void main(){gl_FragColor=vec4(${[".72,.99,.97", "1.,.75,.28", ".85,.59,1."][band]},a);}`,
        }),
      );
      winds.renderOrder = 13;
      this.air.add(winds);
    }
    const rains = new T.BufferGeometry();
    rains.setAttribute("position", new T.Float32BufferAttribute(rain, 3));
    const showers = new T.LineSegments(
      rains,
      new T.LineBasicMaterial({
        color: 0x8edeff,
        transparent: true,
        opacity: 0.75,
      }),
    );
    showers.renderOrder = 11;
    this.air.add(showers);
  }
  at(i: number) {
    return new T.Vector3().fromArray(this.points, i * 3);
  }
  private updateStrikes(ageMyr: number, totalMyr: number) {
    this.impactCount = 0;
    this.u.shock.value = 0;
    let last: (typeof this.strikes)[number] | undefined;
    for (const strike of this.strikes) {
      const t = strike.time_myr ?? strike.at;
      if (t > ageMyr) break;
      this.impactCount++;
      last = strike;
    }
    if (last && this.points.length) {
      const t = last.time_myr ?? last.at;
      const dt = ageMyr - t;
      const window = Math.max(8, totalMyr * 0.015);
      if (dt >= 0 && dt <= window) {
        const v = this.at(last.point);
        this.u.impact.value.set(v.x, v.y, v.z, last.radius);
        this.u.shock.value = Math.max(0, 1 - dt / window);
      }
    }
  }
  setTime(t: number) {
    const len = this.frames.length;
    if (!len) return;
    const totalMyr = this.frames[len - 1].year;
    const age = T.MathUtils.clamp(t, 0, 1) * totalMyr;
    this.liveAgeMyr = age;
    const found = this.frames.findIndex((f) => f.year >= age);
    const high = found < 0 ? len - 1 : Math.max(0, found);
    const low = Math.max(0, high - 1);
    const a = this.frames[low],
      b = this.frames[high];
    if (!a.data.length || !b.data.length) {
      this.archive?.seek(low);
      this.archive?.seek(high);
      return;
    }
    const root = document.getElementById("viewport")!;
    root.dataset.decoded = String(t);
    if (this.archive) {
      root.dataset.resident = String(this.archive.bytes);
      if (t < 1 && this.climateReady)
        this.archive.seek(Math.min(len - 1, high + 2));
    }
    const f =
      high === low
        ? 0
        : T.MathUtils.clamp(
            (age - a.year) / Math.max(0.00001, b.year - a.year),
            0,
            1,
          );
    const lerp = (x: number, y: number) => x + (y - x) * f;
    this.u.timeMix.value = f;
    this.u.thermalMix.value = f;

    this.liveMelt = lerp(a.budget.melt_frac ?? 0, b.budget.melt_frac ?? 0);
    this.liveLiquid = lerp(a.budget.liquid_frac ?? 1, b.budget.liquid_frac ?? 1);
    this.liveCore = lerp(
      a.budget.core_progress ?? 1,
      b.budget.core_progress ?? 1,
    );
    this.liveMobility = lerp(
      a.budget.plate_mobility ?? 1,
      b.budget.plate_mobility ?? 1,
    );
    this.liveTemp = lerp(
      a.budget.surface_temp_c ?? a.budget.mean_temp_c,
      b.budget.surface_temp_c ?? b.budget.mean_temp_c,
    );
    const steamA =
      a.budget.total_m3 > 0 ? (a.budget.steam_m3 ?? 0) / a.budget.total_m3 : 0;
    const steamB =
      b.budget.total_m3 > 0 ? (b.budget.steam_m3 ?? 0) / b.budget.total_m3 : 0;
    this.liveSteamFrac = lerp(steamA, steamB);
    this.liveRegime = f < 0.5 ? (a.budget.regime ?? 3) : (b.budget.regime ?? 3);

    this.u.molten.value = this.liveMelt > 0.002 ? this.liveMelt : -1;
    this.u.solid.value = 1 - T.MathUtils.smoothstep(this.liveMelt, 0.02, 0.85);
    if (this.constants?.outer_core) {
      this.u.outerCore.value =
        this.constants.outer_core * (0.45 + 0.55 * this.liveCore);
    }
    this.updateStrikes(age, totalMyr);

    const key =
      low + "-" + high + "-" + this.mode + "-" + this.u.layer.value;
    const u = this.u;
    if (key === this.last) return;
    for (const [texture, frame] of [
      [u.climateA.value, a],
      [u.climateB.value, b],
    ] as const) {
      texture.image.data.set(frame.budget.environment);
      texture.needsUpdate = true;
    }
    if (this.mode) {
      const upload = (map: T.Data3DTexture, bytes: ArrayLike<number>) => {
        (map.image.data as Uint8Array).set(bytes);
        map.needsUpdate = true;
      };
      upload(u.thermalA.value, a.budget.mantle);
      upload(u.thermalB.value, b.budget.mantle);
    }
    this.last = key;
    for (const [name, frame] of [
      ["eraA", a],
      ["eraB", b],
    ] as const) {
      const attr = this.surface.getAttribute(name),
        v = frame.data;
      for (let i = 0, k = 0; i < attr.count; i++, k += 6) {
        const slab = v[k + 4] >> 6 === 2 ? (v[k + 4] & 63) / 63 : 0;
        attr.setXYZW(
          i,
          ((v[k] | (v[k + 1] << 8)) << 16) >> 16,
          v[k + 2],
          v[k + 3],
          slab,
        );
      }
      attr.needsUpdate = true;
      this.refined?.refresh(name);
    }
    if (this.u.layer.value === 8) {
      const ages = this.surface.getAttribute("ages");
      for (let i = 0, k = 5; i < ages.count; i++, k += 6)
        ages.setXY(i, a.data[k] * 5, b.data[k] * 5);
      ages.needsUpdate = true;
      this.refined?.refresh("ages");
    }
    if (this.u.layer.value === 2 && this.liveMobility >= 0.08) this.arrows(b);
    if (this.mode) {
      this.curtains(a.data, b.data);
      // The modeled vent stays fixed. Use local plate motion to illustrate
      // shear of its conduit, with zero displacement at both ends.
      for (const pipe of this.conduits) {
        pipe.phase.set(
          a.budget.vent_phase?.[pipe.source] ?? 0,
          b.budget.vent_phase?.[pipe.source] ?? 0,
        );
        const p = this.at(pipe.point);
        for (const [frame, delta] of [
          [a, pipe.a],
          [b, pipe.b],
        ] as const) {
          const pole = frame.budget.poles[frame.data[6 * pipe.point + 3]];
          delta.set(0, 0, 0);
          if (pole && this.liveMobility >= 0.05)
            delta
              .fromArray(pole)
              .cross(p)
              .multiplyScalar(15 * frame.budget.spin_per_myr)
              .clampLength(0, 0.1);
        }
      }
    }
  }
  setMode(mode: number, camera: T.Camera, axes?: number[][]) {
    this.mode = mode;
    this.last = "";
    if (mode === 2) {
      if (axes) this.section.orient(camera, axes);
      else this.section.reset(camera);
    }
  }
  // Sample the active label and its Euler pole. Arrow length represents
  // 10 Myr of instantaneous tangent velocity, not a future position.
  private arrows(frame: (typeof this.frames)[number]) {
    release(this.motion);
    this.meanSpeed = 0;
    if (!frame.budget.spin_per_myr || !frame.budget.poles) return;
    let sum = 0,
      samples = 0;
    const points: number[] = [];
    for (let i = 0; i < this.points.length / 3; i += 397) {
      const pole = frame.budget.poles[frame.data[6 * i + 3]];
      if (!pole) continue;
      const p = this.at(i),
        v = new T.Vector3()
          .fromArray(pole)
          .cross(p)
          .multiplyScalar(10 * frame.budget.spin_per_myr);
      // Include slow samples even when their arrows would be subpixel.
      const distance = v.length();
      sum += distance;
      samples++;
      if (distance < 0.006) continue;
      const q = p.clone().add(v).normalize(),
        side = p.clone().cross(v).multiplyScalar(0.19);
      const base = q.clone().addScaledVector(v, -0.32);
      for (const x of [p, q, q, base.clone().add(side), q, base.sub(side)])
        points.push(...x.normalize().multiplyScalar(1.005).toArray());
    }
    // 10 Myr vectors in radii → km/Myr, numerically equal to mm/yr.
    this.meanSpeed =
      (sum * this.constants.radius_km) / (10 * Math.max(samples, 1));
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute(points, 3));
    const lines = new T.LineSegments(
      geometry,
      new T.LineBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
      }),
    );
    lines.renderOrder = 10;
    this.motion.add(lines);
  }
  buildInterior() {
    release(this.interior);
    const c = this.constants;
    this.conduits = [];
    // Shells, tubes and the surface share the same clipping predicate.
    const add = (
      mesh: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>,
      pipe?: { a: T.Vector3; b: T.Vector3; phase: T.Vector2 },
    ) => {
      mesh.material.customProgramCacheKey = () => (pipe ? "conduit" : "shell");
      mesh.material.onBeforeCompile = (shader) => {
        for (const key of [
          "cut",
          "wedge",
          "wideCut",
          "impact",
          "shock",
          "molten",
          "timeMix",
          "thermalA",
          "thermalB",
          "thermalMix",
          "outerCore",
        ])
          shader.uniforms[key] = this.u[key];
        if (pipe) {
          shader.uniforms.plumeCycle = { value: pipe.phase };
          shader.uniforms.driftA = { value: pipe.a };
          shader.uniforms.driftB = { value: pipe.b };
        }
        shader.vertexShader =
          "varying vec3 localPt;\n" +
          (pipe
            ? "uniform vec3 driftA,driftB; uniform float timeMix; varying float heightAlong;\n"
            : "") +
          shader.vertexShader.replace(
            "#include <begin_vertex>",
            "#include <begin_vertex>\n" +
              (pipe
                ? "heightAlong=uv.x; transformed+=mix(driftA,driftB,timeMix)*sin(3.14159265*uv.x);"
                : "") +
              "localPt=transformed;",
          );
        shader.fragmentShader =
          "varying vec3 localPt;uniform bool cut;uniform vec4 impact;uniform float molten,shock;\n" +
          (pipe
            ? "uniform vec2 plumeCycle; varying float heightAlong;\n"
            : "") +
          cutShader +
          mantleShader +
          shader.fragmentShader
            .replace(
              "#include <clipping_planes_fragment>",
              "#include <clipping_planes_fragment>\nif(cut && removed(localPt))discard;",
            )
            .replace(
              "#include <opaque_fragment>",
              (pipe
                ? // Interpolate each source's cumulative cycle count across keyframes.
                  `float front=pow(.5+.5*cos(6.2831853*(heightAlong-mix(plumeCycle.x,plumeCycle.y,timeMix))),6.);
            outgoingLight=mix(outgoingLight*.63,vec3(1.,.96,.55),front);
            diffuseColor.a*=molten>=0.?0.:.45+.55*front;`
                : `outgoingLight=mantleColor(localPt,outgoingLight);if(molten>=0. && length(localPt)>.62){
              float d=distance(normalize(localPt),impact.xyz)/max(.001,impact.w);
              outgoingLight+=vec3(.63,.39,.09)*(molten+shock*exp(-d*d));
            }`) + "\n#include <opaque_fragment>",
            );
      };
      this.interior.add(mesh);
    };
    for (const [r, color] of [
      [c.inner_core, 0xffefac],
      [c.outer_core, 0xff8b26],
      [1 - this.u.transition.value, 0xe04417],
    ]) {
      const m = new T.Mesh(
        new T.SphereGeometry(r, 80, 54),
        new T.MeshBasicMaterial({
          color,
          transparent: true,
          depthWrite: false,
        }),
      );
      m.renderOrder = this.interior.children.length + 1;
      add(m);
    }
    for (let i = 0; i < this.plumes.length; i += 3) {
      const p = new T.Vector3().fromArray(this.plumes, i),
        k = new T.Vector3().crossVectors(p, new T.Vector3(0, 1, 0)).normalize();
      // Each plume comes directly from a vertex of the plate mesh.
      let point = 0;
      while (
        point < this.points.length &&
        (this.points[point] !== p.x ||
          this.points[point + 1] !== p.y ||
          this.points[point + 2] !== p.z)
      )
        point += 3;
      if (point === this.points.length) continue;
      const pipe = {
        point: point / 3,
        source: i / 3,
        phase: new T.Vector2(),
        a: new T.Vector3(),
        b: new T.Vector3(),
      };
      this.conduits.push(pipe);
      const arc = new T.CatmullRomCurve3([
        p.clone().multiplyScalar(c.outer_core),
        p.clone().multiplyScalar(0.7).addScaledVector(k, 0.042),
        p.clone().multiplyScalar(0.96),
      ]);
      for (const [size, alpha] of [
        [0.013, 0.84],
        [0.032, 0.19],
      ]) {
        const m = new T.Mesh(
          new T.TubeGeometry(arc, 16, size, 7, false),
          new T.MeshBasicMaterial({
            color: 0xffb33e,
            transparent: true,
            opacity: alpha,
            blending: T.AdditiveBlending,
            depthWrite: false,
          }),
        );
        m.renderOrder = 4;
        add(m, pipe);
      }
    }
  }
  curtains(a: Uint8Array, b: Uint8Array) {
    release(this.slabs);
    const idx = this.surface.index!.array,
      pos: number[] = [],
      values: number[] = [];
    const direction = new Map<number, T.Vector3>();
    for (let i = 0; i < idx.length; i += 3) {
      for (let j = 0; j < 3; j++) {
        const x = idx[i + j],
          y = idx[i + ((j + 1) % 3)];
        if (b[x * 6 + 4] >> 6 !== 2 || b[x * 6 + 3] === b[y * 6 + 3]) continue;
        if (!direction.has(x)) direction.set(x, new T.Vector3());
        direction.get(x)!.add(this.at(y).sub(this.at(x)));
      }
    }
    const extent = (v: Uint8Array, i: number) =>
      v[i * 6 + 4] >> 6 == 2 ? (v[i * 6 + 4] & 63) / 63 : 0;
    // Build the sparse trench graph once per pair of keyframes. Average
    // dip, length and position along the arc without joining separate plates.
    const edges: [number, number][] = [];
    for (let i = 0; i < idx.length; i += 3)
      for (let j = 0; j < 3; j++) {
        const x = idx[i + j],
          y = idx[i + ((j + 1) % 3)];
        if (
          x < y &&
          direction.has(x) &&
          direction.has(y) &&
          b[x * 6 + 3] === b[y * 6 + 3]
        )
          edges.push([x, y]);
      }
    const heights = new Map<number, T.Vector3>(),
      positions = new Map<number, T.Vector3>();
    for (const [id, d] of direction) {
      d.normalize();
      heights.set(
        id,
        new T.Vector3(
          extent(a, id),
          extent(b, id),
          Math.min(45, b[id * 6 + 5] * 0.86),
        ),
      );
      positions.set(id, this.at(id));
    }
    for (const field of [direction, heights, positions]) {
      for (let iteration = 0; iteration < 5; iteration++) {
        const smooth = new Map<number, T.Vector3>();
        const count = new Map<number, number>();
        for (const [id, d] of field) {
          smooth.set(id, d.clone());
          count.set(id, 1);
        }
        for (const [x, y] of edges) {
          smooth.get(x)!.add(field.get(y)!);
          smooth.get(y)!.add(field.get(x)!);
          count.set(x, count.get(x)! + 1);
          count.set(y, count.get(y)! + 1);
        }
        for (const [id, d] of smooth)
          field.set(
            id,
            field === heights ? d.divideScalar(count.get(id)!) : d.normalize(),
          );
      }
    }
    for (const [x, y] of edges) {
      const p = positions.get(x)!,
        q = positions.get(y)!;
      for (let l = 0; l < 4; l++)
        for (const [id, t] of [
          [x, l],
          [y, l],
          [x, l + 1],
          [y, l],
          [y, l + 1],
          [x, l + 1],
        ]) {
          const dip = ((25 + heights.get(id)!.z) * Math.PI) / 180;
          pos.push(...(id === x ? p : q).toArray());
          values.push(
            heights.get(id)!.x,
            heights.get(id)!.y,
            t / 4,
            Math.tan(dip),
            ...direction.get(id)!.normalize().toArray(),
          );
        }
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
    const v = new T.InterleavedBuffer(new Float32Array(values), 7);
    g.setAttribute("slab", new T.InterleavedBufferAttribute(v, 4, 0));
    g.setAttribute("dir", new T.InterleavedBufferAttribute(v, 3, 4));
    const m = new T.Mesh(
      g,
      new T.ShaderMaterial({
        uniforms: this.u,
        side: T.DoubleSide,
        transparent: true,
        depthWrite: false,
        vertexShader: `attribute vec4 slab;attribute vec3 dir;uniform float timeMix,transition;varying float a;varying vec3 pt;void main(){float d=mix(slab.x,slab.y,timeMix)*slab.z*transition;a=slab.z;vec3 p=normalize(position+dir*d*(1.-d)*.55/slab.w)*(.99-d);pt=p;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}`,
        fragmentShader: `varying vec3 pt;uniform bool cut;${cutShader}varying float a;void main(){if(cut && removed(pt))discard;gl_FragColor=vec4(.07,.38+.42*a,1.,.47+.28*a);}`,
      }),
    );
    m.renderOrder = 5;
    this.slabs.add(m);
  }
  update(time: number, t: number, step: number) {
    const x = this.u,
      inside = this.mode === 1,
      weather = step === 2;
    x.clock.value = time;
    const before = this.last;
    const span = (this.frames.at(-1)?.year ?? 0) * 1e6;
    this.setTime(
      weather && span ? Math.max(0, 1 - this.beforeYears / span) : t,
    );
    x.geologic.value =
      !this.climateReady
        ? 1
        : T.MathUtils.smoothstep(this.beforeYears, 1e6, 6e6);
    x.ice.value = weather
      ? 1 - t
      : this.beforeYears <= 1e6
        ? this.iceAt(this.beforeYears)
        : 0;
    x.lowstand.value =
      this.previewSea +
      (x.ice.value > 0 ? (this.budget(2, 1 - x.ice.value)?.level ?? 0) : 0);
    const living = step === 7 ? this.livingClimate : undefined;
    if (living) {
      x.ice.value = living.ice;
      x.lowstand.value = living.level;
    }
    x.cut.value = this.mode === 2;
    x.wideCut.value = this.section.wide;
    const steamBoost =
      this.liveSteamFrac *
      (1 - T.MathUtils.smoothstep(this.liveMelt, 0.35, 0.85));
    x.clouds.value = this.clouds
      ? inside
        ? this.opacity[0]
        : weather
          ? 0.58
          : 0.42
      : 0;
    x.clouds.value = living?.thematic
      ? 0
      : Math.min(1, x.clouds.value * x.solid.value + steamBoost * 0.52);
    this.interior.visible = this.slabs.visible = inside || x.cut.value;
    this.section.walls.visible = x.cut.value;
    this.motion.visible =
      step === 1 &&
      this.vectors &&
      x.layer.value === 2 &&
      !x.cut.value &&
      this.liveMobility >= 0.08;
    this.rivers.visible = weather && x.water.value && !x.dryWorld.value;
    this.drainage.visible =
      weather && x.layer.value === 7 && this.nodes.length > 0;
    this.lakes.visible =
      x.geologic.value === 0 && x.water.value && !x.dryWorld.value;
    this.air.visible = weather;
    this.air.children.forEach(
      (v, i) =>
        (v.visible =
          i === 3 ? this.rain : this.wind && !!(this.windBands & (1 << i))),
    );
    if (this.cycle.length) {
      const k = x.ice.value * 11,
        start = Math.min(10, Math.floor(k));
      x.iceMix.value = k - start;
      if (this.prevIce !== start) {
        this.prevIce = start;
        const attr = this.surface.getAttribute("advances"),
          n = attr.count;
        for (let i = 0; i < n; i++)
          attr.setXY(
            i,
            this.cycle[start * n + i],
            this.cycle[(start + 1) * n + i],
          );
        attr.needsUpdate = true;
        this.refined?.refresh("advances");
      }
    }
    const oceanAlpha = Math.min(1, this.liveLiquid * 2.5);
    this.shells.forEach((m, i) => {
      m.visible =
        i === 0 ||
        (i === 1 &&
          this.liveLiquid > 0.002 &&
          x.water.value &&
          (!x.dryWorld.value || !!this.previewSea)) ||
        (i === 2 && inside) ||
        ((weather ? i >= 3 : i === 4) &&
          !x.dryWorld.value &&
          x.clouds.value > 0 &&
          this.climateReady &&
          x.layer.value === 0);
      if (
        this.drainage.visible ||
        (i === 1 && [2, 3, 4, 5, 6, 8].includes(x.layer.value))
      )
        m.visible = false;
      m.material.uniforms.opacity.value =
        (inside ? this.opacity[1] : 1) * (i === 1 ? oceanAlpha : 1);
    });
    if (this.interior.children.length) {
      for (const i of [1, 2])
        (
          (this.interior.children[i] as T.Mesh).material as T.MeshBasicMaterial
        ).opacity = this.opacity[4 - i];
    }
    if (x.cut.value)
      this.section.update(
        this.surface,
        this.constants,
        this.u,
        before !== this.last,
      );
  }
}
