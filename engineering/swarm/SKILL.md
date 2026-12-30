---
name: swarm
description: Run a multi-stage sub-agent swarm in Claude Code — an optional scout, parallel workers on a cheap model across disjoint angles, one lossless synthesis pass on a strong model, and optional verification spikes. Use when a question, audit, or simplification pass is too broad for one agent to cover well, when another skill says to "compose swarm", or when the user asks to swarm, fan out, or throw parallel agents at something.
---

## Swarm

Spend cheap parallel compute for breadth across **disjoint** angles, then one strong, lossless pass for truth. Workers write their raw reports to disk, so the dumps never pass through the main session; only the synthesis comes back.

Adapted from Kit Langton's `swarm` skill (skills.kitlangton.com), which runs on his Code Mode `agent()`/`llm()` harness. This version uses Claude Code's Agent tool.

### Setup

Make a run directory in the scratchpad, e.g. `<scratchpad>/swarm-<topic>/`. Every worker writes `worker-<lens>.md` there. Pin the commit SHA (`git rev-parse HEAD`) when the subject is code, and pass it to every agent.

Spawn agents with the Agent tool, `subagent_type: "general-purpose"` (it can write its report file), and set `model` per stage:

| Stage | Model |
|-------|-------|
| Scouts and workers | `haiku` for lookups and sweeps, `sonnet` when the lens needs judgement |
| Synthesis | `opus` |

Tell every worker it is read-only apart from its one report file.

### Pipeline (Stages 0 and 3 are optional; never skip Stage 2)

1. **Stage 0 — Pre-scout (optional, when walking in cold).** If you don't yet know what the real tracks are, spawn 3–5 quick scouts on `haiku` to map the terrain, each writing `scout-<n>.md`. Then pick the concrete, non-overlapping lenses for Stage 1 from what they found.

2. **Stage 1 — Parallel workers (0–10).** Scale the count to the real unknowns. Skip the swarm entirely when a few files or one search settle the question. Spawn every worker in one message so they run in parallel, each on one lens. Pick lenses that fit the task, for example: prior art and postmortems, primary source and specs, correctness and edge cases, simplify or delete half, API and boundaries, adversarial or negative search, live data and economics, hot-path performance, or one or two wildcards. Brief each worker with:

    - the goal and the pinned SHA,
    - its lens, and the other lenses, so it stays out of their lanes,
    - the report path, and the format: concrete numbers, `file:line` or URLs, and contradictions first, at most ~6 findings, each one it tried to disprove first,
    - to reply with only the report path and a one-line summary.

    Wait for every worker to finish. If one fails, note it and carry on with the rest; don't rerun the batch.

3. **Stage 2 — One lossless strong pass.** Spawn one `opus` agent and give it the paths of **every** worker report. Don't summarise, merge or pre-filter them first: the synthesis needs the full set to catch contradictions. Have it:

    - spot-check the high-impact worker claims against the real files, numbers and sources,
    - drop what doesn't survive, and rank what does (several workers converging on one spot is a strong signal),
    - write the synthesis to `synthesis.md`, plus a list of open hypotheses or spikes worth testing, if any.

4. **Stage 3 — Verification spikes (optional).** When the synthesis rests on load-bearing guesses, risky fixes or performance claims, spawn another parallel batch to run cheap spikes, prototypes, benchmarks or profiles against the real system, each writing `spike-<name>.md`. If the measurements contradict the synthesis, send the results back to the Stage 2 agent once (SendMessage) to revise. Stop as soon as nothing real turns up.

### Rules

- **Never report unverified worker claims.** Workers run on cheap models. Even for a one-worker lookup, don't pass a worker's numbers, quotes or comparisons to the user unless the strong pass verified them or you checked the source yourself.
- **Never pre-filter for the strong pass.** It reads complete worker reports, not your summary of them.
- **Keep the main session light.** Read `synthesis.md`, not the worker files, unless you are checking a specific claim.
- **Report what you couldn't verify.** Say which workers failed and which claims stayed unconfirmed.
