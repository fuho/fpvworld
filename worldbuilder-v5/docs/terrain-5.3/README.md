# WorldBuilder 5.3 terrain investigation and regression record

**17–18 December 2026 · Analysis only · All ten reports remain open.** Fuho decides whether a fix resolves each case. The values here describe the observed defects. Preserve this record when a later solver intentionally changes them.

The clearest new result is [#13](http://127.0.0.1:4515/?issue=13). A diagonal Continental river turns into a staircase when Regional samples it. Mesoscale follows the steps as if each were a real bend. Two other measurements need independent fixes. The two sides of a tile boundary disagree on whether a channel exists, and the Local solver can more than double depth over almost unchanged bedrock and soil.

[River evidence and methods](rivers.md) · [Mountains, coasts and fire](terrain.md) · [Reproduction and change log](reproduce.md) · [Capture manifest](cases.json)

## Evidence index

Coordinates are degrees north and east, with negative values south or west. For globe captures use the stroke, since the saved extract can be elsewhere. For terrain use the captured domain. The report number opens the original discussion when Observatory is running.

| Case | Seed | Location or domain centre | Observation and controls |
|---|---|---|---|
| [#1](http://127.0.0.1:4515/?issue=1) | `b0dcf0d5b816980d` | −0.7, −136.0 comparison centre | Equatorial coast, plates 11 and 13. Legacy frame with ink. |
| [#3](http://127.0.0.1:4515/?issue=3) | `atlas` | 33.9, −65.3 comparison centre | Narrow coast, plate 15 facing 16 and 12. |
| [#4](http://127.0.0.1:4515/?issue=4) | `atlas` | 13.5274137, −59.2988626 | 625 km Continental trunk with straight runs and a filled basin. |
| [#5](http://127.0.0.1:4515/?issue=5) | `atlas` | 14.6863522, −59.0250352 | Local east-bank squares. Paired wildfire-off run. |
| [#6](http://127.0.0.1:4515/?issue=6) | `atlas` | Same as #5 | Unobscured view. Single off-map mark, no separate diagnosis. |
| [#7](http://127.0.0.1:4515/?issue=7) | `atlas` | Same as #5 | Rotated camera, angular junction. Depth and epoch comparison. |
| [#10](http://127.0.0.1:4515/?issue=10) | `426b1d51b128af22` | 17.4636073, 121.7599697 | Inland Continental ridge. Ridge relief set to zero in control. |
| [#11](http://127.0.0.1:4515/?issue=11) | `8f3b8ec3a221052e` | −7.9925537, −106.0139498 | Baked Local river with appreciable longitudinal fall. Second wildfire control. |
| [#12](http://127.0.0.1:4515/?issue=12) | `8f3b8ec3a221052e` | Same as #11 | Same baked view, one off-map mark and no note. |
| [#13](http://127.0.0.1:4515/?issue=13) | `76246f47a25abaae` | −0.2593632, −106.9992251 | Alternating right angles in full-detail Local. Adjacent tile test outside the capture. |

The ten reports cover five seeds. Repeated camera views help interpretation and do not increase the number of independent sites. The three linked investigations are [#2 plate relief](http://127.0.0.1:4515/?issue=2), [#8 river routing and depth](http://127.0.0.1:4515/?issue=8) and [#9 fire and biomass](http://127.0.0.1:4515/?issue=9).

## Proposed repair sequence

| Order | Work and dependency | Evidence required before moving on |
|---|---|---|
| P0a | Separate hydraulic substeps from ecological epochs. Account for all water supplied, transferred and restored. | A level free surface stays at rest over variable bed. A closed basin conserves volume. Repeat #7 at both spacings and epoch counts, recording depths, surface gradients and residuals. |
| P0b | Give a shared catchment and its spill outlets one consistent routing solution across tiles. Carry upstream inflows across boundaries. | Compare both owners and overlaps at #13, then reverse order, clear caches, vary apron and cross a cube face. A shared reach keeps its identity, discharge and wet state. |
| P1a | Preserve directed river paths separately from raster channel width. Freeze upstream elevations for this experiment. | #13 keeps a diagonal through refinement. A synthetic genuine right-angle turn and a pair of nearby unconnected streams keep their topology. Verify #4, #7 and #11. |
| P1b | Reconstruct continuous elevation gradients and test plate forcing separately. Recompute sea equilibrium and drainage after elevation changes. | Reduce the excess slope break on same-plate edges in #10 while preserving actual escarpments. Recheck shore connectivity, basin outlets and water volume in #1 and #3. Rerun P0 and P1a on regenerated terrain. |
| P1c | Generate fire events in geographic space and physical time. This can proceed independently with a fixed substrate. | Compare #5 and #11 with fire on and off. Test overlapping extracts, rotation, two spacings, epoch subdivision, burned area, recovery and ash. |
| P2 | Add bend migration and junction sediment dynamics after channel state is consistent. | Compare confined and mobile banks, track sediment exchanged and verify that authentic sharp turns survive where terrain constrains them. |

The priority order reflects effects on numerical output and downstream dependencies. Rendering-only smoothing would leave the physical measurements unchanged. Preserve the original input descriptors, record any cache namespace or solver-ID changes and compare native, single-threaded WASM and threaded WASM on the same geographic samples.
