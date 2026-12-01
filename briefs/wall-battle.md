# Wall battle — keep the deep-lane gain, cut its wall cost

## Where the solver stands

`main.ts` is a two-phase Rubik's cube solver (TypeScript, hand-built WASM
search) for a scored bounty: per set of 10 cubes, each solved cube earns
200 + 800·min(1, par/moves)² points; the set score is 100 × the sum.
The grader runs the program twice per set and demands byte-identical
output; sandbox limits are **60 s wall / 512 MB / 1 CPU per set**.

Current court results (the bars in `court/run.mjs`):

- practice: 835,615 — lengths 16,17,16,15,17,16,16,17,18,17
- h1: **817,762** — lengths 18,16,17,16,17,18,16,18,16,17
- h2: 821,046 — lengths 17,19,17,18,17,18,16,18,17,15

The h1 score includes a **deep-lane phase** (the last phase in the
schedule): after incumbents are set, cubes are attempted worst-first
(incumbent length desc, index asc) with `tryTotal`, vi=3,
target = incumbent − 2, funded by **one shared 45,000,000-node pool**
per set, with a `DEEPLANE_MIN_TARGET = 17` eligibility guard. On h1 it
finds a 17 for i010 (incumbent 19) at 38,994,460 nodes. The pool was
funded by trimming earlier phases: polish 8M→1M, classFocus 40M→39M,
laneSweep 6M→5M.

## The problem

Wall time. Measured on one home machine (throttled VM, so absolute
numbers run high, but the *deltas* are the signal), against the same
solver without the deep lane:

- h1: 55.1 s vs 42.3 s baseline (+13 s — the price of the i010 find)
- h2: 61.9 s vs 45.9 s baseline (+16 s — the pool burns 45M nodes on
  searches that find nothing; h2 i002 has no reachable 17)

h2 lands **over the 60 s sandbox cap** on that machine. The deep lane's
value is real but conditional: the final grading set is *fresh cubes*,
and the lane pays only when a cube's incumbent is ≥19 and a solution at
incumbent − 2 exists within the pool. A set where it finds nothing
still pays the full wall cost.

## The task

Reduce the total charged nodes / wall time of `main.ts` while keeping
**every cube length at or better than the current vectors above** —
h1 i010 must stay 17 — and keeping the deep lane functional for fresh
cubes (it must still be able to find an incumbent−2 solution when one
is reachable; deleting the lane or shrinking the pool below the cost
of a realistic find is not a solution).

Everything else is open: different funding, cheaper attempt order or
lane shape, earlier abort of hopeless deep searches, restructuring or
speeding up any phase, better bounds. Ideas must be **deterministic**:
node-count budgets only — no wall-clock reads, no randomness, no
environment-dependent branching (the grader's two runs must agree
byte-for-byte).

## Measured dead ends — do not revisit

- **Paired search** for a practice i009 17: exhaustively disproven
  (pair limit L reconstructs to L+1 on the original cube; limit-16
  pair search is empty, ~69.9M-node proof).
- **Bigger trims** of polish / classFocus / laneSweep beyond the ones
  already taken: measured to regress other cubes' lengths.
- **Per-cube 45M caps** instead of the shared pool: ten attempts can
  overrun the wall several times over.

## Test

```
node court/run.mjs main.ts
```

PASS requires all three bars met and run 2 byte-identical. Report the
per-set lengths, total charged nodes if your change alters them, wall
times, and peak memory alongside the score.

## Hard rules

- Single file: `main.ts`. No hardcoded solutions or per-cube data —
  the final set is fresh cubes drawn after entries close; an answer
  book scores ~0 and is forbidden.
- No regression on any cube, on any set.
- Deterministic, as above.
