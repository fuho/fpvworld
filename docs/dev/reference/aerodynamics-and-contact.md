# Aerodynamics and Ground Contact Resolution

Subsystem: `rust/src/physics/aero.rs`, `rust/src/physics/contact.rs`, `rust/src/colliders.rs`

These three files together cover all aerodynamic force modifiers and the impulse-based collision solver used by the realistic physics model (`RealisticPhysics` in `realistic.rs`). The hub-force and translational-lift accumulation in `calculate_forces` is intentionally left in `realistic.rs` because those terms are interleaved with the main float accumulation loop in a way that changing the summation order would alter results.

---

## 1. AeroParams (`aero.rs`)

`AeroParams` is a single `#[derive(Clone, Copy, Debug, PartialEq)]` struct holding 18 fittable coefficients. `Default::default()` reproduces the pre-refactor constant values exactly. This design lets the headless CMA-ego tuner target the entire calibration surface as one struct rather than scattered `pub(in crate::physics) const` values.

Two values are explicitly **not** in the struct because they are construction-time parameters that require rebuilding data structures when changed:

| Const | Value | Reason outside struct |
|---|---|---|
| `PROPWASH_CUTOFF_HZ` | 15.0 Hz | Sets the PT1 filter pole at construction time |
| `PROPWASH_SEED` | `0x50524F50_57415348` (`"PROPWASH"`) | Seeds the per-engine RNG for test reproducibility |

### Hub-force fields (`c_h`, `hub_height_above_cog_m`)

`c_h: f64` — Rotor in-plane hub-force coefficient (1/(m/s)). The applied force per motor is:

```
H_i = -(c_h · thrust_i) · v_inplane_body
```

The term is **thrust-scaled** so it is fleet-correct: a cinelog35 motor producing 9 N and a micro-whoop motor at 0.15 N both get `H/T ≈ c_h · v_inplane`, matching the Leishman advance-ratio bound μ/2 ≈ 0.03 at 15 m/s cruise → `c_h ≈ 2e-3`.

Default `c_h = 2.0e-3` is physically faithful but **imperceptible to a pilot** at the calibrated value. A closed-loop sweep (2026-06-20, nazgul5 + cinelog35, Angle mode) quantified this:

| c_h | ×default | Δtop-speed | Δlean (ss) | Effect |
|---|---|---|---|---|
| 2e-3 | 1× | 1.1 m/s | 1.3° | imperceptible |
| 2e-2 | 10× | 5.2 m/s | 5.5° | threshold of "felt" |
| 6e-2 | 30× | 11 m/s | 12.5° | clearly felt — mostly drag |
| 6e-1+ | 300×+ | — | 45–160° | UNSTABLE |

The dominant felt effect is forward **drag**, not attitude. The 1.5 cm hub moment arm and the rate PID absorb the pitch torque entirely at 2e-3. See the `c_h` field doc comment for the full table.

`hub_height_above_cog_m: f64` — Z-offset of the rotor hub above the CoG plane (m). Default 0.015. Motor arm positions sit at z = 0; without this offset `arm × h_body` collapses to pure yaw and there is no pitch-back torque. 0.015 m ≈ half the prop radius for a 1S whoop; larger frames need a larger value.

### Translational-lift fields (`k_tl`, `tl_max_frac`, `tl_omega_min`)

`k_tl: f64` — Thrust-fraction boost coefficient (1/(m/s)²). Each motor's thrust is boosted by `k_tl · v_h²` when the disc translates horizontally into undisturbed air. Default 7e-5 gives ~1.6% boost at 15 m/s. Zero at hover. Thrust-scaled (per motor) for fleet correctness.

`tl_max_frac: f64` — Hard cap on the per-motor boost fraction. Default 0.06 (6%). Prevents the induced-efficiency gain from running away at extreme speeds or inverting the throttle map.

`tl_omega_min: f64` — Motor speed (rad/s) below which TL is suppressed. Default 1.0 rad/s. A stopped or near-stopped disc on a crashed/sliding craft gets no inflow-efficiency gain.

### Bluff-body drag (`edge_on_area_fraction`)

`edge_on_area_fraction: f64` — Edge-on (body x/y face) drag area as a fraction of the disc-plane area. Default 0.35. A starting placeholder pending flight tests; ducted whoops are draggier edge-on (~0.5).

### Propwash / VRS oscillation fields

| Field | Default | Meaning |
|---|---|---|
| `propwash_onset_m_s` | 3.0 m/s | Axial descent speed where propwash starts |
| `propwash_full_m_s` | 8.0 m/s | Axial descent speed at full burble intensity |
| `propwash_torque_scale` | 0.12 | Roll/pitch noise amplitude scale |
| `propwash_flutter` | 0.10 | Peak per-motor thrust-flutter fraction at full intensity |
| `propwash_ref_disc_loading` | 126.0 N/m² | 5-inch freestyle reference disc loading (intensity scaling) |

`propwash_torque_scale` was reduced from 0.3 to 0.12 to keep the burble felt without tumbling small craft.

### Wayne-Johnson VRS mean-thrust fields

These four coefficients define the cubic polynomial T_vrs/T_hover = c0 + c1·λ + c2·λ² + c3·λ³ (λ = v_z/v_h, λ < 0 in descent). Defaults are a two-point Washizu/Wolkovitch fit: ratio(0)=1 and ratio'(0)=0 → c0=1.0, c1=0.0, with c2=-0.30 and c3=-0.15 giving ~15% peak loss at λ=-1 and recovery near λ=-2. All are **placeholders pending flight-log calibration** (see module doc comment).

| Field | Default | Role |
|---|---|---|
| `vrs_jw_c0` | 1.0 | Constant term (ratio=1.0 at hover) |
| `vrs_jw_c1` | 0.0 | Linear term (smooth tangent at hover) |
| `vrs_jw_c2` | -0.30 | Quadratic (trough depth) |
| `vrs_jw_c3` | -0.15 | Cubic (trough asymmetry / recovery) |
| `vrs_onset_lambda` | -0.15 | λ where VRS window begins |
| `vrs_deep_lambda` | -2.0 | λ at the deep-VRS / windmill-brake boundary |
| `vrs_blend_margin` | 0.15 | Cosine-blend half-width at each window edge |

Reference: Johnson (1980) "Helicopter Theory" §4-3.

---

## 2. Aero Logic (`aero.rs`)

All methods are `impl RealisticPhysics` blocks inside `aero.rs` with `pub(in crate::physics)` visibility (visible within the physics module only).

### `update_propwash(&mut self, dt: f64)` (line 129)

Called once per physics step from the integrator. Drives both the stochastic burble and the VRS mean-thrust correction.

**Intensity calculation:**

1. Compute `axial = velocity · up_body` (negative = descending through the disc) and `horizontal = |v_xy|`.
2. If `axial < -propwash_onset_m_s` **and** `horizontal < 1.5 · |axial|` (still inside own wake): ramp `intensity` linearly from 0 to 1 over `[onset, full_m_s]`.
3. Scale intensity by the disc-loading ratio `(weight/disc_area) / propwash_ref_disc_loading`, clamped to 2×. Higher disc-loaded craft sit deeper in their own wake and shake harder.

**Torque noise:**

```
amp = intensity · g · mass · arm_length · propwash_torque_scale
propwash_torque = DVec3(amp · LP[0](noise_x), amp · LP[1](noise_y), 0)
```

The two LP filters (`propwash_torque_lp`) run continuously on raw noise even when intensity is zero, so the burble emerges with its spectral shape already developed when descent begins rather than starting from a cold state. The cutoff is fixed at `PROPWASH_CUTOFF_HZ = 15.0 Hz` (module const, not a struct field).

**Flutter:**

```
propwash_flutter[i] = 1.0 + propwash_flutter_param · intensity · LP[i](noise)
```

Per-motor multiplier applied to thrust in the power train. Provides zero-mean oscillation that layers over the mean VRS correction.

**VRS mean factor:**

At the end of `update_propwash`, `self.vrs_mean_factor = self.compute_vrs_mean_factor(axial, horizontal)` is called.

### `compute_vrs_mean_factor(axial_descent, horizontal) -> f64` (line 185)

Returns a multiplier in `(0, 1]` applied to motor thrust. Returns 1.0 immediately if:
- `axial_descent >= 0` (climbing or hovering)
- `horizontal >= 1.5 · |axial_descent|` (flying out of own wake into undisturbed air)

Otherwise:

1. **Compute hover induced velocity** `v_h = sqrt(T_total / (2 · rho · A_disc))`. Total thrust is floored at 1e-6 N and disc area at 1e-9 m² to avoid NaN. If `v_h < 1e-6` the disc is idle; return 1.0.
2. **Compute λ** = `axial_descent / v_h` (negative in descent).
3. If `λ >= vrs_onset_lambda` or `λ <= vrs_deep_lambda`: return 1.0 (outside VRS window).
4. **Johnson cubic**: `ratio = c0 + c1·λ + c2·λ² + c3·λ³`, clamped to [0, 1] (thrust loss only, never gain).
5. **Cosine blends** at both window edges prevent step discontinuities:
   - `onset_blend`: cosine ramp over `vrs_blend_margin` as λ enters below `vrs_onset_lambda`
   - `deep_blend`: cosine ramp over `vrs_blend_margin` as λ approaches `vrs_deep_lambda` from above
   - `blend = onset_blend · deep_blend`
6. Return `1.0 - blend · (1.0 - raw_factor)`.

The `vrs_blend_margin = 0.15` in λ units guarantees no jump > ~5% per 0.1 m/s step at the boundary (validated by `test_vrs_smooth_boundary_and_finite`).

### `ground_effect_boost(&self) -> f64` (line 261)

Image-rotor form: `1 / (1 - (R/(4h))²)`, where R is prop radius and h is disc height above terrain.

- Height: `h = position.z - terrain.height_at(x,y) - FRAME_HALF_HEIGHT_M`. `FRAME_HALF_HEIGHT_M = 0.02` m is imported from `contact.rs` to align the prop-disc estimate with the resting CoG convention.
- Fade range: 1.5 prop diameters. Above this, returns 1.0 immediately.
- Below `h = R/2`: formula validity breaks down; boost saturates at `config::GROUND_EFFECT_FACTOR`.
- Fade: `(fade_top - h) / (0.5 · diameter)`, clamped [0,1]. Smoothly removes residual boost at the upper edge so there is no step.
- Returns `1.0 + (raw - 1.0) · fade`.

Uses a single CoG height for all motors (per the comment: per-motor height over slopes is overkill).

---

## 3. Ground Contact (`contact.rs`)

### Constants — why they are consts, not a struct

Unlike `AeroParams`, these values are **physical/behavioural constants**, not blackbox-calibration placeholders. They encode fixed physics (Coulomb cone, material restitution, strike threshold) rather than model coefficients that will be fit to flight logs. The module doc comment states this distinction explicitly; moving them to a struct would imply they are tunable fitting parameters when they are not.

All constants have visibility `pub(in crate::physics)` (physics-module private) and are accessed from `contact.rs` methods as `CONST_NAME` directly.

| Const | Value | Meaning |
|---|---|---|
| `GROUND_FRICTION_MU` | 0.7 | Coulomb friction (grass-ish), used when powered |
| `GROUND_FRICTION_MU_TUMBLE` | 1.6 | Friction for crashed/unpowered slide: arms and props dig in |
| `GROUND_PLOUGH_PER_S` | 2.5 s⁻¹ | Velocity-proportional ploughing drag (tangential), on top of Coulomb |
| `GROUND_RESTITUTION` | 0.25 | Fraction of normal speed kept on bounce |
| `GROUND_BOUNCE_MIN_SPEED` | 1.0 m/s | Impacts below this speed don't bounce (restitution = 0) |
| `CRASH_IMPACT_SPEED` | 3.5 m/s | Closing speed into the surface that registers as a crash (~0.6 m drop) |
| `CRASH_TILT_UP_Z` | 0.3 | body-up · contact-normal below this ≈ tilted >72° → props first |
| `CRASH_TILT_MIN_SPEED` | 1.0 m/s | Minimum speed for tilt-crash detection |
| `CONTACT_SOLVER_ITERATIONS` | 4 | Sequential-impulse passes per step |
| `PROP_STRIKE_MIN_SPEED` | 2.0 m/s | Strike speed below which no prop damage accumulates |
| `PROP_STRIKE_DAMAGE_PER_M_S` | 0.25 | Damage fraction per m/s above threshold |
| `FRAME_HALF_HEIGHT_M` | 0.02 m | CoG-to-prop-disc Z-offset; also imported by `aero.rs` for ground-effect height |

### `apply_ground_contact(&mut self, dt: f64)` (contact.rs line 61)

Step-by-step flow:

**1. Gather contact points**

Iterates `self.contact_points` (a set of body-frame offsets, tagged with optional prop index). For each:
- Transform to world frame: `world = position + rot * p.pos`.
- Query `terrain.height_at(world.x, world.y)`. If `ground - world.z > 0` (penetrating), record a `Contact { r, n, prop, splash }`.
  - `r = rot * p.pos` (CoG → contact, world frame)
  - `n = terrain.normal_at(world.x, world.y)`
  - `splash = ground < terrain.splash_level_at(world.x, world.y)` (global ocean or inland lake)
- Also query `world_colliders.point_hit(world, POINT_SKIN_M)`. If a hit is returned, record a contact with the collider's normal and track the deepest push vector separately for positional correction.

If no contacts: `on_ground = false`, return.

**2. Crash detection** (touchdown only, not god_mode)

- `impact` = max over all contacts of `-(v_point · n)` where `v_point = linear_velocity + omega_world × r`. This is the closing speed along the contact normal — a grazing skim has near-zero impact even at high total speed.
- `hard_normal`: `impact > CRASH_IMPACT_SPEED`
- `props_first`: `up · contact_normal[0] < CRASH_TILT_UP_Z && speed > CRASH_TILT_MIN_SPEED`
- If `splash || (!turtling && (hard_normal || props_first))`: set `crashed = true`, `armed = false`.

Turtle-flip mode (`turtle_mode && armed`) bypasses crash detection so the intentional inverted motor spin doesn't re-crash.

**3. Prop-strike damage**

For each contact with `prop = Some(i)`: if closing speed `> PROP_STRIKE_MIN_SPEED` and the motor is spinning (`current_rpm > 0.1 · max_rpm`), accumulate `damage[i] += (strike - threshold) · PROP_STRIKE_DAMAGE_PER_M_S`, clamped at 1.0. Damage feeds the motor model's thrust and drag-torque coefficients (`thrust ∝ (1-d)³`), so RPM, current, and yaw authority all degrade — not a post-hoc thrust multiplier.

**4. Sequential impulse solver**

```
inv_inertia_world(v) = rot * (rot⁻¹ * v / moi_xyz)
```

This converts a world-frame vector through body frame, applies the diagonal inertia tensor, and converts back. Angular velocity lives in body frame; impulses arrive in world frame.

Friction mode: `mu = GROUND_FRICTION_MU` (powered) or `GROUND_FRICTION_MU_TUMBLE` (crashed/unpowered).

Restitution: `GROUND_RESTITUTION` if `impact > GROUND_BOUNCE_MIN_SPEED`, else 0.

For `CONTACT_SOLVER_ITERATIONS = 4` passes over all contacts:
- Recompute point velocity `v_pt = linear_velocity + omega_world × r`.
- If `v_n = v_pt · n < 0` (still approaching):
  - Effective mass at contact point: `k_n = 1/mass + n · (inv_I(r × n) × r)`
  - Normal impulse: `j_n = -(1 + restitution) · v_n / k_n`
  - Apply: `linear_velocity += j_n · n / mass`; `angular_velocity += rot⁻¹ · inv_I(r × (n · j_n))`
  - Friction: recompute tangential velocity `v_t` after normal impulse.
    - `k_t = 1/mass + t · (inv_I(r × t) × r)`
    - `j_t = min(|v_t| / k_t, mu · j_n)` (Coulomb cone clamp)
    - Apply friction impulse along `t = -v_t / |v_t|`

Multiple passes let contacts coupled through the body (e.g. two arms touching the ground simultaneously) settle their residuals.

**5. Ploughing drag** (unpowered only)

After impulses: `linear_velocity -= v_tangential · min(GROUND_PLOUGH_PER_S · dt, 1.0)`. This is a per-step velocity-proportional damping on the surface-tangential component only. On top of Coulomb friction, it stops a 12 m/s crash slide in a few meters instead of tens of meters.

**6. Positional correction**

- `position.z += max_depth` (deepest terrain penetration, keeps the CoG exactly on the surface).
- `position += collider_push` (deepest world-collider push along its normal, resolves resting against walls or rooftops).

---

## 4. Static World Colliders (`colliders.rs`)

### Primitive shapes (`ColliderShape`)

Serde-deserialized from the frontend's `world-assets.js` procedural layout (physics frame: x east, y north, z up). The four variants are listed below.

| Variant | Fields | Notes |
|---|---|---|
| `Cylinder` | `a`, `b`, `radius`, optional `inner_radius` | Flat ends at the endpoints, optional open bore |
| `Capsule` | `a`, `b` ([f64;3]), `radius` | Segment `a..b` with round ends |
| `Sphere` | `center` ([f64;3]), `radius` | |
| `Box` | `center` ([f64;3]), `half` ([f64;3]), `yaw` (f64, default 0) | Yaw-only rotation (Z axis) |

### XY-grid broadphase (`ColliderSet`)

`GRID_CELL_M = 8.0` m per cell. Each shape is registered into every cell its XY AABB touches, padded by `GRID_PAD_M = 0.5` m. The 0.5 m pad covers `POINT_SKIN_M = 0.012` m comfortably and any single-step motion that matters; it is generous intentionally (the comment notes the memory cost is small).

Construction (`ColliderSet::new`): for each shape, compute XY AABB, expand by `GRID_PAD_M`, snap to cell coordinates, insert the shape index into every covered cell's `Vec<u32>`. The `Box` XY AABB is conservatively the circumscribed radius in XY (`hypot(half.x, half.y)`), ignoring yaw — correct because the AABB only needs to be a superset.

Lookup (`point_hit(p, skin) -> Option<PointHit>`): compute the cell key from `(p.x / cell_m).floor()`, look up that single cell, test all shapes in it, return the deepest penetrating hit.

### `point_penetration(p, skin) -> Option<PointHit>` (line 67)

**Sphere** (line 69): `depth = radius + skin - |p - center|`. Normal is the push-out direction from center; defaults to `DVec3::Z` if the point is exactly at center.

**Cylinder** uses distances to the closest cap and the outer wall or optional inner wall. Outside a rim, the two distances combine by the Pythagorean theorem. Inside, contact pushes toward the nearest free surface. The bore wall pushes toward the axis.

**Capsule** (line 80): project `p` onto the segment `a..b` (clamped parameter t ∈ [0,1]), find closest point, then identical sphere logic against that closest point.

**Box** (line 99): rotate `p` into box-local space by `DQuat::from_rotation_z(yaw).inverse()`. Compute `q = |local| - half`.

- If `q.max_element() >= skin`: outside the skin, no hit.
- If `q.max_element() <= 0.0`: **inside the box** — push out through the nearest face. The face is the axis with the highest (least-negative) `q` value; depth is `-q_axis + skin`. Normal is rotated back to world frame.
- Otherwise: **outside the box, inside the skin** — closest-point push. `clamped = local.clamp(-half, half)`, `d = local - clamped`, `dist = |d|`. If `dist >= skin` or `dist <= 1e-12`: no hit. Normal = `rot * (d / dist)`, depth = `skin - dist`.

### `POINT_SKIN_M = 0.012` m

Hull contact points are mathematical points; the 12 mm skin gives them a frame's worth of thickness so thin objects (wires, rails) still register contact before the point passes fully through. The skin is included in penetration depth but only the **excess over the skin** is used for the positional push in `apply_ground_contact` (line 102):

```rust
let push = (hit.depth - crate::colliders::POINT_SKIN_M).max(0.0);
```

This means a resting craft sits ON the shape surface, not hovering 12 mm above it.
