# Autopilot — how to launch & sustain the autonomous loop

Operations manual for the self-restarting feature loop. The orchestrator charter is in
`CHARTER.md`; live run state is in `LEDGER.md`. This file is what a **fresh session** reads
when the owner gives the trigger phrase.

## Trigger (owner, from any fresh session)
Something like:
> "Start autonomous work now, token window resets in 1h 25m and you have 8% used."

A fresh session recognizes this (also recorded in agent memory) and runs the **launch
protocol** below. The loop then runs **until the owner says stop** ("stop autonomous work").

## Launch protocol (the session that receives the trigger does this, in order)
1. **Record the window.** Run `date`. Compute `window_resets_at = now + <owner's remaining>`
   (e.g. now + 1h25m). Write the AUTOPILOT STATE block in `LEDGER.md`:
   `enabled: true`, `stop_requested: false`, `loop_status: IDLE`, `lease_holder: -`,
   `lease_expires_at: -`, `window_resets_at: <ts>`, `last_heartbeat: <ts>`,
   `last_wave_completed: -`. (The CEO claims the lease itself in step 3.) The "% used" is just a
   starting hint; pace by wall-clock to reset, not by reading live %.
2. **Arm the heartbeat** (the cross-reset drumbeat). Create a cloud cron via the `/schedule`
   skill (or CronCreate): every 15 minutes, model **haiku**, with the HEARTBEAT PROMPT below.
   This cron is the only thing that survives a multi-hour token-window reset (memory:
   auto-loop-resume-gap — ScheduleWakeup maxes at 1h and can't bridge it). Record the cron id
   in the LEDGER state block so `stop` can delete it.
   FIRST-LAUNCH VERIFICATION (do this the first time the autopilot runs in an environment, or
   whenever unsure): before relying on it unattended, prove the heartbeat end-to-end — confirm
   the cron actually fires, a haiku run can read the LEDGER, and it can spawn an opus CEO/CTO
   (the two assumptions under "Token-exhaustion mechanics"). Report the result to the board, then
   proceed. Don't skip this on a first run; a silent heartbeat means no overnight resume.
3. **Become the CEO/CTO.** Adopt `CHARTER.md`, set `loop_status: ACTIVE`, and start wave 1.
   Run waves back-to-back until you must checkpoint (context ~50% or near `window_resets_at`),
   then set `loop_status: IDLE`, checkpoint the LEDGER, and end the turn.

## The heartbeat (cheap, every 15 min, survives resets)
Why a cron and not a timer: when the token window is exhausted, no in-process timer can fire.
A cloud cron simply *fails cheaply* on the fires during exhaustion, and the **first fire after
the window resets has budget again** — that fire re-spawns the CEO/CTO. That's the whole trick.

HEARTBEAT PROMPT (runs as haiku, keep it cheap — read 3 things, decide, mostly no-op):
```
You are the autopilot heartbeat for this FPV-sim repo. Be cheap; do NOT do project work.
1. Read the AUTOPILOT STATE block in docs/auto-loop/LEDGER.md.
2. If enabled:false OR stop_requested:true → update last_heartbeat, do nothing else, exit.
   (If stop_requested:true, also note the loop is stopping.)
3. Run `date`. Update last_heartbeat.
4. Check the lease (lease_holder + lease_expires_at):
   - lease_holder set AND lease_expires_at >= now → a CEO/CTO is alive and holding the baton
     (it renews every wave/nap) → do nothing, exit.
   - lease_holder empty OR lease_expires_at < now → no live orchestrator (idle, or one died
     when a reset killed it mid-turn; its lease has since expired) → RE-SPAWN (step 5).
5. RE-SPAWN the CEO/CTO: launch one opus agent that adopts docs/auto-loop/CHARTER.md and
   continues from docs/auto-loop/LEDGER.md. Do NOT claim the lease yourself — the CEO claims it
   on spawn (CHARTER "ON SPAWN — STEP 1"), which also guarantees that if you ever race another
   spawn, exactly one wins and the other stands down. Then exit; do not wait on it.
You never pick features, edit code, or run tests yourself. Spawn the CEO/CTO and get out.

(Within a window the CEO/CTO baton-passes to a fresh successor itself at ~25% context, handing
over the lease, so the heartbeat normally just sees a valid lease and no-ops. The heartbeat
earns its keep at the reset boundary: the fires during exhaustion fail cheaply, and the first
fire after the window refills finds the lease expired/empty and re-spawns — the cross-reset restart.)
```

## Stop procedure (owner says "stop autonomous work")
The receiving session: set `stop_requested: true` in the LEDGER state block, set
`enabled: false`, and **delete the heartbeat cron** (CronDelete / `/schedule`, using the
recorded cron id). Any in-flight wave finishes its current gate then stops. Confirm to the owner
the cron is gone (otherwise it keeps re-spawning the loop every 15 min).

## Token-exhaustion mechanics (the crux — read this)
The cron schedule is **server-side and budget-independent**: it fires every 15 min whether or
not you have tokens. But a fire that lands during exhaustion can't do work — the haiku agent it
launches hits the usage limit and fails. So the sequence across a reset is:
- fires during exhaustion → launch fails cheaply, no progress, schedule UNCHANGED;
- first fire AFTER the window refills → haiku runs, reads the LEDGER, finds the lease
  expired/empty, and re-spawns the CEO/CTO (opus). Recovery happens here.
The CEO/CTO then RECOVERS from the LEDGER (CHARTER.md "RECOVERY"): it delegates an in-flight-state
check to a cheap agent and reconciles any half-built wave before continuing — so a mid-wave kill
doesn't strand or corrupt the loop, and recovery itself doesn't bloat the new CEO's context.

TWO ASSUMPTIONS to verify in the daytime dry-run (both are why we smoke-test before trusting it
overnight):
1. **The cron keeps its schedule through consecutive failed fires.** Most schedulers do; some
   auto-pause a job after N failures. If this platform auto-pauses, the loop won't self-resume
   after a long exhaustion — confirm the cron is still active after a few forced failures.
2. **The post-refill fire actually has budget and can spawn an opus agent.** Confirm a haiku
   cron agent can launch an opus sub-agent (model escalation) in this environment.
If either fails, the fallback is a manual re-trigger (the owner re-says the start phrase), or a
longer-period cron — but the design's whole point is to not need that.

## Notes & honest limits
- "Use all the tokens" is bounded by wall-clock-to-reset and the agent caps, not a live %
  readout — the loop paces to reset and the heartbeat refills each new window.
- The heartbeat is haiku and only ever *decides + spawns*; all real work is the CEO/CTO (opus
  orchestrator) → Product Agent (fills the backlog) + directors (Workflow per wave) →
  workers/verifiers. Delegation all the way down; nobody fills the CEO's context but the LEDGER.
- If the cron platform is unavailable in a given session, fall back to re-arming a
  ScheduleWakeup each turn — but that will stall at the next multi-hour reset (known gap).
