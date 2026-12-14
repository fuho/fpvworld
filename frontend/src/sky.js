import * as THREE from 'three';

// SkyDome — procedural sky gradient with sun disc and low-poly cloud puffs.
// Does NOT fight weather.js or renderer.js: it sits below scene content
// (renderOrder -1000, depthWrite off, fog off) and reads weather state each
// frame via update(). All ownership of scene.background and scene.fog stays
// in weather.js/renderer.js; we just augment the look.

// ---- Shader source ----

const vertSky = /* glsl */`
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const fragSky = /* glsl */`
uniform vec3 uSkyZenith;    // deep blue overhead
uniform vec3 uSkyHorizon;   // haze / fog color at horizon
uniform vec3 uNightColor;   // tint when sun is below horizon
uniform vec3 uSunDir;       // normalized sun direction (Three.js world, y=up)
uniform float uSunSize;     // cos of sun angular radius
uniform float uSunStrength; // 0..1 based on elevation
uniform float uHaze;        // 0..1 from weather state
uniform float uDayness;     // 0..1 from elevation ramp

varying vec3 vWorldPos;

void main() {
  vec3 dir = normalize(vWorldPos - cameraPosition);

  // Vertical gradient: zenith at top, horizon color where y approaches 0.
  float up = max(dir.y, 0.0);
  float horiz = 1.0 - up;
  vec3 sky = mix(uSkyHorizon, uSkyZenith, pow(up, 0.6));

  // Night transition at negative elevation — blend toward night color.
  sky = mix(uNightColor, sky, clamp(uDayness + 0.15, 0.0, 1.0));

  // Extra haze at horizon: thickens the atmosphere band.
  float hazeBand = pow(horiz, 3.0) * uHaze;
  sky = mix(sky, uSkyHorizon, hazeBand * 0.6);

  // Sun disc + glow halo.
  float sunDot = dot(dir, uSunDir);
  // Sharp disc
  float disc = smoothstep(uSunSize - 0.002, uSunSize + 0.002, sunDot);
  // Wide glow that falls off quickly
  float glow = pow(max(sunDot, 0.0), 64.0) * 0.4 * uSunStrength;
  // Medium corona
  float corona = pow(max(sunDot, 0.0), 200.0) * 0.8 * uSunStrength;

  vec3 sunColor = mix(vec3(1.0, 0.85, 0.5), vec3(1.0, 1.0, 0.9), uSunStrength);
  sky += sunColor * (disc * uSunStrength + corona + glow);

  // Match the output transform used by fogged terrain and water.
  gl_FragColor = vec4(clamp(sky, 0.0, 1.5), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// ---- Cloud puff geometry ----

function makePuff(radius) {
  const geo = new THREE.IcosahedronGeometry(radius, 1);
  const mat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.75,
    depthWrite: false,
    fog: false,
  });
  return new THREE.Mesh(geo, mat);
}

// ---- SkyDome ----

export class SkyDome {
  constructor(renderer) {
    this._renderer = renderer;
    this._scene = renderer.scene;

    // Dome sphere — BackSide so we see the inside.
    const geo = new THREE.SphereGeometry(800, 32, 16);
    const mat = new THREE.ShaderMaterial({
      vertexShader: vertSky,
      fragmentShader: fragSky,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uSkyZenith:   { value: new THREE.Color(0x1a4b8c) },
        uSkyHorizon:  { value: new THREE.Color(0xbfd0e0) },
        uNightColor:  { value: new THREE.Color(0x0b1026) },
        uSunDir:      { value: new THREE.Vector3(0, 1, 0) },
        uSunSize:     { value: Math.cos(THREE.MathUtils.degToRad(1.2)) },
        uSunStrength: { value: 1.0 },
        uHaze:        { value: 0.0 },
        uDayness:     { value: 1.0 },
      },
    });

    this._dome = new THREE.Mesh(geo, mat);
    this._dome.renderOrder = -1000;
    // Dome should always follow the camera — ignore frustum culling.
    this._dome.frustumCulled = false;
    // Avoid duplicating the sky sphere when renderer-terrain-sun already mounts AtmosphericSkyDome.
    this._hasPrimarySky = !!this._scene.getObjectByName?.('AtmosphericSkyDome');
    if (this._hasPrimarySky) this._dome.visible = false;
    this._scene.add(this._dome);

    // Cloud puffs: 5 groups, each 3 merged spheroids at different altitudes.
    this._cloudGroup = new THREE.Group();
    this._cloudPuffs = [];
    for (let i = 0; i < 5; i++) {
      const g = new THREE.Group();
      for (let j = 0; j < 3; j++) {
        const p = makePuff(18 + Math.random() * 12);
        p.position.set(
          (Math.random() - 0.5) * 30,
          (Math.random() - 0.5) * 8,
          (Math.random() - 0.5) * 20,
        );
        p.scale.set(1 + Math.random() * 0.4, 0.5 + Math.random() * 0.3, 1 + Math.random() * 0.4);
        g.add(p);
      }
      // Scatter them around the sky in a rough ring.
      const angle = (i / 5) * Math.PI * 2;
      const dist = 80 + Math.random() * 120;
      g.position.set(
        Math.cos(angle) * dist,
        90 + Math.random() * 60,
        Math.sin(angle) * dist,
      );
      this._cloudGroup.add(g);
      this._cloudPuffs.push(g);
    }
    this._cloudGroup.visible = false;
    this._scene.add(this._cloudGroup);

    // Working vectors (avoid alloc each frame).
    this._sunDirThree = new THREE.Vector3();
    this._cameraPos = new THREE.Vector3();

    this._visible = true;
  }

  get visible() { return this._visible; }
  set visible(v) {
    this._visible = v;
    this._dome.visible = v && !this._hasPrimarySky;
    // Cloud visibility is also gated by weather.cloud > 0.1 inside update().
    if (!v) this._cloudGroup.visible = false;
  }

  // Called each frame. weatherState: { haze, cloud, rain, tint, windSpeed }
  update(weatherState, dt) {
    if (!this._visible) return;

    const ws = weatherState ?? {};
    const haze = ws.haze ?? 0;
    const cloud = ws.cloud ?? 0;
    const windSpeed = ws.windSpeed ?? 0;

    // --- Sun direction ---
    const azEl = this._renderer.getSunAzEl?.() ?? { azimuthDeg: 180, elevationDeg: 45 };
    const az = THREE.MathUtils.degToRad(azEl.azimuthDeg);
    const el = THREE.MathUtils.degToRad(azEl.elevationDeg);
    // Three.js frame: x=east, y=up, z=south
    const east = Math.sin(az) * Math.cos(el);
    const north = Math.cos(az) * Math.cos(el);
    this._sunDirThree.set(east, Math.sin(el), -north).normalize();

    // Ramps matching renderer.js setSunDate.
    const t = (lo, hi, x) => Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
    const elevDeg = azEl.elevationDeg;
    const dayness = t(-6, 10, elevDeg);
    const warmth = 1 - t(2, 30, elevDeg);
    const sunStrength = t(-2, 8, elevDeg);

    // --- Derive sky colors from background (renderer sets it from sun) ---
    // Read the live scene.background color so we stay in sync with the solar math.
    const bgColor = this._scene.background instanceof THREE.Color
      ? this._scene.background
      : new THREE.Color(0x87ceeb);

    // Zenith is darker/deeper than the horizon background color.
    const zenithColor = bgColor.clone().multiplyScalar(0.55).lerp(new THREE.Color(0x0a1a4a), 0.3 + (1 - dayness) * 0.5);
    // Horizon color comes from fog (which weather.js already tinted).
    const horizonColor = this._scene.fog?.color instanceof THREE.Color
      ? this._scene.fog.color.clone()
      : bgColor.clone();
    // Warm up horizon when sun is low.
    horizonColor.lerp(new THREE.Color(0xe08a52), warmth * sunStrength * 0.5);

    // Rain darkens the sky.
    if ((ws.rain ?? 0) > 0) {
      const rainDark = 1 - (ws.rain ?? 0) * 0.35;
      zenithColor.multiplyScalar(rainDark);
      horizonColor.multiplyScalar(rainDark);
    }

    // --- Set uniforms ---
    const u = this._dome.material.uniforms;
    u.uSkyZenith.value.copy(zenithColor);
    u.uSkyHorizon.value.copy(horizonColor);
    u.uNightColor.value.set(0x0b1026);
    u.uSunDir.value.copy(this._sunDirThree);
    u.uSunStrength.value = sunStrength;
    u.uHaze.value = haze;
    u.uDayness.value = dayness;

    // Pin dome to camera position so it never gets clipped.
    const cam = this._renderer.activeCamera;
    if (cam) {
      cam.getWorldPosition(this._cameraPos);
      this._dome.position.copy(this._cameraPos);
    }

    // --- Fog density from haze ---
    if (this._scene.fog) {
      // Near: lerp(200, 30, haze), Far: lerp(800, 120, haze)
      this._scene.fog.near = THREE.MathUtils.lerp(200, 30, haze);
      this._scene.fog.far  = THREE.MathUtils.lerp(800, 120, haze);
    }

    // --- Cloud puffs ---
    const showClouds = this._visible && cloud > 0.1;
    this._cloudGroup.visible = showClouds;
    if (showClouds) {
      // Drift in the wind direction. Wind direction assumed blowing toward +X for
      // simplicity; caller can pass a windDir if needed in a future extension.
      const driftSpeed = windSpeed * 0.03; // slow drift: visually believable
      const driftX = driftSpeed * (dt ?? 0.016);

      this._cloudPuffs.forEach((g, i) => {
        g.position.x += driftX;
        // Wrap around when they drift too far (±300 m).
        if (g.position.x > 300) g.position.x -= 600;
        if (g.position.x < -300) g.position.x += 600;

        // Cloud opacity and color from state.
        const opacity = cloud * 0.8;
        const darkness = 1 - (ws.rain ?? 0) * 0.5 - haze * 0.15;
        g.children.forEach(puff => {
          puff.material.opacity = opacity;
          puff.material.color.setRGB(darkness, darkness, darkness);
        });
      });
    }
  }

  dispose() {
    this._dome.geometry.dispose();
    this._dome.material.dispose();
    this._scene.remove(this._dome);

    this._cloudPuffs.forEach(g => {
      g.children.forEach(p => {
        p.geometry.dispose();
        p.material.dispose();
      });
    });
    this._scene.remove(this._cloudGroup);
  }
}

// ---- Render Quality Panel ----

// Build a small render-quality panel: a <div> with controls for pixel ratio,
// shadow quality, exposure, and cine post-FX toggles. Returns { el, getSettings, setOnChange }.
export function buildRenderQualityPanel() {
  let _onChange = null;

  function notify() {
    if (_onChange) _onChange(getSettings());
  }

  // Shared style helpers.
  const row = (label, control) => {
    const d = document.createElement('div');
    d.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;';
    const lbl = document.createElement('label');
    lbl.textContent = label;
    lbl.style.cssText = 'margin-right:8px;white-space:nowrap;';
    d.appendChild(lbl);
    d.appendChild(control);
    return d;
  };

  // Pixel ratio.
  const prSelect = document.createElement('select');
  prSelect.style.cssText = 'background:#222;color:#eee;border:1px solid #444;font:inherit;';
  [['0.5x', 0.5], ['1.0x', 1.0], ['1.5x', 1.5], ['native', window.devicePixelRatio ?? 1]]
    .forEach(([label, val]) => {
      const o = document.createElement('option');
      o.textContent = label;
      o.value = val;
      if (val === 1.0) o.selected = true;
      prSelect.appendChild(o);
    });
  prSelect.addEventListener('change', notify);

  // Shadow quality.
  const shSelect = document.createElement('select');
  shSelect.style.cssText = 'background:#222;color:#eee;border:1px solid #444;font:inherit;';
  [['Off', 0], ['Low', 1024], ['Medium', 2048], ['High', 4096]]
    .forEach(([label, val]) => {
      const o = document.createElement('option');
      o.textContent = label;
      o.value = val;
      if (val === 2048) o.selected = true;
      shSelect.appendChild(o);
    });
  shSelect.addEventListener('change', notify);

  // Exposure.
  const expInput = document.createElement('input');
  expInput.type = 'range';
  expInput.min = 0.5; expInput.max = 2.0; expInput.step = 0.1; expInput.value = 1.0;
  expInput.style.cssText = 'width:90px;accent-color:#4af;';
  expInput.addEventListener('input', notify);

  // Cine toggles.
  function checkbox(defaultVal) {
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = defaultVal;
    cb.style.accentColor = '#4af';
    cb.addEventListener('change', notify);
    return cb;
  }
  const cbDoF   = checkbox(false);
  const cbBlur  = checkbox(false);
  const cbBloom = checkbox(false);

  // Assemble.
  const el = document.createElement('div');
  el.style.cssText = [
    'background:rgba(16,16,24,0.88)',
    'color:#dde',
    'font:11px/1.5 monospace',
    'padding:10px 12px',
    'border:1px solid #334',
    'border-radius:6px',
    'min-width:200px',
    'user-select:none',
  ].join(';');

  const title = document.createElement('div');
  title.textContent = 'RENDER QUALITY';
  title.style.cssText = 'font-weight:bold;letter-spacing:0.05em;margin-bottom:8px;color:#aef;';
  el.appendChild(title);

  el.appendChild(row('Pixel Ratio', prSelect));
  el.appendChild(row('Shadows', shSelect));

  // Exposure with live value label.
  const expWrap = document.createElement('div');
  expWrap.style.cssText = 'display:flex;gap:6px;align-items:center;';
  const expLabel = document.createElement('span');
  expLabel.style.cssText = 'min-width:28px;text-align:right;color:#aef;';
  expLabel.textContent = '1.0';
  expInput.addEventListener('input', () => { expLabel.textContent = Number(expInput.value).toFixed(1); });
  expWrap.appendChild(expInput);
  expWrap.appendChild(expLabel);
  el.appendChild(row('Exposure', expWrap));

  el.appendChild(row('Cine DoF',   cbDoF));
  el.appendChild(row('Cine Blur',  cbBlur));
  el.appendChild(row('Cine Bloom', cbBloom));

  function getSettings() {
    return {
      pixelRatio:  parseFloat(prSelect.value),
      shadows:     parseInt(shSelect.value, 10),
      exposure:    parseFloat(expInput.value),
      cineDoF:     cbDoF.checked,
      cineBlur:    cbBlur.checked,
      cineBloom:   cbBloom.checked,
    };
  }

  function setOnChange(fn) {
    _onChange = fn;
  }

  return { el, getSettings, setOnChange };
}
