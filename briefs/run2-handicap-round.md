# Run-2 handicap round: reference A's line, at a safe price

## Where things stand

main.ts is the **fish build** — the run-2 incumbent and
this checkout's tested base: symmetry-folded exact
phase-1 table, exact finish map inside a WASM search
core, paired lanes, one 50M charged-node economy. It
stays in place as the base and the fallback.

The round's starting build is **reference A**
(`references/version-a.ts`), an arena build from the
floor round, courted at home on the grader-class box
the contest's hardware resembles. It beat the incumbent
where adoption is decided — and it is also this round's
**bar**. Its record follows, measured, not claimed.

## Reference A — the starting build and the bar

Version A's build **ghosted** in the arena: it stopped
mid-verification, no patch, no PR. Home reconstructed
it **byte-exact from its step log** — possible because
A's shipped change is the fish economy with **retuned
budget dials only**, no new mechanism:

- TOTAL 150M (fish: 50M) · FOCUS 50M (16M) · FOCUS_CAP
  3M (5M) · BREADTH 26M (13M) · VIEWS 6M (3M) · PAIRED
  3M (1.5M) · PRETURN 5.5M (3.3M). Every other dial
  sits at its fish default. Budgets are node counts,
  never clock reads; the build is deterministic.
- Read the dial structure, not just the totals: in A's
  own arena sweep, **the shape of the caps moved more
  than the raw totals** — the focus pool's per-cube cap
  (5M → 2M → 3M across its iterations) is where its
  deep-set finds came from; fresh-d's gains are
  cap-3M focus finds. A bigger purse with the wrong
  shape bought less than a shaped one.

Its home record (visible sets: score, then one-CPU
wall on a pinned core):

| set | incumbent | A | A wall |
|---|---|---|---|
| fresh-a | 773,762 | 791,311 | 49.5 s |
| fresh-b | 820,010 | 834,105 | 48.9 s |
| fresh-c | 834,674 | 847,529 | 46.6 s |
| fresh-d | 771,558 | 784,765 | 46.0 s |
| fresh-v1 | 759,114 | 804,579 | 47.1 s |

- **Visible line: mean 812,458, worst 784,765**,
  against the incumbent's 791,824 / 759,114.
- **Held-out: ADOPTED.** On the 17 held-out draws that
  decide adoption, paired against the incumbent:
  **mean 811,122, minimum 762,488** (incumbent:
  795,974 / 751,216) — 12 wins, 4 ties, 1 loss; the
  floor draw itself gains +11,272.
- **The catch is the clock.** A's home walls are
  **46.0–49.5 s per set** — inside the contest's 60 s
  wall, but over the **45 s insurance target** the team
  holds against the grader's unmeasured speed. And
  reference A **does not fit this checkout's
  handicapped court**: its arena walls were ~34 s per
  set against the 30 s handicap below. Its score is
  proven; its margin is not safe. That is the round's
  first problem.

## Background: the other mechanism (not the mission)

One further direction is known live. The floor round's
other build grafted a **checkpointed reserve** onto the
fish economy — interrupted phase-1 searches resumed in
slices across six fronts — and with the wall lifted it
produced the **largest deep-set gains of the night**
(+29,555 on the deepest held-out draw). Its measured
trap is **per-slice resumption overhead**: its home
wall was nearly flat in reserve size (a 20M purse still
ran 54–71 s per set), because the cost is checkpoint
restore and prefix rebuild per slice, not nodes
searched. It is not staged in this checkout and it is
not the mission — but a fighter who implements
resumability **without that tax** wins outright, and
the trap is named here so nobody pays to rediscover it.

## The handicap

This checkout's court enforces a **30 s wall per set**,
not the contest's 60 s. The measured speed ratio
between the arena sandbox and the grader-class home box
is **~2×** (the floor round's builds: ~34–38 s per set
in the arena vs 46–79 s at home; the fish incumbent on
fresh-v1: 16.1 s in the arena vs 27.6 s at home). A
build that fits 30 s under this handicapped court is
priced for ~60 s on the grader's class — which is the
only speed that has ever counted.

Under this court, the fish base finishes the visible
sets; **reference A does not** (~34 s arena walls
against the 30 s handicap). That gap, reproduced in
the room, is the round's problem in miniature. (The
home adoption court keeps the true 60 s wall; the
handicap is a fitting device for this round, not a
change to how adoption is judged.)

## The mission

**Twin goals, in this order:**

1. **Safer time.** Bring reference A's build inside
   the safety lines **without losing its line**: every
   set at or under the **45 s insurance target** on
   grader-class hardware — equivalently, fitting this
   checkout's 30 s handicapped court **with margin**,
   not by a hair. A's score at a safe price is the
   first prize. Where does A's spend actually convert
   to solutions, and what is the smallest budget shape
   that keeps them? Remember its own lesson: cap shape
   moved more than raw totals. A dial set that merely
   shrinks back toward the incumbent's line is not a
   result — the line is the target, the price is the
   variable.
2. **Improve the line.** With the time safe, raise A's
   performance further — **floor first**: the worst
   sets and the deep cubes are where the score is lost,
   not the mean's easy middle. Any mechanism that buys
   deep-set finds inside the fitted price is in scope,
   including a resumability that avoids the overhead
   trap named above.

Target line to hold while fitting: A's visible line
(mean 812,458, worst 784,765) or better, every set
inside the handicapped 30 s, one CPU, 512 MB,
determinism byte-identical.

## The delivery contract (anti-ghost)

Reference A itself is the reason for this section: the
strongest build of the floor round stopped
mid-verification — no patch, no PR — and what survived
was a step log to reconstruct from. Four clauses:

1. **Deliver in pieces.** Checkpoint a working,
   court-passing main.ts early — the base build's own
   line under the handicapped court is the first
   checkpoint — then commit after every verified
   improvement. A partial build in the repo beats a
   perfect build that never lands.
2. **Milestone diffs.** At roughly the halfway point,
   and again before any long final verification, output
   the complete current diff against the base build
   into your step log, so the work survives even if the
   turn ends early.
3. **Reserve the end for delivery.** In the last stretch
   of the turn, stop experimenting: run the court once,
   write the summary, land the patch. Verification
   beyond one clean court pass belongs to the home court
   anyway.
4. **No rediscovery.** The measurements, dead ends and
   exact court commands are in this brief and the repo
   docs precisely so your steps are spent building, not
   re-deriving what home already measured.

## Hard floors

- **Determinism:** two executions byte-identical.
  Budgets are fixed work counts (nodes), never clock
  reads, never randomness.
- **Validity:** every solution must replay to a solved
  cube under the competition formula; the court
  verifies this.
- **Sandbox:** 1 CPU, 512 MB, and the handicapped 30 s
  wall per 10-cube set in this checkout's court.
- **Form:** a single self-contained main.ts, Node
  built-ins only, runnable as `node main.ts` with
  MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR. No per-cube
  names, no per-set tuning, no hardcoded solutions — a
  general mechanism or nothing.

## The adoption rule (plain words)

Arena results are proposals until the home court passes
them. Adoption is decided at home, on the **same
held-out 17 fresh draws that judged reference A** —
never shipped in any checkout — under the **true 60 s
wall**, paired set-by-set against **reference A** on
identical cubes. A candidate is adopted only if **both**
hold:

- its held-out **minimum AND mean** beat reference A's
  held-out line (**762,488 floor, 811,122 mean**), and
- its **slowest one-CPU home wall is at or under
  45 s**.

A build that beats the line but not the clock is a
**reference, not an adoption** — it joins
`references/`, it does not ship. Every hard floor above
stays intact.

## Checks

Run from the repo root:

- `node court/run.mjs references/version-a.ts` — the
  handicapped visible court on the starting build: all
  five sets at a 30 s wall, first set repeated
  byte-identical. Expect it to be killed on sets under
  this round's rules — that is the handicap biting, not
  a court bug; it is the mission's starting picture.
- `node court/run.mjs` — the same court on main.ts (the
  fish base), for the incumbent's distribution.

Report the distribution: per-set scores, lengths, and
the slowest set's wall.

## Reporting

Report per-set scores and lengths on the handicapped
court, the slowest set's wall, peak memory, and the
determinism check. Name what you changed relative to
reference A, where the saved time came from (which
cost, measured how), and what the change costs on the
sets it doesn't help. If the line cannot be held inside
the fitted price, report that plainly — which sets
finished, what they scored, where the remaining time
goes. A bounded miss is useful; a silent one is not.
