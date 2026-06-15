


# Issues I noticed while testing


# Fixed issues ready to verify:
 - button remap + settings persistence: M is now COMPLETE mute/unmute over all audio (overlay — unmuting restores each bus to its mixer state). The per-bus motor/ambient/wind keys are gone (";" freed up); set them in the Audio Mixer / Audio menu / a mapped TX switch. All audio mutes now persist across reload alongside the volumes (master + per-bus), and the environment volume + wind params + every mute flag joined the Settings panel (export/import/reset). Verify: mute with M, reload → still muted; mute one bus in the mixer, reload → that bus still muted; M-unmute restores the mixer balance.


# Bigger issues that need a bit of developing:
  - inland water redesign: decouple lakes/rivers from the single flat sea plane so island water can sit at its own level (always a little above its local terrain so it never z-fights), slope along rivers, and drop as vertical sheets for waterfalls. Today every below-sea-level basin is "filled" by the one global plane at -1 m, so a mountain lake or a flowing river isn't possible. Sketch: per-body water surfaces (a level + a draped/sloped mesh) + waterfall quads where a river segment drops; revisit physics splash test (currently any touchdown below sea level counts as a crash).
  - the race mode is not clear
  - we might need some sort of training mode (look into how other simulator do it) maybe first hoer at a certain level for certain amount of time (and disabling or taking care of the other axis apart from throttle for the user)
   - so first is hover, then  what...hover and yaw? thenm stay in virtual box for X seconds? Then move from to a box? This will need somethinging
   - ...
 