use std::collections::HashMap;

use glam::{DQuat, DVec3};
use serde::Deserialize;

/// Static world collision primitives, deserialized straight from the
/// frontend's procedural world layout (frontend/src/world-assets.js authors
/// them in the physics frame: x east, y north, z up).
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum ColliderShape {
    /// A finite cylinder whose endpoints are the centres of the flat faces.
    Cylinder {
        /// Set for open pipes. Zero gives a solid cylinder.
        #[serde(default)]
        inner_radius: f64,
        a: [f64; 3],
        b: [f64; 3],
        radius: f64,
    },
    Capsule {
        a: [f64; 3],
        b: [f64; 3],
        radius: f64,
    },
    Tunnel(Tunnel),
    Sphere {
        center: [f64; 3],
        radius: f64,
    },
    Box {
        center: [f64; 3],
        half: [f64; 3],
        #[serde(default)]
        yaw: f64,
    },
}

/// Contact thickness of a drone hull point against world geometry: hull
/// points are mathematical points, this gives them a frame's worth of skin
/// so wires and thin rails still register.
pub const POINT_SKIN_M: f64 = 0.012;

/// A point-vs-shape penetration result.
#[derive(Debug, Clone, Copy)]
pub struct PointHit {
    /// Push-out direction (unit, away from the shape surface).
    pub normal: DVec3,
    /// Penetration depth along the normal (already includes the skin).
    pub depth: f64,
}

#[derive(Debug,Clone,Deserialize)]
pub struct Tunnel {
    entry:[f64;3], exit:[f64;3], radius:f64, clearance:f64,
}

impl Tunnel {
    // Signed lateral offset and height in a road-aligned vertical section.
    // Include a narrow shell for the maximum motion of a 1 ms hull step.
    fn section(&self,p:DVec3)->Option<(f64,f64,DVec3,DVec3)> {
        let a=DVec3::from(self.entry);
        let delta=DVec3::from(self.exit)-a;
        let len=delta.truncate().length();
        if len<1e-6 {return None;}
        let axis=delta.with_z(0.)/len;
        let side=DVec3::Z.cross(axis);
        let along=(p-a).dot(axis);
        let w=(p-a).dot(side);
        let up=DVec3::Z-axis*(delta.z/len);
        let h=(p-a).dot(up);
        let rise=(h-self.clearance+self.radius).max(0.);
        if along<0. || along>len || h< -0.5 || w.hypot(rise)>self.radius+0.5 {return None;}
        Some((w,h,side,up))
    }
    fn hit(&self,p:DVec3,skin:f64)->Option<PointHit>{
        let (w,h,side,up)=self.section(p)?;
        let rise=(h-self.clearance+self.radius).max(0.);
        let wall=self.radius-w.hypot(rise);
        let floor=h/up.length();
        let depth=skin-floor.min(wall);
        if depth<=0. {return None;}
        let normal=if floor<wall {up.normalize()} else {(-side*w-up*rise).normalize_or_zero()};
        Some(PointHit{normal,depth})
    }
}

impl ColliderShape {
    fn xy_aabb(&self) -> (f64, f64, f64, f64) {
        match self {
            ColliderShape::Tunnel(Tunnel{entry:a,exit:b,radius,..}) |
            ColliderShape::Cylinder { a, b, radius, .. } | ColliderShape::Capsule { a, b, radius } => (
                a[0].min(b[0]) - radius,
                a[1].min(b[1]) - radius,
                a[0].max(b[0]) + radius,
                a[1].max(b[1]) + radius,
            ),
            ColliderShape::Sphere { center, radius } => (
                center[0] - radius,
                center[1] - radius,
                center[0] + radius,
                center[1] + radius,
            ),
            ColliderShape::Box { center, half, .. } => {
                // Conservative: circumscribed radius in the XY plane.
                let r = half[0].hypot(half[1]);
                (center[0] - r, center[1] - r, center[0] + r, center[1] + r)
            }
        }
    }

    /// Penetration of point `p` (with `skin` radius) into this shape.
    pub fn point_penetration(&self, p: DVec3, skin: f64) -> Option<PointHit> {
        match self {
            ColliderShape::Tunnel(t)=>t.hit(p,skin),
            ColliderShape::Sphere { center, radius } => {
                let c = DVec3::from(*center);
                let d = p - c;
                let dist = d.length();
                let depth = radius + skin - dist;
                if depth <= 0.0 {
                    return None;
                }
                let normal = if dist > 1e-9 { d / dist } else { DVec3::Z };
                Some(PointHit { normal, depth })
            }
            ColliderShape::Cylinder { a, b, radius, inner_radius } => {
                let a = DVec3::from(*a);
                let axis = DVec3::from(*b) - a;
                let len = axis.length();
                if len < 1e-9 || *inner_radius < 0.0 || inner_radius >= radius {
                    return None;
                }
                let dir = axis / len;
                let t = (p - a).dot(dir);
                let radial = p - a - dir * t;
                let r = radial.length();
                let inward = *inner_radius > 0.0 && inner_radius - r > r - radius;
                let side = if inward { inner_radius - r } else { r - radius };
                let outward = if r > 1e-9 {
                    if inward { -radial / r } else { radial / r }
                } else {
                    dir.any_orthonormal_vector()
                };
                let cap = (-t).max(t - len);
                let axial = if t < len * 0.5 { -dir } else { dir };
                // Use Euclidean distance around the rim, and the nearest
                // exit face for points already inside the solid.
                let (dist, normal) = if side > 0.0 && cap > 0.0 {
                    let delta = outward * side + axial * cap;
                    let dist = delta.length();
                    (dist, delta / dist)
                } else if cap >= side {
                    (cap, axial)
                } else {
                    (side, outward)
                };
                (dist < skin).then_some(PointHit { normal, depth: skin - dist })
            }
            ColliderShape::Capsule { a, b, radius } => {
                let a = DVec3::from(*a);
                let b = DVec3::from(*b);
                let ab = b - a;
                let t = if ab.length_squared() > 1e-12 {
                    ((p - a).dot(ab) / ab.length_squared()).clamp(0.0, 1.0)
                } else {
                    0.0
                };
                let closest = a + ab * t;
                let d = p - closest;
                let dist = d.length();
                let depth = radius + skin - dist;
                if depth <= 0.0 {
                    return None;
                }
                let normal = if dist > 1e-9 { d / dist } else { DVec3::Z };
                Some(PointHit { normal, depth })
            }
            ColliderShape::Box { center, half, yaw } => {
                let rot = DQuat::from_rotation_z(*yaw);
                let local = rot.inverse() * (p - DVec3::from(*center));
                let h = DVec3::from(*half);
                let q = local.abs() - h;
                if q.max_element() >= skin {
                    return None;
                }
                if q.max_element() <= 0.0 {
                    // Inside: push out through the nearest face.
                    let (axis, depth) = if q.x >= q.y && q.x >= q.z {
                        (DVec3::new(local.x.signum(), 0.0, 0.0), -q.x + skin)
                    } else if q.y >= q.z {
                        (DVec3::new(0.0, local.y.signum(), 0.0), -q.y + skin)
                    } else {
                        (DVec3::new(0.0, 0.0, local.z.signum()), -q.z + skin)
                    };
                    Some(PointHit { normal: rot * axis, depth })
                } else {
                    // Outside the box but inside the skin: closest-point push.
                    let clamped = local.clamp(-h, h);
                    let d = local - clamped;
                    let dist = d.length();
                    if dist >= skin || dist <= 1e-12 {
                        return None;
                    }
                    Some(PointHit { normal: rot * (d / dist), depth: skin - dist })
                }
            }
        }
    }
}

/// All static world colliders with a uniform XY grid broadphase. Shapes are
/// registered into every cell their AABB (padded by the query margin)
/// touches, so a point lookup is a single-cell scan.
#[derive(Debug, Default)]
pub struct ColliderSet {
    shapes: Vec<ColliderShape>,
    grid: HashMap<(i32, i32), Vec<u32>>,
    cell_m: f64,
}

const GRID_CELL_M: f64 = 8.0;
/// Registration padding: must cover POINT_SKIN_M plus any single-step
/// motion that matters; generous costs only a little memory.
const GRID_PAD_M: f64 = 0.5;

impl ColliderSet {
    pub fn new(shapes: Vec<ColliderShape>) -> Self {
        let cell_m = GRID_CELL_M;
        let mut grid: HashMap<(i32, i32), Vec<u32>> = HashMap::new();
        for (i, s) in shapes.iter().enumerate() {
            let (x0, y0, x1, y1) = s.xy_aabb();
            let cx0 = ((x0 - GRID_PAD_M) / cell_m).floor() as i32;
            let cy0 = ((y0 - GRID_PAD_M) / cell_m).floor() as i32;
            let cx1 = ((x1 + GRID_PAD_M) / cell_m).floor() as i32;
            let cy1 = ((y1 + GRID_PAD_M) / cell_m).floor() as i32;
            for cx in cx0..=cx1 {
                for cy in cy0..=cy1 {
                    grid.entry((cx, cy)).or_default().push(i as u32);
                }
            }
        }
        Self { shapes, grid, cell_m }
    }

    pub fn len(&self) -> usize {
        self.shapes.len()
    }

    pub fn is_empty(&self) -> bool {
        self.shapes.is_empty()
    }

    pub fn bore_floor(&self,p:DVec3)->Option<f64>{
        let key=((p.x/self.cell_m).floor() as i32,(p.y/self.cell_m).floor() as i32);
        self.grid.get(&key)?.iter().find_map(|&id| match &self.shapes[id as usize] {
            ColliderShape::Tunnel(t)=>t.section(p).map(|(_,h,_,_)|p.z-h),
            _=>None,
        })
    }

    /// Highest drivable top face of any box collider (e.g. bridge deck, concrete
    /// slab, ramp platform) containing horizontal point `(x, y)` whose top Z
    /// falls within `[min_z, max_z]`.
    pub fn support_top_at(&self, x: f64, y: f64, min_z: f64, max_z: f64) -> Option<f64> {
        let key = ((x / self.cell_m).floor() as i32, (y / self.cell_m).floor() as i32);
        let ids = self.grid.get(&key)?;
        let mut best: Option<f64> = None;
        for &i in ids {
            if let ColliderShape::Box { center, half, yaw } = &self.shapes[i as usize] {
                let top_z = center[2] + half[2];
                if top_z < min_z || top_z > max_z {
                    continue;
                }
                let dx = x - center[0];
                let dy = y - center[1];
                let (s, c) = yaw.sin_cos();
                // Inverse Z rotation by yaw: (c*dx + s*dy, -s*dx + c*dy)
                let lx = c * dx + s * dy;
                let ly = -s * dx + c * dy;
                if lx.abs() <= half[0] && ly.abs() <= half[1] {
                    best = Some(best.map_or(top_z, |prev| prev.max(top_z)));
                }
            }
        }
        best
    }

    /// Deepest penetration of a skinned point into any nearby shape.
    pub fn point_hit(&self, p: DVec3, skin: f64) -> Option<PointHit> {
        let key = ((p.x / self.cell_m).floor() as i32, (p.y / self.cell_m).floor() as i32);
        let ids = self.grid.get(&key)?;
        let mut best: Option<PointHit> = None;
        for &i in ids {
            if let Some(hit) = self.shapes[i as usize].point_penetration(p, skin) {
                if best.map_or(true, |b| hit.depth > b.depth) {
                    best = Some(hit);
                }
            }
        }
        best
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_json_shapes_parse() {
        let json = r#"[
            {"type":"capsule","a":[0,0,0],"b":[0,0,5],"radius":0.1},
            {"type":"sphere","center":[1,2,0.5],"radius":0.8,"extra":"ignored"},
            {"type":"box","center":[5,5,1],"half":[2,1,1],"yaw":0.4},
            {"type":"box","center":[9,9,1],"half":[1,1,1]}
        ]"#;
        let shapes: Vec<ColliderShape> = serde_json::from_str(json).unwrap();
        assert_eq!(shapes.len(), 4);
        let set = ColliderSet::new(shapes);
        assert_eq!(set.len(), 4);
    }

    #[test]
    fn finite_cylinder_contacts_include_flat_caps_and_rounded_skin() {
        let json = r#"[{"type":"cylinder","a":[3,1,2],"b":[7,1,2],"radius":1}]"#;
        let set = ColliderSet::new(serde_json::from_str(json).unwrap());
        let hit = |x, y| set.point_hit(DVec3::new(x, y, 2.0), 0.1);
        assert!(hit(7.2, 1.0).is_none());
        assert_eq!(hit(7.05, 1.0).unwrap().normal, DVec3::X);
        assert_eq!(hit(3.01, 1.0).unwrap().normal, -DVec3::X);
        assert_eq!(hit(5.0, 1.95).unwrap().normal, DVec3::Y);
        assert!(hit(7.08, 2.08).is_none());
        let rim = hit(7.03, 2.04).unwrap();
        assert!((rim.depth - 0.05).abs() < 1e-10);
        assert!((rim.normal - DVec3::new(0.6, 0.8, 0.0)).length() < 1e-10);
        let axis = hit(5.0, 1.0).unwrap();
        assert!(axis.normal.is_normalized() && axis.normal.dot(DVec3::X).abs() < 1e-10);
    }

    #[test]
    fn hollow_tube_leaves_bore_open_and_pushes_towards_the_air() {
        let pipe = ColliderShape::Cylinder {
            a: [0.0, 0.0, 0.0], b: [0.0, 0.0, 4.0], radius: 1.6, inner_radius: 1.4,
        };
        let hit = |x, z| pipe.point_penetration(DVec3::new(x, 0.0, z), 0.01);
        assert!(hit(0.0, 2.0).is_none());
        assert!(hit(0.0, 4.005).is_none());
        assert!(hit(1.38, 2.0).is_none());
        assert_eq!(hit(1.42, 2.0).unwrap().normal, -DVec3::X);
        assert_eq!(hit(1.59, 2.0).unwrap().normal, DVec3::X);
        assert_eq!(hit(1.5, 4.005).unwrap().normal, DVec3::Z);
        assert!(hit(1.5, 4.02).is_none());
        assert!(hit(1.392, 4.008).is_none());
    }

    #[test]
    fn test_sphere_and_capsule_point_hits() {
        let set = ColliderSet::new(vec![
            ColliderShape::Sphere { center: [0.0, 0.0, 1.0], radius: 0.5 },
            ColliderShape::Capsule { a: [3.0, 0.0, 0.0], b: [3.0, 0.0, 4.0], radius: 0.1 },
        ]);
        // 10 cm inside the sphere surface, straight above the center.
        let hit = set.point_hit(DVec3::new(0.0, 0.0, 1.4), 0.0).unwrap();
        assert!((hit.depth - 0.1).abs() < 1e-9, "depth {}", hit.depth);
        assert!(hit.normal.z > 0.99, "push up out of the top, got {:?}", hit.normal);
        // Brushing the pole at mid-height.
        let hit = set.point_hit(DVec3::new(3.05, 0.0, 2.0), 0.06).unwrap();
        assert!(hit.normal.x > 0.99);
        assert!(hit.depth > 0.0 && hit.depth < 0.16);
        // Far away: nothing.
        assert!(set.point_hit(DVec3::new(100.0, 100.0, 0.0), 0.05).is_none());
    }

    #[test]
    fn test_yawed_box_point_hit() {
        let yaw = std::f64::consts::FRAC_PI_4;
        let set = ColliderSet::new(vec![ColliderShape::Box {
            center: [0.0, 0.0, 1.0],
            half: [2.0, 0.1, 1.0],
            yaw,
        }]);
        // A thin wall rotated 45 deg: a point just inside its +normal face
        // pushes out along the rotated normal (-x +y direction).
        let n = DVec3::new(-(yaw.sin()), yaw.cos(), 0.0);
        let p = DVec3::new(0.0, 0.0, 1.0) + n * 0.05;
        let hit = set.point_hit(p, 0.0).unwrap();
        assert!(hit.normal.dot(n) > 0.99, "normal {:?} vs wall normal {n:?}", hit.normal);
        assert!((hit.depth - 0.05).abs() < 1e-9);
    }

    #[test]
    fn test_grid_covers_large_shapes() {
        // A 30 m capsule spans several 8 m cells; every cell along it hits.
        let set = ColliderSet::new(vec![ColliderShape::Capsule {
            a: [-15.0, 0.0, 2.0],
            b: [15.0, 0.0, 2.0],
            radius: 0.05,
        }]);
        for x in [-14.0, -6.0, 0.0, 6.0, 14.0] {
            assert!(
                set.point_hit(DVec3::new(x, 0.0, 2.0), 0.1).is_some(),
                "should hit the wire at x = {x}"
            );
        }
    }
}
