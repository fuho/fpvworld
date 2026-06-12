"""3-blade propeller — thin wrapper over _prop.make_prop.

Every current preset (Air65, CineLog35, FT5, Nazgul5, Chimera7) is 3-blade.

Run in Blender's Scripting workspace (Run Script) or headless:
    Blender --background --python assets/blender/parts/prop_3blade.py
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import _prop  # noqa: E402

MODELS_DIR = os.path.join(HERE, "..", "..", "..", "frontend", "public", "models")

if __name__ == "__main__":
    # Slightly narrower belly than the 2-blade: 3 blades share the disc solidity.
    _prop.make_prop(
        "prop_3blade", blade_count=3, export_dir=MODELS_DIR,
        CHORD_MAX=0.11, TIP_CHORD_FRAC=0.18,
    )
