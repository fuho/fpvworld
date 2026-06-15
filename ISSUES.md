


# Issues I noticed while testing
- We will need to remap some buttons, M is a perfect key to use for COMPLETE mute/unmute. We probably don't need to have a separate key for motors, ambiend and wind..those can be configure from the mixer. But it's important that the settings are stored between reload. This actually applies to all settings.


# Fixed issues ready to verify:


# Bigger issues that need a bit of developing:
  - inland water redesign: decouple lakes/rivers from the single flat sea plane so island water can sit at its own level (always a little above its local terrain so it never z-fights), slope along rivers, and drop as vertical sheets for waterfalls. Today every below-sea-level basin is "filled" by the one global plane at -1 m, so a mountain lake or a flowing river isn't possible. Sketch: per-body water surfaces (a level + a draped/sloped mesh) + waterfall quads where a river segment drops; revisit physics splash test (currently any touchdown below sea level counts as a crash).
  - the race mode is not clear
  - we might need some sort of training mode (look into how other simulator do it) maybe first hoer at a certain level for certain amount of time (and disabling or taking care of the other axis apart from throttle for the user)
   - so first is hover, then  what...hover and yaw? thenm stay in virtual box for X seconds? Then move from to a box? This will need somethinging
   - ...
 