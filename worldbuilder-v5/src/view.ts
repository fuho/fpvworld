import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Globe } from "./globe";
import { Terrain } from "./terrain";
import { geo, ll } from "./shared";
export type Place = { center_lat: number; center_lon: number };
export type Area = Place & {
  width_m: number;
  height_m: number;
  heading_deg: number;
  output_resolution_m: number;
};
export const $ = <E extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as E;
const svg = (id: string) => document.getElementById(id)!;
const point = (p: Place) => geo(p.center_lat, p.center_lon);
function axes(p: Place) {
  const e = geo(0, p.center_lon + 90),
    n = point(p).cross(e);
  return [e, n];
}
function corner(p: Place, x: number, y: number, r: number) {
  const [e, n] = axes(p);
  return point(p)
    .multiplyScalar(r)
    .addScaledVector(e, x)
    .addScaledVector(n, y)
    .normalize();
}
const sizes = [0, 0, 0, 625000, 80000, 10000];
export const titleSize = (m: number) =>
  m >= 1000 ? Number((m / 1000).toFixed(2)) + " km" : m + " m";
export function domain(step: number, focus: Place[], e: Area): Area {
  if (step === 6) return { ...e };
  const width = sizes[step];
  return {
    ...focus[step],
    heading_deg: 0,
    width_m: width,
    height_m: width,
    output_resolution_m: width / 512,
  };
}
export class View {
  canvas = $<HTMLCanvasElement>("canvas");
  scene = new T.Scene();
  camera = new T.PerspectiveCamera(42, 1, 0.005, 120);
  renderer = new T.WebGLRenderer({
    canvas: this.canvas,
    antialias: true,
    alpha: true,
    powerPreference: "high-performance",
  });
  controls = new OrbitControls(this.camera, this.canvas);
  globe = new Globe();
  terrain = new Terrain();
  step = 1;
  water = true;
  cut = false;
  slice = 0.72;
  radius = 6389000;
  focus: Place[] = [];
  extract!: Area;
  drag = "";
  pointer = new T.Vector2();
  polygon: T.Vector2[] = [];
  handle = new T.Vector2();
  grip = new T.Vector2();
  onZoom = () => {};
  onSelect = (p: Place, heading?: number) => {};
  onSlice = (v: number) => {};
  notice = (s: string) => {};
  stars = new T.Group();
  constructor() {
    const c = this.controls;
    c.enableDamping = true;
    c.dampingFactor = 0.15;
    c.enablePan = false;
    c.rotateSpeed = 0.55;
    this.scene.add(this.globe.group, this.terrain.group, this.stars);
    let seed = 73;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 3; i++) {
      const g = new T.BufferGeometry(),
        pts: number[] = [];
      for (let j = 0; j < 8000 / (i + 1); j++) {
        const p = geo(
          (Math.asin(2 * random() - 1) * 180) / Math.PI,
          random() * 360,
        );
        pts.push(...p.multiplyScalar(40).toArray());
      }
      g.setAttribute("position", new T.Float32BufferAttribute(pts, 3));
      this.stars.add(
        new T.Points(
          g,
          new T.PointsMaterial({
            color: 0xb6d5f7,
            transparent: true,
            opacity: 0.23 + i * 0.11,
            size: 0.78 + i * 0.34,
            sizeAttenuation: false,
          }),
        ),
      );
    }
    const size = () => {
      const w = this.canvas.clientWidth,
        h = this.canvas.clientHeight;
      this.renderer.setPixelRatio(Math.min(1.65, devicePixelRatio));
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    };
    new ResizeObserver(size).observe(this.canvas);
    size();
    $("plus").onclick = () => this.zoom(0.76);
    $("minus").onclick = () => this.zoom(1.28);
    $("home").onclick = () => this.home();
    $("north").onclick = () => this.home();
    c.addEventListener("end", () => this.onZoom());
    this.canvas.addEventListener("pointerdown", (e) => this.down(e), true);
    this.canvas.addEventListener("pointermove", (e) => this.move(e));
    this.canvas.addEventListener("pointerup", (e) => this.up(e));
    this.canvas.addEventListener("pointercancel", () => {
      this.drag = "";
      c.enabled = true;
    });
    this.canvas.addEventListener("wheel", (e) => {
      if (
        e.deltaY < 0 &&
        this.step < 3 &&
        this.camera.position.length() < c.minDistance + 0.02
      )
        this.notice("Use Continental watershed for a closer view");
    });
  }
  zoom(factor: number) {
    const p = this.camera.position;
    if (
      this.step < 3 &&
      factor < 1 &&
      p.length() < this.controls.minDistance + 0.01
    )
      this.notice("Use Continental watershed for a closer view");
    p.sub(this.controls.target)
      .multiplyScalar(factor)
      .add(this.controls.target);
    this.controls.update();
    this.onZoom();
  }
  home() {
    const c = this.controls,
      orbit = this.step <= 2;
    c.minDistance = orbit
      ? 1 + 900000 / this.radius
      : this.step === 6
        ? 0.055
        : 0.32;
    c.enablePan = !orbit;
    c.screenSpacePanning = false;
    c.maxDistance = orbit ? 6.8 : 7;
    c.minPolarAngle = 0.02;
    c.maxPolarAngle = orbit ? Math.PI - 0.02 : Math.PI * 0.49;
    c.target.set(0, 0, 0);
    const v = orbit
      ? point(this.focus[3])
      : new T.Vector3(0.34, 0.98, 1.08).normalize();
    this.camera.position
      .copy(v)
      .multiplyScalar((orbit ? 3.28 : 3.37) / Math.min(1, this.camera.aspect));
    c.update();
    this.camera.updateMatrixWorld();
  }
  project(p: T.Vector3) {
    const a = p.clone().project(this.camera);
    return new T.Vector2(
      (a.x + 1) * this.canvas.clientWidth * 0.5,
      (1 - a.y) * this.canvas.clientHeight * 0.5,
    );
  }
  local(p: T.Vector3) {
    const d = this.terrain.domain,
      [e, n] = axes(d),
      k = this.radius / p.dot(point(d));
    return new T.Vector2(p.dot(e) * k, -p.dot(n) * k);
  }
  target() {
    return this.step === 5 ? this.extract : this.focus[this.step + 1];
  }
  coords(e: PointerEvent) {
    return new T.Vector2(e.offsetX, e.offsetY);
  }
  pick(v: T.Vector2) {
    const ray = new T.Raycaster();
    ray.setFromCamera(
      new T.Vector2(
        (v.x * 2) / this.canvas.clientWidth - 1,
        1 - (v.y * 2) / this.canvas.clientHeight,
      ),
      this.camera,
    );
    const p = new T.Vector3();
    if (this.step <= 2)
      return ray.ray.intersectSphere(new T.Sphere(new T.Vector3(), 1), p)
        ? ll(p)
        : null;
    if (!this.terrain.domain) return null;
    const d = this.terrain.domain,
      scale = this.terrain.u.scale.value;
    let h = 0;
    for (let i = 0; i < 5; i++) {
      if (!ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), -h), p))
        return null;
      h = this.terrain.height(0.5 + p.x / scale.x, 0.5 + p.z / scale.y);
    }
    if (Math.abs(p.x) > scale.x / 2 || Math.abs(p.z) > scale.y / 2) return null;
    return pointInArea(
      d,
      (p.x * d.width_m) / scale.x,
      (-p.z * d.height_m) / scale.y,
      this.radius,
    );
  }
  down(e: PointerEvent) {
    const v = this.coords(e);
    this.pointer = v;
    if (this.cut && this.step >= 3 && v.distanceTo(this.grip) < 17)
      this.drag = "slice";
    else if (
      this.step === 5 &&
      this.polygon.length &&
      v.distanceTo(this.handle) < 16
    )
      this.drag = "rotate";
    else if (this.polygon.length) {
      const center = this.polygon
        .reduce((s, p) => s.add(p), new T.Vector2())
        .multiplyScalar(0.25);
      const cross = this.polygon.map((p, i) =>
        p
          .clone()
          .sub(v)
          .cross(this.polygon[(i + 1) % 4].clone().sub(v)),
      );
      if (
        center.distanceTo(v) < 14 ||
        cross.every((x) => x >= 0) ||
        cross.every((x) => x <= 0)
      )
        this.drag = "move";
    }
    if (this.drag) {
      this.controls.enabled = false;
      this.canvas.setPointerCapture(e.pointerId);
      e.stopImmediatePropagation();
    }
  }
  move(e: PointerEvent) {
    const p = this.pick(this.coords(e));
    if (!p) return;
    $("location").textContent = format(p);
    if (!this.drag) return;
    if (this.drag === "rotate") {
      const v = this.local(point(p)).sub(this.local(point(this.extract)));
      this.onSelect(
        this.extract,
        (Math.round((Math.atan2(v.x, -v.y) * 1800) / Math.PI) / 10 + 360) % 360,
      );
    } else if (this.drag === "slice") {
      this.slice = T.MathUtils.clamp(
        this.local(point(p)).y / this.terrain.domain.height_m + 0.5,
        0.06,
        1,
      );
      this.onSlice(this.slice);
    } else this.onSelect(p);
  }
  up(e: PointerEvent) {
    if (
      !this.drag &&
      this.step >= 2 &&
      this.step <= 5 &&
      this.coords(e).distanceTo(this.pointer) < 4
    ) {
      const p = this.pick(this.pointer);
      if (p) this.onSelect(p);
    }
    this.drag = "";
    this.controls.enabled = true;
  }
  overlay() {
    this.polygon = [];
    for (const id of ["box", "arm", "handle", "sectionLine", "sectionGrip"])
      svg(id).style.display = "none";
    const step = this.step;
    if (step === 1 || (step > 2 && !this.terrain.domain)) return;
    const g = this.terrain,
      s = g.u.scale.value;
    const viewAt = (x: number, y: number) =>
      this.project(new T.Vector3(x * s.x, g.height(0.5 + x, 0.5 + y), y * s.y));
    if (this.cut && step >= 3) {
      this.grip = viewAt(0, this.slice - 0.5);
      const line = svg("sectionLine"),
        grip = svg("sectionGrip");
      line.style.display = grip.style.display = "";
      line.setAttribute(
        "d",
        Array.from(
          { length: 65 },
          (_, i) =>
            (i ? "L" : "M") +
            viewAt(i / 64 - 0.5, this.slice - 0.5)
              .toArray()
              .join(" "),
        ).join(" "),
      );
      grip.setAttribute("cx", "" + this.grip.x);
      grip.setAttribute("cy", "" + this.grip.y);
    }
    if (step === 6) return;
    const t = this.target();
    if (step === 2 && point(t).dot(this.camera.position) < 1) return;
    const w = step === 5 ? this.extract.width_m : sizes[step + 1],
      h = step === 5 ? this.extract.height_m : w;
    const r = step === 5 ? (this.extract.heading_deg * Math.PI) / 180 : 0;
    const image = (x: number, y: number) => {
      const pt = corner(
        t,
        x * Math.cos(r) + y * Math.sin(r),
        y * Math.cos(r) - x * Math.sin(r),
        this.radius,
      );
      if (step === 2) return this.project(pt);
      const delta = this.local(pt);
      return viewAt(delta.x / g.domain.width_m, delta.y / g.domain.height_m);
    };
    this.polygon = [
      image(-w / 2, h / 2),
      image(w / 2, h / 2),
      image(w / 2, -h / 2),
      image(-w / 2, -h / 2),
    ];
    const box = svg("box");
    box.style.display = "";
    box.setAttribute(
      "points",
      this.polygon.map((p) => p.toArray().join(",")).join(" "),
    );
    if (step === 5) {
      const end = image(0, h / 2),
        v = end.clone().sub(image(0, 0)).normalize();
      this.handle = end.clone().addScaledVector(v, 27);
      const arm = svg("arm"),
        handle = svg("handle");
      arm.style.display = handle.style.display = "";
      arm.setAttribute(
        "d",
        "M" + end.toArray().join(" ") + "L" + this.handle.toArray().join(" "),
      );
      handle.setAttribute("cx", "" + this.handle.x);
      handle.setAttribute("cy", "" + this.handle.y);
    }
  }
  draw(t: number, clock: number) {
    this.controls.update();
    this.camera.updateMatrixWorld();
    const orbit = this.step <= 2;
    this.globe.group.visible = orbit && !!this.globe.frames.length;
    this.terrain.group.visible = !orbit;
    this.stars.visible = orbit;
    const u = orbit ? this.globe.u : this.terrain.u;
    u.water.value = this.water;
    if (orbit) this.globe.update(clock, t, this.step);
    else this.terrain.update(t, clock, this.cut, this.slice);
    this.overlay();
    const compass = $("north").querySelector("svg")!;
    compass.style.transform =
      "rotate(" +
      (orbit
        ? 0
        : (-this.controls.getAzimuthalAngle() * 180) / Math.PI -
          (this.step === 6 ? this.extract.heading_deg : 0)) +
      "deg)";
    this.renderer.render(this.scene, this.camera);
  }
}
export function pointInArea(area: Area, u: number, v: number, radius: number) {
  const a = (area.heading_deg * Math.PI) / 180;
  return ll(
    corner(
      area,
      u * Math.cos(a) + v * Math.sin(a),
      v * Math.cos(a) - u * Math.sin(a),
      radius,
    ),
  );
}
export function format(p: Place) {
  return (
    Math.abs(p.center_lat).toFixed(3) +
    "° " +
    (p.center_lat >= 0 ? "N" : "S") +
    "   " +
    Math.abs(p.center_lon).toFixed(3) +
    "° " +
    (p.center_lon >= 0 ? "E" : "W")
  );
}
