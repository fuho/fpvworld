import * as THREE from 'three';

// Post-processing effects implemented as manual render-to-texture passes using
// WebGLRenderTarget + custom ShaderMaterial fullscreen quads. No EffectComposer
// or three/addons/postprocessing imports — fully self-contained.
//
// Effects (each independently toggleable):
//   dof        — bokeh-style depth-of-field blur using CoC from depth buffer
//   motionBlur — temporal frame accumulation blend
//   bloom      — 2-pass brightpass + gaussian, additive blend
//   toneMap    — ACES filmic tone map + gamma 2.2 correction (always last)
//
// Usage:
//   const fx = new PostFx(threeRenderer);
//   fx.setOptions({ bloom: true, toneMap: true });
//   // each frame:
//   if (!fx.render(scene, camera, w, h)) renderer.render(scene, camera);

// --- Shader sources ---

// Fullscreen blit — copy texture to screen unchanged.
const BLIT_VERT = /* glsl */`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const BLIT_FRAG = /* glsl */`
  uniform sampler2D tMap;
  varying vec2 vUv;
  void main() {
    gl_FragColor = texture2D(tMap, vUv);
  }
`;

// Depth-of-field: reads scene colour + linearised depth, computes CoC radius,
// applies a simple 13-tap Poisson disc blur scaled by CoC. Bokeh is faked with
// uniform disc weights — cheap but reads well for drone footage.
const DOF_FRAG = /* glsl */`
  uniform sampler2D tColor;
  uniform sampler2D tDepth;
  uniform vec2 texelSize;    // 1/resolution
  uniform float near;
  uniform float far;
  uniform float focusDepth;  // linearised [0..1], derived from focus metres
  uniform float aperture;    // 0..2 — drives blur radius in texels
  varying vec2 vUv;

  // Linearise OpenGL depth buffer [0,1] to view-space depth [near,far].
  float linearDepth(float z) {
    float zNdc = z * 2.0 - 1.0;
    return (2.0 * near * far) / (far + near - zNdc * (far - near));
  }

  // CoC magnitude [0..1] for this fragment.
  float coc(float depth, float focus) {
    return clamp(abs(depth - focus) / focus, 0.0, 1.0);
  }

  // 13-tap Poisson disc (unit radius).
  vec2 DISC[13];

  void main() {
    // Initialise disc offsets (GLSL 1.0 can't use array initialisers).
    DISC[0]  = vec2( 0.000,  0.000);
    DISC[1]  = vec2( 0.527,  0.000);
    DISC[2]  = vec2( 0.263,  0.456);
    DISC[3]  = vec2(-0.263,  0.456);
    DISC[4]  = vec2(-0.527,  0.000);
    DISC[5]  = vec2(-0.263, -0.456);
    DISC[6]  = vec2( 0.263, -0.456);
    DISC[7]  = vec2( 1.000,  0.000);
    DISC[8]  = vec2( 0.500,  0.866);
    DISC[9]  = vec2(-0.500,  0.866);
    DISC[10] = vec2(-1.000,  0.000);
    DISC[11] = vec2(-0.500, -0.866);
    DISC[12] = vec2( 0.500, -0.866);

    float rawDepth = texture2D(tDepth, vUv).r;
    float linD = linearDepth(rawDepth);
    float c = coc(linD, focusDepth);
    float blurRadius = c * aperture * 8.0; // max ~8 texels at aperture=1

    vec4 sum = vec4(0.0);
    for (int i = 0; i < 13; i++) {
      vec2 offset = DISC[i] * texelSize * blurRadius;
      sum += texture2D(tColor, vUv + offset);
    }
    gl_FragColor = sum / 13.0;
  }
`;

// Motion blur: lerp previous accumulated frame with current frame.
// amount=0 → no trail, amount→1 → heavy ghost.
const MOTION_BLUR_FRAG = /* glsl */`
  uniform sampler2D tCurrent;
  uniform sampler2D tPrev;
  uniform float amount; // 0..1
  varying vec2 vUv;
  void main() {
    vec4 cur  = texture2D(tCurrent, vUv);
    vec4 prev = texture2D(tPrev,    vUv);
    gl_FragColor = mix(cur, prev, amount);
  }
`;

// Bloom — brightpass: extract pixels above threshold.
const BLOOM_BRIGHT_FRAG = /* glsl */`
  uniform sampler2D tMap;
  uniform float threshold; // luminance threshold
  varying vec2 vUv;
  float luminance(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
  void main() {
    vec4 col = texture2D(tMap, vUv);
    float lum = luminance(col.rgb);
    float w = max(0.0, lum - threshold) / max(lum, 0.0001);
    gl_FragColor = vec4(col.rgb * w, col.a);
  }
`;

// Bloom — separable Gaussian blur (horizontal or vertical via `dir`).
// 9-tap kernel, sigma ≈ 2.
const BLUR_FRAG = /* glsl */`
  uniform sampler2D tMap;
  uniform vec2 dir;       // (1,0) or (0,1) times texel size
  varying vec2 vUv;
  void main() {
    // Gaussian weights for 9 taps, sigma≈2, sum=1.
    float W[9];
    W[0]=0.0539; W[1]=0.0842; W[2]=0.1200; W[3]=0.1554; W[4]=0.1730;
    W[5]=0.1554; W[6]=0.1200; W[7]=0.0842; W[8]=0.0539;
    vec4 sum = vec4(0.0);
    for (int i = 0; i < 9; i++) {
      sum += texture2D(tMap, vUv + dir * float(i - 4)) * W[i];
    }
    gl_FragColor = sum;
  }
`;

// Bloom — additive composite: scene + bloom contribution.
const BLOOM_COMP_FRAG = /* glsl */`
  uniform sampler2D tScene;
  uniform sampler2D tBloom;
  uniform float strength;
  varying vec2 vUv;
  void main() {
    vec4 scene = texture2D(tScene, vUv);
    vec4 bloom = texture2D(tBloom, vUv);
    gl_FragColor = scene + bloom * strength;
  }
`;

// Tone map: ACES filmic approximation + gamma 2.2 encode.
const TONEMAP_FRAG = /* glsl */`
  uniform sampler2D tMap;
  varying vec2 vUv;
  // Stephen Hill's ACES fit (faster than the full matrix).
  vec3 aces(vec3 x) {
    float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
    return clamp((x*(a*x+b))/(x*(c*x+d)+e), 0.0, 1.0);
  }
  void main() {
    vec3 hdr = texture2D(tMap, vUv).rgb;
    vec3 ldr = aces(hdr);
    gl_FragColor = vec4(pow(ldr, vec3(1.0/2.2)), 1.0);
  }
`;

// --- Helpers ---

// Build a MeshBasicMaterial-less fullscreen scene: ortho camera + 2×2 quad.
// The ShaderMaterial is supplied by the caller so it can be swapped per-pass.
function makeFullscreenSetup() {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const geo = new THREE.PlaneGeometry(2, 2);
  // Mesh is created per-material; we reuse the geometry.
  return { camera, geo };
}

function makeRenderTarget(w, h, { depth = false, half = false } = {}) {
  const type = half ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const rt = new THREE.WebGLRenderTarget(w, h, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    type,
    format: THREE.RGBAFormat,
  });
  if (depth) {
    rt.depthTexture = new THREE.DepthTexture(w, h);
    rt.depthTexture.type = THREE.UnsignedIntType;
    rt.depthTexture.format = THREE.DepthFormat;
    rt.depthBuffer = true;
  }
  return rt;
}

// Dispose a render target AND any attached depth texture. In three r0.170,
// WebGLRenderTarget.dispose() does NOT dispose an attached DepthTexture, so it
// must be released explicitly or the depth texture's GPU memory leaks on every
// resize / teardown.
function disposeRenderTarget(rt) {
  if (!rt) return;
  rt.depthTexture?.dispose();
  rt.dispose();
}

function makeShaderMaterial(frag, uniforms) {
  return new THREE.ShaderMaterial({
    vertexShader: BLIT_VERT,
    fragmentShader: frag,
    uniforms,
    depthTest: false,
    depthWrite: false,
  });
}

// --- PostFx ---

export class PostFx {
  constructor(renderer) {
    this._renderer = renderer;

    // Effect toggle flags.
    this._dof = false;
    this._motionBlur = false;
    this._bloom = false;
    this._toneMap = false;

    // DoF params.
    this.dofAperture = 0.5;         // 0..2
    this._focusMetres = 10;         // metres from camera

    // Motion blur state.
    this._mbAmount = 0;             // 0..1

    // Bloom params.
    this.bloomStrength = 0.4;
    this.bloomThreshold = 0.85;

    // Fullscreen quad helpers.
    const { camera, geo } = makeFullscreenSetup();
    this._fsCamera = camera;
    this._fsGeo = geo;

    // Render targets — sized lazily on first render / on resize().
    this._w = 0;
    this._h = 0;
    this._rtScene = null;   // main scene render (with depth texture)
    this._rtA = null;       // scratch A (full-res)
    this._rtB = null;       // scratch B — also motion blur accumulator (full-res)
    this._rtBloom = null;   // half-res bloom pass 1
    this._rtBloom2 = null;  // half-res bloom pass 2

    // Materials (created once).
    this._matBlit       = makeShaderMaterial(BLIT_FRAG, { tMap: { value: null } });
    this._matDof        = makeShaderMaterial(DOF_FRAG, {
      tColor:     { value: null },
      tDepth:     { value: null },
      texelSize:  { value: new THREE.Vector2() },
      near:       { value: 0.1 },
      far:        { value: 1000 },
      focusDepth: { value: 0.5 },
      aperture:   { value: 0.5 },
    });
    this._matMotionBlur = makeShaderMaterial(MOTION_BLUR_FRAG, {
      tCurrent: { value: null },
      tPrev:    { value: null },
      amount:   { value: 0 },
    });
    this._matBrightpass = makeShaderMaterial(BLOOM_BRIGHT_FRAG, {
      tMap:      { value: null },
      threshold: { value: 0.85 },
    });
    this._matBlurH = makeShaderMaterial(BLUR_FRAG, {
      tMap: { value: null },
      dir:  { value: new THREE.Vector2() },
    });
    this._matBlurV = makeShaderMaterial(BLUR_FRAG, {
      tMap: { value: null },
      dir:  { value: new THREE.Vector2() },
    });
    this._matBloomComp = makeShaderMaterial(BLOOM_COMP_FRAG, {
      tScene:  { value: null },
      tBloom:  { value: null },
      strength: { value: 0.4 },
    });
    this._matToneMap = makeShaderMaterial(TONEMAP_FRAG, {
      tMap: { value: null },
    });

    // One shared scene for fullscreen passes; just swap the mesh each pass.
    this._fsScene = new THREE.Scene();
    this._fsMesh = new THREE.Mesh(this._fsGeo, this._matBlit);
    this._fsScene.add(this._fsMesh);

    // Whether the motion blur accumulator is stale (first frame / resize).
    this._mbFirstFrame = true;
  }

  // Set which effects are active. Unrecognised keys are ignored.
  setOptions({ dof, motionBlur, bloom, toneMap } = {}) {
    if (dof        !== undefined) this._dof        = !!dof;
    if (motionBlur !== undefined) { this._motionBlur = !!motionBlur; this._mbFirstFrame = true; }
    if (bloom      !== undefined) this._bloom      = !!bloom;
    if (toneMap    !== undefined) this._toneMap    = !!toneMap;
  }

  // Call each frame with the in-focus distance in metres.
  setFocusDistance(d) {
    // Guard NaN/Infinity: a non-finite focus distance flows into the DoF
    // `focusDepth` uniform and poisons every fragment's CoC computation.
    if (!Number.isFinite(d)) return;
    this._focusMetres = Math.max(0.01, d);
  }

  // Call each frame from the cine cam with the desired blur amount [0..1].
  setMotionBlur(amount) {
    // Guard NaN/Infinity: a non-finite amount flows into the motion-blur
    // `amount` uniform; mix() then returns NaN and permanently poisons the
    // temporal accumulator (rtB) for all subsequent frames.
    if (!Number.isFinite(amount)) return;
    this._mbAmount = Math.max(0, Math.min(1, amount));
  }

  // True when at least one effect is active.
  get active() {
    return this._dof || this._motionBlur || this._bloom || this._toneMap;
  }

  // Ensure render targets exist at (w, h). Called by render() and resize().
  _ensureTargets(w, h) {
    if (this._w === w && this._h === h) return;
    // Dispose old targets (including the scene RT's depth texture).
    for (const rt of [this._rtScene, this._rtA, this._rtB, this._rtBloom, this._rtBloom2]) {
      disposeRenderTarget(rt);
    }
    this._rtScene  = makeRenderTarget(w, h, { depth: true, half: true });
    this._rtA      = makeRenderTarget(w, h, { half: true });
    this._rtB      = makeRenderTarget(w, h, { half: true });
    // Bloom at half resolution — blurring low-res is cheaper and gives a
    // wider apparent spread without extra taps. Two HRT for ping-pong blur.
    const bw = Math.max(1, w >> 1);
    const bh = Math.max(1, h >> 1);
    this._rtBloom  = makeRenderTarget(bw, bh, { half: true });
    this._rtBloom2 = makeRenderTarget(bw, bh, { half: true });
    this._w = w;
    this._h = h;
    this._mbFirstFrame = true; // accumulator is now fresh/garbage — reset.
  }

  // Blit `srcTex` into `dstRt` (null = screen) using `mat`.
  _pass(mat, srcTex, dstRt) {
    this._fsMesh.material = mat;
    if (srcTex !== null) {
      // Convenience: if `srcTex` is a WebGLRenderTarget, use its texture.
      mat.uniforms.tMap && (mat.uniforms.tMap.value =
        srcTex.isWebGLRenderTarget ? srcTex.texture : srcTex);
    }
    this._renderer.setRenderTarget(dstRt ?? null);
    this._renderer.render(this._fsScene, this._fsCamera);
  }

  // Render the scene through the active post-fx chain.
  // Returns true if it rendered (caller must NOT also call renderer.render).
  render(scene, camera, w, h) {
    if (!this.active) return false;

    this._ensureTargets(w, h);
    const r = this._renderer;

    // 1. Render scene to rtScene (includes depth texture for DoF).
    r.setRenderTarget(this._rtScene);
    r.render(scene, camera);

    // `current` tracks which RT holds the "working" colour result.
    // We ping-pong between rtA and rtB throughout the chain.
    let current = this._rtScene; // starts here; DoF will move it.

    // 2. DoF pass.
    if (this._dof) {
      // Convert focus metres to a linearised [near..far] depth value so the
      // shader CoC comparison is in the same space as linearDepth().
      const near  = camera.near;
      const far   = camera.far;
      const focusLin = Math.max(near, Math.min(far, this._focusMetres));

      const u = this._matDof.uniforms;
      u.tColor.value    = current.texture;
      u.tDepth.value    = this._rtScene.depthTexture;
      u.texelSize.value.set(1 / w, 1 / h);
      u.near.value      = near;
      u.far.value       = far;
      u.focusDepth.value = focusLin;
      u.aperture.value  = this.dofAperture;

      const dst = this._rtA;
      this._fsMesh.material = this._matDof;
      r.setRenderTarget(dst);
      r.render(this._fsScene, this._fsCamera);
      current = dst;
    }

    // 3. Motion blur: temporal accumulation into rtB.
    if (this._motionBlur) {
      if (this._mbFirstFrame) {
        // Seed the accumulator with the current frame so first frame is clean.
        this._pass(this._matBlit, current.texture, this._rtB);
        this._mbFirstFrame = false;
      }
      const u = this._matMotionBlur.uniforms;
      u.tCurrent.value = current.texture;
      u.tPrev.value    = this._rtB.texture;
      u.amount.value   = this._mbAmount;

      // Write into rtA unless current is already rtA (then use rtScene as scratch).
      // rtB is only read as prev — never written here — so ping-pong is safe.
      const dst = current === this._rtA ? this._rtScene : this._rtA;
      this._fsMesh.material = this._matMotionBlur;
      r.setRenderTarget(dst);
      r.render(this._fsScene, this._fsCamera);

      // Also update the accumulator (rtB) with the blended result for next frame.
      this._pass(this._matBlit, dst.texture, this._rtB);
      current = dst;
    }

    // 4. Bloom: brightpass → blur H → blur V → composite.
    if (this._bloom) {
      const bw = this._rtBloom.width;
      const bh = this._rtBloom.height;

      // 4a. Brightpass at half res.
      const ub = this._matBrightpass.uniforms;
      ub.tMap.value = current.texture;
      ub.threshold.value = this.bloomThreshold;
      this._fsMesh.material = this._matBrightpass;
      r.setRenderTarget(this._rtBloom);
      r.render(this._fsScene, this._fsCamera);

      // 4b. Horizontal blur: rtBloom → rtBloom2 (both half-res).
      const uH = this._matBlurH.uniforms;
      uH.tMap.value = this._rtBloom.texture;
      uH.dir.value.set(1 / bw, 0);
      this._fsMesh.material = this._matBlurH;
      r.setRenderTarget(this._rtBloom2);
      r.render(this._fsScene, this._fsCamera);

      // 4c. Vertical blur: rtBloom2 → rtBloom.
      const uV = this._matBlurV.uniforms;
      uV.tMap.value = this._rtBloom2.texture;
      uV.dir.value.set(0, 1 / bh);
      this._fsMesh.material = this._matBlurV;
      r.setRenderTarget(this._rtBloom);
      r.render(this._fsScene, this._fsCamera);

      // 4d. Composite: scene + bloom → rtA at full res.
      const uc = this._matBloomComp.uniforms;
      uc.tScene.value  = current.texture;
      uc.tBloom.value  = this._rtBloom.texture;
      uc.strength.value = this.bloomStrength;
      this._fsMesh.material = this._matBloomComp;
      r.setRenderTarget(this._rtA);
      r.render(this._fsScene, this._fsCamera);
      current = this._rtA;
    }

    // 5. Tone map (always last if active). Writes to screen (null target).
    if (this._toneMap) {
      this._matToneMap.uniforms.tMap.value = current.texture;
      this._fsMesh.material = this._matToneMap;
      r.setRenderTarget(null);
      r.render(this._fsScene, this._fsCamera);
    } else {
      // No tone map — blit current result straight to screen.
      this._pass(this._matBlit, current.texture, null);
    }

    // Restore renderer state.
    r.setRenderTarget(null);
    return true;
  }

  // Recreate render targets at the new canvas size. Call on window resize.
  resize(w, h) {
    this._w = 0; // force re-creation on next render
    this._h = 0;
    this._ensureTargets(w, h);
  }

  // Release every GPU resource this pipeline owns. Call on teardown (renderer
  // re-init). Idempotent: nulls the targets so a double-call no-ops.
  dispose() {
    for (const rt of [this._rtScene, this._rtA, this._rtB, this._rtBloom, this._rtBloom2]) {
      disposeRenderTarget(rt);
    }
    this._rtScene = this._rtA = this._rtB = this._rtBloom = this._rtBloom2 = null;
    this._fsGeo?.dispose();
    for (const m of [this._matBlit, this._matDof, this._matMotionBlur, this._matBrightpass,
      this._matBlurH, this._matBlurV, this._matBloomComp, this._matToneMap]) {
      m?.dispose();
    }
  }
}
