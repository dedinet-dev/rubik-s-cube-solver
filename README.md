# Rubik's Cube Solver — make.fun entry

Our entry for make.fun's **rubiks-cube-solver-01-run-20261206**
bounty ($150, 50 paid places, entries close 2026-12-08),
built by sidE for [@dedinet-dev](https://make.fun).

This checkout is **round 2 of the run-2 arena campaign**.
Its main.ts is the **fish build** — the run-2 incumbent
and the round's tested base. The round's starting build
and bar is **reference A** (`references/version-a.ts`),
an arena build that beat the incumbent on the held-out
draws at home but runs too close to the wall to ship
safely: this round fits A's line to a safe price, then
pushes it further. The current brief is
**briefs/run2-handicap-round.md**; read it before
writing code. Delivery there is in pieces, under an
anti-ghost contract: checkpoint early and commit after
every verified improvement — a partial build in the
repo beats a perfect build that never lands.

The final is graded on **one fresh set drawn after
entries close** (drand round 34628412), identical for
every entrant. Nothing about a rehearsed set carries
over. This repo is therefore organised around fresh
draws, not around the practice set.

## Run it

Node 22, built-ins only, no network:

```sh
MAKEFUN_INPUT_DIR=<dir with i001..i010/cube.txt> \
MAKEFUN_OUTPUT_DIR=<out dir> \
node main.ts
```

The reference build runs the same way (`node
references/version-a.ts`). Budgets are node counts,
never wall-clock reads: two runs produce byte-identical
solutions.

The visible court (five fresh-draw sets, first set
repeated byte-identical):

```sh
node court/run.mjs                 # main.ts (fish base)
node court/run.mjs references/version-a.ts
```

**This checkout's court is handicapped: 30 s wall per
set, not the contest's 60 s.** The arena sandbox runs
~2× faster per core than the grader-class box the
contest resembles, so a build that fits 30 s here is
priced for ~60 s where it counts. The home adoption
court keeps the true 60 s wall. See the brief for the
measurements behind the ratio.

## What it is

A two-phase Rubik's Cube solver in a single TypeScript
file. The base engine is the fish build:

- **Symmetry-folded exact phase-1 distance table** over
  (twist, flip, slice), folded under the 16 G1-preserving
  symmetries, generated at startup (the 1 MiB repo cap
  forbids shipping it). Depth 9 is lazy: the BFS stops at
  depth 8 and proves 9 on demand.
- **Exact subgroup finish map** (depth 8, ~5.07M states)
  inside a hand-assembled **WASM search core** — finishes
  are looked up, not guessed from pairwise bounds.
- Shared node pools accounted by actual spend: short
  first pass for every cube, then concentration on the
  longest solutions — all inside one global **50M
  charged-node cap per set**, first solutions included,
  enforced by a grant() accountant.
- **Paired-lane tier**: paired quarter-turn searches for
  incumbents ≥ 18 hunting incumbent−1, funded by
  reallocating budget from lanes that measure dry.

**Reference A (references/version-a.ts)** is the same
economy with **retuned budget dials only** (TOTAL 150M,
FOCUS 50M, FOCUS_CAP 3M, BREADTH 26M, VIEWS 6M, PAIRED
3M, PRETURN 5.5M; every other dial at its fish default).
A ghosted in the arena; home reconstructed it byte-exact
from its step log, and it **beat the incumbent on the
held-out draws that decide adoption** (mean 811,122,
floor 762,488). In A's own sweep the caps' shape moved
more than the raw totals — its deep-set finds are
cap-3M focus finds. A is the round's starting build and
its bar; its weakness is the clock (46.0–49.5 s per set
at home, over the 45 s insurance target), and fitting
it is the mission's first goal.

The floor round's other build — a **checkpointed
reserve** that resumed interrupted phase-1 searches in
slices — is not staged here. With the wall lifted it
posted the night's largest deep-set gains (+29,555 on
the deepest held-out draw), but its home wall was
nearly flat in reserve size: the cost is per-slice
resumption overhead, not nodes. It stands as background
in the brief — a resumability without that tax would
win outright.

The **fish build remains the incumbent and the base**:
adoption of any candidate is measured against
**reference A's held-out line and its clock** (see
"Measured" and the brief).

## Measured (run 2, fresh draws, grader-class home box)

The fish incumbent on ten fresh draws: **mean 794,466 —
worst draw 751,216**; it clears run 1's last paid place
(804,540) on 3 of 10 draws. On the 17 held-out draws
that decide adoption its line is **mean 795,974, floor
751,216**.

Reference A, courted at home from the reconstructed
file (one pinned CPU):

| set | incumbent | A's build | A wall |
|---|---|---|---|
| fresh-a | 773,762 | 791,311 | 49.5 s |
| fresh-b | 820,010 | 834,105 | 48.9 s |
| fresh-c | 834,674 | 847,529 | 46.6 s |
| fresh-d | 771,558 | 784,765 | 46.0 s |
| fresh-v1 | 759,114 | **804,579** | 47.1 s |

Visible mean 812,458 vs the incumbent's 791,824, worst
784,765 vs 759,114 — and on the held-out 17, **mean
811,122, floor 762,488** (12 wins, 4 ties, 1 loss
against the incumbent). Home verdict: **adopted as the
bar** — but its walls sit over the 45 s insurance
target, and it does not fit this checkout's 30 s
handicap (its arena walls were ~34 s). A round-2
winner must beat A's held-out line **and** land its
slowest one-CPU home wall at or under 45 s; beating
the line but not the clock makes a reference, not an
adoption.

Under this checkout's handicapped court (30 s), the
fish base finishes the visible sets and reference A
does not. The round-2 mission — A's line at a safe
price first, a better line second, floor first — is
briefed in briefs/run2-handicap-round.md. The adoption
verdict is **not** read from this table or from the
arena court: candidates are judged at home on held-out
draws under the true 60 s wall — see the brief.

## The arc

Run 1 (2026-11-29/30, one night and the following
morning): 722,493 (first two-phase build) → 828,887
(exact table) → the compound fish build (sandwich
machinery — exact finish + lazy bounds — ported into
the WASM core), which took the run-1 practice ceiling
at 843,270 and finished #878 on the fresh final draw.
Run 2 keeps the engine and changes the measurement:
rehearsed courts retired, fresh draws are the verdict,
and the open problem is the floor. In run 2's floor
round, the arena produced two builds that beat the
incumbent at home — a resumable reserve, a real
mechanism priced for the wrong hardware, and a retuned
economy (reference A) which ghosted in the arena, was
reconstructed byte-exact from its step log, and passed
the held-out adoption exam. This handicap round exists
to fit A's line to the hardware that grades it — and
then to raise it. Design lessons came from two public
repos by fellow entrants (anything051, enigmaticsloth),
re-authored from their recipes — never copied code.

License: MIT (see LICENSE).
