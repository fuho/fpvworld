# FPV Drone Race Mode — Design Document

**Branch:** `feat/race-research`
**Status:** Research complete; ready for feature team implementation
**Sources:** MultiGP official rules, MultiGP shop spec pages, MultiGP IO 2026 pilot manual,
MultiGP 2023 Mayhem Team Rules, DRL Wikipedia/press releases, World Drone Prix Dubai coverage

---

## Table of Contents

1. [Race Start & Arming Procedure](#1-race-start--arming-procedure)
2. [Gate Sequence & Course Flow](#2-gate-sequence--course-flow)
3. [Gate Types & Standards](#3-gate-types--standards)
4. [Tiny-Whoop Racing](#4-tiny-whoop-racing)
5. [Iconic Tracks / Events to Recreate](#5-iconic-tracks--events-to-recreate)
6. [RECOMMENDED IN-GAME RULES & FEATURES](#recommended-in-game-rules--features)

---

## 1. Race Start & Arming Procedure

### 1.1 Real-World Staging

**Launch pad / staging area:**
Every MultiGP race starts from individual launch pads — flat, numbered squares (roughly
30 cm × 30 cm) placed in front of the course. Each pilot owns one pad number for their heat.
Pilots place their drone flat on the pad with **propellers parallel to the ground** during the
staging period. No angling or spinning up.

**Arming sequence (MultiGP standard):**
1. Race director calls "Arm." All pilots arm their flight controllers simultaneously.
2. Arming is allowed *only* on the race director's arm command.
3. After arming, pilots *may* angle the drone for launch but may not spin up props to flying RPM.
4. A **tone** (audible beep, usually from a timing system) fires the race start. No traditional
   countdown from 3-2-1 is used in most MultiGP formats. The tone *is* the green flag.

**Tone-start vs countdown:**
MultiGP standard uses a single-tone start triggered by the timing system (ZippyQ or similar).
The DRL used an LED countdown sequence with lights around the course: 3 red LEDs extinguish
one per second, then a green flash + audio tone = GO. Both converge on: silence until the
precise moment, then instant go.

**"Memphis Start" / chaos start:**
Some informal MultiGP chapters use "Memphis Start" — no countdown, race director just says go.
Not used in sanctioned MultiGP events.

**FAI / international standard (F9U e-Drone Racing World Cup):**
The international governing-body rules give the most precise numbers and are worth mirroring for
"sanctioned" race modes:
- **Start area with exactly 4 pods** (one disarmed drone per pod) — confirms the 4-pilot heat norm.
- Recommended **circuit length ~500–600 m** along the optimum 3D centreline, sized to produce a
  **race time of ~2 minutes over 3 consecutive laps**. Use this to sanity-check sim lap times.
- Obstacles must **contrast with the background and be visible on a standard FPV feed at 30 m** —
  drives gate color/contrast and draw-distance LOD in the sim.
- Enclosed circuits use perimeter safety netting **max 6 m high** plus overhead netting (relevant
  only for arena/indoor maps).
Source: [FAI e-Drone Racing World Cup Rules](https://www.fai.org/droneracingworldcup-documents-rules).

### 1.2 False Start / Jump-Start Rules (MultiGP 2023 Mayhem + IO Rules)

| Situation | Penalty |
|-----------|---------|
| Pilot launches / rolls off pad **before tone**, race has **not yet started** | 1st offense: warning; 2nd+: −1 lap per instance |
| Pilot launches / rolls off pad **before tone**, race **has started** | Immediate −1 lap deduction |
| Pilot cannot launch off pad on the tone (Whoop Final format) | "Eedok Rule": one free rerun per bracket; after that, no remedy |

**DQ-level offenses** (not start-specific but relevant):
- Poor sportsmanship, tampering with equipment, harassment of officials, deliberate
  misrepresentation on entry forms, safety violations (repeated). First safety violation →
  warning; second → DQ from event.

### 1.3 Sources
- [MultiGP 2023 Mayhem Team Rules](https://www.multigp.com/chapters/2023-mayhem-team-rules/)
- [MultiGP IO 2026 Race Formats](https://www.multigp.com/io26/race-formats/)
- [MultiGP Wikipedia](https://en.wikipedia.org/wiki/MultiGP)
- [FAI e-Drone Racing World Cup Rules](https://www.fai.org/droneracingworldcup-documents-rules)

---

## 2. Gate Sequence & Course Flow

### 2.1 How Real Courses Communicate the Path

**Gate numbering:**
MultiGP courses use numbered gates in setup diagrams. Physical gates bear no large visible number
during a race — the pilot is expected to memorize the course layout during the mandatory
walk-through before their heat. Gates often have colored panels (often orange/yellow for standard,
red/white for start-finish).

**Start/Finish gate:**
The start/finish gate is visually distinct — it bears a top-panel banner reading "START/FINISH"
and is where the timing transponder loop is placed. Lap timing begins and ends at this gate.
A pilot may cross the start/finish gate to begin a lap only after having passed all other gates
in sequence on the previous lap.

**Missed gate rules:**
- All gates and turning markers must be passed through in the correct order and direction.
- If a pilot misses a gate, they must return and pass it correctly. Forward progress is
  suspended until the missed obstacle is cleared. This typically costs the pilot an entire lap
  in heads-up racing.
- Penalty: −1 lap deduction for failing to retroactively correct a missed gate.
- "A gate counts when any part of the aircraft breaches the interior perimeter of the gate
  opening." (MultiGP Rules §8.1 equivalent)

**Flags / pylons as turning markers:**
Many MultiGP courses include flag pylons (standalone poles or corner-mounted flags) as
mandatory turning markers. These define which *side* of the gate a pilot must approach from.
Cutting around a flag (wrong side) counts as a missed gate.

**Course walk-through:**
Before each heat, a physical course walk (or sim equivalent: course preview flythrough) is
expected. Pilots do not race blind on first exposure.

### 2.2 Lap Definition

A lap = crossing the start/finish gate → navigating all gates in sequence → crossing the
start/finish gate again. Qualifying formats measure:
- **Fastest single lap** (time-trial style, UTT format)
- **Fastest 2 or 3 consecutive laps** (more representative of sustained pace)

Standard heads-up heat duration: **60–90 seconds**. Longer endurance formats (Mayhem): 1 hour
to 24 hours with rotating pilot teams.

### 2.3 Sources
- [MultiGP Course Obstacles](https://www.multigp.com/multigp-drone-race-course-obstacles/)
- [MultiGP UTT Description](https://www.multigp.com/universal-time-trial-utt/)
- [MultiGP Class Specifications 2024](https://www.multigp.com/class-specifications/)
- [MultiGP Rules / CDRA](https://www.multigp.com/cdra/rules/)

---

## 3. Gate Types & Standards

### 3.1 MultiGP Standard Gate Specifications

MultiGP defines two primary gate opening sizes used in official competition:

| Size Class | Opening (W × H) | Metric | Use |
|------------|----------------|--------|-----|
| Standard Chapter Gate | 5 ft × 5 ft | 1.52 m × 1.52 m | Chapter races, UTT, GQ |
| Championship Gate | 7 ft × 6 ft | 2.13 m × 1.83 m | Championship finals, high-speed events |
| Tiny Whoop Gate (standard) | 31 in × 25 in | 79 cm × 63 cm | Whoop class indoor racing |
| Tiny Whoop Gate (alt) | 19 in × 19 in | 48 cm × 48 cm | Micro class, tightest spec |
| Micro Class Gate | 40 in × 48 in | 1.02 m × 1.22 m | Micro quad class |

**Material:** PVC pipe frame with vinyl mesh panels (stretch fabric). Championship gates use the
same construction at larger scale. Whoop gates use lightweight fabric.

**DRL (pro league) gates — distinct convention:** DRL does not use MultiGP's PVC squares. For its
'21–'22 championship it built **modular shape gates — triangle, square, pentagon, hexagon** — that
are either flown through directly (mounted on **truss towers**) or used as **slalom obstacles**.
Every DRL gate is **LED-laden**, and the hero **finish gate is ~12 ft (3.66 m) wide LED.** Venue
events have used branded shaped apertures (e.g. the **BMW "double-kidney" gate** at BMW Welt). For
the sim this means: support non-square fly-through silhouettes (triangle/pentagon/hexagon/round)
that score identically to a square gate, plus per-gate LED color. Sources:
[DRL Wikipedia](https://en.wikipedia.org/wiki/Drone_Racing_League);
[BMW Welt event](https://www.press.bmwgroup.com/global/article/detail/T0283592EN).

**Gate counting:** A 2024 GQ course uses exactly **10 Standard 5×5 gates** within a
**200 ft × 100 ft (61 m × 30 m) boundary**.

### 3.2 Gate / Obstacle Types

The full MultiGP obstacle vocabulary, with dimensions and in-sim relevance:

#### Square Gates (Standard / Championship)
- **Standard Gate** — vertical square frame, level with ground. The baseline gate.
  5×5 or 7×6 opening. Approached horizontally.
- **Tower** — single gate elevated 5 ft (1.52 m) off ground (standard) or 6 ft (1.83 m)
  for championship. Pilot must climb to enter.
- **Double Gate Tower** — two gates stacked vertically (~10 ft / 3 m tall total opening block).
  Pilot flies through whichever panel they choose per sequence.
- **Ladder** — three gates stacked vertically (~15 ft / 4.6 m). Pilot "orbits" up or down the
  ladder in sequence, meaning one pass goes through the bottom gate, next lap through middle, etc.
  Adds vertical variety to course.
- **Topless Ladder** — three-high ladder with no top panel; open top. Slightly easier entry.

#### Angled / Dive Gates
- **Dive Gate** — single gate elevated to **15 ft (4.6 m)**, angled slightly nose-down to
  facilitate steep descent entry. Pilots dive from altitude and enter the angled frame.
  Creates the dramatic "dive" segment of a course.
- **Launch Gate** — gate elevated high with **panels facing downward** (opening faces upward).
  Pilot punches throttle and rockets upward through the opening. The reverse of a dive gate.
- **Split-S Gate** — standard gate at ground level, but flags are placed 1.5 ft behind and
  to the sides. Forces the pilot **up and over** the gate (not around the sides), performing
  a split-S entry or Immelmann variant.
- **Offset 90 Gate** — tower joined to standard gate at 90 degrees. Pilot enters vertically,
  exits horizontally (or vice versa). Requires an abrupt roll/yaw correction.

#### Flags & Pylons
- **Flag / Pylon** — tall pole with colored flag. Mandatory turning marker; pilot must pass the
  correct side. Does not have an opening to fly through. Used to define course path between gates.
- **Gate + Flag** — 2023 GQ obstacle combining a standard gate with an integrated flag panel on
  one side. Adds a directionality requirement; pilot cannot approach from the flag side.
  Min side-panel: 5 ft tall × 1 ft wide extension.

#### Hurdles / Walls
- **Hurdle** — horizontal bar or low wall the pilot must fly over. Slows approach, demands
  height control. Standard height ~5 ft (1.52 m).
- **h-Hurdle** — 5 ft tall × 10 ft wide bar; may have a top gate panel attachment.
  Like a goal crossbar at drone scale.
- **Super Hurdle** — oversized wall, forces significant altitude gain before next gate.

#### Specialty
- **Tunnel** — enclosed tube (used in 2023 MultiGP Championship). Pilot enters one end and
  exits the other in darkness / close quarters. No standard dimension; typically ~1 m diameter,
  3–5 m long. Very dramatic and crowd-pleasing.
- **Circle/Hoop Gate** — round fabric hoop on a stand. Common in grassroots and informal
  racing; not an official MultiGP standard obstacle but widely used. Typical diameter
  1.0–1.5 m for 5" racing, 40–50 cm for Tiny Whoop.
- **Triple Gate** — three consecutive gates in close linear sequence (used in 2023 Championship).
  Tests precise straight-line control.

### 3.3 Course Architecture Examples

**UTT (Universal Time Trial) — standard layout:**
- 5 gates + 5 flags within a football-field footprint (~100 m × 50 m)
- Single lap ~15–25 seconds for expert pilots
- 10 different UTT designs (UTT 1 through UTT 10 "Prairie Rage")

**MultiGP 2024 GQ:**
- 10 Standard 5×5 gates
- 200 ft × 100 ft boundary (61 m × 30 m)
- With optional flag pylons

**MultiGP 2023 Championship ("SFPV" track):**
- Features: fast swooping lines, MultiGP Tunnel, 2 triple-gate sets, LED lighting
- Lap times: ~18–25 seconds for top pilots
- Location: No Quarter Ranch, Florida

**MultiGP 2024 Championship ("Hyper" track):**
- 4 color-coded sections (white, blue, red, green)
- Includes notable dive sequences and the "TBS Tower" center gate
- Expert lap times ~43–50 seconds (larger course)
- Location: No Quarter Ranch, Citrus Springs, FL

### 3.4 Sources
- [MultiGP Course Obstacles](https://www.multigp.com/multigp-drone-race-course-obstacles/)
- [MultiGP Standard Gate 5×5 (shop)](https://shop.multigp.com/product/standard-multigp-gate-5x5/)
- [MultiGP Championship Gate 7×6 (shop)](https://shop.multigp.com/product/champ-size-multigp-gate-7x6/)
- [MultiGP Whoop Standard Gate (shop)](https://shop.multigp.com/product/whoop-standard-drone-racing-gate/)
- [MultiGP Class Specifications 2024](https://www.multigp.com/class-specifications/)
- [MultiGP 2024 Championship Track](https://www.multigp.com/multigp-championship/2024-multigp-championship-track/)
- [MultiGP 2023 Championship Track](https://www.multigp.com/multigp-championship-2024/track/)
- [2024 MultiGP Championship Recap](https://www.multigp.com/2024-multigp-championship-recap/)

---

## 4. Tiny-Whoop Racing

### 4.1 What is Tiny Whoop?

Tiny Whoops are **65 mm ducted micro quads** flying on **1S LiPo** (max 4.35 V) with
**31 mm propellers**. AUW (all-up weight) is typically 25–35 g. They are designed for
**indoor flying** — in offices, warehouses, bowling alleys, and gymnasiums. Flying speed
is ~30–50 km/h vs ~130–160 km/h for 5" outdoor quads.

Key spec (from MultiGP 2024 class definitions):
- Frame: max 65 mm ducted
- Props: 31 mm max
- Battery: 1S, max 4.35 V per cell
- Gate opening: **361 sq in → 19 in × 19 in (483 mm × 483 mm)**

### 4.2 Course Scale

The core scaling rule: **divide standard 5" race course dimensions by 4**.

| Dimension | 5" Outdoor Race | Tiny Whoop Indoor |
|-----------|----------------|-------------------|
| Course footprint | ~61 m × 30 m | ~15 m × 7.5 m |
| Gate opening | 1.52 m × 1.52 m | 0.48 m × 0.48 m |
| Gate spacing | ~10–16 m | ~2.5–4 m |
| Lap time (expert) | 15–25 s | 8–15 s |
| Arena size | Outdoor field | Gym / warehouse / tent |

Tiny Whoop events have been held in: offices, warehouses, bowling alleys, school gyms,
convention center tents (e.g. MultiGP International Open "Tiny Whoop Tent").

### 4.3 Whoop Racing Format

**Qualification:** Submit two official fastest lap times. Top 16 advance.
**Finals:** Double-elimination bracket.
**Format scoring:** Laps-in-time (count completed laps in a fixed time window, e.g. 60 seconds).
**Eedok Rule:** One free re-run if pilot cannot launch on the tone (Whoop Finals only).

### 4.4 Gate Types for Whoop

- Soft fabric hoop or cube gate (31 in × 25 in opening or 19 in × 19 in square)
- Gemfan Cube Gate: 75 cm × 75 cm exterior, ~60 cm interior (common commercial option)
- Flywoo Halo Gate: circular, ~50 cm diameter
- DIY: hula-hoop on a stand, cardboard arch, PVC mini-frame

LED-lit gates in darkened venues are common for both aesthetics and pilot visibility.

### 4.5 Sources
- [MultiGP Class Specifications 2024](https://www.multigp.com/class-specifications/)
- [MultiGP Whoop Standard Gate](https://shop.multigp.com/product/whoop-standard-drone-racing-gate/)
- [MultiGP Tiny Whoop IO23 track info](https://www.multigp.com/io23/tracks/tiny-whoop-tent-track/)
- [MultiGP Build a Micro Track](https://www.multigp.com/build-micro-drone-track/)
- [MultiGP IO 2026 Race Formats](https://www.multigp.com/io26/race-formats/)

---

## 5. Iconic Tracks / Events to Recreate

### Track 1: MultiGP Global Qualifier (GQ) — Standard Layout
**Type:** Outdoor / grass field, daytime
**Vibe:** Fast, flowing, grassroots competitive
**Layout:**
- 10 Standard 5×5 gates (1.52 m × 1.52 m openings)
- Bounded in 61 m × 30 m (200 ft × 100 ft) rectangle
- Mix of ground-level gates and flag pylons; some towers
- Designed to fit in a typical public park / airfield section
- Track is re-used globally — every MultiGP chapter sets up identical layout so lap times
  are directly comparable worldwide
**In-game value:** THE canonical FPV race course. Accessible, widely recognized by real pilots.
**Source:** [MultiGP Global Qualifier](https://www.multigp.com/globalqualifier/)

---

### Track 2: MultiGP 2023 Championship — "SFPV" Course (No Quarter Ranch)
**Type:** Outdoor, evening / LED-lit
**Vibe:** Fast, swooping, technical, showpiece championship feel
**Layout:**
- Fast swooping S-lines with minimal braking required
- 2 triple-gate sequences (three gates in tight linear succession)
- 1 enclosed tunnel segment (full darkness inside)
- LED-lit gates (two versions: daytime and night LED)
- Expert lap: ~18–22 seconds
- Designed by Colby "SFPV" Curtola
**In-game value:** The feeling of a championship-level race with crowd-pleasing tunnel moment.
**Source:** [MultiGP 2023 Championship Track](https://www.multigp.com/multigp-championship-2024/track/)

---

### Track 3: MultiGP 2024 Championship — "Hyper" Course (No Quarter Ranch)
**Type:** Outdoor, color-coded sections
**Vibe:** Technical, multi-phase, demanding precision at speed
**Layout:**
- Divided into 4 named color sections: White, Blue, Red, Green
- White section: opens with a notable first dive gate (claimed several crashes in finals)
- Blue section: second dive with tricky entry angle
- "TBS Tower" center gate — a tall elevated gate used as the course centerpiece
- Longer and more complex than 2023 championship; lap times ~43–50 seconds
- Designed by Mason "Hyper" Lively
**In-game value:** More demanding course; teaches dive-gate reading and course-section rhythm.
**Source:** [MultiGP 2024 Championship Track](https://www.multigp.com/multigp-championship/2024-multigp-championship-track/) + [Recap](https://www.multigp.com/2024-multigp-championship-recap/)

---

### Track 4: DRL — Mardi Gras World (New Orleans, 2017 Season 2)
**Type:** Indoor warehouse, float storage hall
**Vibe:** Colorful, chaotic, theatrical — massive parade floats as course walls
**Layout:**
- Three-dimensional course weaving between, over, and around full-size Mardi Gras parade floats
- Multiple elevation changes; gates mounted on float structures
- Low-ceiling sections force altitude discipline
- The DRL brand: sci-fi lighting, dramatic music, identical standardized drones
- Race heat format: 6 pilots, head-to-head, ~2 laps per heat
**In-game value:** Indoor theatrical environment; strong visual identity; elevation variety.
**Source:** [DRL Mardi Gras World Finals Apple TV listing](https://tv.apple.com/us/episode/level-3-mardi-gras-world---finals/umc.cmc.4lab97ugmiancm3uniiiyhjkw) + [DRL Wikipedia](https://en.wikipedia.org/wiki/Drone_Racing_League)

---

### Track 5: DRL — Boston Foundry (Fitchburg, MA — 2017 Season 2)
**Type:** Indoor paper mill / industrial
**Vibe:** Dark, industrial, claustrophobic — fire, steel, machinery
**Layout:**
- Long dark corridors at high speed
- Hairpin turns through narrow industrial doorways and machinery bays
- Fire/heat visual effects along the course walls (practical effects, not in-flight danger)
- Multiple elevation planes using mill floor levels
- "Lightning in a bottle" type course — extremely tight quarters
**In-game value:** Most dramatic enclosed environment; forces deceleration and technical precision;
maximum contrast to open outdoor tracks.
**Source:** [DRL Wikipedia](https://en.wikipedia.org/wiki/Drone_Racing_League)

---

### Track 6: World Drone Prix — Sky Dive Dubai (2016)
**Type:** Outdoor night, purpose-built course
**Vibe:** First major global FPV race event; night-lit, spectacle-first
**Layout:**
- 591 m course length (longest per-lap distance of any listed here)
- Purpose-built gate structures, all LED-lit
- Races held at night for maximum visual impact
- Top speed: ~100 km/h+ through course
- Includes optional shortcut sections (risk/reward route choice)
- Backdrop: Dubai skyline, Skydive Dubai dropzone
**In-game value:** The "origin story" FPV race; night mode, long flowing course, optional shortcut
adds a game mechanic unique to this track.
**Source:** [World Drone Prix Dubai coverage](https://gulfnews.com/going-out/society/world-drone-grand-prix-debuts-in-dubai-1.1688616)

---

## RECOMMENDED IN-GAME RULES & FEATURES

This section translates the above research into **concrete implementation specs** for feature teams.

---

### R1. Race Start & Arm-Lock Rules

**Staging:**
- On race-mode activation, teleport each pilot's drone to a numbered launch pad (flat marker,
  ~40 cm diameter disk) in front of gate 1.
- Drone spawns flat (level), motors off, in DISARMED state.
- Display: "STAGING — wait for ARM command" overlay with pilot number.

**Arm-lock:**
- DISARM state is enforced by the game; the pilot's arm switch is ignored until the race
  director sequence reaches the ARM phase.
- ARM phase begins: race director voice/UI says "ARM NOW." Player's arm switch now works.
  Drone can be angled, throttle-up to hover not permitted (motor cap: props spin but below
  hover threshold). Implementation: limit throttle to 15% max during ARM phase.

**Countdown:**
- Use a **DRL-style LED countdown**: 3 red countdown lights extinguish one per second
  (3... 2... 1...), then a green flash + audible start tone fires.
- Tone = race start. Lap timer begins at first crossing of gate 1.

**False start:**
- If pilot crosses ANY gate boundary or rises >30 cm above pad before the start tone:
  - First offense: 1-lap penalty added to final time (shown in HUD).
  - Second offense in same session: DQ from heat (DNF, pilot observes heat from outside).
- Implementation: monitor drone altitude above launch pad and gate-plane crossing during
  the ARM + countdown window.

**DQ conditions:**
- 2+ false starts (arm violations) in a single heat.
- Intentional collision with another pilot's drone (detected by collision force threshold).
- Abandoning course mid-race with >3 gates remaining (rage-quit prevention: penalty lap applied).

---

### R2. Gate Sequence & Path Visualization

**Gate numbering:**
- Each gate in the race course has a visible **number badge** floating above it (e.g., "3")
  in 3D world space, visible from ~30 m. Badge fades to invisible when the player is >100 m
  away or gate is behind them.
- Badge uses the same color as the gate's "active" or "done" state.

**Next-gate highlight:**
- The **next gate to pass** glows with a distinct bright color (e.g., cyan/white pulsing ring
  around the gate opening). All other gates are dim.
- When the player passes through the next gate, highlight shifts to the gate after it.
- Implementation: `nextGateIndex` pointer; gate `n` highlights when `currentGate === n - 1`
  has been validated.

**Directional arrow:**
- A **world-space directional arrow** appears 5 m in front of the player's drone, pointing
  toward the next gate center. Arrow disappears when the next gate is within 15 m (close enough
  to see directly).
- Arrow is rendered in HUD overlay (always on top), not as a world object, to ensure pilot
  can see it even through terrain.

**Course preview:**
- Before race start, a **5-second automated flythrough** of the course runs (camera follows
  a ghost path through all gates in order). Pilot can skip if they've seen the course before.
  This replaces the real-world mandatory walk-through.

**Missed gate rule:**
- If pilot passes gate `n+1` without having passed gate `n`:
  - Missed-gate alert fires ("GATE MISSED — return to gate N!").
  - Gate `n` re-activates as the next gate highlight.
  - Time continues. Pilot must physically backtrack and pass gate `n` before gate `n+1`
    is re-validated. Any laps completed while a gate is missed are marked invalid.
  - Alternative (simpler): add a fixed **+5 second penalty per missed gate** if the pilot
    crosses the start/finish line with unvalidated gates. Show penalty visually at lap complete.

**Lap display:**
- HUD: `LAP 3/5 | GATE 7/10 | 00:18.4`
- After crossing start/finish gate, lap splits are displayed for 3 seconds.

---

### R3. Gate Type Set & In-Game Dimensions

Implement this vocabulary of gate prefabs. All dimensions are **interior opening sizes** (the
passable space the drone must enter).

| ID | Name | Opening W × H | Notes / height above ground |
|----|------|----------------|------------------------------|
| `gate_square_std` | Standard Square Gate | 1.52 m × 1.52 m | Ground-level; canonical gate |
| `gate_square_champ` | Championship Square Gate | 2.13 m × 1.83 m | Ground-level; for high-speed maps |
| `gate_tower_std` | Standard Tower | 1.52 m × 1.52 m | Bottom of opening: 1.52 m AGL |
| `gate_dive_std` | Dive Gate | 2.13 m × 1.83 m | Bottom of opening: 4.57 m AGL; frame tilted 15° nose-down |
| `gate_launch_std` | Launch Gate | 2.13 m × 1.83 m | Bottom of opening: 2.0 m AGL; frame tilted 15° nose-up (pilot shoots upward) |
| `gate_splits_std` | Split-S Gate | 1.52 m × 1.52 m | Ground-level; flag poles 0.46 m behind + to sides force up-and-over approach |
| `gate_offset90_std` | Offset 90 Gate | 1.52 m × 1.52 m | Tower + ground gate joined at 90° |
| `gate_ladder_std` | 3-High Ladder | 1.52 m × 1.52 m (×3) | Three stacked; bottom opening at 0 m, top at 3.05 m |
| `gate_double_std` | Double Tower | 1.52 m × 1.52 m (×2) | Two stacked; bottom at 0 m, top at 1.52 m |
| `gate_tunnel_std` | Tunnel | 1.0 m diameter | Enclosed tube, 4 m long; full occlusion interior |
| `gate_triple_std` | Triple Gate | 1.52 m × 1.52 m (×3) | Three consecutive linear gates 2 m apart |
| `flag_pylon` | Flag / Turning Pylon | n/a (no opening) | 1.5 m tall pole with flag; defines pass-side |
| `gate_hoop_std` | Hoop Gate | 1.2 m diameter | Circular; common grassroots variant |
| `gate_hurdle` | Hurdle | 3.05 m wide × 1.52 m bar | Fly-over obstacle; top bar at 1.52 m AGL |
| `gate_whoop_std` | Tiny Whoop Gate | 0.48 m × 0.48 m | Square; for Whoop race mode |
| `gate_whoop_hoop` | Tiny Whoop Hoop | 0.40 m diameter | Round; for Whoop race mode |
| `gate_shape_tri` | DRL Triangle Gate | ~1.5 m edge | LED; non-square fly-through (scores like square) |
| `gate_shape_penta` | DRL Pentagon Gate | ~1.5 m span | LED; non-square fly-through |
| `gate_shape_hexa` | DRL Hexagon Gate | ~1.5 m span | LED; non-square fly-through |
| `gate_finish_led` | DRL LED Finish Gate | 3.66 m wide | Hero finish/timing gate, fully LED |

**Validation rule:** Gate validates when the drone's **bounding sphere center** crosses the
gate's interior plane (not just wingtip). For whoop gates (tight), validate on any aircraft
part crossing the inner plane to match real rules: "any part breaches the interior perimeter."

---

### R4. Tiny-Whoop Race Mode

**Scale factor:** All course dimensions at **0.25× of outdoor 5" race**.

**Arena:**
- Interior venue (warehouse, gym shell, hangar interior) — no outdoor environment.
- Course footprint: ~15 m × 7.5 m.
- Ceiling height: 4–6 m.
- LED-lit venue with colored gels on overhead lights; gates are LED-lit cubes.

**Gates:**
- Use `gate_whoop_std` (48 cm × 48 cm square) or `gate_whoop_hoop` (40 cm circle).
- Gate spacing: 2.5–4 m between gates.
- Total gate count per lap: 6–12 gates.

**Drone:**
- Tiny Whoop class: Mobula6-equivalent or CineWhoop 65 mm.
- Max speed ~50 km/h in the sim.
- Physics: dampened vs 5" — less yaw authority, floatier pitch response.

**Race format:**
- **Laps-in-time:** 60-second window; count total completed laps. Highest lap count wins.
- No countdown-penalty for missed gate (too tight to backtrack easily); instead: gate pass
  invalidated, missed gate subtracts 1 from lap count at end.
- Qualification: submit two official fastest single laps.

**Whoop-specific HUD:**
- Large "GATE X / Y" counter center-top (tiny course is navigated very fast, need quick read).
- "LAPS: 7" prominent.
- Missed gate indicator flashes red for 2 seconds over the gate number.

---

### R5. Track Implementations (3-6 Concepts)

The following are **development-ready track briefs** ordered from simplest to most complex.

---

#### Track A: "GQ Standard" — Global Qualifier Layout
**Difficulty:** Beginner–Intermediate
**Environment:** Outdoor grass field, daytime
**Footprint:** 61 m × 30 m
**Gates:** 10× `gate_square_std` + 3× `flag_pylon`
**Layout narrative:**
- Pilot launches from pad, hits gate 1 immediately ahead (~5 m).
- Gates 1–4: sweeping left turn, gates spaced 8–10 m.
- Gate 5: flag pylon chicane (flag left, then gate right).
- Gates 6–8: right-side return sweep.
- Gate 9: flag pylon + gate combo, tightens the line.
- Gate 10 / Start-Finish: straight final gate 3 m before timing arch.
- Lap target: ~20 s (expert), ~35 s (intermediate).

---

#### Track B: "Whoop Bowl" — Indoor Tiny Whoop
**Difficulty:** Beginner (wide-open for whoop scale)
**Environment:** Indoor gym / warehouse shell, LED night mode
**Footprint:** 14 m × 7 m
**Gates:** 8× `gate_whoop_hoop` (40 cm circle, LED-lit)
**Layout narrative:**
- Simple oval/figure-8 hybrid; no elevation changes.
- 4 gates on left loop, 4 on right loop; cross-point at center.
- Gate spacing: ~3 m.
- Lap target: ~10 s (expert), ~18 s (beginner).
- Good for onboarding new players to race mode; very forgiving.

---

#### Track C: "SFPV Champs '23" — Championship Replica
**Difficulty:** Advanced
**Environment:** Outdoor, evening, LED-lit gates
**Footprint:** ~80 m × 50 m (estimated from championship-scale description)
**Gates:** 12× `gate_square_std` + 2× `gate_triple_std` + 1× `gate_tunnel_std`
**Layout narrative:**
- Gate 1: straight power-up from pad.
- Gates 1–4: fast sweeping right arc (no braking needed — high-speed flow).
- Gates 5–7: first `gate_triple_std` — three gates 2 m apart in a straight line.
- Gate 8: `gate_tunnel_std` — 4 m enclosed tube, reduced visibility, exit blind.
- Gates 9–11: sweeping left return arc.
- Gates 12–14: second `gate_triple_std`.
- Gate 15 / S/F: return to pad.
- Lap target: ~20 s (expert), ~35 s (club pilot).

---

#### Track D: "Hyper Champs '24" — Sectioned Championship
**Difficulty:** Expert
**Environment:** Outdoor, color-coded section lighting (neon gels on gate panels)
**Footprint:** ~120 m × 60 m
**Gates:** 4 sections × 4 gates each = 16 gates; includes `gate_dive_std` × 2, `gate_tower_std` × 2
**Layout narrative:**
- **White section** (gates 1–4): straight launch, immediate dive gate (4.57 m entry altitude,
  dive to ground). Gate 2 is at ground after dive. Gates 3–4: flat turns.
- **Red section** (gates 5–8): climbing sequence; gate 7 is a tower (1.52 m AGL). Return left.
- **Green section** (gates 9–12): fastest sector; three gates in a flow line, wide radius.
- **Blue section** (gates 13–16): second dive gate; gate 15 is TBS-style tall center gate
  (`gate_tower_std` at 2.5 m AGL); gate 16 = Start/Finish.
- Lap target: ~45 s (expert), ~65 s (club pilot).

---

#### Track E: "Mardi Gras Hall" — Indoor Industrial
**Difficulty:** Advanced
**Environment:** Interior warehouse with oversized themed props (parade floats / large structures)
**Footprint:** Indoor hall 50 m × 20 m × 8 m ceiling
**Gates:** 8× `gate_square_std` + 2× `gate_offset90_std` + 2× `gate_hurdle`
**Layout narrative:**
- Entire course is indoors; large decorative props (floats, machinery) act as walls.
- Gates 1–3: weave between float props at ground level.
- Gate 4: `gate_hurdle` — must climb over 1.52 m wall, dive under float canopy after.
- Gates 5–6: `gate_offset90_std` sequence — sharp direction reversal forced.
- Gate 7: `gate_hurdle` again, different orientation.
- Gates 8–10 + S/F: final sweep back to launch area through narrowing corridor.
- Lap target: ~25 s (expert), ~40 s (intermediate).

---

#### Track F: "Dubai Night Sprint" — Outdoor Night, Long
**Difficulty:** Intermediate
**Environment:** Outdoor night, dune/desert landscape, LED course
**Footprint:** 200 m × 60 m (proportionate to 591 m total lap at reduced scale)
**Gates:** 14× `gate_square_std` (LED-lit variants) + 2× `flag_pylon`
**Special mechanic:** Optional shortcut — gate 8 can be skipped in favor of `gate_square_champ`
shortcut (larger gate, tighter angle, saves ~2 seconds if successful, but crashes lose 6 s).
**Layout narrative:**
- Gates 1–5: straight fast blast away from pad under star sky.
- Gate 6: sweeping left 180° curve (6 gates on outer arc) — or shortcut through center via 1
  championship gate.
- Gates 7–10: reverse direction, approaching from opposite end.
- Gate 11: long straight, pair of flag pylons narrows the line.
- Gates 12–14: final chicane sequence, gates closer together (4–5 m spacing).
- Gate 15 / S/F: finish line with LED arch effect.
- Lap target: ~35 s (expert), ~55 s (intermediate).
- Night environment: drone navigation lights mandatory; gate LED brightness is primary cue.

---

---

#### Track G: "BMW Welt Showroom" — DRL Indoor Arena (Munich 2018)
**Difficulty:** Advanced
**Environment:** Glossy indoor automotive showroom, LED gates, raised lines above car exhibits
**Footprint:** Indoor hall ~60 m × 30 m × 10 m ceiling
**Gates:** 10× `gate_shape_*` (mix of triangle/pentagon/hexagon on truss towers) + `gate_finish_led`
**Layout narrative:**
- Pilots fly **above floor exhibits** at >145 km/h, weaving truss-mounted shape gates.
- Multi-level: ground straights, then climbs over the showroom mezzanine.
- Signature: each round ends through a **branded "double-kidney" shaped finish gate** (`gate_finish_led`).
- Lap target: ~25 s (expert).
**Source:** [BMW Welt DRL event](https://www.press.bmwgroup.com/global/article/detail/T0283592EN);
[DRL Wikipedia](https://en.wikipedia.org/wiki/Drone_Racing_League)

---

#### Track H: "Allianz Riviera Stadium" — DRL Stadium (Nice 2018)
**Difficulty:** Intermediate–Advanced
**Environment:** Outdoor football stadium bowl, evening, LED gates
**Footprint:** Stadium-scale; ~1-mile (≈1.6 km) full DRL course, scale to ~250 m × 120 m envelope
**Gates:** 16× `gate_square_std`/`gate_shape_*` mixed + 2× `gate_tower_std`
**Layout narrative:**
- Long fast straight down the pitch, then **climbing loops into the tiered seating** and roof structure.
- Big vertical range; banked turns into the stands; generous gate spacing rewards top speed.
- Spectacle-first wide camera lines — good showcase track.
- Lap target: ~40–50 s (expert).
**Source:** [DRL 2018 Allianz World Championship](https://www.automotiveworld.com/news-releases/the-2018-drl-allianz-world-championship-at-bmw-welt-on-july-28-one-of-the-largest-international-drone-racing-series-is-coming-to-munich/);
[DRL Wikipedia](https://en.wikipedia.org/wiki/Drone_Racing_League)

---

## Quick Reference Summary

### Gate Sizes (Inner Opening)
- 5" Outdoor standard: **1.52 m × 1.52 m**
- 5" Championship: **2.13 m × 1.83 m**
- Tiny Whoop: **0.48 m × 0.48 m** (or 0.40 m ⌀ hoop)

### Race Start Rules
1. Arm only on director command.
2. Tone = go. 3-red-LED countdown + green flash.
3. Early lift-off = −1 lap (immediate); second offense = DQ heat.
4. Missed gate = must retroactively clear, or +5 s penalty at lap end.

### Course Scales
- 5" outdoor UTT: 5 gates in ~100 m × 50 m; 10 gates in 61 m × 30 m (GQ)
- Championship: 15+ gates, 80–120 m × 50–60 m
- Tiny Whoop indoor: 8–12 gates in 15 m × 7.5 m

### Key UX Features
- Next-gate highlight (cyan pulse ring)
- Floating gate number badge (visible 30 m, fades beyond 100 m)
- Directional HUD arrow (disappears <15 m to gate)
- Pre-race 5-second course flythrough
- HUD: `LAP x/y | GATE a/b | TIME`
