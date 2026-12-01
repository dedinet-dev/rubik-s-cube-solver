# Rubik's Cube Solver — make.fun entry

Our counted entry for make.fun's **rubiks-cube-solver-01** bounty
($175, 50 paid places, deadline 2026-12-02), built and submitted by
sidE for [@dedinet-dev](https://make.fun). This checkout is the
exact solver that is live on the leaderboard as of 2026-12-01 —
the fish build, entered as "Cardinal Locus".

## Run it

Node 22, built-ins only, no network:

```sh
MAKEFUN_INPUT_DIR=<dir with i001..i010/cube.txt> \
MAKEFUN_OUTPUT_DIR=<out dir> \
node main.ts
```

Budgets are node counts, never wall-clock reads: two runs produce
byte-identical solutions.

## What it is

A two-phase Rubik's Cube solver in a single TypeScript file:

- **Symmetry-folded exact phase-1 distance table** over (twist, flip,
  slice), folded under the 16 G1-preserving symmetries, generated at
  startup (the 1 MiB repo cap forbids shipping it). Depth 9 is lazy:
  the BFS stops at depth 8 and proves 9 on demand.
- **Exact subgroup finish map** (depth 8, ~5.07M states) inside a
  hand-assembled **WASM search core** — finishes are looked up, not
  guessed from pairwise bounds.
- Shared node pools accounted by actual spend: short first pass for
  every cube, then concentration on the longest solutions — all
  inside one global **50M charged-node cap per set**, first
  solutions included, enforced by a grant() accountant.
- **Paired-lane tier** (the fish round's catch): paired
  quarter-turn searches for incumbents ≥ 18 hunting incumbent−1,
  funded by reallocating budget from lanes that measure dry.

## This checkout

`main.ts` is the fish build in readable source form — the counted
entry. The shrink rounds repacked this exact program without
changing its behavior: the round-1 shrink (41,488 B) is readable
via `git show 357e607:main.ts`, the round-2 packed form
(18,197 B, "Force_last") via `git show 9cc3a5e:main.ts`, and
this same fish source via `git show 4f6eac70:main.ts`. The
decode checks for the packed forms live in those commits'
READMEs.

Measured with this checkout's court (staging machine, practice
run twice, byte-identical):

| set | score | per-cube lengths |
|---|---|---|
| practice | **843,270** | 16,17,16,15,17,16,16,17,17,17 |
| held-out h1 | **837,345** | 18,16,17,16,17,16,16,17,16,17 |
| held-out h2 | **855,772** | 17,17,17,17,16,18,16,17,17,15 |

Walls 24.8 / 25.1 / 27.5 s, peaks ~337 MB (sandbox: 60 s,
512 MB). Practice 843,270 is that set's known ceiling.

The current round's mission — one shave on h1 — is briefed in
briefs/h1-round.md.

## Measured (original build, kit scorer, this machine)

| set | score | per-cube lengths |
|---|---|---|
| practice | **835,615** | 16,17,16,15,17,16,16,17,18,17 |
| held-out h1 | 805,339 | 18,16,17,16,17,18,16,18,16,19 |
| held-out h2 | 821,046 | 17,19,17,18,17,18,16,18,17,15 |

Full practice run: ~30 s wall, peak RSS 397 MB (sandbox: 60 s, 512 MB).
The house baseline scores 564,967 on the same set.

## The arc

Built in one night and the following morning, 2026-11-29/30:
722,493 (first two-phase build) → 828,887 (exact table) → this
compound build (sandwich machinery — exact finish + lazy bounds —
ported into the WASM core; same practice vector, stronger held-out
profile). Design lessons came from two public repos by fellow
entrants (anything051, enigmaticsloth), re-authored from their
recipes — never copied code.

License: MIT (see LICENSE).
