"""Parametric brushless outrunner motor for the FPV sim part library.

Run in Blender's Scripting workspace (Run Script) or headless:
    Blender --background --python assets/blender/parts/motor.py

Authored Z-up with the origin at the mounting base (sits at z = 0, body extends
+Z; shaft points +Z). See ../README.md. The renderer scales it uniformly to the
wheelbase-derived motor size and places it at each motor position.
"""
import math
import os
import bpy
import bmesh
from mathutils import Matrix

NAME = "motor"
SEG = 28                 # radial segments

# Stacked sections: (radius_bottom, radius_top, z0, z1).
# Nominal real proportions for a small outrunner (~ a few mm tall).
BASE_R = 0.011
BELL_R = 0.013
SECTIONS = [
    (BASE_R,        BASE_R,        0.000, 0.0030),  # mounting base plate
    (BASE_R * 0.7,  BASE_R * 0.7,  0.0030, 0.0055),  # stator waist
    (BELL_R,        BELL_R,        0.0055, 0.0170),  # rotating bell
    (BELL_R,        BELL_R * 0.78, 0.0170, 0.0195),  # bell top chamfer
]
SHAFT_R = 0.0017
SHAFT_Z1 = 0.0230

EXPORT_PATH = os.path.join(
    os.path.dirname(__file__), "..", "..", "..",
    "frontend", "public", "models", NAME + ".glb",
)


def reset_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    for block in (bpy.data.meshes, bpy.data.objects):
        for item in list(block):
            block.remove(item)


def add_cyl(bm, r0, r1, z0, z1, seg=SEG):
    depth = z1 - z0
    res = bmesh.ops.create_cone(
        bm, cap_ends=True, segments=seg,
        radius1=r0, radius2=r1, depth=depth,
    )
    bmesh.ops.translate(
        bm, verts=[v for v in res["verts"]], vec=(0, 0, z0 + depth / 2),
    )


def build_motor():
    mesh = bpy.data.meshes.new(NAME)
    obj = bpy.data.objects.new(NAME, mesh)
    bpy.context.collection.objects.link(obj)

    bm = bmesh.new()
    for r0, r1, z0, z1 in SECTIONS:
        add_cyl(bm, r0, r1, z0, z1)
    add_cyl(bm, SHAFT_R, SHAFT_R, 0.0, SHAFT_Z1, seg=16)  # shaft

    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()

    for poly in mesh.polygons:
        poly.use_smooth = True
    return obj


def main():
    reset_scene()
    obj = build_motor()

    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    os.makedirs(os.path.dirname(EXPORT_PATH), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=os.path.abspath(EXPORT_PATH),
        export_format="GLB",
        use_selection=True,
        export_yup=False,
        export_apply=True,
    )
    print("Exported", os.path.abspath(EXPORT_PATH))


if __name__ == "__main__":
    main()
