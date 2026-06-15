


# Issues I noticed while testing


# Fixed issues ready to verify:
 - trajectory line vs prop now behaves like a real prop: the ribbon is a depth-writing world object, so a solid (slow/stopped) blade fully occludes it, while the fast-spin semi-transparent disc blends OVER it — you read the line faintly through the spinning prop in proportion to the disc's coverage, not all-or-nothing. Disc opacity is the tuning knob if it reads too faint/too solid in flight.
 - roads no longer shimmer — roads/markings draped over terrain got a negative polygon offset that biases them toward the camera so they stop z-fighting the ground at distance
 - open-sea shimmer fixed — the seafloor was only 3 m under the surface (inside the depth buffer's resolution at altitude); dropped it to -25 m so the transparent sea and floor can't z-fight


# Bigger issues that need a bit of developing:
  - inland water redesign: decouple lakes/rivers from the single flat sea plane so island water can sit at its own level (always a little above its local terrain so it never z-fights), slope along rivers, and drop as vertical sheets for waterfalls. Today every below-sea-level basin is "filled" by the one global plane at -1 m, so a mountain lake or a flowing river isn't possible. Sketch: per-body water surfaces (a level + a draped/sloped mesh) + waterfall quads where a river segment drops; revisit physics splash test (currently any touchdown below sea level counts as a crash).
  - the race mode is not clear
  - we might need some sort of training mode (look into how other simulator do it) maybe first hoer at a certain level for certain amount of time (and disabling or taking care of the other axis apart from throttle for the user)
   - so first is hover, then  what...hover and yaw? thenm stay in virtual box for X seconds? Then move from to a box? This will need somethinging
   - ...
 