import * as T from 'three';

export const bindings = {
  Trackpad: 'Two fingers to pan · Pinch to zoom · Middle drag to orbit',
  Maps: 'Drag to pan · Middle drag to orbit · Scroll to zoom',
  Blender: 'Alt + left or middle drag to orbit · Shift + middle to pan · Scroll to zoom',
  CAD: 'Middle drag to pan · Shift + middle to orbit · Scroll to zoom',
};
export class TerrainControls extends T.EventDispatcher {
  target = new T.Vector3();
  enabled = true;
  points = new Map();
  constructor(object, canvas, land, select) {
    super();
    Object.assign(this, { object, canvas, land });
    const key = 'studio.navigation';
    for (const name of Object.keys(bindings)) select.add(new Option(name, name));
    try {
      const saved = localStorage.getItem(key);
      if (Object.hasOwn(bindings, saved)) select.value = saved;
    } catch {
      /* Storage is optional in private windows. */
    }
    this.preset = select.value;
    select.onchange = () => {
      this.preset = select.value;
      try {
        localStorage.setItem(key, this.preset);
      } catch {
        /* Storage is optional in private windows. */
      }
      this.dispatchEvent({ type: 'preset' });
    };
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.enabled || (!this.navigate && e.button === 0)) return;
      const middle = e.button === 1;
      const rotate =
        (middle && (this.preset === 'CAD' ? e.shiftKey : !e.shiftKey)) ||
        (this.preset === 'Blender' && e.button === 0 && e.altKey);
      this.points.set(e.pointerId, new T.Vector2(e.clientX, e.clientY));
      canvas.setPointerCapture(e.pointerId);
      this.start(rotate);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.points.has(e.pointerId) || !this.enabled) return;
      this.points.get(e.pointerId).set(e.clientX, e.clientY);
      const { pos, gap } = this.gesture();
      if (this.rotate) this.orbit(pos.x - this.pos.x, pos.y - this.pos.y);
      else {
        if (gap && this.gap) this.zoom(this.gap / gap, this.pivot);
        this.pan(pos, this.pivot);
      }
      Object.assign(this, { pos, gap });
    });
    const release = (e) => {
      if (this.points.delete(e.pointerId) && this.points.size) this.start(false);
    };
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'])
      canvas.addEventListener(event, release);
    canvas.addEventListener(
      'wheel',
      (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        this.dispatchEvent({ type: 'start' });
        const pos = new T.Vector2(e.clientX, e.clientY),
          pivot = this.pick(pos);
        if (!e.ctrlKey && (this.preset === 'Trackpad' || e.deltaX || e.shiftKey)) {
          this.pan(
            pos.sub(
              new T.Vector2(
                e.shiftKey ? e.deltaX || e.deltaY : e.deltaX,
                e.shiftKey ? 0 : e.deltaY,
              ),
            ),
            pivot,
          );
        } else
          this.zoom(
            Math.exp(
              T.MathUtils.clamp(
                e.deltaY * (e.deltaMode ? 0.04 : e.ctrlKey ? 0.009 : 0.0016),
                -0.65,
                0.65,
              ),
            ),
            pivot,
          );
      },
      { passive: false },
    );
  }
  gesture() {
    const [a, b] = this.points.values();
    return { pos: b ? a.clone().lerp(b, 0.5) : a.clone(), gap: b ? a.distanceTo(b) : 0 };
  }
  start(rotate) {
    this.dispatchEvent({ type: 'start' });
    const { pos, gap } = this.gesture();
    Object.assign(this, { pos, gap, pivot: this.pick(pos), rotate: rotate && !gap });
  }
  update() {
    this.object.lookAt(this.target);
    this.object.updateMatrixWorld();
  }
  getAzimuthalAngle() {
    const d = this.object.position.clone().sub(this.target);
    return Math.atan2(d.x, d.z);
  }
  ray(pos) {
    const b = this.canvas.getBoundingClientRect();
    const mouse = new T.Vector2(
      (2 * (pos.x - b.left)) / b.width - 1,
      1 - (2 * (pos.y - b.top)) / b.height,
    );
    const ray = new T.Raycaster();
    this.object.updateMatrixWorld();
    ray.setFromCamera(mouse, this.object);
    return ray;
  }
  plane(p) {
    return new T.Plane().setFromNormalAndCoplanarPoint(
      this.object.getWorldDirection(new T.Vector3()),
      p,
    );
  }
  pick(pos) {
    const ray = this.ray(pos),
      land = this.land();
    return (
      (land && ray.intersectObject(land, true)[0]?.point) ??
      ray.ray.intersectPlane(this.plane(this.target), new T.Vector3()) ??
      this.target.clone()
    );
  }
  pan(pos, pivot) {
    const p = this.ray(pos).ray.intersectPlane(this.plane(pivot), new T.Vector3());
    if (!p) return;
    const shift = pivot.clone().sub(p);
    this.object.position.add(shift);
    this.target.add(shift);
    this.update();
  }
  zoom(factor, pivot) {
    const c = this.object;
    if (c.isOrthographicCamera) {
      const old = c.zoom;
      c.zoom = T.MathUtils.clamp(old / factor, this.minZoom, this.maxZoom);
      c.updateProjectionMatrix();
      const d = pivot
        .clone()
        .sub(this.target)
        .multiplyScalar(1 - old / c.zoom);
      c.position.add(d);
      this.target.add(d);
    } else {
      const d = c.position.distanceTo(pivot) || 1;
      const ratio = T.MathUtils.clamp(d * factor, this.minDistance, this.maxDistance) / d;
      c.position.lerp(pivot, 1 - ratio);
      this.target.lerp(pivot, 1 - ratio);
    }
    this.update();
  }
  orbit(dx, dy) {
    const c = this.object;
    const polar = new T.Spherical().setFromVector3(c.position.clone().sub(this.target)).phi;
    const pitch = c.isOrthographicCamera
      ? 0
      : polar - T.MathUtils.clamp(polar - dy * 0.006, 0.002, this.maxPolarAngle);
    const q = new T.Quaternion()
      .setFromAxisAngle(c.up, -dx * 0.006)
      .multiply(
        new T.Quaternion().setFromAxisAngle(
          new T.Vector3(1, 0, 0).applyQuaternion(c.quaternion),
          -pitch,
        ),
      );
    for (const p of [c.position, this.target]) p.sub(this.pivot).applyQuaternion(q).add(this.pivot);
    this.update();
  }
}
