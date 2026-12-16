"""
Headless Blender 5.3 generator for the 3-truck FPV overland pickup fleet:
  1. frontend/public/models/ford_f350_70s.glb     — 1978 Ford F-350 Highboy (5" lift, 37" balloon mud tires)
  2. frontend/public/models/nissan_hardbody_88.glb — 1988 Nissan D21 Hardbody 4x4 (compact mini-truck)
  3. frontend/public/models/gmc_sierra_gmt800.glb  — 2003 GMT800 GMC Sierra 1500 Z71 4x4

All 3 share the exact articulated node contract consumed by `truck-controller.js`
and `rust/src/vehicle.rs`:
  TruckRoot -> Chassis, TailgatePivot, RoofAnemometer, RoofWindVane,
               Wheel_FL, Wheel_FR, Wheel_RL, Wheel_RR

Run with:
  /Applications/Blender.app/Contents/MacOS/Blender --background --python tools/blender/build_pickup_trucks.py
"""

import math
import os
import bpy
import bmesh
from mathutils import Matrix, Vector

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
MODELS_DIR = os.path.join(REPO_ROOT, "frontend", "public", "models")
OUT_PREVIEW = os.path.join(REPO_ROOT, "tools", "blender", "truck_lineup_preview.png")


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, color, roughness=0.45, metallic=0.0, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_backface_culling = True
    mat.diffuse_color = (*color, 1.0)
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if emission is not None and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_box(bm, center, size, bevel=0.0, segments=2):
    cx, cy, cz = center
    sx, sy, sz = size
    ret = bmesh.ops.create_cube(bm, size=1.0)
    verts = ret["verts"]
    mat = Matrix.Translation((cx, cy, cz)) @ Matrix.Diagonal((sx, sy, sz, 1.0))
    bmesh.ops.transform(bm, matrix=mat, verts=verts)
    if bevel > 0.0:
        edges = list({e for v in verts for e in v.link_edges})
        bmesh.ops.bevel(
            bm, geom=edges, offset=bevel, segments=segments, affect="EDGES", clamp_overlap=True
        )


def add_tapered_prism(bm, x0, x1, y_back, y_front, z_bot, z_top, top_inset_x=0.14, front_rake=0.38, back_rake=0.08):
    v0 = bm.verts.new((x0, y_back, z_bot))
    v1 = bm.verts.new((x1, y_back, z_bot))
    v2 = bm.verts.new((x1, y_front, z_bot))
    v3 = bm.verts.new((x0, y_front, z_bot))
    v4 = bm.verts.new((x0 + top_inset_x, y_back + back_rake, z_top))
    v5 = bm.verts.new((x1 - top_inset_x, y_back + back_rake, z_top))
    v6 = bm.verts.new((x1 - top_inset_x, y_front - front_rake, z_top))
    v7 = bm.verts.new((x0 + top_inset_x, y_front - front_rake, z_top))
    bm.faces.new((v0, v3, v2, v1))
    bm.faces.new((v4, v5, v6, v7))
    bm.faces.new((v0, v1, v5, v4))
    bm.faces.new((v2, v3, v7, v6))
    bm.faces.new((v1, v2, v6, v5))
    bm.faces.new((v3, v0, v4, v7))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)


def create_mesh_obj(name, bm, mat, parent=None, location=(0, 0, 0), smooth=False):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if smooth:
        for poly in mesh.polygons:
            poly.use_smooth = True
    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def build_part_boxes(name, specs, mat, parent, location=(0, 0, 0)):
    bm = bmesh.new()
    for spec in specs:
        center, size = spec[0], spec[1]
        bevel = spec[2] if len(spec) > 2 else 0.02
        add_box(bm, center, size, bevel=bevel, segments=2)
    return create_mesh_obj(name, bm, mat, parent=parent, location=location)


def build_wheel(name, parent, hub_loc, radius, width, mat_tire, mat_rim, mat_hub, is_left, balloon=False, spokes=6):
    wheel_root = bpy.data.objects.new(name, None)
    wheel_root.location = hub_loc
    bpy.context.collection.objects.link(wheel_root)
    wheel_root.parent = parent

    bm_tire = bmesh.new()
    segs = 26
    r_out = radius
    # Balloon mud-terrain tires have a taller, rounder sidewall (smaller rim ratio)
    r_in = radius * (0.46 if balloon else 0.58)
    hw = width * 0.5
    hw_bulge = width * (0.56 if balloon else 0.51)
    hw_in = width * 0.40
    r_mid = (r_out + r_in) * 0.52

    outer_l, outer_r = [], []
    bulge_l, bulge_r = [], []
    inner_l, inner_r = [], []
    for i in range(segs):
        ang = (2.0 * math.pi * i) / segs
        ca, sa = math.cos(ang), math.sin(ang)
        outer_l.append(bm_tire.verts.new((-hw * 0.92, ca * r_out, sa * r_out)))
        outer_r.append(bm_tire.verts.new((hw * 0.92, ca * r_out, sa * r_out)))
        bulge_l.append(bm_tire.verts.new((-hw_bulge, ca * r_mid, sa * r_mid)))
        bulge_r.append(bm_tire.verts.new((hw_bulge, ca * r_mid, sa * r_mid)))
        inner_l.append(bm_tire.verts.new((-hw_in, ca * r_in, sa * r_in)))
        inner_r.append(bm_tire.verts.new((hw_in, ca * r_in, sa * r_in)))

    for i in range(segs):
        j = (i + 1) % segs
        bm_tire.faces.new((outer_l[i], outer_r[i], outer_r[j], outer_l[j]))
        bm_tire.faces.new((outer_l[j], bulge_l[j], bulge_l[i], outer_l[i]))
        bm_tire.faces.new((bulge_l[j], inner_l[j], inner_l[i], bulge_l[i]))
        bm_tire.faces.new((outer_r[i], bulge_r[i], bulge_r[j], outer_r[j]))
        bm_tire.faces.new((bulge_r[i], inner_r[i], inner_r[j], bulge_r[j]))
        bm_tire.faces.new((inner_l[j], inner_r[j], inner_r[i], inner_l[i]))
    bmesh.ops.recalc_face_normals(bm_tire, faces=bm_tire.faces)

    # Chunky mud-terrain or all-terrain tread lugs
    lug_count = 18 if balloon else 16
    lug_depth = 0.045 if balloon else 0.028
    lug_w = width * (0.92 if balloon else 0.86)
    for i in range(lug_count):
        ang = (2.0 * math.pi * i) / lug_count
        cy = math.cos(ang) * (radius - 0.005)
        cz = math.sin(ang) * (radius - 0.005)
        ret = bmesh.ops.create_cube(bm_tire, size=1.0)
        rot = Matrix.Rotation(ang, 4, "X")
        scale = Matrix.Diagonal((lug_w, lug_depth, 0.078 if balloon else 0.062, 1.0))
        bmesh.ops.transform(bm_tire, matrix=Matrix.Translation((0, cy, cz)) @ rot @ scale, verts=ret["verts"])
    create_mesh_obj(f"{name}_Tire", bm_tire, mat_tire, parent=wheel_root, smooth=False)

    # Rim dish & spokes
    bm_rim = bmesh.new()
    bmesh.ops.create_cone(
        bm_rim, cap_ends=True, cap_tris=False, segments=20,
        radius1=r_in * 1.03, radius2=r_in * 1.03, depth=width * 0.62,
    )
    bmesh.ops.rotate(bm_rim, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2.0, 3, "Y"), verts=bm_rim.verts)
    out_x = (-width * 0.34) if is_left else (width * 0.34)
    for i in range(spokes):
        ang = (2.0 * math.pi * i) / spokes
        ret = bmesh.ops.create_cube(bm_rim, size=1.0)
        rot = Matrix.Rotation(ang, 4, "X")
        scale = Matrix.Diagonal((0.042, r_in * 1.85, 0.044, 1.0))
        bmesh.ops.transform(bm_rim, matrix=Matrix.Translation((out_x, 0, 0)) @ rot @ scale, verts=ret["verts"])
    create_mesh_obj(f"{name}_Rim", bm_rim, mat_rim, parent=wheel_root, smooth=False)

    # Locking hub cap
    bm_hub = bmesh.new()
    bmesh.ops.create_cone(
        bm_hub, cap_ends=True, cap_tris=False, segments=14,
        radius1=0.072, radius2=0.056, depth=0.075,
    )
    bmesh.ops.rotate(bm_hub, cent=(0, 0, 0), matrix=Matrix.Rotation((math.pi / 2.0) * (-1 if is_left else 1), 3, "Y"), verts=bm_hub.verts)
    bmesh.ops.translate(bm_hub, vec=(out_x + (-0.03 if is_left else 0.03), 0, 0), verts=bm_hub.verts)
    create_mesh_obj(f"{name}_Hub", bm_hub, mat_hub, parent=wheel_root, smooth=True)
    return wheel_root


def add_driver_cockpit(
    chassis,
    cab_half_w,
    dash_y,
    dash_z,
    roof_z,
    ws_bot_y,
    ws_top_y,
    top_inset_x,
    driver_x,
    wheel_y,
    wheel_z,
    mat_dash,
    mat_trim,
    mat_accent,
):
    """Interior cockpit visible from Driver's-Head Cab FPV (dashboard, slim A-pillars, mirror, live steering wheel)."""
    bm_dash = bmesh.new()
    # Full-width dashboard top pad sitting cleanly below windshield bottom
    add_box(bm_dash, (0.0, dash_y, dash_z), (cab_half_w * 1.84, 0.34, 0.14), bevel=0.02)
    # Driver instrument cluster binnacle hood
    add_box(bm_dash, (driver_x, dash_y + 0.02, dash_z + 0.085), (0.44, 0.24, 0.08), bevel=0.015)
    # Center rearview mirror + stalk hanging just below top windshield header
    mirror_z = roof_z - 0.10
    mirror_y = ws_top_y + 0.08
    add_box(bm_dash, (0.0, mirror_y, mirror_z), (0.20, 0.032, 0.055), bevel=0.008)
    add_box(bm_dash, (0.0, mirror_y - 0.01, mirror_z + 0.045), (0.016, 0.016, 0.05), bevel=0.002)
    # Very slim top windshield header lip + solid interior cab roof headliner
    # (blocks exterior roof clearance lights & rack from poking through above the header)
    top_w = (cab_half_w - top_inset_x) * 1.94
    add_box(bm_dash, (0.0, ws_top_y, roof_z - 0.028), (top_w, 0.05, 0.036), bevel=0.006)
    add_box(bm_dash, (0.0, ws_top_y - 0.48, roof_z - 0.016), (top_w + 0.06, 1.02, 0.024), bevel=0.004)
    create_mesh_obj("CabDashboard", bm_dash, mat_dash, parent=chassis)

    # Slim left & right interior A-pillars following exact windshield rake
    bm_pil = bmesh.new()
    for sx in (-1.0, 1.0):
        p0 = Vector((sx * (cab_half_w - 0.045), ws_bot_y - 0.02, dash_z + 0.05))
        p1 = Vector((sx * (cab_half_w - top_inset_x - 0.03), ws_top_y, roof_z - 0.03))
        mid = (p0 + p1) * 0.5
        diff = p1 - p0
        length = diff.length
        ret = bmesh.ops.create_cube(bm_pil, size=1.0)
        rot = diff.normalized().to_track_quat("Z", "Y").to_matrix().to_4x4()
        bmesh.ops.transform(
            bm_pil,
            matrix=Matrix.Translation(mid) @ rot @ Matrix.Diagonal((0.042, 0.045, length, 1.0)),
            verts=ret["verts"],
        )
    create_mesh_obj("CabAPillars", bm_pil, mat_trim, parent=chassis)

    # Articulated steering wheel (pivot tilted 22 deg toward driver so rotation around local Y spins rim!)
    sw_pivot = bpy.data.objects.new("SteeringWheel", None)
    sw_pivot.location = (driver_x, wheel_y, wheel_z)
    sw_pivot.rotation_euler = (math.radians(-22.0), 0.0, 0.0)
    bpy.context.collection.objects.link(sw_pivot)
    sw_pivot.parent = chassis

    bm_sw = bmesh.new()
    r_rim = 0.175
    r_tube = 0.016
    segs = 22
    for i in range(segs):
        a0 = (2.0 * math.pi * i) / segs
        a1 = (2.0 * math.pi * (i + 1)) / segs
        am = 0.5 * (a0 + a1)
        chord = 2.0 * r_rim * math.sin(math.pi / segs) + 0.004
        cx, cz = math.cos(am) * r_rim, math.sin(am) * r_rim
        ret = bmesh.ops.create_cube(bm_sw, size=1.0)
        rot = Matrix.Rotation(-am, 4, "Y")
        bmesh.ops.transform(
            bm_sw,
            matrix=Matrix.Translation((cx, 0.0, cz)) @ rot @ Matrix.Diagonal((r_tube * 1.9, r_tube * 1.9, chord, 1.0)),
            verts=ret["verts"],
        )
    # 3 classic spokes + center hub
    add_box(bm_sw, (0.0, 0.01, 0.0), (0.09, 0.038, 0.09), bevel=0.012)
    add_box(bm_sw, (-0.085, 0.005, -0.01), (0.16, 0.020, 0.026), bevel=0.004)
    add_box(bm_sw, (0.085, 0.005, -0.01), (0.16, 0.020, 0.026), bevel=0.004)
    add_box(bm_sw, (0.0, 0.005, -0.09), (0.028, 0.020, 0.15), bevel=0.004)
    create_mesh_obj("SteeringWheelRim", bm_sw, mat_trim, parent=sw_pivot, smooth=True)

    # Subtle 12-o'clock top-center alignment stripe on wheel rim
    build_part_boxes(
        "SteeringWheelCenterMark",
        [((0.0, 0.0, r_rim), (0.024, 0.036, 0.036), 0.004)],
        mat_accent,
        sw_pivot,
    )


def add_roof_weather_and_fpv_mast(chassis, mast_xy, roof_z, whip_x, whip_y, whip_z, mat_steel, mat_accent):
    mx, my = mast_xy
    bm_mast = bmesh.new()
    mast_h = 0.80
    bmesh.ops.create_cone(bm_mast, cap_ends=True, segments=10, radius1=0.022, radius2=0.016, depth=mast_h)
    bmesh.ops.translate(bm_mast, vec=(mx, my, roof_z + mast_h * 0.5), verts=bm_mast.verts)
    add_box(bm_mast, (mx, my, roof_z + 0.58), (0.34, 0.032, 0.032), bevel=0.005)
    ret_omni = bmesh.ops.create_icosphere(bm_mast, subdivisions=2, radius=0.052)
    bmesh.ops.translate(bm_mast, vec=(mx - 0.16, my, roof_z + 0.67), verts=ret_omni["verts"])
    add_box(bm_mast, (mx + 0.15, my, roof_z + 0.64), (0.14, 0.035, 0.14), bevel=0.01)

    # Front bumper corner whip-flag spring mounts (classic dune/overland corner guides + clear tailgate launch!)
    for sx in (-whip_x, whip_x):
        ret_sp = bmesh.ops.create_cone(bm_mast, cap_ends=True, segments=10, radius1=0.028, radius2=0.022, depth=0.10)
        bmesh.ops.translate(bm_mast, vec=(sx, whip_y, whip_z), verts=ret_sp["verts"])
    create_mesh_obj("FpvGroundStationMast", bm_mast, mat_steel, parent=chassis)

    # Spinning 3-Cup Roof Anemometer
    anem_pivot = bpy.data.objects.new("RoofAnemometer", None)
    anem_pivot.location = (mx, my, roof_z + mast_h + 0.03)
    bpy.context.collection.objects.link(anem_pivot)
    anem_pivot.parent = chassis

    bm_anem_steel = bmesh.new()
    bmesh.ops.create_cone(bm_anem_steel, cap_ends=True, segments=10, radius1=0.025, radius2=0.022, depth=0.04)
    bm_anem_accent = bmesh.new()
    for i in range(3):
        ang = (2.0 * math.pi * i) / 3.0
        ca, sa = math.cos(ang), math.sin(ang)
        ret_arm = bmesh.ops.create_cube(bm_anem_steel, size=1.0)
        rot_z = Matrix.Rotation(ang, 4, "Z")
        bmesh.ops.transform(
            bm_anem_steel,
            matrix=Matrix.Translation((ca * 0.085, sa * 0.085, 0.0)) @ rot_z @ Matrix.Diagonal((0.17, 0.012, 0.012, 1.0)),
            verts=ret_arm["verts"],
        )
        target_bm = bm_anem_accent if i == 0 else bm_anem_steel
        ret_cup = bmesh.ops.create_icosphere(target_bm, subdivisions=2, radius=0.036)
        bmesh.ops.transform(
            target_bm,
            matrix=Matrix.Translation((ca * 0.17, sa * 0.17, 0.0)) @ rot_z @ Matrix.Diagonal((0.75, 1.0, 1.0, 1.0)),
            verts=ret_cup["verts"],
        )
    create_mesh_obj("RoofAnemometerArms", bm_anem_steel, mat_steel, parent=anem_pivot, smooth=True)
    create_mesh_obj("RoofAnemometerRefCup", bm_anem_accent, mat_accent, parent=anem_pivot, smooth=True)

    # Pivoting Roof Wind Vane
    vane_pivot = bpy.data.objects.new("RoofWindVane", None)
    vane_pivot.location = (mx, my, roof_z + mast_h - 0.08)
    bpy.context.collection.objects.link(vane_pivot)
    vane_pivot.parent = chassis
    build_part_boxes(
        "RoofWindVaneBar",
        [((0.0, 0.0, 0.0), (0.014, 0.28, 0.014), 0.002), ((0.0, 0.14, 0.0), (0.034, 0.045, 0.026), 0.004)],
        mat_steel, vane_pivot,
    )
    build_part_boxes(
        "RoofWindVaneFin",
        [((0.0, -0.12, 0.015), (0.010, 0.095, 0.075), 0.002)],
        mat_accent, vane_pivot,
    )


def add_tailgate_and_bed_launch(root, chassis, tg_y, tg_z, bed_w, bed_y_h, mat_paint, mat_bed, mat_pad):
    # Bed floor H launch mark
    build_part_boxes(
        "BedLaunchMark",
        [
            ((-0.20, bed_y_h, tg_z + 0.04), (0.055, 0.42, 0.008), 0.002),
            ((0.20, bed_y_h, tg_z + 0.04), (0.055, 0.42, 0.008), 0.002),
            ((0.0, bed_y_h, tg_z + 0.04), (0.40, 0.055, 0.008), 0.002),
        ],
        mat_pad, chassis,
    )

    tailgate_pivot = bpy.data.objects.new("TailgatePivot", None)
    tailgate_pivot.location = (0.0, tg_y, tg_z)
    bpy.context.collection.objects.link(tailgate_pivot)
    tailgate_pivot.parent = root

    build_part_boxes(
        "TailgatePanel",
        [((0.0, 0.0, 0.26), (bed_w, 0.10, 0.52), 0.02)],
        mat_paint, tailgate_pivot,
    )
    build_part_boxes(
        "TailgatePadMark",
        [((0.0, 0.055, 0.26), (bed_w - 0.16, 0.015, 0.42), 0.005)],
        mat_bed, tailgate_pivot,
    )
    build_part_boxes(
        "TailgateTargetH",
        [
            ((-0.16, 0.065, 0.26), (0.045, 0.008, 0.26), 0.002),
            ((0.16, 0.065, 0.26), (0.045, 0.008, 0.26), 0.002),
            ((0.0, 0.065, 0.26), (0.32, 0.008, 0.045), 0.002),
        ],
        mat_pad, tailgate_pivot,
    )


def export_glb(filename):
    os.makedirs(MODELS_DIR, exist_ok=True)
    out = os.path.join(MODELS_DIR, filename)
    bpy.ops.export_scene.gltf(
        filepath=out,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_materials="EXPORT",
    )
    print(f"Exported {out} ({os.path.getsize(out)} bytes)")
    return out


# ---------------------------------------------------------------------------
# 1) 1978 Ford F-350 Highboy — 5" Suspension Lift + 37" Balloon Mud Tires
# ---------------------------------------------------------------------------
def build_ford_f350_70s(parent_root=None):
    mat_rust = make_mat("F350_CopperRust", (0.58, 0.20, 0.10), roughness=0.38, metallic=0.18)
    mat_cream = make_mat("F350_DesertCream", (0.86, 0.80, 0.68), roughness=0.35, metallic=0.08)
    mat_chrome = make_mat("F350_Chrome", (0.82, 0.85, 0.88), roughness=0.14, metallic=0.94)
    mat_trim = make_mat("F350_DarkTrim", (0.07, 0.075, 0.085), roughness=0.76, metallic=0.10)
    mat_bed = make_mat("F350_BedLiner", (0.055, 0.06, 0.068), roughness=0.88, metallic=0.05)
    mat_glass = make_mat("F350_CabGlass", (0.06, 0.10, 0.13), roughness=0.08, metallic=0.25)
    mat_tire = make_mat("F350_BalloonRubber", (0.042, 0.045, 0.050), roughness=0.88, metallic=0.0)
    mat_accent = make_mat("F350_OrangeAccent", (0.90, 0.40, 0.10), roughness=0.40, metallic=0.10)
    mat_hl = make_mat("F350_Headlight", (1.0, 0.94, 0.78), roughness=0.15, emission=(1.0, 0.92, 0.74), emission_strength=3.6)
    mat_tl = make_mat("F350_Taillight", (0.88, 0.08, 0.05), roughness=0.20, emission=(0.95, 0.08, 0.05), emission_strength=2.2)
    mat_amber = make_mat("F350_Amber", (0.98, 0.62, 0.08), roughness=0.20, emission=(1.0, 0.60, 0.08), emission_strength=2.4)
    mat_pad = make_mat("F350_Pad", (0.37, 0.92, 0.83), roughness=0.45, emission=(0.20, 0.72, 0.64), emission_strength=0.6)

    root = parent_root or bpy.data.objects.new("TruckRoot", None)
    if parent_root is None:
        bpy.context.collection.objects.link(root)
    chassis = bpy.data.objects.new("Chassis", None)
    bpy.context.collection.objects.link(chassis)
    chassis.parent = root

    # 5" suspension lift -> body sits ~0.24 m taller than stock!
    L = 0.24
    # Classic 70s dentside square body (copper-rust main shell)
    bm_body = bmesh.new()
    # Flat iconic 70s square hood & tall front fenders
    add_box(bm_body, (0.0, 1.66, 0.94 + L), (1.92, 1.68, 0.58), bevel=0.03)
    # Lower cab doors
    add_box(bm_body, (0.0, 0.26, 0.92 + L), (1.92, 1.42, 0.62), bevel=0.03)
    # Long bed outer walls
    add_box(bm_body, (-0.88, -1.52, 0.98 + L), (0.18, 2.08, 0.58), bevel=0.025)
    add_box(bm_body, (0.88, -1.52, 0.98 + L), (0.18, 2.08, 0.58), bevel=0.025)
    add_box(bm_body, (0.0, -0.52, 0.98 + L), (1.80, 0.14, 0.58), bevel=0.02)
    create_mesh_obj("BodyShell", bm_body, mat_rust, parent=chassis)

    # Classic 70s Two-Tone Desert Cream cab roof + wide side "dent" panel stripe!
    bm_cream = bmesh.new()
    add_tapered_prism(
        bm_cream, x0=-0.92, x1=0.92, y_back=-0.46, y_front=0.96,
        z_bot=1.22 + L, z_top=1.90 + L, top_inset_x=0.11, front_rake=0.30, back_rake=0.05,
    )
    # Side dentside two-tone cream panels along flanks
    add_box(bm_cream, (-0.965, 0.05, 0.90 + L), (0.02, 4.78, 0.24), bevel=0.005)
    add_box(bm_cream, (0.965, 0.05, 0.90 + L), (0.02, 4.78, 0.24), bevel=0.005)
    create_mesh_obj("BodyTwoTone", bm_cream, mat_cream, parent=chassis)

    # Sleek thin-lip cab glass
    bm_glass = bmesh.new()
    add_tapered_prism(
        bm_glass, x0=-0.935, x1=0.935, y_back=-0.38, y_front=0.84,
        z_bot=1.28 + L, z_top=1.865 + L, top_inset_x=0.11, front_rake=0.27, back_rake=0.04,
    )
    add_tapered_prism(
        bm_glass, x0=-0.82, x1=0.82, y_back=-0.472, y_front=0.972,
        z_bot=1.28 + L, z_top=1.875 + L, top_inset_x=0.105, front_rake=0.295, back_rake=0.055,
    )
    create_mesh_obj("CabWindows", bm_glass, mat_glass, parent=chassis)

    # Heavy chrome 70s Ford split grille, bumpers, classic West-Coast mirrors & dentside trim
    build_part_boxes(
        "ChromeTrim",
        [
            ((0.0, 2.52, 0.98 + L), (1.88, 0.08, 0.36), 0.015),  # wide chrome grille surround
            ((0.0, 2.58, 0.66 + L), (2.02, 0.22, 0.24), 0.025),  # heavy chrome front bumper
            ((0.0, -2.58, 0.66 + L), (2.00, 0.20, 0.22), 0.02),  # chrome rear step bumper
            ((-0.975, 0.05, 1.03 + L), (0.025, 4.82, 0.035), 0.005),  # dentside beltline chrome molding
            ((0.975, 0.05, 1.03 + L), (0.025, 4.82, 0.035), 0.005),
            ((-1.10, 0.62, 1.40 + L), (0.08, 0.12, 0.22), 0.015),  # classic tall truck tow mirrors
            ((1.10, 0.62, 1.40 + L), (0.08, 0.12, 0.22), 0.015),
        ],
        mat_chrome, chassis,
    )

    # Exposed lifted 4x4 frame rails, solid-axle differentials, leaf springs, dark grille inserts & roll bar
    build_part_boxes(
        "ChassisTrim",
        [
            ((-0.46, 0.0, 0.62), (0.14, 4.45, 0.18), 0.015),
            ((0.46, 0.0, 0.62), (0.14, 4.45, 0.18), 0.015),
            # Front & rear Dana 60 solid axle tubes (visible under the 5" lift!)
            ((0.0, 1.62, 0.49), (1.76, 0.13, 0.13), 0.02),
            ((0.0, -1.62, 0.49), (1.76, 0.13, 0.13), 0.02),
            ((0.18, 1.62, 0.49), (0.28, 0.28, 0.28), 0.04),  # front diff pumpkin
            ((0.0, -1.62, 0.49), (0.30, 0.30, 0.30), 0.04),  # rear diff pumpkin
            # Twin recessed grille dark openings (70s Ford split grille look)
            ((-0.42, 2.55, 0.98 + L), (0.64, 0.06, 0.24), 0.01),
            ((0.42, 2.55, 0.98 + L), (0.64, 0.06, 0.24), 0.01),
            # Heavy side step tubes
            ((-1.02, 0.24, 0.66), (0.14, 1.48, 0.07), 0.015),
            ((1.02, 0.24, 0.66), (0.14, 1.48, 0.07), 0.015),
            # Roof rack rails
            ((-0.68, 0.08, 1.97 + L), (0.05, 1.05, 0.06), 0.01),
            ((0.68, 0.08, 1.97 + L), (0.05, 1.05, 0.06), 0.01),
            ((0.0, 0.48, 1.98 + L), (1.40, 0.05, 0.04), 0.01),
            ((0.0, -0.30, 1.98 + L), (1.40, 0.05, 0.04), 0.01),
            # Classic 70s chrome-style bed roll-bar / headache rack behind cab
            ((-0.78, -0.64, 1.56 + L), (0.08, 0.08, 0.72), 0.015),
            ((0.78, -0.64, 1.56 + L), (0.08, 0.08, 0.72), 0.015),
            ((0.0, -0.64, 1.90 + L), (1.64, 0.08, 0.08), 0.015),
        ],
        mat_trim, chassis,
    )

    # Bed floor + field boxes
    build_part_boxes(
        "TruckBedInterior",
        [
            ((0.0, -1.54, 0.74 + L), (1.62, 2.02, 0.08), 0.01),
            ((-0.44, -0.92, 0.96 + L), (0.62, 0.42, 0.34), 0.025),
        ],
        mat_bed, chassis,
    )
    build_part_boxes(
        "OverlandAccents",
        [
            ((0.44, -0.92, 0.93 + L), (0.54, 0.40, 0.28), 0.025),
            ((-0.38, 0.08, 2.01 + L), (0.34, 0.92, 0.03), 0.008),
        ],
        mat_accent, chassis,
    )

    # Classic 70s Round Headlights + Roll-bar KC off-road floodlights!
    bm_hl = bmesh.new()
    for sx in (-0.72, 0.72):
        ret = bmesh.ops.create_cone(bm_hl, cap_ends=True, segments=16, radius1=0.115, radius2=0.115, depth=0.06)
        bmesh.ops.rotate(bm_hl, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2.0, 3, "X"), verts=ret["verts"])
        bmesh.ops.translate(bm_hl, vec=(sx, 2.56, 0.98 + L), verts=ret["verts"])
    for sx in (-0.42, -0.14, 0.14, 0.42):
        ret = bmesh.ops.create_cone(bm_hl, cap_ends=True, segments=14, radius1=0.095, radius2=0.095, depth=0.06)
        bmesh.ops.rotate(bm_hl, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2.0, 3, "X"), verts=ret["verts"])
        bmesh.ops.translate(bm_hl, vec=(sx, -0.60, 2.01 + L), verts=ret["verts"])
    create_mesh_obj("Headlights", bm_hl, mat_hl, parent=chassis, smooth=True)

    build_part_boxes(
        "Taillights",
        [((-0.88, -2.55, 1.00 + L), (0.14, 0.06, 0.28), 0.015), ((0.88, -2.55, 1.00 + L), (0.14, 0.06, 0.28), 0.015)],
        mat_tl, chassis,
    )
    build_part_boxes(
        "AmberMarkers",
        [
            ((-0.72, 2.56, 1.15 + L), (0.20, 0.05, 0.055), 0.008),
            ((0.72, 2.56, 1.15 + L), (0.20, 0.05, 0.055), 0.008),
            # 5 classic 1-Ton roof clearance markers
            ((-0.54, 0.62, 1.915 + L), (0.06, 0.05, 0.025), 0.005),
            ((-0.18, 0.64, 1.915 + L), (0.05, 0.05, 0.025), 0.005),
            ((0.0, 0.645, 1.915 + L), (0.05, 0.05, 0.025), 0.005),
            ((0.18, 0.64, 1.915 + L), (0.05, 0.05, 0.025), 0.005),
            ((0.54, 0.62, 1.915 + L), (0.06, 0.05, 0.025), 0.005),
        ],
        mat_amber, chassis,
    )

    add_driver_cockpit(
        chassis,
        cab_half_w=0.92,
        dash_y=0.76,
        dash_z=1.34 + L,
        roof_z=1.90 + L,
        ws_bot_y=0.96,
        ws_top_y=0.66,
        top_inset_x=0.11,
        driver_x=-0.44,
        wheel_y=0.56,
        wheel_z=1.27 + L,
        mat_dash=mat_bed,
        mat_trim=mat_trim,
        mat_accent=mat_accent,
    )
    add_roof_weather_and_fpv_mast(
        chassis, mast_xy=(0.58, -0.32), roof_z=1.96 + L,
        whip_x=0.90, whip_y=2.44, whip_z=0.78 + L,
        mat_steel=mat_chrome, mat_accent=mat_accent,
    )
    add_tailgate_and_bed_launch(
        root, chassis, tg_y=-2.52, tg_z=0.74 + L, bed_w=1.62, bed_y_h=-1.94,
        mat_paint=mat_rust, mat_bed=mat_bed, mat_pad=mat_pad,
    )

    # Massive 37" wide balloon mud-terrain wheels (`r=0.49 m, w=0.38 m`) on chrome steelies!
    wr, ww = 0.49, 0.38
    build_wheel("Wheel_FL", root, (-0.92, 1.62, wr), wr, ww, mat_tire, mat_chrome, mat_chrome, True, balloon=True, spokes=8)
    build_wheel("Wheel_FR", root, (0.92, 1.62, wr), wr, ww, mat_tire, mat_chrome, mat_chrome, False, balloon=True, spokes=8)
    build_wheel("Wheel_RL", root, (-0.92, -1.62, wr), wr, ww, mat_tire, mat_chrome, mat_chrome, True, balloon=True, spokes=8)
    build_wheel("Wheel_RR", root, (0.92, -1.62, wr), wr, ww, mat_tire, mat_chrome, mat_chrome, False, balloon=True, spokes=8)
    return root


# ---------------------------------------------------------------------------
# 2) 1988 Nissan D21 Hardbody 4x4 — Compact Wedge-Nose 80s Mini-Truck
# ---------------------------------------------------------------------------
def build_nissan_hardbody_88(parent_root=None):
    mat_sand = make_mat("D21_DesertSand", (0.78, 0.71, 0.56), roughness=0.38, metallic=0.10)
    mat_stripe = make_mat("D21_RetroRed", (0.76, 0.18, 0.12), roughness=0.38, metallic=0.08)
    mat_accent = make_mat("D21_AmberAccent", (0.90, 0.48, 0.12), roughness=0.40, metallic=0.10)
    mat_trim = make_mat("D21_DarkTrim", (0.08, 0.085, 0.095), roughness=0.74, metallic=0.10)
    mat_bed = make_mat("D21_BedLiner", (0.055, 0.06, 0.068), roughness=0.88, metallic=0.05)
    mat_steel = make_mat("D21_Alloy", (0.64, 0.68, 0.72), roughness=0.28, metallic=0.82)
    mat_glass = make_mat("D21_CabGlass", (0.06, 0.11, 0.14), roughness=0.08, metallic=0.25)
    mat_tire = make_mat("D21_TireRubber", (0.045, 0.048, 0.052), roughness=0.86, metallic=0.0)
    mat_hl = make_mat("D21_Headlight", (1.0, 0.96, 0.85), roughness=0.15, emission=(1.0, 0.95, 0.80), emission_strength=3.5)
    mat_tl = make_mat("D21_Taillight", (0.85, 0.08, 0.06), roughness=0.20, emission=(0.95, 0.10, 0.05), emission_strength=2.2)
    mat_amber = make_mat("D21_Amber", (0.98, 0.62, 0.10), roughness=0.20, emission=(1.0, 0.62, 0.08), emission_strength=2.4)
    mat_pad = make_mat("D21_Pad", (0.37, 0.92, 0.83), roughness=0.45, emission=(0.20, 0.72, 0.64), emission_strength=0.6)

    root = parent_root or bpy.data.objects.new("TruckRoot", None)
    if parent_root is None:
        bpy.context.collection.objects.link(root)
    chassis = bpy.data.objects.new("Chassis", None)
    bpy.context.collection.objects.link(chassis)
    chassis.parent = root

    # Compact, sleek 80s D21 Hardbody proportions (`w=1.68 m, len=4.34 m`)
    bm_body = bmesh.new()
    # Slightly sloped wedge hood
    add_tapered_prism(
        bm_body, x0=-0.83, x1=0.83, y_back=0.72, y_front=2.16,
        z_bot=0.58, z_top=1.08, top_inset_x=0.04, front_rake=0.06, back_rake=0.0,
    )
    # Lower cab
    add_box(bm_body, (0.0, 0.16, 0.82), (1.66, 1.32, 0.56), bevel=0.03)
    # Compact open bed outer walls
    add_box(bm_body, (-0.77, -1.32, 0.90), (0.16, 1.68, 0.50), bevel=0.025)
    add_box(bm_body, (0.77, -1.32, 0.90), (0.16, 1.68, 0.50), bevel=0.025)
    add_box(bm_body, (0.0, -0.52, 0.90), (1.58, 0.12, 0.50), bevel=0.02)
    # Crisp 80s sloped cab greenhouse
    add_tapered_prism(
        bm_body, x0=-0.81, x1=0.81, y_back=-0.46, y_front=0.84,
        z_bot=1.10, z_top=1.70, top_inset_x=0.13, front_rake=0.42, back_rake=0.06,
    )
    # Signature Hardbody squared-off body-colored blister fenders!
    for sx in (-0.85, 0.85):
        add_box(bm_body, (sx, 1.34, 0.84), (0.10, 0.82, 0.20), bevel=0.02)
        add_box(bm_body, (sx, -1.34, 0.84), (0.10, 0.82, 0.20), bevel=0.02)
    create_mesh_obj("BodyShell", bm_body, mat_sand, parent=chassis)

    # Thin-lip tinted cab windows
    bm_glass = bmesh.new()
    add_tapered_prism(
        bm_glass, x0=-0.825, x1=0.825, y_back=-0.38, y_front=0.74,
        z_bot=1.16, z_top=1.668, top_inset_x=0.13, front_rake=0.38, back_rake=0.05,
    )
    add_tapered_prism(
        bm_glass, x0=-0.72, x1=0.72, y_back=-0.472, y_front=0.852,
        z_bot=1.16, z_top=1.678, top_inset_x=0.125, front_rake=0.415, back_rake=0.065,
    )
    create_mesh_obj("CabWindows", bm_glass, mat_glass, parent=chassis)

    # Retro 80s Nissan red + amber side stripe livery & orange bed case
    build_part_boxes(
        "RetroStripes",
        [
            ((-0.845, 0.10, 0.84), (0.02, 3.60, 0.08), 0.004),
            ((0.845, 0.10, 0.84), (0.02, 3.60, 0.08), 0.004),
        ],
        mat_stripe, chassis,
    )
    build_part_boxes(
        "OverlandAccents",
        [
            ((-0.845, 0.10, 0.75), (0.02, 3.56, 0.045), 0.004),
            ((0.845, 0.10, 0.75), (0.02, 3.56, 0.045), 0.004),
            ((0.36, -0.80, 0.86), (0.48, 0.36, 0.26), 0.02),
            ((-0.34, 0.02, 1.79), (0.30, 0.82, 0.025), 0.006),
        ],
        mat_accent, chassis,
    )

    # Signature 1988 Hardbody 3-slot hood vents + recessed grille + black bumpers + sport bar
    build_part_boxes(
        "ChassisTrim",
        [
            ((-0.40, 0.0, 0.42), (0.12, 3.70, 0.14), 0.015),
            ((0.40, 0.0, 0.42), (0.12, 3.70, 0.14), 0.015),
            ((0.0, 2.18, 0.56), (1.72, 0.20, 0.22), 0.025),
            ((0.0, -2.18, 0.56), (1.70, 0.18, 0.20), 0.02),
            # Iconic 3 horizontal Hardbody hood-nose slots!
            ((-0.34, 2.13, 1.00), (0.24, 0.04, 0.045), 0.006),
            ((0.0, 2.13, 1.00), (0.24, 0.04, 0.045), 0.006),
            ((0.34, 2.13, 1.00), (0.24, 0.04, 0.045), 0.006),
            # Recessed dark 80s grille
            ((0.0, 2.15, 0.82), (1.10, 0.07, 0.24), 0.01),
            # Side mirrors
            ((-0.94, 0.58, 1.22), (0.14, 0.09, 0.12), 0.015),
            ((0.94, 0.58, 1.22), (0.14, 0.09, 0.12), 0.015),
            # Roof rack
            ((-0.58, 0.02, 1.75), (0.045, 0.92, 0.05), 0.01),
            ((0.58, 0.02, 1.75), (0.045, 0.92, 0.05), 0.01),
            ((0.0, 0.38, 1.76), (1.20, 0.045, 0.035), 0.01),
            ((0.0, -0.34, 1.76), (1.20, 0.045, 0.035), 0.01),
        ],
        mat_trim, chassis,
    )

    build_part_boxes(
        "TruckBedInterior",
        [
            ((0.0, -1.34, 0.68), (1.40, 1.62, 0.07), 0.01),
            ((-0.36, -0.80, 0.88), (0.54, 0.38, 0.30), 0.02),
        ],
        mat_bed, chassis,
    )

    # Crisp 80s rectangular sealed-beam headlights + taillights
    build_part_boxes(
        "Headlights",
        [
            ((-0.64, 2.16, 0.84), (0.26, 0.06, 0.14), 0.01),
            ((0.64, 2.16, 0.84), (0.26, 0.06, 0.14), 0.01),
            ((0.0, 0.46, 1.77), (0.90, 0.07, 0.06), 0.01),
        ],
        mat_hl, chassis,
    )
    build_part_boxes(
        "Taillights",
        [((-0.76, -2.16, 0.90), (0.12, 0.05, 0.22), 0.01), ((0.76, -2.16, 0.90), (0.12, 0.05, 0.22), 0.01)],
        mat_tl, chassis,
    )
    build_part_boxes(
        "AmberMarkers",
        [((-0.62, 2.19, 0.66), (0.22, 0.05, 0.045), 0.008), ((0.62, 2.19, 0.66), (0.22, 0.05, 0.045), 0.008)],
        mat_amber, chassis,
    )

    add_driver_cockpit(
        chassis,
        cab_half_w=0.81,
        dash_y=0.64,
        dash_z=1.08,
        roof_z=1.70,
        ws_bot_y=0.84,
        ws_top_y=0.42,
        top_inset_x=0.13,
        driver_x=-0.37,
        wheel_y=0.42,
        wheel_z=1.14,
        mat_dash=mat_bed,
        mat_trim=mat_trim,
        mat_accent=mat_accent,
    )
    add_roof_weather_and_fpv_mast(
        chassis, mast_xy=(0.50, -0.24), roof_z=1.74,
        whip_x=0.80, whip_y=2.10, whip_z=0.68,
        mat_steel=mat_steel, mat_accent=mat_accent,
    )
    add_tailgate_and_bed_launch(
        root, chassis, tg_y=-2.14, tg_z=0.68, bed_w=1.42, bed_y_h=-1.62,
        mat_paint=mat_sand, mat_bed=mat_bed, mat_pad=mat_pad,
    )

    # Nimble 30" AT tires (`r=0.37 m, w=0.24 m`)
    wr, ww = 0.37, 0.24
    build_wheel("Wheel_FL", root, (-0.78, 1.34, wr), wr, ww, mat_tire, mat_steel, mat_steel, True, balloon=False, spokes=5)
    build_wheel("Wheel_FR", root, (0.78, 1.34, wr), wr, ww, mat_tire, mat_steel, mat_steel, False, balloon=False, spokes=5)
    build_wheel("Wheel_RL", root, (-0.78, -1.34, wr), wr, ww, mat_tire, mat_steel, mat_steel, True, balloon=False, spokes=5)
    build_wheel("Wheel_RR", root, (0.78, -1.34, wr), wr, ww, mat_tire, mat_steel, mat_steel, False, balloon=False, spokes=5)
    return root


# ---------------------------------------------------------------------------
# 3) 2003 GMT800 GMC Sierra 1500 Z71 4x4 — Smooth Early-2000s Half-Ton
# ---------------------------------------------------------------------------
def build_gmc_sierra_gmt800(parent_root=None):
    mat_paint = make_mat("GMC_SageTeal", (0.15, 0.33, 0.32), roughness=0.30, metallic=0.36)
    mat_chrome = make_mat("GMC_Chrome", (0.78, 0.82, 0.86), roughness=0.18, metallic=0.90)
    mat_gmc_red = make_mat("GMC_BadgeRed", (0.82, 0.08, 0.06), roughness=0.32, metallic=0.15)
    mat_accent = make_mat("GMC_OverlandOrange", (0.86, 0.45, 0.14), roughness=0.40, metallic=0.12)
    mat_trim = make_mat("GMC_DarkTrim", (0.075, 0.085, 0.095), roughness=0.72, metallic=0.10)
    mat_bed = make_mat("GMC_BedLiner", (0.055, 0.060, 0.068), roughness=0.88, metallic=0.05)
    mat_steel = make_mat("GMC_Alloy", (0.48, 0.52, 0.56), roughness=0.28, metallic=0.80)
    mat_glass = make_mat("GMC_CabGlass", (0.06, 0.11, 0.14), roughness=0.08, metallic=0.25)
    mat_tire = make_mat("GMC_TireRubber", (0.045, 0.048, 0.052), roughness=0.86, metallic=0.0)
    mat_hl = make_mat("GMC_Headlight", (1.0, 0.97, 0.88), roughness=0.14, emission=(1.0, 0.96, 0.84), emission_strength=3.6)
    mat_tl = make_mat("GMC_Taillight", (0.86, 0.08, 0.06), roughness=0.20, emission=(0.95, 0.10, 0.05), emission_strength=2.2)
    mat_amber = make_mat("GMC_Amber", (0.98, 0.64, 0.10), roughness=0.20, emission=(1.0, 0.62, 0.08), emission_strength=2.4)
    mat_pad = make_mat("GMC_Pad", (0.37, 0.92, 0.83), roughness=0.45, emission=(0.20, 0.72, 0.64), emission_strength=0.6)

    root = parent_root or bpy.data.objects.new("TruckRoot", None)
    if parent_root is None:
        bpy.context.collection.objects.link(root)
    chassis = bpy.data.objects.new("Chassis", None)
    bpy.context.collection.objects.link(chassis)
    chassis.parent = root

    # GMT800 extended-cab smooth beveled contours (`w=1.92 m, len=4.92 m`)
    bm_body = bmesh.new()
    add_box(bm_body, (0.0, 1.62, 0.92), (1.88, 1.56, 0.58), bevel=0.075)  # rounded GMT800 hood & fenders
    add_box(bm_body, (0.0, 1.62, 1.22), (0.96, 1.28, 0.08), bevel=0.03)
    add_box(bm_body, (0.0, 0.22, 0.90), (1.90, 1.62, 0.64), bevel=0.06)   # extended cab body
    add_box(bm_body, (-0.86, -1.48, 0.98), (0.18, 1.88, 0.56), bevel=0.04)
    add_box(bm_body, (0.86, -1.48, 0.98), (0.18, 1.88, 0.56), bevel=0.04)
    add_box(bm_body, (0.0, -0.58, 0.98), (1.78, 0.14, 0.56), bevel=0.025)
    # Sleek GMT800 raked windshield & extended cab greenhouse
    add_tapered_prism(
        bm_body, x0=-0.91, x1=0.91, y_back=-0.52, y_front=1.02,
        z_bot=1.20, z_top=1.84, top_inset_x=0.16, front_rake=0.46, back_rake=0.08,
    )
    create_mesh_obj("BodyShell", bm_body, mat_paint, parent=chassis)

    # Thin-lip GMT800 cab glass
    bm_glass = bmesh.new()
    add_tapered_prism(
        bm_glass, x0=-0.925, x1=0.925, y_back=-0.44, y_front=0.88,
        z_bot=1.26, z_top=1.808, top_inset_x=0.16, front_rake=0.40, back_rake=0.06,
    )
    add_tapered_prism(
        bm_glass, x0=-0.80, x1=0.80, y_back=-0.532, y_front=1.032,
        z_bot=1.26, z_top=1.818, top_inset_x=0.155, front_rake=0.455, back_rake=0.085,
    )
    create_mesh_obj("CabWindows", bm_glass, mat_glass, parent=chassis)

    # Signature GMT800 GMC bold chrome bar grille + red GMC center emblem + chrome bumper bar
    build_part_boxes(
        "GmcGrilleChrome",
        [
            ((0.0, 2.41, 0.98), (1.18, 0.07, 0.34), 0.02),
            ((0.0, 2.44, 0.64), (1.98, 0.22, 0.18), 0.03),  # chrome front bumper center
            ((0.0, -2.44, 0.64), (1.94, 0.20, 0.20), 0.025),
        ],
        mat_chrome, chassis,
    )
    build_part_boxes(
        "GmcEmblem",
        [((0.0, 2.455, 0.98), (0.34, 0.03, 0.095), 0.008)],
        mat_gmc_red, chassis,
    )

    build_part_boxes(
        "ChassisTrim",
        [
            ((-0.44, 0.0, 0.46), (0.14, 4.20, 0.16), 0.015),
            ((0.44, 0.0, 0.46), (0.14, 4.20, 0.16), 0.015),
            ((0.0, 2.44, 0.77), (1.96, 0.18, 0.09), 0.02),  # GMT800 black upper bumper cap
            ((0.0, 2.42, 0.52), (1.88, 0.12, 0.10), 0.02),  # lower air dam valance
            # Side running boards
            ((-0.98, 0.22, 0.48), (0.16, 1.66, 0.07), 0.015),
            ((0.98, 0.22, 0.48), (0.16, 1.66, 0.07), 0.015),
            # Smooth Z71 wheel arch flares
            ((-0.97, 1.54, 0.94), (0.13, 0.84, 0.08), 0.02),
            ((-0.97, 2.00, 0.76), (0.12, 0.14, 0.34), 0.02),
            ((-0.97, 1.08, 0.76), (0.12, 0.14, 0.34), 0.02),
            ((0.97, 1.54, 0.94), (0.13, 0.84, 0.08), 0.02),
            ((0.97, 2.00, 0.76), (0.12, 0.14, 0.34), 0.02),
            ((0.97, 1.08, 0.76), (0.12, 0.14, 0.34), 0.02),
            ((-0.97, -1.54, 0.94), (0.13, 0.84, 0.08), 0.02),
            ((-0.97, -1.08, 0.76), (0.12, 0.14, 0.34), 0.02),
            ((-0.97, -2.00, 0.76), (0.12, 0.14, 0.34), 0.02),
            ((0.97, -1.54, 0.94), (0.13, 0.84, 0.08), 0.02),
            ((0.97, -1.08, 0.76), (0.12, 0.14, 0.34), 0.02),
            ((0.97, -2.00, 0.76), (0.12, 0.14, 0.34), 0.02),
            # Mirrors & roof rack
            ((-1.06, 0.68, 1.32), (0.16, 0.10, 0.14), 0.02),
            ((1.06, 0.68, 1.32), (0.16, 0.10, 0.14), 0.02),
            ((-0.66, 0.04, 1.91), (0.05, 1.12, 0.06), 0.01),
            ((0.66, 0.04, 1.91), (0.05, 1.12, 0.06), 0.01),
            ((0.0, 0.46, 1.92), (1.36, 0.05, 0.04), 0.01),
            ((0.0, -0.36, 1.92), (1.36, 0.05, 0.04), 0.01),
        ],
        mat_trim, chassis,
    )

    build_part_boxes(
        "TruckBedInterior",
        [
            ((0.0, -1.50, 0.74), (1.58, 1.84, 0.08), 0.01),
            ((-0.42, -0.90, 0.96), (0.62, 0.42, 0.34), 0.025),
        ],
        mat_bed, chassis,
    )
    build_part_boxes(
        "OverlandAccents",
        [
            ((0.44, -0.90, 0.93), (0.54, 0.40, 0.28), 0.025),
            ((-0.38, 0.04, 1.95), (0.34, 0.92, 0.03), 0.008),
        ],
        mat_accent, chassis,
    )

    # GMT800 stacked dual-beam headlights + lower amber DRL/turn pods
    build_part_boxes(
        "Headlights",
        [
            ((-0.74, 2.40, 1.04), (0.34, 0.07, 0.14), 0.015),
            ((0.74, 2.40, 1.04), (0.34, 0.07, 0.14), 0.015),
            ((0.0, 0.56, 1.93), (1.06, 0.08, 0.07), 0.015),
        ],
        mat_hl, chassis,
    )
    build_part_boxes(
        "AmberMarkers",
        [
            ((-0.74, 2.41, 0.88), (0.32, 0.07, 0.09), 0.012),
            ((0.74, 2.41, 0.88), (0.32, 0.07, 0.09), 0.012),
        ],
        mat_amber, chassis,
    )
    build_part_boxes(
        "Taillights",
        [((-0.86, -2.41, 1.00), (0.14, 0.06, 0.26), 0.015), ((0.86, -2.41, 1.00), (0.14, 0.06, 0.26), 0.015)],
        mat_tl, chassis,
    )

    add_driver_cockpit(
        chassis,
        cab_half_w=0.91,
        dash_y=0.82,
        dash_z=1.20,
        roof_z=1.84,
        ws_bot_y=1.02,
        ws_top_y=0.56,
        top_inset_x=0.16,
        driver_x=-0.44,
        wheel_y=0.56,
        wheel_z=1.26,
        mat_dash=mat_bed,
        mat_trim=mat_trim,
        mat_accent=mat_accent,
    )
    add_roof_weather_and_fpv_mast(
        chassis, mast_xy=(0.56, -0.26), roof_z=1.90,
        whip_x=0.90, whip_y=2.36, whip_z=0.82,
        mat_steel=mat_steel, mat_accent=mat_accent,
    )
    add_tailgate_and_bed_launch(
        root, chassis, tg_y=-2.40, tg_z=0.76, bed_w=1.58, bed_y_h=-1.84,
        mat_paint=mat_paint, mat_bed=mat_bed, mat_pad=mat_pad,
    )

    wr, ww = 0.41, 0.28
    build_wheel("Wheel_FL", root, (-0.86, 1.54, wr), wr, ww, mat_tire, mat_steel, mat_chrome, True, balloon=False, spokes=6)
    build_wheel("Wheel_FR", root, (0.86, 1.54, wr), wr, ww, mat_tire, mat_steel, mat_chrome, False, balloon=False, spokes=6)
    build_wheel("Wheel_RL", root, (-0.86, -1.54, wr), wr, ww, mat_tire, mat_steel, mat_chrome, True, balloon=False, spokes=6)
    build_wheel("Wheel_RR", root, (0.86, -1.54, wr), wr, ww, mat_tire, mat_steel, mat_chrome, False, balloon=False, spokes=6)
    return root


def main():
    builders = [
        ("ford_f350_70s.glb", build_ford_f350_70s),
        ("nissan_hardbody_88.glb", build_nissan_hardbody_88),
        ("gmc_sierra_gmt800.glb", build_gmc_sierra_gmt800),
    ]
    for filename, fn in builders:
        clear_scene()
        fn()
        export_glb(filename)

    # Render a side-by-side 3-truck fleet preview so we can visually verify all 3 silhouettes!
    clear_scene()
    offsets = [-3.6, 0.0, 3.6]
    for (filename, fn), ox in zip(builders, offsets):
        holder = bpy.data.objects.new(f"Preview_{filename}", None)
        holder.location = (ox, 0.0, 0.0)
        bpy.context.collection.objects.link(holder)
        fn(parent_root=holder)

    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 600
    scene.display.shading.light = "STUDIO"
    scene.display.shading.color_type = "MATERIAL"
    scene.display.shading.show_shadows = True
    scene.world = bpy.data.worlds.new("World")
    scene.world.color = (0.11, 0.15, 0.20)

    cam_data = bpy.data.cameras.new("Cam")
    cam_obj = bpy.data.objects.new("Cam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    cam_obj.location = (6.8, 9.6, 3.8)
    direction = Vector((0.0, 0.0, 1.15)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj
    scene.render.filepath = OUT_PREVIEW
    bpy.ops.render.render(write_still=True)
    print(f"Rendered 3-truck lineup preview to {OUT_PREVIEW}")


if __name__ == "__main__":
    main()
