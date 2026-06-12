"""4-blade propeller — thin wrapper over _prop.make_prop.

Models the bullnose 4-blade whoop type (e.g. Gemfan 1635-style): blunt tip,
narrower chord (4 blades share the solidity), and a milder sweep than racing
5"/6" props.

Run in Blender's Scripting workspace (Run Script) or headless:
    Blender --background --python assets/blender/parts/prop_4blade.py
"""
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import _prop  # noqa: E402

MODELS_DIR = os.path.join(HERE, "..", "..", "..", "frontend", "public", "models")

if __name__ == "__main__":
    _prop.make_prop(
        "prop_4blade", blade_count=4, export_dir=MODELS_DIR,
        CHORD_MAX=0.085, TIP_CHORD_FRAC=0.50,  # bullnose: blunt, wide tip
        SWEEP_DEG=14.0,                          # whoop props sweep less
    )
