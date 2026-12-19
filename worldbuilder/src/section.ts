import * as T from "three";
import { release } from "./shared";

// The normals pivot about planet-fixed diameters. At ±30° the three
// half-spaces still enclose an opening, with a common vertex at the origin.
export class Section {
  readonly walls = new T.Group();
  readonly axes: T.Vector3[] = [];
  readonly angles = new T.Vector3();
  readonly rest: T.Vector3[] = [];
  readonly hinges: T.Vector3[] = [];
  readonly edges: T.Vector3[] = [];
  readonly basis = new T.Matrix3();
  readonly highlight = { value: -1 };
  readonly strength = { value: 0.76 };
  private adjacency?: Int32Array;
  private source?: T.BufferGeometry;
  private dirty = true;

  orient(camera: T.Camera, saved?: number[][]) {
    const dir = camera.position.clone().normalize();
    const right = new T.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const up = new T.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    const tilt = new T.Quaternion()
      .setFromAxisAngle(up, 0.15)
      .multiply(new T.Quaternion().setFromAxisAngle(right, -0.09));
    this.rest.length = 0;
    for (let i = 0; i < 3; i++) {
      const a = (i * 2 * Math.PI) / 3 + 0.48;
      this.rest.push(
        saved
          ? new T.Vector3().fromArray(saved[i])
          : dir
              .clone()
              .addScaledVector(right, Math.SQRT2 * Math.cos(a))
              .addScaledVector(up, Math.SQRT2 * Math.sin(a))
              .normalize()
              .applyQuaternion(tilt),
      );
    }
    for (let i = 0; i < 3; i++) {
      const bisector = this.rest[(i + 1) % 3]
        .clone()
        .add(this.rest[(i + 2) % 3])
        .normalize();
      this.hinges[i] = bisector.cross(this.rest[i]).normalize();
    }
    this.rebuild();
  }
  rotate(i: number, degrees: number) {
    this.angles.setComponent(i, T.MathUtils.clamp(degrees, -30, 30));
    this.rebuild();
  }
  private rebuild() {
    this.axes.length = 0;
    for (const [i, n] of this.rest.entries())
      this.axes.push(
        n
          .clone()
          .applyAxisAngle(
            this.hinges[i],
            T.MathUtils.degToRad(this.angles.getComponent(i)),
          ),
      );
    // Intersect each pair of planes. The third normal chooses the ray.
    for (let i = 0; i < 3; i++) {
      const edge = this.axes[(i + 1) % 3]
        .clone()
        .cross(this.axes[(i + 2) % 3])
        .normalize();
      this.edges[i] = edge.dot(this.axes[i]) < 0 ? edge.negate() : edge;
    }
    this.basis.fromArray(this.axes.flatMap((v) => v.toArray())).transpose();
    this.dirty = true;
  }
  // The near sphere must be open. The first face the ray reaches after
  // entering is the one the pointer can push, even after orbiting.
  hit(ray: T.Ray) {
    if (!this.walls.visible || !this.axes.length) return;
    const entry = ray.intersectSphere(
      new T.Sphere(new T.Vector3(), 1),
      new T.Vector3(),
    );
    if (!entry) return;
    let distance = Infinity,
      index = -1;
    for (const [i, n] of this.axes.entries()) {
      const gap = entry.dot(n);
      if (gap < 0) return;
      const speed = -ray.direction.dot(n);
      if (speed > 0 && gap / speed < distance) {
        index = i;
        distance = gap / speed;
      }
    }
    if (index < 0) return;
    const point = entry.addScaledVector(ray.direction, distance);
    if (point.lengthSq() <= 1.00001) return { index, point };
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
            fragmentShader: `varying vec3 pt;varying vec2 f;uniform vec2 core;
          uniform float transition,strength;uniform int face,hoveredFace;
          void main(){
            float r=length(pt);
            vec3 col=mix(vec3(.84,.24,.065),vec3(.29,.067,.04),r);
            if(r>1.-transition)col=vec3(.74,.31,.15);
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
