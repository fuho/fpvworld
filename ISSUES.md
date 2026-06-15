


# Issues I noticed while testing
 - the water level and roads are "shimmering" when the drone is moving and high enough
 - we should probably add a "fix" key/button/mapping, kind of like reset but without changing the position, just charging up LiPo and replacing propellers for new ones

# Fixed issues ready to verify:
 - motor sound no longer re-enables itself on arm after you mute it: motor-audio now tracks an explicit "user muted" flag (mirroring ambient/wind), and the arm keypress honours it. Verify: mute Motor sound (M or Audio menu), then arm — motor stays silent; toggle it back on and re-arm — it returns.
 - airspeed-dependent whoosh removed from Environment: the ambient WIND voice is now a steady island breeze that lifts with altitude only (not airspeed); the airspeed "whoosh" lives solely in the Wind whoosh channel. Verify: with Environment on but Wind whoosh muted, fly fast at low altitude — no rising rush from Environment; climb high — breeze gently lifts; unmute Wind whoosh to get the speed rush back.
 - menu/panels now reflect state toggled by hotkeys: new ui-bus.js refresh tick fires after any discrete action; an open menu dropdown re-checks and the Audio mixer re-syncs. Verify: open Audio menu + Audio mixer, press M / ";" — the checkmarks, mute buttons, and dimming all update live. (Systematic: any future panel can subscribe via onUiRefresh.)


# Bigger issues that need a bit of developing:
 - the race mode is not clear
 - we might need some sort of training mode (look into how other simulator do it) maybe first hoer at a certain level for certain amount of time (and disabling or taking care of the other axis apart from throttle for the user)
   - so first is hover, then  what...hover and yaw? then stay in virtual box for X seconds? Then move from to a box? This will need somethinging
   - ...
 