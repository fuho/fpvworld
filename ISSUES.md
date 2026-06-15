


# Issues I noticed while testing
 - the water level and roads are "shimmering" when the drone is moving and high enough
 - we should probably add a "fix" key/button/mapping, kind of like reset but without changing the position, just charging up LiPo and replacing propellers for new ones


# Fixed issues ready to verify:
 - enabling/disabling motor sounds is now reflected with a ✓ checkmark in the Audio menu (menu-bar.js wired up to isMotorAudioEnabled). Verify: toggle Motor sound in the Audio menu and confirm the checkmark appears/disappears in sync.
 - audio level mixing: new "Audio mixer…" panel (Audio menu) with independent volume sliders + mute for Motor / Environment / Wind whoosh. Each channel writes the engine's existing persisted master volume. Verify: open Audio → Audio mixer…, drag each slider and confirm the level changes live; mute buttons toggle each engine on/off and the row dims when muted.
 - wind whoosh separated from environment: the ";" key / "Environment audio" now gates ONLY the island soundscape (sea/birds/breeze); the drone-airflow "Wind whoosh" layer is its own independent channel (own menu toggle + mixer slider), no longer chained in lockstep. Verify: toggle "Environment audio" and confirm the wind whoosh keeps playing; toggle "Wind whoosh (airflow)" independently; balance both via the mixer.


# Bigger issues that need a bit of developing:
 - the race mode is not clear
 - we might need some sort of training mode (look into how other simulator do it) maybe first hoer at a certain level for certain amount of time (and disabling or taking care of the other axis apart from throttle for the user)
   - so first is hover, then  what...hover and yaw? then stay in virtual box for X seconds? Then move from to a box? This will need somethinging
   - ...
 