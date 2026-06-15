


# Issues I noticed while testing


# Fixed issues ready to verify:
 - wind whoosh now goes silent while paused — the wind AudioContext suspends on pause (mirrors motor audio), so a frozen frame no longer holds the last airspeed's whoosh
 - AUDIO MIXER faders use a gentler power-law taper (gain = pos^2.5), about halfway between linear and the old full dB taper — no longer hyper-sensitive at the bottom
 - the trajectory line vs propeller: inspected at runtime — the prop disc writes depth and renders before the ribbon, so the propeller already occludes the line. Confirmed desired behaviour (keep prop occluding); no change needed, just verify it reads right in flight
 - water + roads no longer shimmer at altitude — roads/markings/water are decals draped over terrain; a negative polygon offset biases them toward the camera so they stop z-fighting the ground at distance (the GL offset scales with depth resolution, so it holds at any range)
 - "fix" action added (C key, or the TX-mappable "fix" role, or Sim → Fix drone): tops the pack to full and fits fresh props without moving the craft — a pit stop, not a reset


# Bigger issues that need a bit of developing:
  - the race mode is not clear
  - we might need some sort of training mode (look into how other simulator do it) maybe first hoer at a certain level for certain amount of time (and disabling or taking care of the other axis apart from throttle for the user)
   - so first is hover, then  what...hover and yaw? thenm stay in virtual box for X seconds? Then move from to a box? This will need somethinging
   - ...
 