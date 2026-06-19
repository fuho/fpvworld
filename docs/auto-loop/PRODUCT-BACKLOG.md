# Product Backlog — features worth building

Ranked feature proposals for the autonomous loop. The Product Agent (PRODUCT-AGENT.md) appends
and re-ranks here; the CEO/CTO (CHARTER.md) pulls the top item when picking the next wave.
Compact by design — ~6 lines per entry. FEATURES only, never tests/refactors/chores.

Status tags: `[ ]` open · `[~]` in flight (CEO claimed it) · `[x]` shipped (move to CHANGELOG) ·
`[?]` needs board steer.

---

## Open (top = build next)

### [P1] Per-drone "racing line" coach replays  [ ]
- value:   pilot can watch the optimal line for the current track on their own drone and chase it
- why now: racing-line analyzer + ghost/replay already exist; this composes them into a coach
- size:    M
- accept:  toggle to show optimal-line ghost; lap delta vs optimal; works on bundled tracks
- risk:    optimal-line quality on tight technical tracks
- source:  repo (racing-line.js + replay) + genre norm (VelociDrone track guides)

### [P2] Missed-gate +5s penalty model as a selectable race ruleset  [ ]
- value:   pilots can race the real MultiGP-style "skip a gate, take a penalty" rules, not just strict-backtrack
- why now: helpers already shipped but unwired (see RUN-2026-06-19 ledger m5/m6)
- size:    S
- accept:  race setup toggle: strict-backtrack vs +5s-penalty; HUD shows accrued penalty
- risk:    none major; mostly wiring + UI
- source:  repo (race-start.js unwired helpers) + MultiGP rules (docs/research/race-design.md)

---

## Notes
- Known non-feature candidates (handle outside this backlog, owner-driven): cinelog35/air65
  roll-step retune (feel tuning), race.js/main.js refactor. Listed so the Product Agent doesn't
  mistake them for proposals.
