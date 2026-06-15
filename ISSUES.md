


# Issues I noticed while testing
 - the water level and roads are "shimmering" when the drone is moving and high enough
 - we should probably add a "fix" key/button/mapping, kind of like reset but without changing the position, just charging up LiPo and replacing propellers for new ones

# Fixed issues ready to verify:
 - motor sound no longer re-enables itself on arm after you mute it: motor-audio now tracks an explicit "user muted" flag (mirroring ambient/wind), and the arm keypress honours it. Verify: mute Motor sound (M or Audio menu), then arm — motor stays silent; toggle it back on and re-arm — it returns.
 - motors no longer emit sound or spin the props while paused: the loop now mirrors the pause state into the renderer (prop spin advances at 0 dt) and the motor synth (audio context suspended, resumed on unpause unless tab hidden / muted). Verify: arm and fly, pause — the engine note stops dead and the prop discs freeze; unpause — both resume.
 - flight mode now honours the switch position after an AFK reload: a mapped aux axis is held at the Acro/airmode default until it reports a live (non-zero) reading, so a stale post-reload 0 can't force Horizon; arming while a mapped aux switch is still unconfirmed flashes "Flip your mode switch to sync flight mode". Verify (needs the real TX): leave the mode switch in Acro, reload + go AFK, arm — should be Acro, not Horizon; if you see the sync hint, flipping the switch once syncs it. NOTE: 3-pos switch left dead-center (Horizon) reads Acro until wiggled — by design.
 - AUDIO MIXER faders are now a logarithmic dB taper (60 dB range): equal travel = equal perceived loudness, so the top half is no longer dead. Verify: open Audio Mixer, drag any fader — the change should feel even top-to-bottom; the % readout still shows actual gain.
 - the drone debug view now shows prop damage: each prop has a bright rim at its full swept disc that tracks RPM but ignores damage, while the inner fill tracks RPM and shrinks with damage. Verify: open the debug view, fly into something to chip a prop — the damaged prop's fill shrinks inside its intact rim (the gap = lost blade).


# Bigger issues that need a bit of developing:
 - the race mode is not clear
 - we might need some sort of training mode (look into how other simulator do it) maybe first hoer at a certain level for certain amount of time (and disabling or taking care of the other axis apart from throttle for the user)
   - so first is hover, then  what...hover and yaw? then stay in virtual box for X seconds? Then move from to a box? This will need somethinging
   - ...
 