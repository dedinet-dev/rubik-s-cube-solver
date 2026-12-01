# Paired-fish round: wire the paired-lane tier

## Where the build stands

main.ts is the lean flagship: a global 50M charged-node cap per set,
enforced by a grant() accountant that every phase draws from (first
solutions included). Frontier, verified at home and on the real grader:

- practice 835,615 — lengths 16,17,16,15,17,16,16,17,18,17
- h1 837,345 — lengths 18,16,17,16,17,16,16,17,16,17
- h2 855,772 — lengths 17,17,17,17,16,18,16,17,17,15

Arena walls ~18–21 s per set, peaks ~310 MB. The grader (1 CPU, 512 MB,
60 s hard wall) is ~1.6× slower than this sandbox, and the un-capped
ancestor of this build TIMED OUT there. Wall discipline is survival:
the 50M cap is the contract, not a suggestion.

## The mission

One known find is still uncaught, and it is invisible to every lane the
build currently runs: **practice i009, incumbent 18, has a 17 — but only
in paired lanes.** Catching it takes practice to **843,270**, the set's
known ceiling (16,17,16,15,17,16,16,17,17,17).

Add a paired-lane tier for incumbents ≥ 18 hunting incumbent−1, funded
by reallocating budget from lanes that measure dry. Never raise the
50M cap.

## The census (measured, not folklore)

From a full 48-view census run during the view-sweep round:

- i009's 17 was found by a paired lane: **allViews[28], pre-move 6,
  pair family 2, alt sibling 8 used, h = 10, 1,413,347 nodes**.
- Only **4 hitting lanes** exist: views **28 / 16 / 8 / 4** at
  1.41M / 1.49M / 1.66M / 1.74M nodes. Plain (unpaired) lanes at every
  view found nothing at 2M caps.
- Paired lanes are a general door, not an i009 trick: h1 i006's 16
  (already in this build) has 8 hitting paired lanes, cheapest
  430,205 nodes at view 43.
- Known dry holes: h1 i001 and h2 i006 resisted every lane shape tried.

## The pair mechanism

- `wasmEngine.tryTotal` accepts a 5th argument `pair` (1–4): quarter
  turns [3, 6, 12, 15] are paired with their +2 siblings via half-turn
  families [4, 7, 13, 16]. The engine reports the sibling actually
  used via `ex.alt`.
- The top-level `tryTotal` wrapper does not forward pair/alt. Wiring it
  through with default pair = 0 is safe (verified at home).
- **Price trap:** a paired search returning raw length L is not a
  solution of length L — the pairing half-turn must be appended, so
  the true length is L+1. An earlier round's "17 for i009" died on
  exactly this. Accept a candidate only by its true mapped-back
  length, isSolved-verified, strictly shorter than the incumbent.

## Hard floors

- No per-cube length regresses on any set. h1 and h2 vectors are
  preserved exactly; practice only improves.
- Two runs byte-identical. Deterministic; no clock budgeting.
- Every replacement mapped back, merged, independently verified.
- Peaks under 400 MB; slowest set ≤ ~28 s in this sandbox's court.
- The court bars in this checkout are the true floors:
  835,615 / 837,345 / 855,772. Trust them.

## Checks

Run from the repo root:

- `node court/run.mjs main.ts` — the full court: all three sets, bars
  below, practice repeated byte-identical. This is the gate.
- `taskset -c 0 node court/run.mjs main.ts` — the same court pinned to
  one CPU, the grader's shape. Report its slowest set too; the build
  is only done when that number sits well inside 60 s.

## Reporting

Success is 843,270 with h1/h2 untouched and walls inside the line.
If the tier is wired but the fish is not caught inside the budget,
report that plainly: what the tier cost, which lanes were served, and
what they measured. A bounded miss is useful; a silent one is not.
