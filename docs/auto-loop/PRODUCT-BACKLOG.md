# Product Backlog — features worth building

Ranked feature proposals for the autonomous loop. The Product Agent (PRODUCT-AGENT.md) appends
and re-ranks here; the CEO/CTO (CHARTER.md) pulls the top item when picking the next wave.
Compact by design — ~6 lines per entry. FEATURES only, never tests/refactors/chores.

Status tags: `[ ]` open · `[~]` in flight (CEO claimed it) · `[x]` shipped (move to CHANGELOG) ·
`[?]` needs board steer.

---

## Open (top = build next)

### [P1] Per-drone "racing line" coach replays  [x] SHIPPED dev 81b43da (2026-06-19) — live-verified coach ghost + lap-delta wired via ROLE_ACTIONS toggleRacingLine
- value:   pilot can watch the optimal line for the current track on their own drone and chase it
- why now: racing-line analyzer + ghost/replay already exist; this composes them into a coach
- size:    M
- accept:  toggle to show optimal-line ghost; lap delta vs optimal; works on bundled tracks
- risk:    optimal-line quality on tight technical tracks
- source:  repo (racing-line.js + replay) + genre norm (VelociDrone track guides)

### [P2] Missed-gate +5s penalty model as a selectable race ruleset  [x] SHIPPED dev d411c5b
- value:   pilots can race the real MultiGP-style "skip a gate, take a penalty" rules, not just strict-backtrack
- why now: helpers already shipped but unwired (see RUN-2026-06-19 ledger m5/m6)
- size:    S
- accept:  race setup toggle: strict-backtrack vs +5s-penalty; HUD shows accrued penalty
- risk:    none major; mostly wiring + UI
- source:  repo (race-start.js unwired helpers) + MultiGP rules (docs/research/race-design.md)

### [P3] Structured gyro noise — make tuning honest and filters bite  [x] CLOSED — already shipped on base 25d3503 (runtime byte-identical; auto/p3-gyro-noise branch is TEST-ONLY: 2 Goertzel spectral tests. NOT merged — no user-visible win. Owner: keep the tiny test-guard later if desired.)
- value:   over-tuned PIDs visibly oscillate / "hot-motor"; the filter stack does real work for the first time, so tuning decisions made in the sim transfer to real hardware
- why now: complete implementation spec exists in docs/research/realism-gap/07-gemini-report-part2-v2.md; imu.rs is the only file to touch; single biggest "feels fake" gap identified in the realism research
- size:    M
- accept:  spectrogram shows 4 RPM-keyed motor lines + 180 Hz frame-resonance band; D-term saturates with BF filters off, cleans with them on; vibe_trace harness confirms per-drone noise profile unchanged for cinelog fix
- risk:    amplitude calibration on placeholder motor coefficients — may need per-drone scaling pass; the cinewhoop gyro-delay fix must be flight-tested first or this compounds an unvalidated feel change
- source:  docs/research/realism-gap/09-roadmap.md Epic 1 (build-ready spec); realism-epics-plan memory; VelociDrone parity gap

### [P4] Live per-gate sector splits vs personal best on the race HUD  [x] SHIPPED dev db6c936 (2026-06-19) — green/purple sector delta, live-verified
- value:   pilot sees green/purple "faster/slower than my best" per split in real time, the same delta-T feedback every racing sim and real race series provides
- why now: computeSectors() + updateSectorHud() already exist and accept a bestSplits arg; main.js passes snap.lastSplits (last lap) instead of PB splits — it is a one-liner wiring fix plus a color pass on the HUD renderer
- size:    S
- accept:  sector delta vs PB shown in green (faster) or purple (slower) in-flight; correct on first lap after a PB reset; works in time-trial and multi-lap modes
- risk:    none major; PB splits already stored in leaderboard entries (pbBefore.splits used at finish-screen but not wired into the live HUD path)
- source:  repo gap (race-hud.js line 249 accepts deltaMs but main.js feeds last-lap not PB); genre norm (every racing sim: F1, VelociDrone, iRacing)

### [P5] Translational lift + pitch-back in forward flight  [ ]
- value:   the quad rears its nose up when the pilot stops pushing forward and drops throttle on speed — kills the "on-rails" feel that distinguishes sim from real flight
- why now: complete lumped model spec in roadmap Epic 3; wind.rs + motor.rs are already per-rotor; no sensor/FC changes needed; ranked #3 feel-gain by the realism research, after gyro noise
- size:    M
- accept:  at cruise speed, releasing forward stick produces measurable nose-up pitch-back moment visible on the OSD horizon; altitude-hold throttle drops with horizontal speed; vibe_trace shows no regression on cinelog35_v2
- risk:    C_H coefficient is a first-guess until validated against real blackbox; may feel too strong/weak on first iteration — needs owner flight-test
- source:  docs/research/realism-gap/09-roadmap.md Epic 3; fpv-sim-feel-feedback memory ("drama over subtlety"); VelociDrone translational lift parity gap

### [P6] Banked/tilted gate orientation (roll and pitch axes in editor)  [x] SHIPPED dev 5035d8d
- value:   course designers can place a gate leaned 45° into a corner turn or angled as a dive/launch gate, matching real FPV venues (e.g. MultiGP Spec gates on berms, DRL banked turns)
- why now: yaw is fully implemented; GATE_TAGS (tower/dive/launch/ground) exist as descriptive metadata but have no geometric effect; the gate-mesh-factory and editor already handle per-gate transforms — adding roll_rad/pitch_rad to the schema is the minimal delta
- size:    S
- accept:  gate editor exposes roll ± step buttons; banked gates render tilted in the scene; crossing detection uses the gate's full orientation plane; bundled tracks can include at least one banked gate
- risk:    crossing-plane math must stay consistent with the existing plane-crossing scorer — the main risk is a subtle normal-vector sign flip
- source:  repo (gate-types.js GATE_TAGS comment: "orientation/elevation variants... not yet used in layouts"); real FPV venue norm (banked gates ubiquitous in MultiGP/DRL)

### [P7] Pack-level battery endurance bar + low-voltage voice callout  [x] SHIPPED dev 1225823
- value:   pilot sees a persistent mAh-remaining bar and hears a short spoken "20%" / "10%" / "LAND NOW" alert, matching real FPV OSD behavior and preventing surprise motor-cut mid-flight
- why now: battery.rs models full LiPo OCV curve + sag; OSD already shows voltage + current numerically but has no bar and no audio alert — the data is live, the hook is missing; collision-audio.js and audio-master.js show the pattern for one-shot audio events
- size:    S
- accept:  OSD shows a horizontal capacity bar (full→empty color-coded); spoken/synthesized alert fires once each at 20% and 10% capacity; alert respects master mute; works across all 11 drones with correct cell counts
- risk:    Web Speech API availability (Safari/Firefox partial) — fallback to a beep tone is trivial
- source:  fpv-sim-feel-feedback memory (drama/realism); real FPV norm (every Betaflight OSD has this); repo gap (osd.js batteryWarning() color-codes voltage but no bar/audio alert exists)

### [P8] Async ghost battles — race shared leaderboard ghosts from other pilots  [ ]
- value:   pilot can import a friend's (or a curated "dev/pro") run on the same course and race head-to-head against their translucent ghost, with a live gap meter, instead of only chasing their own PB
- why now: the entire engine is built — ghost.js already records/plays leaderboard ghosts (poseFromState/sampleAt, LEADERBOARD_GHOST_MAX_SAMPLES) keyed per-course, and course-export-import share strings shipped (docs/sprint/challenges.md #5); the only missing piece is a ghost export/import share-blob + a second ghost render slot, turning the existing single self-ghost into a rival; this is THE social hook every FPV sim has and the one thing a single-player offline sim structurally lacks
- size:    M
- accept:  "Share my run" exports a compact ghost blob (course id + samples) to clipboard/file; "Load rival ghost" imports one and renders it alongside the self-ghost in a distinct color; live HUD gap meter (+/- seconds vs rival at current track position); ship 2-3 curated "pro line" ghosts on bundled tracks so the feature is non-empty on first use
- risk:    sample-buffer size of a shared blob (mitigated by existing 600-sample leaderboard decimation); cross-drone fairness — gate the gap meter on same-drone-class or just label the rival's drone
- source:  repo (ghost.js leaderboard-ghost path + course-store share strings already shipped) + genre norm (VelociDrone/Liftoff "ghost racing" + leaderboard-ghost downloads are the core retention loop); fpv-sim-project-state offline-only gap

### [P9] Elimination & Pursuit race rulesets (last-place-cut and chase modes)  [!] REWORK — branch auto/p9-elim-pursuit RED/false-green (2026-06-19): modes not in MODE_OPTIONS, consumers read snapshot fields prod never sets, 35 tests over dead unreachable pure funcs. Needs course-picker + snapshot + opponent-source wiring (depends on a real multi-ghost slot) to be reachable.
- value:   pilot gets DRL/MultiGP-style high-drama formats — Elimination (the back-marker is cut every lap until one survivor) and Pursuit (you and a rival ghost start on opposite sides and the race ends when one laps the other) — instead of only flat time-trial / N-laps
- why now: RaceMode currently has exactly three modes (TIME_TRIAL, N_LAPS, GATE_RUSH in race-modes.js); the RaceMode enum + createModeConfig + checkRaceFinish are a clean extension point, the countdown/start state machine (race-start.js) and per-gate progress tracking (race.js) already feed everything these rules need; pairs naturally with P8's rival ghost to make Pursuit real without networking
- size:    M
- accept:  two new RaceMode entries with createModeConfig params (elimination cut-interval; pursuit catch-distance); HUD shows survivor count / chase gap; Elimination runnable solo vs N ghosts, Pursuit vs one rival ghost; finish/DNF screens report the new outcome ("SURVIVED" / "CAUGHT")
- risk:    Elimination needs multiple simultaneous ghost opponents (depends on P8's multi-ghost render slot landing first); pacing/cut-interval balance needs a feel pass
- source:  repo (race-modes.js RaceMode has only 3 modes; checkRaceFinish is the hook) + real event norm (DRL Elimination heats, MultiGP head-to-head brackets); genre norm (Liftoff multiplayer modes)

### [P10] "Azores Circuit" career campaign — string challenges into an unlock ladder  [x] SHIPPED dev 2a63af0 (2026-06-19) — career-campaign variant won de-dup (keys by course.name so stages clear); auto/p10-azores-campaign loser deleted
- value:   pilot gets a single guided through-line: a named campaign of ~12 stages (training drills → bundled tracks → boss time-targets) that unlock in sequence and award medals + a reward drone/tune at milestones, so there is a reason to keep flying beyond one-off races
- why now: every ingredient is shipped but unconnected — DRILL_STAGES + getDrillSequenceStatus unlock-ladder logic (training.js), medalFor/nextTierDelta tiers (training-medals.js), BUNDLED_CHALLENGES with gold/silver/bronze tiers, and player-profile career records all exist; a campaign is a thin orchestration layer (an ordered manifest + a progress screen) over assets that already enforce locked/next/completed status; turns scattered content into a retention spine
- size:    L
- accept:  a Campaign screen lists ordered stages with locked/next/done + earned medal per stage, reading the existing player-profile records; clearing a stage to a tier unlocks the next and (at set milestones) unlocks a drone from drone-roster/drone-library; campaign progress persists across sessions; completing the campaign shows a summary
- risk:    scope — must reuse existing unlock + medal logic, not reinvent it; defining fair tier targets per stage is content work; keep it additive so free-fly/standalone race are untouched
- source:  repo (training.js getDrillSequenceStatus + bundled-challenges tiers + player-profile already model unlock/medal state) + docs/sprint/progression.md + genre norm (DRL Sim career, Liftoff career mode, Uncrashed progression)

### [P11] Freestyle Trickline scoring mode — score flips, rolls, dives and proximity  [x] SHIPPED dev 02f1f01 (2026-06-19) — menu toggle + per-frame scorer + HUD/leaderboard, live-verified
- value:   pilot can fly a timed freestyle run where the sim detects and scores tricks (power loops, rolls, dives, split-S, low passes / proximity) and posts a combo score + replay, giving freestyle pilots a goal the way racers have lap time
- why now: the sim already has the full state stream this needs — gyro/attitude quaternion, airspeed, altitude-AGL (groundH sampling shipped in Rust), and the replay-recorder/cine-director to auto-capture the run; the genre is half racing, half freestyle and this sim has zero freestyle objective today; "drama over subtlety" memory says lean into the spectacle
- size:    L
- accept:  a Freestyle mode that detects at least 4 trick types from attitude/rate integration (full roll, full flip/loop, dive recovery, sustained low-pass proximity) with a combo multiplier and a run score; on-screen trick callouts as they land; score persisted to a freestyle leaderboard; one-button cine-director capture of the scored run
- risk:    trick detection from attitude integration is noisy (false positives on tumbles vs intentional rolls) — needs a tuned detector and a feel pass; scoring balance is iterative
- source:  repo (replay-recorder + cine-director + full attitude/AGL state already available) + genre norm (Liftoff freestyle, DRL freestyle events, real GoPro freestyle bando culture); fpv-sim-feel-feedback "drama over subtlety"

### [P12] Live +/- ghost delta ticker on the race HUD  [ ]
- value:   pilot sees a continuous signed time gap (+/- seconds) vs the ghost in real time during the lap, so chasing the ghost finally *means* something beyond a visual chase — the single most-cited retention mechanic in the FPV-sim space
- why now: ghost.js sampleAt() already does full timestamped SLERP interpolation and drives the visual ghost mesh; race.js exposes the live lap clock (lapStartMs/lastSplits); nothing in main.js or race-hud.js currently reads sampleAt() during a live lap to compute a delta — it is a per-frame "ghost pose at my elapsed race time → signed delta" lookup feeding one new HUD row
- size:    S
- accept:  HUD shows a live +/- delta vs the active ghost, green when ahead / red when behind, updating each frame; reads ghost.sampleAt() at the current elapsed race time; hidden when no ghost is loaded; correct sign convention verified against finish delta; no regression to the existing sector row
- risk:    none major; distinct from P4 (P4 = per-sector delta vs PB at gate crossings; this = continuous delta vs the ghost) — keep them visually separate on the HUD
- source:  repo gap (ghost.js sampleAt + race.js lap clock present; race-hud.js updateRaceHud path has no ghost-delta read) + genre norm (VelociDrone/Liftoff live +/- ghost ticker)

### [P13] "Send to Race" from the map editor — close the creation loop  [ ]
- value:   a pilot who sculpts a custom map in the editor can race it immediately without leaving the app or hand-copying course data, turning the editor from a toy into a content pipeline that feeds the race/leaderboard loop
- why now: the editor's test-fly mode (maps-editor/test-fly.js) already boots the WASM sim and runs physics but pushes an empty collider array (set_world_colliders([])); course-picker.js already reads "My Courses" via loadCourses()/deserializeCourse() from gate-editor.js; MapDoc + procedural-to-mapdoc already serialize gates to the same localStorage format the picker reads — the gap is a button that writes the MapDoc gate list as a course entry plus pushing the doc's gate-frame colliders into set_world_colliders (main.js already does exactly this for procedural layouts)
- size:    M
- accept:  a "Send to Race" / "Race this map" action in the editor serializes the current MapDoc as a course entry the course-picker finds under "My Courses"; launching it spawns the drone and pushes the doc's gate colliders into the Rust sim so gates are solid + scoreable; round-trips a sculpted map editor→race→leaderboard without manual copy
- risk:    collider parity between editor preview and race (gate-frame transforms must match the live game's procedural collider build); empty/degenerate maps must be rejected before launch
- source:  repo gap (test-fly.js set_world_colliders([]) stub; course-picker.js + gate-editor.js serialize/deserialize already shipped; main.js procedural collider push is the working reference)

### [P14] One-tap "Tune this drone" from the post-race finish screen  [!] REWORK — branch auto/p14-tune-button RED: button calls window.fpvActions?.toggleAutotune() which does NOT exist (real path = handleActions({toggleAutotune:true}) in main.js). Builder's test injected a fake window.fpvActions → false green. Re-do wired to the real action dispatch.
- value:   a pilot whose times have plateaued gets a direct path to autotune their current drone the moment they cross the line — when motivation to improve is highest — instead of hunting for the autotune panel in a menu
- why now: finish-screen.js already renders a modal with Retry / Next / Continue buttons and imports from training.js for medals; autotune-runner.js + autotune-panel.js are fully wired behind the registered menu action toggleAutotune (main.js); a single button calling window.fpvActions?.toggleAutotune() closes the overlay and starts the scripted step-response session — pure surfacing of a shipped feature at peak intent
- size:    S
- accept:  finish screen shows a "Tune this drone" button alongside Retry/Next/Continue; clicking it dismisses the overlay and opens the autotune flow on the current drone; button styling matches the existing finish-screen buttons; no change to autotune internals
- risk:    minimal; ensure the overlay dismiss path fully tears down (finish-screen onDismiss) before autotune opens so input focus isn't split
- source:  repo gap (finish-screen.js buttons present, no toggleAutotune call; autotune-runner/panel + menu action shipped) + genre norm (VelociDrone surfaces a tune prompt after repeated DNFs)

### [P15] Spec-Class race lock — class-enforced apples-to-apples leaderboards  [!] REWORK — branch auto/p15-spec-class-lock RED: logic-only in leaderboard.js, ZERO UI wiring (no class selector, entries untagged at main.js:952, no class-filtered render). Pure funcs tested green but feature absent. Re-do incl. the race-setup selector + entry tag + board filter.
- value:   a pilot can lock a race session to a named spec class (5" Pro Spec, Freedom Spec, Cinewhoop) so every time on that board is comparable, matching exactly how MultiGP eSport and the VelociDrone Racing League actually score competition — fixes mixed-drone times polluting a single board
- why now: leaderboard.js getBestEntryForCourse returns the best across ALL drones with no class concept, so a 5" time and a whoop time share one board today; spec classes are a thin layer — a class manifest mapping fleet drones to named classes, a session-level class field on the race setup, and a class filter on the leaderboard query/render; the per-drone fleet metadata to classify already exists in the drone roster
- size:    S
- accept:  race setup offers a "Spec class" selector (Open / named classes); leaderboard reads/writes a class tag per entry and the board can be viewed/filtered per class; a class-locked session rejects or warns when the equipped drone is out-of-class; existing un-tagged entries still display (Open)
- risk:    backfilling/old entries with no class tag (treat as Open); defining the initial class→drone mapping is content work — start with 2-3 real classes (5" Pro Spec, Cinewhoop) and leave Open as default so nothing regresses
- source:  repo gap (leaderboard.js getBestEntryForCourse spans all drones; no session class lock) + real event norm (MultiGP Pro Spec ticketed class; VRL Freedom Spec / Street League room enforcement)

---

## Notes
- Known non-feature candidates (handle outside this backlog, owner-driven): cinelog35/air65
  roll-step retune (feel tuning), race.js/main.js refactor. Listed so the Product Agent doesn't
  mistake them for proposals.
