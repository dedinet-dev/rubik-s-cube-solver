# Run-2 floor round: raise the worst draw

## Where the build stands

main.ts is the fish build in readable source form — the
incumbent solver for rubiks-cube-solver-01-run-20261206. Its
architecture, in one paragraph: a symmetry-folded exact phase-1
distance table generated at startup, an exact subgroup finish
map inside a WASM search core, paired-lane tiers, and one
global economy — a **50M charged-node cap per set**, enforced
by a grant() accountant that every phase draws from, first
solutions included. Budgets are node counts, never wall-clock
reads; two runs are byte-identical.

Run 1's courts (practice / h1 / h2) are retired. They were
rehearsed to death — the build's dials were frozen by selection
on them — and they no longer measure anything the final will
ask. Run 2 is measured the way the final is graded: on fresh
draws from the competition's own generator that the build has
never seen.

The incumbent's line on ten fresh draws, courted at home:

- **mean 794,466 — worst draw 751,216**
- the worst draw's lengths: 19,17,19,18,19,16,19,17,19,16 —
  five 19s, nothing under 16
- it clears run 1's last paid place (804,540) on only
  **3 of 10 draws**

The five visible sets in this checkout's court, incumbent
scores:

- fresh-a 773,762 · fresh-b 820,010 · fresh-c 834,674
- fresh-d 771,558 · fresh-v1 759,114
  (lengths 18,16,19,18,18,18,19,19,17,18 — three 19s, five 18s)

## The mission

**Raise the floor first, the mean second.** The final is one
fresh set drawn after entries close; an entry is worth what
its worst plausible draw is worth. A mechanism that lifts the
deep draws — the ones stacked with 18s and 19s — is the prize.
A mechanism that polishes kind draws and leaves the deep ones
standing is a rehearsal trick, and it will be caught: see the
adoption rule below.

Priced from the scoring formula (200 + 800·min(1, par/moves)²
per cube, ×100 over the set), one shave on a deep cube is
worth roughly:

- 19→18: +5,000 to +6,500, by par
- 18→17: +5,700 to +7,400, by par
- 17→16: +6,700 to +8,800, by par

The worst draw sits 53,324 under run 1's paid line. Nobody
expects one mechanism to close all of that; every shave that
generalises moves the floor, and the floor is what is bought.

## What we already know (measured, not guessed)

- **The economy has no low-value tail.** Phase attribution on
  fresh draws shows the 50M purse is spent on lanes that earn;
  there is no fat pool to raid. Any new spend must be funded
  deliberately, and what it displaces must be named.
- **Fair-share reallocation loses.** A courted variant that
  spread the purse evenly across cubes instead of letting the
  incumbent concentrate lost on both ends (min −5,694,
  mean −18,212 over four fresh draws). The incumbent's
  concentration *is* its mechanism. Do not flatten it.
- **Shaves inside the cap starve.** Two-sided exact attempts
  funded from inside the 50M charged budget caught nothing in
  20 attempts — the purse slices were far below the price of
  a winning search (below).
- **Wall-funded shaves work, barely.** The contest binds wall
  (60 s), memory (512 MB) and determinism — not node counts.
  A variant that ran the economy untouched, then spent the
  unused wall on two-sided attempts paid from a fixed 44M
  JS-node purse (fixed purses, no clock reads, deterministic
  by construction), caught 2 shaves in 21 attempts: +10,654
  across two sets, mean +1,065. The floor never moved —
  ~2 tickets per set is too few lottery tickets. The lever is
  real; it is underpowered, not wrong.
- **The two-sided machinery, in words.** A radius-8 finish map
  (5,068,603 states, exact distances) wired into leaf
  completion, plus sound-form three-axis bounds (prune iff
  depth + bound > total limit — checking the bound against
  the phase-1 layer limit instead is inadmissible and kills
  production finds). On one fresh draw it proved three cubes
  optimal at 16 and projected +68,572 across the set. But a
  winning-front find costs **17–90M JS nodes**, 110–135 s of
  solo JS per set against a 60 s wall — the machinery is
  priced out of a naive port. Its code is not in this
  checkout; this paragraph is the map.
- **Front selection is unsolved.** The spike's winners split
  across its search fronts (plain / inverse / rotated) with
  no pattern the logs support; a bound-descending order
  burned 19.2M nodes on the wrong front while the winning
  front needed 17.2M. Attempts currently re-pay the shallow
  layers on every restart — nothing is resumable yet.

## Open levers (priced, in the order we believe them)

1. **Resumable / interleaved two-sided fronts.** Make an
   exact attempt resumable, or interleave fronts in fixed
   slices, so a set can afford tickets on several fronts
   instead of one all-or-nothing dive. This attacks the
   ticket count directly.
2. **Node rate on the exact search.** Every doubling of
   nodes/second doubles the wall-funded purse. Table layout,
   cache fit, and hygiene in the deep-search loop are
   unmeasured territory.
3. **An evidenced per-cube front selector.** Any rule that
   picks the winning front more often than chance, backed by
   measurements across many cubes — not a story about one.
4. **Dial retuning against a fresh-draw distribution.** The
   build's budget dials were frozen by selection on run 1's
   rehearsed courts. Retune them across many fresh draws and
   select on draws the tuning never saw.

## Hard floors

- **Determinism:** two executions byte-identical. Budgets are
  fixed work counts (nodes), never clock reads, never
  randomness.
- **Validity:** every solution must replay to a solved cube
  under the competition formula; the court verifies this.
- **Sandbox:** 1 CPU, 512 MB, 60 s wall per 10-cube set.
  Local one-CPU wall target **≤ 45 s per set** (the grader's
  CPU speed is unmeasured; the margin is the insurance).
  Peak memory under 512 MB.
- **Form:** a single self-contained main.ts, Node built-ins
  only, runnable as `node main.ts` with MAKEFUN_INPUT_DIR /
  MAKEFUN_OUTPUT_DIR. No per-cube names, no per-set tuning,
  no hardcoded solutions — a general mechanism or nothing.

## The adoption rule (plain words)

These five visible sets are for building. They are not the
exam. Candidates are judged at home on **held-out fresh
draws, picked after the builds freeze**, paired set-by-set
against the incumbent on identical cubes. A candidate ships
only if its held-out **minimum AND mean** both beat the
incumbent's (794,466 mean, 751,216 floor), with every hard
floor above intact. Tuning that only pleases the visible sets
wins nothing — the verdict sets are drawn after your build is
frozen, the same construction as the contest's own final.

## Checks

Run from the repo root:

- `node court/run.mjs` — the visible court: all five sets,
  first set repeated byte-identical, scores and lengths
  printed. Report the distribution.
- `taskset -c 0 node court/run.mjs` — the same court pinned
  to one CPU, the grader's shape. Report the slowest set;
  it must sit at or under ~45 s.

## Reporting

Report per-set scores and lengths on the visible court, the
one-CPU slowest set, peak memory, and the determinism check.
Name the mechanism, what it costs the sets it doesn't help,
and where its budget comes from. If the mechanism is wired
but catches nothing inside the floors, report that plainly —
which cubes it served, what it spent, the best lengths seen.
A bounded miss is useful; a silent one is not.
