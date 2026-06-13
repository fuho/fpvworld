# All extracted claims (raw, pre-synthesis)

Total: 64 claims pulled from fetch-agent transcripts. The final report synthesized only 8 of these. Each has the verbatim source quote the agent extracted.

## 1. VelociDrone provides full Betaflight 4.2 flight-controller emulation whose behavior is intended to be identical to the real Betaflight controller, exposing the same settings as the real device.

- **Importance:** central
- **Source quote:** "The performance of the BetaFlight Controller is identical to the popular controller of the same name used by many experienced FPV pilots. This dialog controls all the same settings found on the real device."
- **From agent:** `a10771946f86a5a65`

## 2. VelociDrone supports multiple real-world rates models for tuning (QuickRates, Actual, KISS, FL1) and allows three rates profiles per model, plus editable PID values.

- **Importance:** central
- **Source quote:** "The system supports multiple rates types including "QuickRates, Actual, KISS and FL1.""
- **From agent:** `a10771946f86a5a65`

## 3. VelociDrone models propeller behavior via selectable prop profiles that differ in aggressiveness/realism, and prop size that affects pitch and speed.

- **Importance:** supporting
- **Source quote:** "The propeller profile determines how the prop performs with profile one being the most aggressive, profile two being the most realistic and profile three being a more gentle prop."
- **From agent:** `a10771946f86a5a65`

## 4. VelociDrone simulates battery depletion such that the quad crashes when voltage reaches 0%, with battery simulation enforced in Single Class racing.

- **Importance:** supporting
- **Source quote:** "When racing in 'Single Class' battery simulation is enabled."
- **From agent:** `a10771946f86a5a65`

## 5. Aerodynamic drag is an explicit, per-quad editable physics parameter alongside weight and battery in the Quad Settings Panel.

- **Importance:** supporting
- **Source quote:** "Drag is configurable per quad. The manual references "Quad Settings Panel" where drag values can be edited alongside weight and battery parameters."
- **From agent:** `a10771946f86a5a65`

## 6. FPV pilots report that a quad in VelociDrone behaves more realistically than in Liftoff when doing a throttle blip and dropping into a gate, citing momentum/carry as the difference.

- **Importance:** central
- **Source quote:** "a quad in Velocidrone behaves much more realistic, when you do a throttle blip and drop it into an opening or gate"
- **From agent:** `a3d5a1f562ae14b48`

## 7. Liftoff was criticized for arcade-like flight with insufficient drag and excessive acceleration, described as flying in a vacuum.

- **Importance:** central
- **Source quote:** "A quad should loose speed quicker and shouldn't have insane acceleration like it has now ... accelerates like it is in on/off mode. It feels like a flight in a vacuum."
- **From agent:** `a3d5a1f562ae14b48`

## 8. A Liftoff developer acknowledged the sim may overestimate the thrust-to-weight ratio, producing no sensation of carried momentum.

- **Importance:** supporting
- **Source quote:** "might overestimate the effective thrust to weight ratio resulting on no sensation of momentum being carried"
- **From agent:** `a3d5a1f562ae14b48`

## 9. Realistic FPV physics is benchmarked against Betaflight motor-idle defaults; real Betaflight motor idle is about 4.5% for DShot (pilots often set ~4%), whereas a 7% minimum throttle is considered too high.

- **Importance:** supporting
- **Source quote:** "by default in betaflight motor idle percent is 4.5% for dshot...usually i set it to 4 and have no issues"
- **From agent:** `a3d5a1f562ae14b48`

## 10. Minimum throttle setting materially affects fall dynamics: raising min throttle by 70 points changed free-fall time on a 200m drop from 8.4 to 12.6 seconds.

- **Importance:** tangential
- **Source quote:** "A 70-point increase in minimum throttle altered free fall duration from 8.4 to 12.6 seconds on a 200m drop"
- **From agent:** `a3d5a1f562ae14b48`

## 11. VelociDrone is cited by FPV pilots as the sim that improved their flying the most, with strong track design and reset points, but with worse graphics than competitors.

- **Importance:** central
- **Source quote:** "I have all the ones mentioned except Freerider and I enjoy them all, but I think the one that has improved my flying the most is Velocidrone. There are some nice tracks and you can set a reset point right before a hard part and just try it over and over until you get it down. I just wish the graphics were better."
- **From agent:** `a4372ce319f7718ad`

## 12. FPV pilots regard DRL as unrealistic because its throttle produces little or no climb/dive response.

- **Importance:** supporting
- **Source quote:** "DRL is wholly unrealistic IMO with its throttle giving little or no reaction to cllimb/dive response."
- **From agent:** `a4372ce319f7718ad`

## 13. A user reports DRL's physics match real drones better than Liftoff or Uncrashed, indicating perceived realism varies widely by individual pilot rather than a clear consensus.

- **Importance:** supporting
- **Source quote:** "I like drl the best and feel the physics match my drones a little better than liftoff or uncrashed."
- **From agent:** `a4372ce319f7718ad`

## 14. TRYP supports both Betaflight rates and 'actual' rates and can be tuned to closely match a pilot's real quad, with a flight model described as already very good and a new one in development.

- **Importance:** supporting
- **Source quote:** "Get TRYP. Really nice to tune. Developement is very active. Flight model already very good, they are coming just with a new one. Can use bf or actual rates as in your flying thing. Got tuned pretty close to my 3.5."
- **From agent:** `a4372ce319f7718ad`

## 15. A pilot identifies roll/yaw coupling (arising from flying tilted nose-down) as a specific physics realism detail, finding Uncrashed exaggerates it while RealFlight handles the coupling more accurately.

- **Importance:** tangential
- **Source quote:** "For me my issue with Uncrash is with the roll/yaw coupling... Whereas in real life the roll/yaw coupling is not quite as obvious... The coupling issue is not as bad in Real Flight."
- **From agent:** `a4372ce319f7718ad`

## 16. Motor KV is defined as unloaded RPM per volt; e.g. a 2400KV motor on 4S (16.8V) theoretically targets ~40,320 RPM, and doubling voltage doubles target RPM (linear cell-count-to-RPM relationship).

- **Importance:** supporting
- **Source quote:** "KV means RPM per volt — unloaded, in ideal conditions. ... Double the voltage, double the target RPM"
- **From agent:** `a4dbeba87a5aee00d`

## 17. Real-world effective motor voltage is roughly 85% of nominal pack voltage due to voltage sag under load and efficiency loss (e.g. 4S nominal yields ~12.6V effective).

- **Importance:** supporting
- **Source quote:** "Multiply by 0.85 to account for voltage sag under load and motor efficiency loss."
- **From agent:** `a4dbeba87a5aee00d`

## 18. Propeller pitch/load strongly affects current draw at a given RPM; a higher-pitch 5.1x4.66 prop draws far more current than a 5.1x3.0 prop at the same RPM (e.g. ~35A vs 52A+ at full throttle on the same KV motor).

- **Importance:** supporting
- **Source quote:** "A 51466 prop (5.1×4.66) draws significantly more current than a 5130 (5.1×3.0) at the same RPM"
- **From agent:** `a4dbeba87a5aee00d`

## 19. Power demand scales roughly cubically with prop speed: spinning a prop ~20% faster requires about 73% more power.

- **Importance:** supporting
- **Source quote:** "Spinning a prop 20% faster requires about 73% more power"
- **From agent:** `a4dbeba87a5aee00d`

## 20. The standard quadrotor model is a 6-DoF rigid body with mass m and diagonal inertia matrix J=diag(Jx,Jy,Jz), whose forces and torques (the 'wrench') are determined by the aerodynamics and the propellers/actuators.

- **Importance:** supporting
- **Source quote:** "the vehicle is assumed to be a 6 degree-of freedom rigid body of mass m with a (diagonal) inertia matrix J = diag(Jx , Jy , Jz )"
- **From agent:** `a4f1b7aa0cb88d3f0`

## 21. The most widely used aerodynamics assumption is that propeller thrust and drag torque are proportional to the square of rotor rotational speed (with body drag neglected) — an assumption that breaks down at high (racing) speeds because it ignores linear rotor drag, dynamic lift, rotor-to-rotor and rotor-to-body interactions, and aerodynamic body drag.

- **Importance:** central
- **Source quote:** "The most widely used modeling assumption is that the propeller thrust and drag torque are proportional to the square of the rotational speed [20]–[24] and that the body drag is negligible. These assumptions quickly break down at the high speeds encountered in drone racing as this model neglects (a) linear rotor drag [25], [26], (b) dynamic lift [25], (c) rotor-to-rotor [27]–[29], (d) rotor-to-body [27]–[29] interactions and (e) aerodynamic body drag [26], [28]."
- **From agent:** `a4f1b7aa0cb88d3f0`

## 22. Propeller-model accuracy is improved with blade-element-momentum (BEM) theory that treats the propeller as a rotating wing; a BEM model can be run in real time, capturing linear rotor drag and dynamic lift.

- **Importance:** central
- **Source quote:** "The accuracy of the propeller model can be improved by leveraging blade-element-momentum theory, where the propeller is modeled as a rotating wing... Implemented efficiently, a Blade Element Momentum (BEM) model can be run in real time [35]"
- **From agent:** `a4f1b7aa0cb88d3f0`

## 23. Motors are driven by a throttle/PWM duty-cycle command rather than closed-loop speed control, so actual rotor RPM depends on throttle, battery voltage and rotor drag torque; modeling motors therefore requires a battery model to compute applied voltage.

- **Importance:** central
- **Source quote:** "the motors are not equipped with closed-loop motor speed control but are controlled by a 'throttle' command, which controls the duty cycle of a PWM (pulse-width-modulation) signal... The actual rotational speed that the motor achieves is a function of the throttle command as well as other parameters such as the battery voltage and the drag torque of the rotor"
- **From agent:** `a4f1b7aa0cb88d3f0`

## 24. For racing LiPo batteries, Peukert models are inapplicable because discharge current often exceeds 100 A (50-100 C); one-time-constant (OTC) equivalent-circuit graybox models are more suitable and can accurately simulate battery voltage (sag) during agile flight, which then maps throttle+voltage to steady-state propeller speed Ωss.

- **Importance:** central
- **Source quote:** "for lithium-polymer batteries in drone racing, this is hardly applicable because the battery discharge current often exceeds 100 A (e.g. 50-100 C)... Graybox battery models for the voltage that are based on a one-time-constant (OTC) equivalent circuit [50], [51] are much more suitable... they can be used to accurately simulate the battery voltage during agile flight"
- **From agent:** `a4f1b7aa0cb88d3f0`

## 25. VelociDrone's flight physics are presented as more realistic than competing/older sims FPV Freerider and the DCL (Drone Champions League) simulator.

- **Importance:** central
- **Source quote:** "The physics are way better than FPV Freerider, and the DCL simulator."
- **From agent:** `a63f68834f2b7a5ff`

## 26. VelociDrone exposes Betaflight-style PID and rates adjustment, with a setup page that visually mimics Betaflight's configurator.

- **Importance:** central
- **Source quote:** "Settings on the drone can also be changed, like the PIDs and rates."
- **From agent:** `a63f68834f2b7a5ff`

## 27. VelociDrone's tuning interface is modeled on Betaflight, and its rates are intended to match Betaflight's output.

- **Importance:** supporting
- **Source quote:** "The setup page looks just like the one in Betaflight but in a different color."
- **From agent:** `a63f68834f2b7a5ff`

## 28. The author qualifies the Betaflight emulation, saying the rates do not exactly match real Betaflight behavior.

- **Importance:** supporting
- **Source quote:** "However, I do think the rates compared to Betaflight are not that accurate."
- **From agent:** `a63f68834f2b7a5ff`

## 29. Virtual drone behavior in VelociDrone is described as close to real-life flight feel.

- **Importance:** supporting
- **Source quote:** "the performance of the virtual drones was very close"
- **From agent:** `a63f68834f2b7a5ff`

## 30. VelociDrone has the highest physics realism of the major FPV sims, characterized as 'race-tuned,' ahead of TRYP ('balanced') and Liftoff ('freestyle-tuned').

- **Importance:** central
- **Source quote:** "Velocidrone | "Highest (race-tuned)" ... Liftoff | "Medium (freestyle-tuned)" ... Tryp | "Medium-High (balanced)""
- **From agent:** `a74f63b5b5aae12da`

## 31. VelociDrone models propwash more punishingly than Liftoff or TRYP, with the quad dropping when throttle is chopped mid-corner, forcing pilots to learn throttle management.

- **Importance:** central
- **Source quote:** "Propwash behavior is the most punishing of the three — you'll learn throttle management fast because the quad actually drops when you chop throttle mid-corner"
- **From agent:** `a74f63b5b5aae12da`

## 32. At 1.0x sim rate, VelociDrone's gravity/feel is roughly 10% heavier than real flight.

- **Importance:** supporting
- **Source quote:** "Gravity feels slightly heavier than reality at 1.0x sim rate ... Velocidrone at 1.0x feels ~10% heavier than real"
- **From agent:** `a74f63b5b5aae12da`

## 33. VelociDrone offers two flight-controller models: a 'Legacy' simple in-house controller and a 'BetaFlight' option that simulates the Betaflight firmware used on real drones, into which pilots can enter the exact same values as their actual aircraft.

- **Importance:** central
- **Source quote:** "[Legacy] is VelociDrone's own fairly simple flight controller. [BetaFlight] simulates Betaflight commonly used in today's drones. ... If you have a drone with Betaflight firmware, you can enter exactly the same values as the actual machine and simulate."
- **From agent:** `a7c36f67056d7a9a1`

## 34. VelociDrone explicitly models prop wash as a drag-like force generated behind the propeller that acts on the craft during landing/descent or sharp maneuvers.

- **Importance:** central
- **Source quote:** "Prop Wash refers to the wind / force generated behind propeller. In drones, it acts as a drag when landing / descending or performing a sharp maneuver."
- **From agent:** `a7c36f67056d7a9a1`

## 35. VelociDrone models aerodynamic drag as separate, independently tunable coefficients along three body axes: front-back (Drag Front), vertical (Drag Top), and lateral (Drag Side).

- **Importance:** central
- **Source quote:** "Drag Front: Specifies the drag (aerodynamic characteristics) in front-back axis direction of aircraft. ... Drag Top: Specifies the drag ... in vertical (upper and lower) axial directions. ... Drag Side: Specifies the drag ... in the lateral (left and right) axial direction."
- **From agent:** `a7c36f67056d7a9a1`

## 36. VelociDrone exposes Betaflight-style PID and Rate profiles, allowing three profiles to be stored as on a real aircraft.

- **Importance:** supporting
- **Source quote:** "Three types of profiles can be stored, just like the actual aircraft"
- **From agent:** `a7c36f67056d7a9a1`

## 37. VelociDrone simulates battery effects including a separately tunable battery mass effect (as a percentage of the model-specific value) and ends the race when battery level reaches zero.

- **Importance:** supporting
- **Source quote:** "Battery Mass Effect: Specifies the mass effect of drone's battery. Specify as a percentage of model-specific value. ... When the battery level becomes to zero, race is over"
- **From agent:** `a7c36f67056d7a9a1`

## 38. VelociDrone's flight physics are based on/use Betaflight code, and its PID tuning matches real Betaflight.

- **Importance:** central
- **Source quote:** "Hyper-realistic flight physics (uses Betaflight code) ... PID tuning matches real Betaflight"
- **From agent:** `aa8b9e90f7e09238a`

## 39. VelociDrone's physics are widely regarded as the most realistic of the consumer FPV sims and are used by serious/MultiGP competitive racers, with tunable PID, rates, and camera angles that match a pilot's real setup.

- **Importance:** central
- **Source quote:** "The most realistic physics available. Used by serious competitive racers. Brutally accurate. ... Customizable everything - PID tuning, rates, camera angles match your real setup"
- **From agent:** `aa8b9e90f7e09238a`

## 40. VelociDrone's physics are described as less forgiving/more punishing than Liftoff, with Liftoff's physics being slightly forgiving by comparison.

- **Importance:** supporting
- **Source quote:** "Physics slightly forgiving - Not as punishing as Velocidrone (good for beginners, less ideal for serious racers)"
- **From agent:** `aa8b9e90f7e09238a`

## 41. Uncrashed's physics are described as slightly floaty and not as precise as VelociDrone's.

- **Importance:** supporting
- **Source quote:** "Physics slightly floaty - Not as precise as Velocidrone (good enough, not perfect)"
- **From agent:** `aa8b9e90f7e09238a`

## 42. TRYP FPV uses advanced PID simulation and detailed aerodynamics, but some users report a heavier-than-real-drone feel.

- **Importance:** supporting
- **Source quote:** "Ultra-advanced physics with PID simulation ... Realistic physics - Advanced PID simulation, detailed aerodynamics ... Physics feel heavy - Some users report heavier feel than real drones"
- **From agent:** `aa8b9e90f7e09238a`

## 43. VelociDrone has the highest physics accuracy among the compared sims, characterized as near 1:1 gravity and momentum, which is why pilots regard it as the most realistic for transfer to real flight.

- **Importance:** central
- **Source quote:** "Highest — near 1:1 gravity and momentum"
- **From agent:** `ab71799cd08e0d5eb`

## 44. VelociDrone's default gravity setting is 85%, which makes the sim feel floaty; setting gravity to 100% makes it match real quad behavior.

- **Importance:** central
- **Source quote:** "Set Gravity to 100% (default 85% — this is why people say it's floaty)"
- **From agent:** `ab71799cd08e0d5eb`

## 45. With Betaflight default settings, VelociDrone's throttle hover point and momentum feel nearly identical to a real 5-inch quad.

- **Importance:** central
- **Source quote:** "Throttle hover point and momentum feel nearly identical to 5-inch on Betaflight defaults"
- **From agent:** `ab71799cd08e0d5eb`

## 46. VelociDrone supports Betaflight flight-controller emulation by letting pilots export their real Betaflight rates and input them via the Custom Rates panel.

- **Importance:** supporting
- **Source quote:** "Export your Betaflight rates and input them manually via the Custom Rates panel"
- **From agent:** `ab71799cd08e0d5eb`

## 47. In physics realism, Liftoff is slightly floaty with excellent propwash and slightly exaggerated zero-throttle float, Uncrashed sits closer to Liftoff than VelociDrone, and DRL Sim is game-ified and not realistic.

- **Importance:** supporting
- **Source quote:** "DRL rated as "Game-ified — not realistic""
- **From agent:** `ab71799cd08e0d5eb`

## 48. VelociDrone's physics engine explicitly models prop-wash and aerodynamic flutter (in addition to general aerodynamics), having been refined over roughly two years of development.

- **Importance:** central
- **Source quote:** "physics engine that has been perfected over the past two years, and incorporates everything from prop-wash to aerodynamic flutter"
- **From agent:** `ac650150fbf420dff`

## 49. VelociDrone integrates Betaflight firmware emulation such that copying a real drone's Betaflight settings into the sim reproduces the same flight behavior.

- **Importance:** central
- **Source quote:** "if you copy the betaflight settings from your real drone and use them in VelociDrone, it will fly exactly the same"
- **From agent:** `ac650150fbf420dff`

## 50. The vendor claims VelociDrone reproduces real-world flight characteristics, marketing it as offering the most realistic flight experience via its Betaflight integration.

- **Importance:** supporting
- **Source quote:** "made a simulator that integrates BetaFlight to give the most realistic flight experience"
- **From agent:** `ac650150fbf420dff`

## 51. Oscar Liang's round-up characterizes VelociDrone as having highly realistic physics and positions it as a racing-focused simulator with a strong racing community, but provides no technical detail on its physics engine, motor/RPM dynamics, drag, or flight-controller emulation.

- **Importance:** supporting
- **Source quote:** "VelociDrone excels as a racing-focused simulator and boasts a strong racing community"
- **From agent:** `ac6e6cf8b6290d99b`

## 52. The article rates Uncrashed's physics as average and explicitly less realistic than some other simulators, providing a comparative realism ranking.

- **Importance:** supporting
- **Source quote:** "physics feel average—not quite as realistic as some other simulators"
- **From agent:** `ac6e6cf8b6290d99b`

## 53. The article describes DRL Simulator as feeling dated in both graphics and physics, ranking it below current sims on realism.

- **Importance:** supporting
- **Source quote:** "feels dated in both graphics and physics"
- **From agent:** `ac6e6cf8b6290d99b`

## 54. The article credits Liftoff with realistic physics that include simulated propeller damage, a specific physics feature.

- **Importance:** supporting
- **Source quote:** "realistic physics" and "simulate propeller damage"
- **From agent:** `ac6e6cf8b6290d99b`

## 55. The article states TRYP FPV has reasonably accurate physics with adjustable drone parameters.

- **Importance:** tangential
- **Source quote:** "physics remains reasonably accurate, and drone parameters are adjustable"
- **From agent:** `ac6e6cf8b6290d99b`

## 56. VelociDrone uses a proprietary in-house physics and aerodynamics engine (not a third-party engine), employing real aerodynamics calculations for prop thrust and NACA airfoil curves for propeller profiles.

- **Importance:** central
- **Source quote:** "VelociDrone comes with our own proprietary physics and aerodynamics system. Using real aerodynamics calculations for prop thrusts, naca curves for prop profiles."
- **From agent:** `afae15c4a7aaf366b`

## 57. VelociDrone simulates the full quad signal chain end-to-end, including the battery (modeling voltage and current) and the ESC using real ESC code for throttle ramping, braking, and mark-space ratios.

- **Importance:** central
- **Source quote:** "We simulate the whole quad as per real life from end to end, from battery with voltage and current, to ESC with real ESC code for throttle ramping, braking and mark space ratios."
- **From agent:** `afae15c4a7aaf366b`

## 58. VelociDrone models the motors with current, voltage, KV ratings, coil resistance, and torque simulation, and uses full flight controller code to control motor power.

- **Importance:** central
- **Source quote:** "We also use full flight controller code to control the power to the motors and the motors are fully simulated with current, voltage and kv ratings as well as coil resistance and torque simulation."
- **From agent:** `afae15c4a7aaf366b`

## 59. VelociDrone runs a full aerodynamic drag simulation for the drone frame.

- **Importance:** supporting
- **Source quote:** "We also run a full aerodynamic drag simulation for the frame."
- **From agent:** `afae15c4a7aaf366b`

## 60. VelociDrone is positioned as having class-leading physics realism and is widely used by the world's fastest FPV pilots for skill transfer to real flight.

- **Importance:** supporting
- **Source quote:** "VelociDrone is known for it's class leading physics and aerodynamics."
- **From agent:** `afae15c4a7aaf366b`

## 61. VelociDrone runs the actual Betaflight firmware inside the simulator, which the author credits as the reason it feels close to real flying.

- **Importance:** central
- **Source quote:** "Velocidrone actually runs the betaflight firmware within the simulator itself which is why it feels so close to the real thing."
- **From agent:** `afc21b8403dbee1a3`

## 62. Setting PIDs and rates in VelociDrone works exactly the same way as in Betaflight, making it a safe place to practice tuning those settings.

- **Importance:** central
- **Source quote:** "Furthermore setting your PID's and rates are exactly the same in Velocidrone as it is in betaflight, so its a safe way to get used to messing around with these settings."
- **From agent:** `afc21b8403dbee1a3`

## 63. The author rates VelociDrone as having the most realistic physics and best flight feel of all the simulators reviewed.

- **Importance:** central
- **Source quote:** "the most realistic physics and best flight feel compared to all the other simulators"
- **From agent:** `afc21b8403dbee1a3`

## 64. In comparison, LiftOff is described as more polished and fun but is noted to feel floaty and different from real flying.

- **Importance:** supporting
- **Source quote:** "feels a bit floaty different to real flying"
- **From agent:** `afc21b8403dbee1a3`

