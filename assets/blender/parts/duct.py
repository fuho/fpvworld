"""Parametric prop duct / shroud for whoops and cinewhoops.

A revolved cross-section: inner + outer wall joined by a flared intake lip on
top. Authored Z-up, sized to a 1.0 m prop (tip at r=0.5) with clearance, origin
at the duct bottom (z=0). The renderer scales it by prop.diameter_m alongside
the prop, for ducted frames only (Air65, CineLog35). `DEPTH` distinguishes the
shallow whoop ring from the deeper cinewhoop duct.

Run in Blender's Scripting workspace (Run Script) or headless:
    Blender --background --python assets/blender/parts/duct.py
"""
import math
import os
import bpy
import bmesh

NAME = "duct"
TIP_R = 0.5            # nominal prop tip radius (prop is 1.0 m diameter)
CLEARANCE = 0.03       # gap from prop tip to inner wall
WALL = 0.035           # wall thickness
DEPTH = 0.16           # duct height (shallow whoop ~0.10, cinewhoop ~0.20)
LIP = 0.012            # intake-lip flare
SEG = 64               # radial segments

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


def build_duct():
    ri = TIP_R + CLEARANCE        # inner wall radius
    ro = ri + WALL                # outer wall radius
    mesh = bpy.data.meshes.new(NAME)
    obj = bpy.data.objects.new(NAME, mesh)
    bpy.context.collection.objects.link(obj)

    bm = bmesh.new()
    # Closed cross-section in the (r, z) plane, CCW. Spun about Z it sweeps a
    # solid ring with a rounded intake lip crowning the top.
    profile = [
        (ri,         0.0),          # inner bottom
        (ro,         0.0),          # outer bottom
        (ro,         DEPTH),        # outer top
        (ro + LIP,   DEPTH + LIP),  # outer lip flare
        (ro - LIP,   DEPTH + 2 * LIP),  # lip crown
        (ri - LIP,   DEPTH + LIP),  # inner lip
        (ri,         DEPTH),        # inner top
    ]
    verts = [bm.verts.new((r, 0.0, z)) for (r, z) in profile]
    edges = [bm.edges.new((verts[i], verts[(i + 1) % len(verts)]))
             for i in range(len(verts))]

    bmesh.ops.spin(
        bm, geom=verts + edges, cent=(0, 0, 0), axis=(0, 0, 1),
        dvec=(0, 0, 0), angle=2 * math.pi, steps=SEG, use_duplicate=False,
    )
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)  # weld the seam
    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    for poly in mesh.polygons:
        poly.use_smooth = True
    return obj


def main():
    reset_scene()
    obj = build_duct()
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    out = os.path.abspath(EXPORT_PATH)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out, export_format="GLB", use_selection=True,
        export_yup=False, export_apply=True,
    )
    print("Exported", out)


if __name__ == "__main__":
    main()
