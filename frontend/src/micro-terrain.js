/**
 * micro-terrain.js — Sliding 64×64 m deterministic high-resolution micro-terrain.
 *
 * Driven directly by Rust/WASM `sim.build_micro_terrain_patch(...)` so the
 * rendered 0.5 m grid (129×129 = 32,768 triangles, 1 draw call) matches the
 * exact deterministic heightfield queried by the pickup truck's 4-wheel
 * raycast suspension and landed drone contacts.
 *
 * Key properties:
 * - Snapped to 0.5 m world coordinates in Rust so vertices never swim.
 * - Rebuilt only when the focus point moves >= 2.0 m from the last snap center.
 * - Reuses the macro terrain's vertex colors (bilinearly sampled) and world-
 *   space ground/bump textures so color and shading blend seamlessly across
 *   Island, Bando, Canyon, and Custom maps.
 * - Opens a matching shader cutout on the macro terrain mesh inside the patch
 *   perimeter so valleys and ruts never suffer macro triangle poke-through.
 */

import * as THREE from 'three';

export const MICRO_HALF_EXTENT_M = 32.0;
export const MICRO_STEP_M = 0.5;
export const MICRO_REBUILD_DIST_M = 2.0;
const MICRO_SKIRT_DROP_M = 0.85;

/**
 * Bilinearly sample an RGB Float32Array vertex color grid (row-major `iy * cols + ix`)
 * at physics world coordinate `(wx, wy)`.
 */
export function sampleMacroColor(macroColors, cols, rows, widthM, heightM, spacingM, wx, wy, outRgb, outIdx) {
  const halfW = widthM * 0.5;
  const halfH = heightM * 0.5;
  const gx = Math.max(0, Math.min(cols - 1, (wx + halfW) / spacingM));
  const gy = Math.max(0, Math.min(rows - 1, (wy + halfH) / spacingM));
  const ix = Math.min(cols - 2, Math.floor(gx));
  const iy = Math.min(rows - 2, Math.floor(gy));
  const fx = gx - ix;
  const fy = gy - iy;

  const i00 = (iy * cols + ix) * 3;
  const i10 = i00 + 3;
  const i01 = ((iy + 1) * cols + ix) * 3;
  const i11 = i01 + 3;

  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;

  outRgb[outIdx]     = macroColors[i00]     * w00 + macroColors[i10]     * w10 + macroColors[i01]     * w01 + macroColors[i11]     * w11;
  outRgb[outIdx + 1] = macroColors[i00 + 1] * w00 + macroColors[i10 + 1] * w10 + macroColors[i01 + 1] * w01 + macroColors[i11 + 1] * w11;
  outRgb[outIdx + 2] = macroColors[i00 + 2] * w00 + macroColors[i10 + 2] * w10 + macroColors[i01 + 2] * w01 + macroColors[i11 + 2] * w11;
}

export class MicroTerrainSystem {
  /**
   * @param {object} opts
   * @param {object} opts.sim - WasmSimulation instance
   * @param {object} opts.renderer - Renderer instance
   * @param {number} [opts.halfExtentM=32]
   * @param {number} [opts.stepM=0.5]
   */
  constructor({ sim, renderer, halfExtentM = MICRO_HALF_EXTENT_M, stepM = MICRO_STEP_M }) {
    this.sim = sim;
    this.renderer = renderer;
    this.halfExtentM = halfExtentM;
    this.stepM = stepM;
    this.enabled = true;

    this._mesh = null;
    this._geo = null;
    this._mat = null;
    this._side = 0;
    this._lastOriginX = NaN;
    this._lastOriginY = NaN;
    this._rebuildCount = 0;
    this._lastBuildMs = 0;
    this._macroMeta = null;
  }

  /**
   * Bind to the current venue's macro terrain metadata & textures so vertex
   * colors and UVs stay 100% seamless with the macro terrain.
   */
  syncTerrainMeta() {
    this._macroMeta = this.renderer?.getTerrainMeta?.() ?? null;
    this._lastOriginX = NaN;
    this._lastOriginY = NaN;

    // World Studio v2 uses a custom painted-atlas terrain shader without a
    // standard vertex color attribute; disable the visual patch there so road
    // ribbons and painted brush textures stay untouched.
    const eligible = Boolean(
      this._macroMeta
      && this._macroMeta.cols >= 4
      && this._macroMeta.rows >= 4
      && this._macroMeta.colorArray
      && !this._macroMeta.hasSurfaceH,
    );

    if (!eligible) {
      if (this._mesh) this._mesh.visible = false;
      this.renderer?.setMicroTerrainCutout?.(0, 0, -1);
      return false;
    }

    // Match macro terrain material maps (diffuse turf/sandstone + bump map).
    if (this._mat && this._macroMeta.material) {
      const srcMat = this._macroMeta.material;
      this._mat.map = srcMat.map || null;
      this._mat.bumpMap = srcMat.bumpMap || null;
      this._mat.bumpScale = srcMat.bumpScale ?? 0.28;
      this._mat.needsUpdate = true;
    }
    return true;
  }

  _ensureMesh(side) {
    if (this._mesh && this._side === side) return;
    if (this._mesh) {
      this.renderer?.scene?.remove(this._mesh);
      this._geo?.dispose?.();
      this._mat?.dispose?.();
    }

    const gridCount = side * side;
    const skirtVerts = side * 4;
    const totalCount = gridCount + skirtVerts;
    const geo = new THREE.BufferGeometry();
    const pos = new THREE.BufferAttribute(new Float32Array(totalCount * 3), 3);
    const norm = new THREE.BufferAttribute(new Float32Array(totalCount * 3), 3);
    const col = new THREE.BufferAttribute(new Float32Array(totalCount * 3), 3);
    const uv = new THREE.BufferAttribute(new Float32Array(totalCount * 2), 2);
    pos.setUsage(THREE.DynamicDrawUsage);
    norm.setUsage(THREE.DynamicDrawUsage);
    col.setUsage(THREE.DynamicDrawUsage);
    uv.setUsage(THREE.DynamicDrawUsage);

    geo.setAttribute('position', pos);
    geo.setAttribute('normal', norm);
    geo.setAttribute('color', col);
    geo.setAttribute('uv', uv);

    const gridQuads = (side - 1) * (side - 1);
    const skirtQuads = (side - 1) * 4;
    const indices = new Uint32Array((gridQuads + skirtQuads) * 6);
    let ptr = 0;
    for (let iy = 0; iy < side - 1; iy++) {
      for (let ix = 0; ix < side - 1; ix++) {
        const a = iy * side + ix;
        const b = a + 1;
        const c = a + side;
        const d = c + 1;
        // Winding matches renderer-terrain-sun.js (+Y up in Three.js for z = -y).
        indices[ptr++] = a;
        indices[ptr++] = b;
        indices[ptr++] = c;
        indices[ptr++] = b;
        indices[ptr++] = d;
        indices[ptr++] = c;
      }
    }
    // Continuous 4-edge downward vertical skirt so sub-pixel rasterization at
    // grazing angles can NEVER expose a see-through slit along the patch border.
    const pushSkirtStrip = (ringStart, topAt, flip) => {
      for (let i = 0; i < side - 1; i++) {
        const t0 = topAt(i);
        const t1 = topAt(i + 1);
        const b0 = ringStart + i;
        const b1 = ringStart + i + 1;
        if (!flip) {
          indices[ptr++] = t0; indices[ptr++] = b0; indices[ptr++] = t1;
          indices[ptr++] = t1; indices[ptr++] = b0; indices[ptr++] = b1;
        } else {
          indices[ptr++] = t0; indices[ptr++] = t1; indices[ptr++] = b0;
          indices[ptr++] = t1; indices[ptr++] = b1; indices[ptr++] = b0;
        }
      }
    };
    // Edge 0: south (iy = 0, outward +Z in Three.js)
    pushSkirtStrip(gridCount, (i) => i, false);
    // Edge 1: north (iy = side - 1, outward -Z in Three.js)
    pushSkirtStrip(gridCount + side, (i) => (side - 1) * side + i, true);
    // Edge 2: west (ix = 0, outward -X in Three.js)
    pushSkirtStrip(gridCount + side * 2, (i) => i * side, true);
    // Edge 3: east (ix = side - 1, outward +X in Three.js)
    pushSkirtStrip(gridCount + side * 3, (i) => i * side + (side - 1), false);
    geo.setIndex(new THREE.BufferAttribute(indices, 1));

    const srcMat = this._macroMeta?.material;
    // IMPORTANT: Keep polygonOffset disabled on micro-terrain so draped roads
    // (-1), shoulders (-0.5), road markings (-2), and rivers (-1) always win cleanly
    // in the depth buffer with zero Z-fighting!
    const matOpts = {
      vertexColors: true,
      map: srcMat?.map || null,
    };
    if (srcMat?.bumpMap) {
      matOpts.bumpMap = srcMat.bumpMap;
      matOpts.bumpScale = srcMat.bumpScale ?? 0.28;
    }
    const mat = new THREE.MeshLambertMaterial(matOpts);

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'MicroTerrainPatch';
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.frustumCulled = false;

    this._geo = geo;
    this._mat = mat;
    this._mesh = mesh;
    this._side = side;
    this.renderer?.scene?.add(mesh);
  }

  setEnabled(on) {
    this.enabled = Boolean(on);
    if (!this.enabled) {
      if (this._mesh) this._mesh.visible = false;
      this.renderer?.setMicroTerrainCutout?.(0, 0, -1);
    } else {
      this._lastOriginX = NaN;
      this._lastOriginY = NaN;
    }
  }

  invalidate() {
    this._lastOriginX = NaN;
    this._lastOriginY = NaN;
    this.syncTerrainMeta();
  }

  /**
   * Update the sliding 64×64 m micro-terrain patch around physics `(focusX, focusY)`.
   * Only rebuilds buffers when the focus moves >= `MICRO_REBUILD_DIST_M` from the
   * last snapped origin (or when `force: true`).
   *
   * @returns {boolean} true if a patch rebuild occurred this frame
   */
  update(focusX, focusY, { force = false, active = true } = {}) {
    if (!this.enabled || !active || typeof this.sim?.build_micro_terrain_patch !== 'function') {
      if (this._mesh) this._mesh.visible = false;
      this.renderer?.setMicroTerrainCutout?.(0, 0, -1);
      return false;
    }

    if (!this._macroMeta) {
      if (!this.syncTerrainMeta()) return false;
    }
    const meta = this._macroMeta;
    if (!meta || !meta.colorArray || meta.hasSurfaceH) {
      if (this._mesh) this._mesh.visible = false;
      this.renderer?.setMicroTerrainCutout?.(0, 0, -1);
      return false;
    }

    if (!force && Number.isFinite(this._lastOriginX) && Number.isFinite(this._lastOriginY)) {
      const dist = Math.hypot(focusX - this._lastOriginX, focusY - this._lastOriginY);
      if (dist < MICRO_REBUILD_DIST_M) {
        if (this._mesh) this._mesh.visible = true;
        return false;
      }
    }

    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const sinkPad = meta.sceneId !== 'custom';
    const patch = this.sim.build_micro_terrain_patch(
      focusX,
      focusY,
      this.halfExtentM,
      this.stepM,
      sinkPad,
    );

    const side = patch.side;
    const ox = patch.origin_x;
    const oy = patch.origin_y;
    const half = patch.half_extent_m;
    const step = patch.step_m;
    const positions = patch.positions();
    const normals = patch.normals();
    const relief = patch.relief();
    patch.free?.();

    this._ensureMesh(side);

    const posAttr = this._geo.getAttribute('position');
    const normAttr = this._geo.getAttribute('normal');
    const colAttr = this._geo.getAttribute('color');
    const uvAttr = this._geo.getAttribute('uv');

    const posArr = posAttr.array;
    const normArr = normAttr.array;
    posArr.set(positions, 0);
    normArr.set(normals, 0);

    const { cols, rows, widthM, heightM, spacingM, colorArray } = meta;
    const halfW = widthM * 0.5;
    const halfH = heightM * 0.5;
    const colArr = colAttr.array;
    const uvArr = uvAttr.array;

    const hasSurfSampler = typeof this.sim?.sample_surface_type === 'function';
    for (let iy = 0; iy < side; iy++) {
      const wy = oy - half + iy * step;
      const v = (wy + halfH) / heightM;
      for (let ix = 0; ix < side; ix++) {
        const wx = ox - half + ix * step;
        const idx = iy * side + ix;
        const c3 = idx * 3;
        const u2 = idx * 2;

        uvArr[u2] = (wx + halfW) / widthM;
        uvArr[u2 + 1] = v;

        sampleMacroColor(colorArray, cols, rows, widthM, heightM, spacingM, wx, wy, colArr, c3);

        // Fade extra micro tint/shading smoothly to 0 over the outer 2.5 m rim
        // so the patch perimeter matches the surrounding macro terrain invisibly.
        const edgeDist = Math.max(Math.abs(wx - ox), Math.abs(wy - oy));
        const edgeFade = Math.max(0, Math.min(1, (half - 0.5 - edgeDist) / 2.5));

        // Visually tint explicit gravel lots, beach sand, and muddy bog zones
        if (hasSurfSampler && edgeFade > 0.001) {
          const st = this.sim.sample_surface_type(wx, wy);
          if (st === 2) {
            const w = 0.52 * edgeFade;
            colArr[c3]     = colArr[c3] * (1 - w) + 0.56 * w;
            colArr[c3 + 1] = colArr[c3 + 1] * (1 - w) + 0.53 * w;
            colArr[c3 + 2] = colArr[c3 + 2] * (1 - w) + 0.47 * w;
          } else if (st === 4) {
            const w = 0.65 * edgeFade;
            colArr[c3]     = colArr[c3] * (1 - w) + 0.24 * w;
            colArr[c3 + 1] = colArr[c3 + 1] * (1 - w) + 0.17 * w;
            colArr[c3 + 2] = colArr[c3 + 2] * (1 - w) + 0.11 * w;
          } else if (st === 3) {
            const w = 0.35 * edgeFade;
            colArr[c3]     = colArr[c3] * (1 - w) + 0.78 * w;
            colArr[c3 + 1] = colArr[c3 + 1] * (1 - w) + 0.70 * w;
            colArr[c3 + 2] = colArr[c3 + 2] * (1 - w) + 0.50 * w;
          }
        }

        // Subtle micro-relief crevice darkening & sunlit crest lift so 0.5 m
        // ruts, hummocks, and rocky slopes pop crisply without changing palette.
        const r = relief[idx];
        const ny = normals[c3 + 1];
        const microSlope = Math.max(0, Math.min(1, (1 - ny) * 3.5)) * edgeFade;
        const shade = Math.max(0.84, Math.min(1.16, 1.0 + r * 1.15 - microSlope * 0.06));
        colArr[c3]     = Math.min(1, colArr[c3] * shade);
        colArr[c3 + 1] = Math.min(1, colArr[c3 + 1] * shade);
        colArr[c3 + 2] = Math.min(1, colArr[c3 + 2] * shade);
      }
    }

    // Populate the 4-edge downward perimeter skirt (exact copy of perimeter
    // color/normal/uv dropped -MICRO_SKIRT_DROP_M below the coplanar border).
    const gridCount = side * side;
    const copySkirtVert = (srcIdx, dstIdx) => {
      const s3 = srcIdx * 3;
      const d3 = dstIdx * 3;
      const s2 = srcIdx * 2;
      const d2 = dstIdx * 2;
      posArr[d3] = posArr[s3];
      posArr[d3 + 1] = posArr[s3 + 1] - MICRO_SKIRT_DROP_M;
      posArr[d3 + 2] = posArr[s3 + 2];
      normArr[d3] = normArr[s3];
      normArr[d3 + 1] = normArr[s3 + 1];
      normArr[d3 + 2] = normArr[s3 + 2];
      colArr[d3] = colArr[s3];
      colArr[d3 + 1] = colArr[s3 + 1];
      colArr[d3 + 2] = colArr[s3 + 2];
      uvArr[d2] = uvArr[s2];
      uvArr[d2 + 1] = uvArr[s2 + 1];
    };
    for (let i = 0; i < side; i++) {
      copySkirtVert(i, gridCount + i);
      copySkirtVert((side - 1) * side + i, gridCount + side + i);
      copySkirtVert(i * side, gridCount + side * 2 + i);
      copySkirtVert(i * side + (side - 1), gridCount + side * 3 + i);
    }

    posAttr.needsUpdate = true;
    normAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    uvAttr.needsUpdate = true;
    this._mesh.visible = true;

    // Cut the macro terrain 0.08 m inside the micro patch's coplanar perimeter
    // (backed by the downward skirt) so sub-pixel grazing angles never crack open.
    this.renderer?.setMicroTerrainCutout?.(ox, -oy, Math.max(1, half - 0.08));

    this._lastOriginX = ox;
    this._lastOriginY = oy;
    this._rebuildCount++;
    this._lastBuildMs = (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
    return true;
  }

  getStats() {
    return {
      enabled: this.enabled,
      visible: Boolean(this._mesh?.visible),
      side: this._side,
      originX: this._lastOriginX,
      originY: this._lastOriginY,
      rebuildCount: this._rebuildCount,
      lastBuildMs: this._lastBuildMs,
    };
  }

  dispose() {
    if (this._mesh) {
      this.renderer?.scene?.remove(this._mesh);
      this._mesh = null;
    }
    this._geo?.dispose?.();
    this._mat?.dispose?.();
    this._geo = null;
    this._mat = null;
    this.renderer?.setMicroTerrainCutout?.(0, 0, -1);
  }
}
