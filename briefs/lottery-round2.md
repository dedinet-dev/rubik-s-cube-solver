# Round 2 — past the deep-lane frontier: test the target-16 guard

## Where the solver stands

`main.ts` is a two-phase Rubik's cube solver (TypeScript, hand-built
WASM search) for a scored bounty: per set of 10 cubes, each solved cube
earns 200 + 800·min(1, par/moves)² points; set score = 100 × the sum.
The grader runs the program twice per set and demands byte-identical
output; sandbox limits are **60 s wall / 512 MB / 1 CPU per set**. The
final grading set is *fresh cubes* drawn after entries close — only
general search quality transfers; nothing cube-specific does.

Current court results (the bars in `court/run.mjs`):

- practice: 835,615 — lengths 16,17,16,15,17,16,16,17,18,17
- h1: 817,762 — lengths 18,16,17,16,17,18,16,18,16,17
- h2: **833,468** — lengths 17,17,17,18,17,18,16,18,17,15

The last phase is a **deep lane**: cubes are attempted worst-first
(incumbent desc, index asc) for a two-move improvement
(target = incumbent − 2). It runs a deterministic 48-lane *prefix
lottery* — six views × eight fixed first-move prefixes, lanes ranked
by exact phase-1 bound, 500k-node cap per lane, one shared 24M-node
pool per set — and falls back to the original single-view deep search
on whatever pool remains. It found h1 i010 (19→17) and h2 i002
(19→17). Wall time is no longer the binding problem: on the home
court this build runs every set faster than the earlier no-lane
baseline did. Do not re-litigate the wall; do not remove the lane.

## The open question

Eligibility is gated by `DEEPLANE_MIN_TARGET = 17`: a cube is only
attempted when target = incumbent − 2 is at least 17, i.e. incumbents
of 19+. That guard was added so practice sets spend nothing — but it
also guards off **every target-16 hunt**. Seven known cubes sit at
incumbent 18 with target 16:

- practice i009 (18, par 16)
- h1 i001 (18, par 16), i006 (18, par 16), i008 (18, par 15)
- h2 i004 (18, par 16), i006 (18, par 15), i008 (18, par 16)

A single 18→16 find is worth roughly +5,700 to +12,900 points
depending on the cube's par, and on a fresh set, 18-incumbents are
exactly the common case (scrambles run 16–18 moves; the base schedule
does not always find the optimum).

## The task

Test the guard. Lower it, remove it, or replace it with a cheaper
tier for target-16 attempts (smaller per-lane caps, a smaller
dedicated pool, a different attempt order — your design), and measure
honestly: finds gained versus nodes and wall spent, per set. The
shared-pool structure must keep the worst case bounded — a set where
nothing is findable must not blow the wall budget.

Everything else that buys general score is also in scope: re-aiming
any phase's nodes, cheaper lane shapes, better bounds. The bars are
the current vectors above — **no cube on any set may regress**, and
any cube you improve must be improved by search, not by data.

## Hard rules

- Single file: `main.ts`. No hardcoded solutions or per-cube data —
  the final set is fresh; an answer book scores ~0 and is forbidden.
- Fully deterministic: node-count budgets only, no wall-clock reads,
  no randomness (the grader's two runs must agree byte-for-byte).
- Report per set: lengths, total charged nodes, wall, peak memory.

## Test

```
node court/run.mjs main.ts
```

PASS requires all three bars met and run 2 byte-identical.
