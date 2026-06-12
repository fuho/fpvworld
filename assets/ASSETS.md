# Asset manifest

Authoritative wishlist of 3D assets for the sim. Keep checkboxes updated.

**Source tags:** `[B]` model parametrically in Blender (`assets/blender/parts/*.py`,
exported to `frontend/public/models/`); `[K]` pull from a CC0 game kit (Kenney
Nature Kit / Survival Kit / etc.) — do NOT hand-model these.

**Frame coverage** (preset library, `frontend/drones/`): Air65 (65 mm ducted
whoop, 3-blade), CineLog35 V2 (142 mm ducted cinewhoop, 3-blade), FT5 MKII &
Nazgul5 (232/245 mm 5" freestyle, 3-blade), Chimera7 Pro (327 mm 7" long-range,
3-blade). **All current presets are 3-blade.**

---

## Drone parts `[B]`

### Propellers
- [x] 2-blade — `prop_2blade.glb` (done; no preset uses it yet — keep for racing)
- [x] **3-blade — `prop_3blade.glb`** (every current preset uses this; shares
      `_prop.make_prop` with the 2-blade)
- [x] 4-blade — `prop_4blade.glb` (bullnose whoop type: blunt tip, mild sweep)
- [ ] Whoop tri-blade variant (tiny 31 mm, blunt — Air65)
- [ ] Blur disc / motion-blur swap for high-rpm rendering

### Motors
- [x] Generic outrunner — `motor.glb` (done)
- [ ] Whoop motor variant (0802/0803, bottom-mounted) — optional; scaling may suffice

### Ducts / guards (define the whoop & cinewhoop silhouette — important)
- [x] Parametric duct/shroud ring — `duct.glb` (revolved profile + intake lip;
      `DEPTH` param covers shallow whoop ring → deeper cinewhoop duct)
- [ ] Prop guards / bumpers (open-frame whoop option)

### Frame / structure
- [ ] Whoop frame (injection-molded, integrated ducts)
- [ ] 5" freestyle frame (carbon bottom plate + flat arms — replaces cylinder arms)
- [ ] 7" long-range frame (stretched-X carbon)
- [ ] Electronics stack (FC/ESC PCB sandwich + standoffs)

### Payload / electronics
- [ ] LiPo pack — 1S whoop brick; 4S/6S pack with battery strap
- [ ] FPV camera (micro/nano) + lens
- [ ] Camera hood / canopy (3D-printed, freestyle)
- [ ] VTX antenna (lollipop/pagoda — iconic upright silhouette)
- [ ] Action cam / naked GoPro on top (freestyle)
- [ ] GPS module on mast (Chimera7 long-range)
- [ ] XT30/XT60 connector + battery leads (detail)
- [ ] Buzzer / capacitor (detail)

---

## Track & gates `[B]` (model — these are the sim's own racing furniture)
- [ ] Square race gate (the staple)
- [ ] Round / hoop gate on stand
- [ ] Flag / banner gate (fabric pennant gate)
- [ ] Start/finish arch
- [ ] Slalom pole + pennant flag
- [ ] Air gate (inflatable arch look)
- [ ] Tunnel / large pipe to fly through
- [ ] Track markers — arrows, numbered course markers
- [ ] Safety netting panel
- [ ] Timing/launch tower

## Environment props
### Course furniture / bando (CC0 kits first; model only the gaps) `[K]`/`[B]`
- [ ] Wooden fencing + posts `[K]`
- [ ] Pallets, crates, barrels `[K]`
- [ ] Traffic cones, tires `[K]`
- [ ] Shipping container `[K]`
- [ ] Scaffolding / pipes `[K]`
- [ ] Bando shells — walls with window/door openings to fly through `[B]` (gaps in kits)
- [ ] Graffiti / sponsor banner planes `[B]`

### Nature scatter `[K]` (Kenney Nature Kit — never hand-model)
- [ ] Trees — pine + deciduous variants
- [ ] Bushes / shrubs
- [ ] Grass tufts (for terrain scatter)
- [ ] Rocks / boulders
- [ ] Logs / stumps

### Scene / lighting
- [ ] Sky HDRI / environment map (reflections + IBL)
- [ ] Human figure for scale reference
- [ ] Picnic table / bench (pilot staging area)

---

## Notes
- Props use realistic planform via `_prop.make_prop`: belly chord curve, pitch
  washout, backward SWEEP (scimitar bend; `SWEEP_DEG`/`SWEEP_EXP`), and
  `TIP_CHORD_FRAC` (low = pointed racing tip, high = bullnose). Preview any glb
  top-down with `assets/blender/render_preview.py` (compensates the glTF
  importer's Y-up rotation; three.js itself loads our Z-up data as-is).
- CW vs CCW props = the same mesh mirrored (negative scale or spin direction); no
  separate model needed.
- Body + arms currently stay procedural; modeling frames `[B]` is the upgrade path.
- Integration plumbing (loader/cache/scale/disposal/spin) tracked in
  `[[blender-parts-pipeline]]` memory + the renderer TODO.
