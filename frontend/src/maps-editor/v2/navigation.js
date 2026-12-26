import * as T from 'three';

export const bindings = {
  Trackpad: 'Drag to orbit · Two fingers to pan · Pinch or Alt + scroll to zoom',
  Maps: 'Drag to pan · Middle or Alt + drag to orbit · Scroll to zoom',
  Blender: 'Left or middle drag to orbit · Shift + drag to pan · Scroll to zoom',
  CAD: 'Left or middle drag to pan · Shift + drag to orbit · Scroll to zoom',
};

// Modified primary drags also work on machines without a middle button.
// Reserve an unmodified primary press for the active editing tool.
export function dragAction(preset, e, navigate) {
  if (e.button === 2) return 'pan';
  if (e.button !== 0 && e.button !== 1) return;
  if (e.button === 0) {
    if (e.altKey) return e.shiftKey ? 'pan' : 'orbit';
    if (!navigate) return;
    if (e.pointerType === 'touch' || preset === 'Maps') return 'pan';
  }
  if (preset === 'CAD') return e.shiftKey ? 'orbit' : 'pan';
  return e.shiftKey ? 'pan' : 'orbit';
}

export class TerrainControls extends T.EventDispatcher {
  target = new T.Vector3();
  enabled = true;
  navigate = true;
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
      if (!this.enabled) return;
      const action = dragAction(this.preset, e, this.navigate);
      if (!action) return;
      e.preventDefault();
      this.points.set(e.pointerId, new T.Vector2(e.clientX, e.clientY));
      canvas.setPointerCapture(e.pointerId);
      this.start(action === 'orbit');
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
        // A slightly diagonal scroll is still zoom in mouse presets.
        if (
          !e.ctrlKey &&
          !e.altKey &&
          (this.preset === 'Trackpad' || e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))
        ) {
          this.pan(
            pos.sub(
              new T.Vector2(
                e.shiftKey ? e.deltaX || e.deltaY : e.deltaX,
                e.shiftKey ? 0 : e.deltaY,
              ).multiplyScalar(
                e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? canvas.clientHeight : 1,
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
    // Safari sends trackpad pinches as scale gestures instead of Ctrl+wheel.
    let scale, anchor;
    canvas.addEventListener(
      'gesturestart',
      (e) => {
        if (!this.enabled) return;
        e.preventDefault();
        this.dispatchEvent({ type: 'start' });
        scale = e.scale;
        anchor = this.pick(new T.Vector2(e.clientX, e.clientY));
      },
      { passive: false },
    );
    canvas.addEventListener(
      'gesturechange',
      (e) => {
        if (!this.enabled || !anchor || !(e.scale > 0)) return;
        e.preventDefault();
        this.zoom(scale / e.scale, anchor);
        scale = e.scale;
      },
      { passive: false },
    );
    canvas.addEventListener('gestureend', () => {
      anchor = null;
    });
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
    const ray = this.ray(pos).ray;
    // Keep an aerial pan level. Near the horizon a horizontal plane
    // becomes unstable, so use the screen plane for low, eye-level views.
    const plane = this.plane(pivot);
    if (pivot.y < ray.origin.y) {
      const t = T.MathUtils.smoothstep(-ray.direction.y, 0.1, 0.35);
      const n = plane.normal.lerp(new T.Vector3(0, -1, 0), t).normalize();
      plane.setFromNormalAndCoplanarPoint(n, pivot);
    }
    const p = ray.intersectPlane(plane, new T.Vector3());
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
