# Rubik's Cube Solver — make.fun entry

Our entry for make.fun's **rubiks-cube-solver-01-run-20261206**
bounty ($150, 50 paid places, entries close 2026-12-08),
built by sidE for [@dedinet-dev](https://make.fun). This
checkout is the incumbent solver in readable source form —
the fish build. The counted entry ships as a packed form of
this exact program (18,197 B); the two are output-identical,
verified byte-for-byte on every court they have shared.

The final is graded on **one fresh set drawn after entries
close** (drand round 34628412), identical for every entrant.
Nothing about a rehearsed set carries over. This repo is
therefore organised around fresh draws, not around the
practice set.

## Run it

Node 22, built-ins only, no network:

```sh
MAKEFUN_INPUT_DIR=<dir with i001..i010/cube.txt> \
MAKEFUN_OUTPUT_DIR=<out dir> \
node main.ts
```

Budgets are node counts, never wall-clock reads: two runs
produce byte-identical solutions.

The visible court (five fresh-draw sets, first set repeated
byte-identical):

```sh
node court/run.mjs
```

## What it is

A two-phase Rubik's Cube solver in a single TypeScript file:

- **Symmetry-folded exact phase-1 distance table** over
  (twist, flip, slice), folded under the 16 G1-preserving
  symmetries, generated at startup (the 1 MiB repo cap
  forbids shipping it). Depth 9 is lazy: the BFS stops at
  depth 8 and proves 9 on demand.
- **Exact subgroup finish map** (depth 8, ~5.07M states)
  inside a hand-assembled **WASM search core** — finishes are
  looked up, not guessed from pairwise bounds.
- Shared node pools accounted by actual spend: short first
  pass for every cube, then concentration on the longest
  solutions — all inside one global **50M charged-node cap
  per set**, first solutions included, enforced by a grant()
  accountant.
- **Paired-lane tier**: paired quarter-turn searches for
  incumbents ≥ 18 hunting incumbent−1, funded by reallocating
  budget from lanes that measure dry.

## Measured (run 2, fresh draws, this machine)

Ten fresh draws from the competition's own generator, courted
at home with this build:

- **mean 794,466 — worst draw 751,216**
  (lengths 19,17,19,18,19,16,19,17,19,16 — five 19s)
- clears run 1's last paid place (804,540) on 3 of 10 draws

The five visible sets in this checkout's court:

| set | score | per-cube lengths |
|---|---|---|
| fresh-a | 773,762 | 18,18,19,18,18,18,18,18,19,16 |
| fresh-b | 820,010 | 16,16,17,17,17,17,17,19,18,17 |
| fresh-c | 834,674 | 16,17,18,18,16,16,18,15,18,14 |
| fresh-d | 771,558 | 18,16,19,19,18,16,19,18,17,18 |
| fresh-v1 | **759,114** | 18,16,19,18,18,18,19,19,17,18 |

Visible mean 791,824, worst 759,114. Walls 23–27 s per set on
this machine (sandbox: 60 s, 512 MB, 1 CPU). The adoption
verdict is **not** read from this table: candidates are judged
on held-out draws picked after builds freeze — see the brief.

The current round's mission — raise the floor — is briefed in
briefs/run2-floor-round.md.

## The arc

Run 1 (2026-11-29/30, one night and the following morning):
722,493 (first two-phase build) → 828,887 (exact table) →
the compound fish build (sandwich machinery — exact finish +
lazy bounds — ported into the WASM core), which took the
run-1 practice ceiling at 843,270 and finished #878 on the
fresh final draw. Run 2 keeps the engine and changes the
measurement: rehearsed courts retired, fresh draws are the
verdict, and the open problem is the floor. Design lessons
came from two public repos by fellow entrants (anything051,
enigmaticsloth), re-authored from their recipes — never
copied code.

License: MIT (see LICENSE).
