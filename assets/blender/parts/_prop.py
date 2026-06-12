"""Shared parametric propeller builder for the FPV sim part library.

Not run directly — imported by prop_2blade.py / prop_3blade.py / prop_4blade.py,
which pass a blade count + export path and override params. Authored Z-up,
DIAMETER m across, hub centered at the origin (see ../README.md). The renderer
scales the part by prop.diameter_m.

Models real FPV-prop planform: blades are narrow at the root, widest in the
belly, taper to the tip (bullnose or pointed via TIP_CHORD_FRAC), with backward
SWEEP (the scimitar "bend") and a pitch-twist washout.
"""
import math
import os
import bpy
import bmesh
from mathutils import Matrix, Vector

DEFAULTS = dict(
    DIAMETER=1.0,         # unit nominal; renderer scales to prop.diameter_m
    HUB_RADIUS=0.06,
    HUB_HEIGHT=0.05,
    ROOT_R=0.045,         # blade root buried inside the hub (no floating gap)
    CHORD_MAX=0.12,       # widest chord (in the belly)
    TIP_CHORD_FRAC=0.18,  # tip chord / CHORD_MAX: low = pointed, high = bullnose
    THICK_ROOT=0.014,
    THICK_TIP=0.004,
    PITCH_ROOT=26.0,      # deg of twist near the hub
    PITCH_TIP=10.0,       # deg at the tip (washout)
    SWEEP_DEG=38.0,       # tangential sweep root->tip (the scimitar bend)
    SWEEP_EXP=1.3,        # >1 makes the sweep kick in further outboard
    STATIONS=32,          # cross-sections lofted along the blade
    CHORD_SEGS=10,        # points per airfoil surface (ring = 2x this)
    CAMBER=0.06,          # camber-line height / chord (blade "scoop")
    HUB_SEGS=48,          # hub cone segments
)

# Chord as a fraction of CHORD_MAX along the normalized radius (belly profile).
# The final point's value is replaced by TIP_CHORD_FRAC at build time.
_CHORD_CURVE = [(0.0, 0.50), (0.18, 0.90), (0.42, 1.0),
                (0.68, 0.96), (0.86, 0.78), (1.0, None)]


def reset_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    for block in (bpy.data.meshes, bpy.data.objects):
        for item in list(block):
            block.remove(item)


def _lerp(a, b, t):
    return a + (b - a) * t


def _interp(pts, t):
    for i in range(len(pts) - 1):
        t0, v0 = pts[i]
        t1, v1 = pts[i + 1]
        if t <= t1:
            f = (t - t0) / (t1 - t0) if t1 > t0 else 0.0
            return v0 + (v1 - v0) * f
    return pts[-1][1]


def _airfoil_section(chord, thick, camber_frac, segs):
    """Closed airfoil ring in the chord (Y) / thickness (Z) plane.

    NACA-4-digit thickness envelope (rounded leading edge, closed trailing
    edge) wrapped around a parabolic camber line. Leading edge at +chord/2,
    cambered face up (+Z). Returns 2*segs Vectors ordered LE -> TE over the
    top, TE -> LE under the bottom.
    """
    # Cosine spacing clusters points at the rounded LE and the thin TE.
    us = [0.5 - 0.5 * math.cos(math.pi * i / segs) for i in range(segs + 1)]

    def half_thick(u):  # NACA yt with the closed-TE -0.1036 coefficient
        return 5.0 * thick * (0.2969 * math.sqrt(u) - 0.1260 * u
                              - 0.3516 * u * u + 0.2843 * u ** 3
                              - 0.1036 * u ** 4)

    def camber(u):
        return camber_frac * chord * 4.0 * u * (1.0 - u)

    top = [Vector((0, chord / 2 - u * chord, camber(u) + half_thick(u)))
           for u in us]
    bot = [Vector((0, chord / 2 - u * chord, camber(u) - half_thick(u)))
           for u in reversed(us[1:-1])]
    return top + bot


def _build_blade(p):
    """Loft a swept, tapered, twisted blade. Returns a bmesh."""
    bm = bmesh.new()
    tip_r = p["DIAMETER"] / 2.0
    curve = [(t, p["TIP_CHORD_FRAC"] if v is None else v) for (t, v) in _CHORD_CURVE]
    rings = []
    for s in range(p["STATIONS"]):
        t = s / (p["STATIONS"] - 1)
        r = _lerp(p["ROOT_R"], tip_r, t)
        chord = p["CHORD_MAX"] * _interp(curve, t)
        thick = _lerp(p["THICK_ROOT"], p["THICK_TIP"], t)
        pitch = math.radians(_lerp(p["PITCH_ROOT"], p["PITCH_TIP"], t))
        sweep = math.radians(p["SWEEP_DEG"]) * (t ** p["SWEEP_EXP"])
        # Cross-section (chord=Y, thickness=Z), twisted about the radial (X)
        # axis, pushed out to radius r, then swept tangentially about Z so the
        # whole blade curves backward.
        m_twist = Matrix.Rotation(pitch, 3, "X")
        m_sweep = Matrix.Rotation(sweep, 3, "Z")
        section = _airfoil_section(chord, thick, p["CAMBER"], p["CHORD_SEGS"])
        ring = [bm.verts.new(m_sweep @ ((m_twist @ c) + Vector((r, 0, 0))))
                for c in section]
        rings.append(ring)
    bm.verts.ensure_lookup_table()
    n = len(rings[0])
    for s in range(p["STATIONS"] - 1):
        a, b = rings[s], rings[s + 1]
        for c in range(n):
            bm.faces.new((a[c], a[(c + 1) % n], b[(c + 1) % n], b[c]))
    bm.faces.new(tuple(reversed(rings[0])))   # root cap
    bm.faces.new(tuple(rings[-1]))            # tip cap
    return bm


def _build_prop(name, blade_count, p):
    mesh = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)

    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, segments=p["HUB_SEGS"],
        radius1=p["HUB_RADIUS"], radius2=p["HUB_RADIUS"] * 0.85,
        depth=p["HUB_HEIGHT"],
    )
    for i in range(blade_count):
        blade = _build_blade(p)
        bmesh.ops.rotate(
            blade, verts=blade.verts, cent=(0, 0, 0),
            matrix=Matrix.Rotation(i * 2 * math.pi / blade_count, 3, "Z"),
        )
        tmp = bpy.data.meshes.new("_blade")
        blade.to_mesh(tmp)
        blade.free()
        bm.from_mesh(tmp)
        bpy.data.meshes.remove(tmp)

    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    return obj


def make_prop(name, blade_count, export_dir, **overrides):
    """Build a `blade_count`-blade prop named `name`, export glb to export_dir."""
    p = {**DEFAULTS, **overrides}
    reset_scene()
    obj = _build_prop(name, blade_count, p)

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    out = os.path.abspath(os.path.join(export_dir, name + ".glb"))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out, export_format="GLB", use_selection=True,
        export_yup=False, export_apply=True,
    )
    print("Exported", out)
    return obj
