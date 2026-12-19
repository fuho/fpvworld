import * as T from "three";
import { release } from "./shared";

// A spherical triangle grows through a hemisphere into the complement
// of a small triangle. Three rim rays remain defined even at 90 degrees,
// where the three wall planes coincide and cross products would vanish.
const minimum = 15;
const octant = T.MathUtils.radToDeg(Math.acos(1 / Math.sqrt(3)));
export const cutShader = `
uniform bool wideCut;
uniform mat3 wedge;
bool removed(vec3 p) {
  bvec3 side = greaterThan(wedge * p, vec3(0.));
  return wideCut ? any(side) : all(side);
}`;

// Full 3D potential-temperature anomalies, sampled at the actual depth
// and longitude of each fragment on the rotating cut.
export const mantleShader = `
uniform highp sampler3D thermalA,thermalB;
uniform float timeMix,thermalMix,outerCore;
vec3 mantleColor(vec3 pt,vec3 base){
  float r=length(pt);
  if(r<=outerCore||r>.993)return base;
  vec3 p=pt/r;
  vec3 uvw=vec3(.5+atan(-p.z,p.x)/6.2831853,.5+asin(clamp(p.y,-1.,1.))/3.14159265,
      ((r-outerCore)/(1.-outerCore)*12.-.5)/11.);
  float heat=mix(texture(thermalA,uvw).r,texture(thermalB,uvw).r,thermalMix)-.502;
  vec3 tint=heat<0.?vec3(.08,.38,.72):vec3(1.,.79,.24);
  return mix(base,tint,smoothstep(.00,.38,abs(heat)));
}`;
export class Section {
  readonly walls = new T.Group();
  readonly axes: T.Vector3[] = [];
  readonly edges: T.Vector3[] = [];
  readonly basis = new T.Matrix3();
  readonly highlight = { value: -1 };
  readonly strength = { value: 0.76 };
  readonly direction = new T.Vector3();
  readonly tangent = new T.Vector3();
  private spokes: T.Vector3[] = [];
  follow = true;
  opening = octant;
  private adjacency?: Int32Array;
  private source?: T.BufferGeometry;
  private dirty = true;

  get wide() {
    return this.opening > 90;
  }
  reset(camera: T.Camera) {
    this.setOpening(octant);
    this.orient(camera);
  }
  orient(camera: T.Camera, saved?: number[][]) {
    const dir = saved
      ? new T.Vector3().fromArray(saved[0]).normalize()
      : camera.position.clone().normalize();
    const t = saved
      ? new T.Vector3().fromArray(saved[1])
      : new T.Vector3(Math.cos(0.48), Math.sin(0.48), 0).applyQuaternion(
          camera.quaternion,
        );
    t.addScaledVector(dir, -t.dot(dir)).normalize();
    if (
      this.direction.distanceToSquared(dir) < 1e-16 &&
      this.tangent.distanceToSquared(t) < 1e-16 &&
      !saved
    ) {
      return;
    }
    this.direction.copy(dir);
    this.tangent.copy(t);
    this.spokes = [0, 1, 2].map((i) =>
      t.clone().applyAxisAngle(dir, (i * 2 * Math.PI) / 3),
    );
    this.rebuild();
  }
  setOpening(value: number) {
    this.opening = T.MathUtils.clamp(value, minimum, 180 - minimum);
    this.rebuild();
  }
  private rebuild() {
    const a = T.MathUtils.degToRad(this.opening);
    const c = Math.cos(a),
      s = Math.sin(a);
    for (const [i, t] of this.spokes.entries()) {
      this.edges[i] = this.direction
        .clone()
        .multiplyScalar(c)
        .addScaledVector(t, s);
      this.axes[i] = this.direction
        .clone()
        .multiplyScalar(0.5 * s)
        .addScaledVector(t, c)
        .normalize();
    }
    this.basis.fromArray(this.axes.flatMap((v) => v.toArray())).transpose();
    this.dirty = true;
  }
  removed(point: T.Vector3) {
    const positive = (axis: T.Vector3) => axis.dot(point) > 0;
    return this.wide ? this.axes.some(positive) : this.axes.every(positive);
  }
  hit(ray: T.Ray) {
    if (!this.walls.visible || !this.axes.length) return;
    const entry = ray.intersectSphere(
      new T.Sphere(new T.Vector3(), 1),
      new T.Vector3(),
    );
    if (!entry || !this.removed(entry)) return;
    let distance = Infinity;
    let hit;
    for (const [i, n] of this.axes.entries()) {
      const rate = -ray.direction.dot(n);
      if (rate <= 1e-9) continue;
      const d = entry.dot(n) / rate;
      if (d < 0 || d >= distance) continue;
      const point = entry.clone().addScaledVector(ray.direction, d);
      if (point.lengthSq() > 1.00001) continue;
      // This sector lies between the two spokes opposite the ith one.
      const along = this.spokes[i].dot(point);
      if (this.spokes.some((t) => t.dot(point) < along - 1e-8)) continue;
      distance = d;
      hit = { index: i, point };
    }
    return hit;
  }
  // Walk the convex icosphere from the previous spoke rather than scanning
  // all 163,842 vertices for each point during a drag.
  private nearest(p: T.Vector3, id: number) {
    const pos = this.source!.getAttribute("position");
    const dot = (k: number) =>
      p.x * pos.getX(k) + p.y * pos.getY(k) + p.z * pos.getZ(k);
    let score = dot(id);
    while (true) {
      const last = id;
      for (let j = last * 6; j < last * 6 + 6; j++) {
        const k = this.adjacency![j];
        if (k < 0) break;
        const s = dot(k);
        if (s > score) {
          id = k;
          score = s;
        }
      }
      if (id === last) return id;
    }
  }
  update(
    surface: T.BufferGeometry,
    constants: any,
    u: Record<string, T.IUniform>,
    framesChanged: boolean,
  ) {
    if (!surface.index || !this.axes.length) return;
    const steps = 192;
    if (this.source !== surface) {
      this.source = surface;
      const near = (this.adjacency = new Int32Array(
        surface.getAttribute("position").count * 6,
      ).fill(-1));
      const idx = surface.index.array;
      for (let i = 0; i < idx.length; i += 3)
        for (let k = 0; k < 3; k++) {
          const a = idx[i + k],
            b = idx[i + ((k + 1) % 3)];
          for (let j = a * 6; j < a * 6 + 6; j++)
            if (near[j] === -1) {
              near[j] = b;
              break;
            }
        }
      release(this.walls);
      for (let j = 0; j < 3; j++) {
        const g = new T.BufferGeometry(),
          faces: number[] = [];
        g.userData.ids = new Uint32Array(steps + 1);
        for (let i = 0; i < steps * 2; i += 2)
          faces.push(i, i + 1, i + 3, i, i + 3, i + 2);
        g.setIndex(faces);
        for (const [name, n] of [
          ["position", 3],
          ["profile", 4],
        ] as const)
          g.setAttribute(
            name,
            new T.BufferAttribute(new Float32Array((steps + 1) * 2 * n), n),
          );
        const wall = new T.Mesh(
          g,
          new T.ShaderMaterial({
            uniforms: {
              ...u,
              face: { value: j },
              hoveredFace: this.highlight,
              strength: this.strength,
              core: {
                value: new T.Vector2(
                  constants.inner_core,
                  constants.outer_core,
                ),
              },
            },
            side: T.DoubleSide,
            transparent: true,
            depthWrite: true,
            vertexShader: `attribute vec4 profile; varying vec3 pt; varying vec2 f; uniform float timeMix;
          void main(){pt=position; f=mix(profile.xy,profile.zw,timeMix);
            gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
            fragmentShader:
              mantleShader +
              `varying vec3 pt;varying vec2 f;uniform vec2 core;
          uniform float transition,strength;uniform int face,hoveredFace;
          void main(){
            float r=length(pt);
            vec3 col=mix(vec3(.84,.24,.065),vec3(.29,.067,.04),r);
            if(r>1.-transition)col=vec3(.74,.31,.15);
            col=mantleColor(pt,col);
            if(r>1.-f.y*transition && f.y>0.)col=vec3(.12,.56,.88);
            if(r>1.-f.x*.0009)col=vec3(.32,.23,.18);
            if(r<core.y)col=vec3(1.,.53,.1)+.27*(1.-r/core.y);
            if(r<core.x)col=vec3(1.,.94,.69);
            col+=.13*exp(-abs(r-core.y)*160.)+.12*exp(-abs(r-core.x)*160.);
            col*=face==0?1.06:face==1?.84:.68;
            if(face==hoveredFace)col+=vec3(.05,.13,.14);
            gl_FragColor=vec4(col,strength);
          }`,
          }),
        );
        wall.frustumCulled = false;
        wall.renderOrder = 5.5;
        this.walls.add(wall);
      }
      this.dirty = true;
    }
    if (!this.dirty && !framesChanged) return;
    const a = surface.getAttribute("eraA"),
      b = surface.getAttribute("eraB");
    this.walls.children.forEach((mesh, j) => {
      const g = (mesh as T.Mesh).geometry,
        attr = g.getAttribute("profile"),
        points = g.getAttribute("position");
      const ids = g.userData.ids;
      for (let i = 0; i <= steps; i++) {
        if (this.dirty) {
          const rim = this.edges[(j + 1) % 3]
            .clone()
            .lerp(this.edges[(j + 2) % 3], i / steps)
            .normalize();
          ids[i] = this.nearest(rim, i ? ids[i - 1] : ids[0]);
          points.setXYZ(2 * i, 0, 0, 0);
          points.setXYZ(2 * i + 1, rim.x, rim.y, rim.z);
        }
        const id = ids[i];
        for (const k of [2 * i, 2 * i + 1])
          attr.setXYZW(k, a.getY(id), a.getW(id), b.getY(id), b.getW(id));
      }
      attr.needsUpdate = true;
      if (this.dirty) points.needsUpdate = true;
    });
    this.dirty = false;
  }
}
