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
  livingFocus?: Place;
  get orbital() {
    return this.step <= 2 || this.step === 7;
  }
  water = true;
  cut = false;
  slice = 0.72;
  radius = 6389000;
  focus: Place[] = [];
  extract!: Area;
  drag = "";
  private planeDrag = { start: 0, slope: new T.Vector2() };
  onPlane = () => {};
  private face(v: T.Vector2) {
    if (this.step !== 1 || this.globe.mode !== 2) return;
    const r = new T.Raycaster();
    r.setFromCamera(
      new T.Vector2(
        (2 * v.x) / this.canvas.clientWidth - 1,
        1 - (2 * v.y) / this.canvas.clientHeight,
      ),
      this.camera,
    );
    return this.globe.section.hit(r.ray);
  }
  pointer = new T.Vector2();
  polygon: T.Vector2[] = [];
  handle = new T.Vector2();
  grip = new T.Vector2();
  private anchor = new T.Vector3();
  private offset = new T.Quaternion();
  private pointerId = -1;
  onResize = (width: number, height: number) => {};
  onZoom = () => {};
  onSelect = (p: Place, heading?: number) => {};
  onSlice = (v: number) => {};
  notice = (s: string) => {};
  stars = new T.Group();
  private gpuExt: {
    TIME_ELAPSED_EXT: number;
    GPU_DISJOINT_EXT: number;
  } | null = null;
  private gpuPending: WebGLQuery[] = [];
  private gpuSamples: number[] = [];
  constructor() {
    this.initGpuTelemetry();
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
    c.addEventListener("start", () => {
      if (!this.cover) this.flight++;
    });
    c.addEventListener("end", () => this.onZoom());
    this.canvas.addEventListener("pointerdown", (e) => this.down(e), true);
    this.canvas.addEventListener("pointermove", (e) => this.move(e));
    this.canvas.addEventListener("pointerup", (e) => this.up(e));
    this.canvas.addEventListener("pointerleave", () => {
      this.globe.section.highlight.value = -1;
      this.canvas.style.cursor = "";
    });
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
  private weatherPose?: {
    position: T.Vector3;
    up: T.Vector3;
    target: T.Vector3;
    fov: number;
  };
  private returning = false;
  forgetWeather() {
    this.weatherPose = undefined;
    this.returning = false;
  }
  flight = 0;
  private overlayKey = "";
  private lastCompassTransform = "";
  cover?: HTMLCanvasElement;
  get reducedMotion() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  interrupt() {
    this.flight++;
    this.controls.enabled = true;
    this.cover?.remove();
    this.cover = undefined;
  }
  async align(next: number, t: number) {
    this.interrupt();
    const id = this.flight;
    const orbit = this.step < 3;
    if (this.step === 2 && next > 2) {
      this.weatherPose = {
        position: this.camera.position.clone(),
        up: this.camera.up.clone(),
        target: this.controls.target.clone(),
        fov: this.camera.fov,
      };
    }
    if (
      this.reducedMotion ||
      (orbit ? !this.globe.frames.length : !this.terrain.domain)
    )
      return true;
    const deeper = next > this.step;
    const to = next === 6 ? this.extract : this.focus[Math.max(3, next)];
    const c = this.controls;
    c.enabled = false;
    // Flush residual orbit inertia before taking ownership of the camera.
    c.enableDamping = false;
    c.update();
    c.enableDamping = true;
    const oldTarget = c.target.clone();
    const oldDir = this.camera.position.clone().sub(oldTarget);
    const distance = oldDir.length();
    oldDir.normalize();
    let dest = oldTarget.clone(),
      dir = oldDir.clone(),
      end = distance;
    if (orbit) {
      dest.set(0, 0, 0);
      dir = point(to);
      end =
        next >= 3
          ? Math.max(c.minDistance, 1.14)
          : Math.min(c.maxDistance, 3.28 / Math.min(1, this.camera.aspect));
    } else if (deeper) {
      const offset = this.local(point(to));
      const d = this.terrain.domain;
      const x = offset.x / d.width_m,
        z = offset.y / d.height_m;
      if (Math.max(Math.abs(x), Math.abs(z)) < 0.55) {
        const s = this.terrain.u.scale.value;
        dest.set(x * s.x, this.terrain.height(0.5 + x, 0.5 + z), z * s.y);
      }
      const heading =
        next === 6 ? (this.extract.heading_deg * Math.PI) / 180 : 0;
      dir
        .set(-0.08 * Math.sin(heading), 1, 0.08 * Math.cos(heading))
        .normalize();
      const span =
        next === 6
          ? Math.max(this.extract.width_m, this.extract.height_m)
          : sizes[next];
      end = T.MathUtils.clamp(
        (3.37 * span) / Math.max(d.width_m, d.height_m),
        c.minDistance,
        3.37,
      );
    } else {
      dir.set(0, 0.95, 0.32).normalize();
      end = Math.min(c.maxDistance, Math.max(4.2, distance * 1.65));
    }
    const turn = new T.Quaternion().setFromUnitVectors(oldDir, dir);
    const duration = orbit && next >= 3 ? 1000 : 680;
    const start = performance.now();
    const smooth = (x: number) => T.MathUtils.smoothstep(x, 0, 1);
    // Rotate and center first. Zoom in the second part of the move.
    await new Promise<void>((resolve) => {
      const frame = (now: number) => {
        if (this.flight !== id) {
          resolve();
          return;
        }
        const u = Math.min(1, (now - start) / duration);
        const angle = smooth(u / 0.69),
          zoom = smooth((u - 0.38) / 0.62);
        c.target.lerpVectors(oldTarget, dest, angle);
        const rotation = new T.Quaternion().slerp(turn, angle);
        const d = orbit
          ? 1 + (distance - 1) * Math.pow((end - 1) / (distance - 1), zoom)
          : distance * Math.pow(end / distance, zoom);
        this.camera.position
          .copy(oldDir)
          .applyQuaternion(rotation)
          .multiplyScalar(d)
          .add(c.target);
        this.draw(t, now / 1000);
        if (u < 1) requestAnimationFrame(frame);
        else {
          // Keep the aligned view visible while new canonical tiles solve.
          const cover = document.createElement("canvas");
          cover.width = this.canvas.width;
          cover.height = this.canvas.height;
          cover.getContext("2d")?.drawImage(this.canvas, 0, 0);
          cover.style.cssText =
            "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;background:radial-gradient(ellipse at 48% 45%,#102334,#070d16 65%,#060b12);";
          this.canvas.after(cover);
          this.cover = cover;
          c.enabled = true;
          resolve();
        }
      };
      requestAnimationFrame(frame);
    });
    return this.flight === id;
  }
  reveal() {
    const cover = this.cover;
    if (!cover) return;
    this.cover = undefined;
    if (this.returning) this.restoreWeather(true);
    if (this.step > 2 && !this.reducedMotion) {
      const c = this.controls;
      const goal = this.camera.position.clone(),
        distance = goal.length();
      const id = this.flight,
        start = performance.now();
      const from = new T.Vector3(0, 1, 0.08).normalize();
      const finish = goal.clone().normalize();
      const frame = (now: number) => {
        if (this.flight !== id || this.drag) return;
        const u = T.MathUtils.smoothstep(now - start, 0, 600);
        this.camera.position
          .lerpVectors(from, finish, u)
          .normalize()
          .multiplyScalar(distance * (1.2 - 0.2 * u));
        c.update();
        if (u < 1) requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }
    const fade = cover.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 480,
      easing: "ease-in-out",
      fill: "forwards",
    });
    fade.onfinish = () => cover.remove();
  }
  zoom(factor: number) {
    this.flight++;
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
  private restoreWeather(animate: boolean) {
    const pose = this.weatherPose;
    this.returning = false;
    if (!pose) return;
    const id = this.flight;
    const c = this.controls;
    const start = performance.now();
    const from = point(this.focus[3]);
    const goal = pose.position.clone().sub(pose.target);
    const altitude = goal.length() - 1;
    const turn = new T.Quaternion().setFromUnitVectors(from, goal.normalize());
    this.camera.fov = pose.fov;
    this.camera.updateProjectionMatrix();
    this.camera.up.copy(pose.up);
    const frame = (now: number) => {
      if (id !== this.flight || this.drag) return;
      const t = animate ? T.MathUtils.smoothstep(now - start, 0, 750) : 1;
      const rotation = new T.Quaternion().slerp(turn, t);
      const h = Math.max(0.001, c.minDistance - 1);
      c.target.copy(pose.target).multiplyScalar(t);
      this.camera.position
        .copy(from)
        .applyQuaternion(rotation)
        .multiplyScalar(1 + h * Math.pow(altitude / h, t))
        .add(c.target);
      c.update();
      if (t < 1) requestAnimationFrame(frame);
    };
    frame(start);
  }
  home(backToWeather = false) {
    this.flight++;
    const c = this.controls,
      orbit = this.orbital;
    this.camera.up.set(0, 1, 0);
    c.minDistance = orbit
      ? 1 + 900000 / this.radius
      : this.step === 6
        ? 0.055
        : 0.32;
    c.enablePan = !orbit;
    // One finger uses the surface grab on the globe. Leave the two-finger
    // gesture with OrbitControls so pinch zoom keeps its usual behaviour.
    c.touches.ONE = orbit ? T.TOUCH.PAN : T.TOUCH.ROTATE;
    c.screenSpacePanning = false;
    c.maxDistance = orbit ? 6.8 : 7;
    c.minPolarAngle = orbit ? 0 : 0.02;
    c.maxPolarAngle = orbit ? Math.PI : Math.PI * 0.49;
    c.target.set(0, 0, 0);
    const v = orbit
      ? point(this.step === 7 && this.livingFocus ? this.livingFocus : this.focus[3])
      : new T.Vector3(0.34, 0.98, 1.08).normalize();
    this.camera.position
      .copy(v)
      .multiplyScalar((orbit ? 3.28 : 3.37) / Math.min(1, this.camera.aspect));
    c.update();
    this.returning = backToWeather && !!this.weatherPose;
    if (this.returning && (!this.cover || this.reducedMotion))
      this.restoreWeather(false);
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
  pick(v: T.Vector2, camera = this.camera, step = this.step) {
    const ray = new T.Raycaster();
    ray.setFromCamera(
      new T.Vector2(
        (v.x * 2) / this.canvas.clientWidth - 1,
        1 - (v.y * 2) / this.canvas.clientHeight,
      ),
      camera,
    );
    const p = new T.Vector3();
    if (step <= 2 || step === 7)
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
    if (!this.controls.enabled || e.button !== 0) return;
    if (e.pointerType === "touch" && !e.isPrimary && this.drag === "globe") {
      this.drag = "pinch";
      return;
    }
    const v = this.coords(e);
    this.pointer = v;
    const hitFace = this.face(v);
    if (hitFace) {
      // Always drag outwards to widen, even after the opening passes
      // the limb, where projected rim motion would otherwise reverse.
      const center = this.project(new T.Vector3());
      const slope = v.clone().sub(center);
      if (slope.lengthSq() < 4) slope.set(0, -1);
      const span = Math.min(this.canvas.clientHeight, this.canvas.clientWidth);
      this.planeDrag = {
        start: this.globe.section.opening,
        slope: slope.normalize().multiplyScalar(300 / span),
      };
      this.drag = "plane";
    } else if (this.cut && this.step >= 3 && v.distanceTo(this.grip) < 17)
      this.drag = "slice";
    else if (
      this.step === 5 &&
      this.polygon.length &&
      v.distanceTo(this.handle) < 16
    )
      this.drag = "rotate";
    else if (this.step === 5 && this.polygon.some((p) => p.distanceTo(v) < 10))
      this.drag = "resize";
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
    const hit = this.pick(v);
    if (hit && this.drag === "move")
      this.offset.setFromUnitVectors(point(hit), point(this.target()));
    if (!this.drag && this.orbital && hit) {
      this.drag = "globe";
      this.anchor.copy(point(hit));
    }
    if (this.drag) {
      this.flight++;
      this.pointerId = e.pointerId;
      if (this.drag === "globe" && e.pointerType === "touch") return;
      this.controls.enabled = false;
      this.canvas.setPointerCapture(e.pointerId);
      e.stopImmediatePropagation();
    }
  }
  move(e: PointerEvent) {
    if (this.drag && e.pointerId !== this.pointerId) return;
    const v = this.coords(e);
    if (this.drag === "plane") {
      const { start, slope } = this.planeDrag;
      this.globe.section.setOpening(start + v.sub(this.pointer).dot(slope));
      this.onPlane();
      return;
    }
    if (!this.drag) {
      const face = this.face(v);
      this.globe.section.highlight.value = face?.index ?? -1;
      if (face) {
        this.canvas.style.cursor = "grab";
        return;
      }
      const corner =
        this.step === 5
          ? this.polygon.findIndex((p) => p.distanceTo(v) < 10)
          : -1;
      this.canvas.style.cursor =
        corner >= 0
          ? corner % 2
            ? "nesw-resize"
            : "nwse-resize"
          : this.step === 5 &&
              this.polygon.length &&
              v.distanceTo(this.handle) < 16
            ? "crosshair"
            : "";
    }
    const p = this.pick(v);
    if (!p) return;
    $("location").textContent = format(p);
    if (!this.drag || this.drag === "pinch") return;
    if (this.drag === "globe") {
      // Rotate the whole camera basis so the picked surface point stays
      // directly beneath the cursor even near a pole or at maximum zoom.
      const q = new T.Quaternion().setFromUnitVectors(point(p), this.anchor);
      this.camera.position.applyQuaternion(q);
      this.camera.up.applyQuaternion(q);
      this.controls.update();
      this.camera.updateMatrixWorld();
      $("location").textContent = format(ll(this.anchor));
    } else if (this.drag === "resize") {
      const [east, north] = axes(this.extract);
      const hit = point(p);
      const k = this.radius / hit.dot(point(this.extract));
      const x = hit.dot(east) * k,
        y = hit.dot(north) * k;
      const a = (this.extract.heading_deg * Math.PI) / 180;
      this.onResize(
        2 * Math.abs(x * Math.cos(a) - y * Math.sin(a)),
        2 * Math.abs(x * Math.sin(a) + y * Math.cos(a)),
      );
    } else if (this.drag === "rotate") {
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
    } else this.onSelect(ll(point(p).applyQuaternion(this.offset)));
  }
  up(e: PointerEvent) {
    if (this.drag && e.pointerId !== this.pointerId) return;
    if (
      (!this.drag || this.drag === "globe") &&
      this.step >= 2 &&
      (this.step <= 5 || this.step === 7) &&
      this.coords(e).distanceTo(this.pointer) < 4
    ) {
      const p = this.pick(this.pointer);
      if (p) this.onSelect(p);
    }
    this.drag = "";
    this.controls.enabled = true;
  }
  overlay() {
    const step = this.step;
    const tgt = step === 1 || step === 7 ? undefined : this.target();
    const e = this.camera.matrixWorld.elements;
    const key =
      step +
      "|" +
      (this.cut ? 1 : 0) +
      "|" +
      this.slice.toFixed(3) +
      "|" +
      this.canvas.width +
      "x" +
      this.canvas.height +
      "|" +
      (this.terrain.domain ? 1 : 0) +
      "|" +
      (tgt ? tgt.center_lat.toFixed(4) + "," + tgt.center_lon.toFixed(4) : "") +
      "|" +
      (step === 5
        ? this.extract.width_m +
          "," +
          this.extract.height_m +
          "," +
          this.extract.heading_deg
        : "") +
      "|" +
      e[0].toFixed(3) +
      "," +
      e[1].toFixed(3) +
      "," +
      e[2].toFixed(3) +
      "," +
      e[4].toFixed(3) +
      "," +
      e[5].toFixed(3) +
      "," +
      e[6].toFixed(3) +
      "," +
      e[8].toFixed(3) +
      "," +
      e[9].toFixed(3) +
      "," +
      e[10].toFixed(3) +
      "," +
      e[12].toFixed(3) +
      "," +
      e[13].toFixed(3) +
      "," +
      e[14].toFixed(3);
    if (key === this.overlayKey) return;
    this.overlayKey = key;
    this.polygon = [];
    const bar = $("frameNav");
    for (const id of [
      "box",
      "arm",
      "handle",
      "turn",
      "corners",
      "sectionLine",
      "sectionGrip",
    ])
      svg(id).style.display = "none";
    bar.hidden =
      step === 1 ||
      step === 6 ||
      step === 7 ||
      (step > 2 && !this.terrain.domain) ||
      (step === 2 && point(this.target()).dot(this.camera.position) < 1);
    if (step === 1 || step === 7 || (step > 2 && !this.terrain.domain)) return;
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
    if (bar.hidden) return;
    const t = this.target();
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
    const label =
      titleSize(w) +
      " × " +
      titleSize(h) +
      (step === 5 ? " · " + this.extract.heading_deg + "°" : "");
    if ($("frameSize").textContent !== label)
      $("frameSize").textContent = label;
    const center = image(0, 0);
    bar.style.left =
      T.MathUtils.clamp(
        center.x,
        bar.offsetWidth / 2 + 6,
        this.canvas.clientWidth - bar.offsetWidth / 2 - 6,
      ) + "px";
    if (step === 5) {
      svg("corners").style.display = "";
      this.polygon.forEach((p, i) =>
        svg("corners").children[i].setAttribute(
          "transform",
          "translate(" + (p.x - 5) + " " + (p.y - 5) + ")",
        ),
      );
      const end = image(0, h / 2),
        v = end.clone().sub(image(0, 0)).normalize();
      this.handle = end.clone().addScaledVector(v, 27);
      const arm = svg("arm"),
        handle = svg("handle");
      arm.style.display = handle.style.display = svg("turn").style.display = "";
      svg("turn").setAttribute(
        "transform",
        "translate(" + this.handle.x + " " + this.handle.y + ")",
      );
      arm.setAttribute(
        "d",
        "M" + end.toArray().join(" ") + "L" + this.handle.toArray().join(" "),
      );
      handle.setAttribute("cx", "" + this.handle.x);
      handle.setAttribute("cy", "" + this.handle.y);
    }
    const edges = this.polygon.map((p) => p.y);
    if (step === 5) edges.push(this.handle.y);
    const below = Math.max(...edges) + 16;
    const above = Math.min(...edges) - 48;
    const limit = this.canvas.clientHeight - 90;
    bar.style.top =
      T.MathUtils.clamp(
        below > limit && above >= 65 ? above : below,
        65,
        limit,
      ) + "px";
  }
  // A local camera is measured in tile widths. Keep that saved pose intact
  // while the global solve is the only available source of observations.
  private historyCamera = this.camera.clone();
  drawHistory(clock: number, area?: Area) {
    const camera = area ? this.historyCamera : this.camera;
    if (area) {
      camera.aspect = this.camera.aspect;
      camera.updateProjectionMatrix();
      camera.position
        .copy(point(area))
        .multiplyScalar(3.28 / Math.min(1, camera.aspect));
      camera.lookAt(0, 0, 0);
    }
    this.lastClock = clock;
    this.globe.group.visible = this.stars.visible = true;
    this.terrain.group.visible = false;
    this.globe.u.water.value = this.water;
    this.globe.update(clock, 1, 1);
    this.renderWithTelemetry(camera);
    this.onPresented?.(camera);
  }
  onPresented?: (camera: T.PerspectiveCamera) => void;
  lastClock = 0;
  draw(t: number, clock: number) {
    this.lastClock = clock;
    this.controls.update();
    this.camera.updateMatrixWorld();
    const orbit = this.orbital;
    this.globe.group.visible = orbit && !!this.globe.frames.length;
    this.terrain.group.visible = !orbit;
    this.stars.visible = orbit;
    const u = orbit ? this.globe.u : this.terrain.u;
    u.water.value = this.water;
    if (orbit && this.globe.mode === 2 && !this.globe.section.follow)
      this.globe.section.orient(this.camera);
    if (orbit) this.globe.update(clock, t, this.step);
    else this.terrain.update(t, clock, this.cut, this.slice);
    const g = this.globe;
    const status = $("impactStatus");
    const show =
      this.step === 1 &&
      (g.liveMelt > 0.01 ||
        g.liveLiquid < 0.99 ||
        g.liveRegime < 3 ||
        u.shock.value > 0.02);
    if (status.hidden === show) status.hidden = !show;
    if (show) {
      const hits = g.impactCount + " / " + g.strikes.length + " impacts";
      const label =
        g.liveRegime === 0
          ? "Magma ocean · " + Math.round(g.liveMelt * 100) + "% melt · " + hits
          : g.liveLiquid < 0.98 && !u.dryWorld.value
            ? "Steam rainout · " +
              Math.round(g.liveLiquid * 100) +
              "% ocean · " +
              hits
            : g.liveRegime === 1
              ? "Stagnant lid · " + hits
              : g.liveRegime === 2
                ? "Plume lid · Cratons forming · " + hits
                : "Impact · " + hits;
      if (status.textContent !== label) status.textContent = label;
    }
    if (this.step === 1 && u.layer.value === 2) {
      const rate = document.getElementById("plateRate");
      const label =
        g.liveRegime === 0
          ? " · Magma ocean"
          : g.liveRegime === 1
            ? " · Stagnant lid"
            : g.liveRegime === 2
              ? " · Plume lid"
              : " · Mean speed ≈ " + g.meanSpeed.toFixed(1) + " mm/yr";
      if (rate && rate.textContent !== label) rate.textContent = label;
    }
    this.overlay();
    const compass = $("north").querySelector("svg")!;
    const deg = orbit
      ? (Math.atan2(
          this.camera.matrixWorld.elements[1],
          this.camera.matrixWorld.elements[5],
        ) *
          180) /
        Math.PI
      : (-this.controls.getAzimuthalAngle() * 180) / Math.PI -
        (this.step === 6 ? this.extract.heading_deg : 0);
    const compassTransform = "rotate(" + deg.toFixed(1) + "deg)";
    if (compassTransform !== this.lastCompassTransform) {
      this.lastCompassTransform = compassTransform;
      compass.style.transform = compassTransform;
    }
    this.renderWithTelemetry();
    this.onPresented?.(this.camera);
  }
  initGpuTelemetry() {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const isWebGL2 =
      typeof WebGL2RenderingContext !== "undefined" &&
      gl instanceof WebGL2RenderingContext;
    const ext = isWebGL2
      ? gl.getExtension("EXT_disjoint_timer_query_webgl2")
      : null;
    this.gpuExt = ext;
    const pct = (arr: number[], q: number) => {
      if (!arr.length) return 0;
      const s = [...arr].sort((a, b) => a - b);
      return Number(
        s[Math.min(s.length - 1, Math.floor(q * (s.length - 1)))].toFixed(3),
      );
    };
    (window as any).__wbTelemetry = {
      supported: !!ext,
      reset: () => {
        this.gpuSamples.length = 0;
        for (const q of this.gpuPending) gl.deleteQuery(q);
        this.gpuPending.length = 0;
      },
      summary: () => ({
        supported: !!ext,
        count: this.gpuSamples.length,
        meanMs: this.gpuSamples.length
          ? Number(
              (
                this.gpuSamples.reduce((a, b) => a + b, 0) /
                this.gpuSamples.length
              ).toFixed(3),
            )
          : 0,
        p50Ms: pct(this.gpuSamples, 0.5),
        p95Ms: pct(this.gpuSamples, 0.95),
        p99Ms: pct(this.gpuSamples, 0.99),
      }),
    };
  }
  pollGpuTelemetry() {
    const ext = this.gpuExt;
    if (!ext || !this.gpuPending.length) return;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    while (this.gpuPending.length) {
      const q = this.gpuPending[0];
      const available = gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE);
      const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
      if (!available && !disjoint) break;
      this.gpuPending.shift();
      if (available && !disjoint) {
        const ns = gl.getQueryParameter(q, gl.QUERY_RESULT) as number;
        this.gpuSamples.push(ns / 1e6);
        if (this.gpuSamples.length > 240) this.gpuSamples.shift();
      }
      gl.deleteQuery(q);
    }
  }
  renderWithTelemetry(camera = this.camera) {
    const ext = this.gpuExt;
    if (!ext) {
      this.renderer.render(this.scene, camera);
      return;
    }
    this.pollGpuTelemetry();
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const q = this.gpuPending.length < 8 ? gl.createQuery() : null;
    if (q) gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
    this.renderer.render(this.scene, camera);
    if (q) {
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      this.gpuPending.push(q);
    }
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
