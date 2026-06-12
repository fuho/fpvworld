"""2-blade propeller — thin wrapper over _prop.make_prop.

Run in Blender's Scripting workspace (Run Script) or headless:
    Blender --background --python assets/blender/parts/prop_2blade.py
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import _prop  # noqa: E402

MODELS_DIR = os.path.join(HERE, "..", "..", "..", "frontend", "public", "models")

if __name__ == "__main__":
    # 2-blade props run a wider belly chord.
    _prop.make_prop(
        "prop_2blade", blade_count=2, export_dir=MODELS_DIR,
        CHORD_MAX=0.14, TIP_CHORD_FRAC=0.20,
    )
