"""Render a top-down + angled preview PNG of a part glb (headless, Workbench).

    Blender --background --python assets/blender/render_preview.py -- <in.glb> <out.png> [top|persp]
"""
import math
import sys
import bpy
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1:]
glb, out = argv[0], argv[1]
mode = argv[2] if len(argv) > 2 else "top"

# Clean slate.
bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete()
for b in (bpy.data.meshes, bpy.data.objects, bpy.data.cameras):
    for it in list(b):
        b.remove(it)

bpy.ops.import_scene.gltf(filepath=glb)
objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
# The glTF importer assumes Y-up and rotates +90deg about X on load. Our parts
# are authored Z-up (export_yup=False), which three.js loads as-is. Undo the
# importer's rotation so this preview shows what the sim actually renders.
undo = Matrix.Rotation(math.radians(-90), 4, "X")
for o in objs:
    o.matrix_world = undo @ o.matrix_world
bpy.context.view_layer.update()
# World bounds.
lo = Vector((1e9, 1e9, 1e9))
hi = Vector((-1e9, -1e9, -1e9))
for o in objs:
    for c in o.bound_box:
        w = o.matrix_world @ Vector(c)
        lo = Vector((min(lo[i], w[i]) for i in range(3)))
        hi = Vector((max(hi[i], w[i]) for i in range(3)))
center = (lo + hi) / 2
size = max((hi - lo).x, (hi - lo).y, (hi - lo).z)

cam_data = bpy.data.cameras.new("cam")
cam = bpy.data.objects.new("cam", cam_data)
bpy.context.collection.objects.link(cam)
bpy.context.scene.camera = cam
if mode == "top":
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = size * 1.15
    cam.location = (center.x, center.y, center.z + size * 3)
    cam.rotation_euler = (0, 0, 0)
else:
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = size * 1.3
    d = size * 3
    cam.location = (center.x + d * 0.6, center.y - d * 0.7, center.z + d * 0.5)
    # Aim at center.
    direction = center - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

scene = bpy.context.scene
scene.render.engine = "BLENDER_WORKBENCH"
scene.render.resolution_x = 800
scene.render.resolution_y = 800
scene.render.film_transparent = True
scene.display.shading.light = "STUDIO"
scene.display.shading.show_cavity = True
scene.render.filepath = out
bpy.ops.render.render(write_still=True)
print("Rendered", out)
