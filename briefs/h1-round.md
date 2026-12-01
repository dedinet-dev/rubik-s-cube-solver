# h1 round: one shave on h1

## Where the build stands

main.ts is the fish build, in readable source form (this is the
counted entry, "Cardinal Locus"): the lean flagship's global 50M
charged-node cap per set — enforced by a grant() accountant that
every phase draws from, first solutions included — plus the
paired-lane tier wired in the fish round. Frontier, re-measured
with this checkout's court on the staging machine:

- practice 843,270 — lengths 16,17,16,15,17,16,16,17,17,17
- h1 837,345 — lengths 18,16,17,16,17,16,16,17,16,17
- h2 855,772 — lengths 17,17,17,17,16,18,16,17,17,15

Walls 24.8 / 25.1 / 27.5 s, peaks ~337 MB, practice run 2
byte-identical. The grader (1 CPU, 512 MB, 60 s hard wall) is
~1.6× slower than this sandbox class, and an un-capped ancestor
of this build TIMED OUT there. Wall discipline is survival: the
50M cap is the contract, not a suggestion.

Practice is closed: 843,270 is that set's known ceiling — over
200 entries tie there and the exact tables leave nothing more.
Do not spend a single node trying to improve it.

## The mission

**Find one shave on h1.** h1 trails practice by 5,925 points,
and every single −1 on h1 is worth more than the gap (priced
from the court's pars, 200 + 800·min(1, par/moves)² per cube):

- i001 18→17 (par 16): +7,655 — the last 18 standing on h1
- any 17→16 (i003, i005, i008, i010; par 15): +8,029 each
- any 16→15 (i002, i004, i006, i009; par 14): +8,439 each
- i001 18→16 would be +16,790, if it exists

Any one of these takes h1 past practice's 843,270. But the
deliverable is a **general mechanism**, not an h1 trick: the
final is graded on a fresh set drawn 2026-12-02, so a lane or
schedule that finds shaves *by construction* is the prize. No
cube names, no per-set tuning, no hardcoded solutions in the
code — a build that only shaves h1 by name scores zero where
it counts.

## The hunting ground

Every find this campaign made was cheap once someone looked in
the right place — the searches were never too weak, the map
was too expensive:

- practice i009's 17 (the fish): a **paired lane** — allViews[28],
  pre-move 6, pair family 2, 1,413,347 nodes. Plain lanes at
  every view found nothing at 2M caps. Only 4 hitting lanes
  exist (views 28 / 16 / 8 / 4).
- h2 i005's 16: plain lane, view 34, 337k nodes.
- h2 i004's 17: plain lane, view 16, 212k nodes.
- h1 i006's 16 (already in this build) has 8 hitting paired
  lanes, cheapest 430,205 nodes at view 43.

Production serves only **6 of the 48 views** (symmetry class
representatives). The full 48-view census at 2M caps per lane
(~96M nodes per cube-target) is how the finds above were
*located* — but that census **died mid-run, and its completed
coverage was practice and h2**. Whether h1's cubes ever got
their full paired-lane census, nobody can honestly say. That
unfinished sweep is the water this round fishes.

Known dry hole, stated plainly: **h1 i001 (18, par 16) has
resisted every lane shape tried so far.** It is the fattest
target and the hardest. The 17s and 16s around it have never
had a dedicated hunt at all.

## The pair mechanism (already wired — use it, respect it)

- `wasmEngine.tryTotal` accepts a 5th argument `pair` (1–4):
  quarter turns [3, 6, 12, 15] are paired with their +2 siblings
  via half-turn families [4, 7, 13, 16]. The engine reports the
  sibling actually used via `ex.alt`; the top-level `tryTotal`
  wrapper forwards pair/alt (default pair = 0).
- **Price trap:** a paired search returning raw length L is NOT
  a solution of length L — the pairing half-turn must be
  appended, so the true length is L+1. An earlier campaign's
  "17 for i009" died on exactly this. Accept a candidate only
  by its true mapped-back length, isSolved-verified, strictly
  shorter than the incumbent.

## Hard floors

- No per-cube length regresses on any set. Practice's vector
  is preserved exactly; h2's vector may only improve; h1 only
  improves.
- The 50M charged-node cap per set is never raised. Fund new
  lanes by reallocating from lanes that measure dry.
- Two runs byte-identical. Deterministic; no clock budgeting,
  no randomness.
- Every replacement mapped back, merged, independently
  verified (isSolved on the original cube).
- Peaks under 400 MB; slowest set ≤ ~28 s in this sandbox's
  court.
- The court bars in this checkout are the true floors:
  843,270 / 837,345 / 855,772. Trust them.

## Checks

Run from the repo root:

- `node court/run.mjs main.ts` — the full court: all three
  sets, bars above, practice repeated byte-identical. This is
  the gate.
- `taskset -c 0 node court/run.mjs main.ts` — the same court
  pinned to one CPU, the grader's shape. Report its slowest
  set too; the build is only done when that number sits well
  inside 60 s.

## Reporting

Success is h1 above 837,345 with practice and h2 untouched and
walls inside the line. Report the new h1 vector, which lane
caught the shave (view, pre-move, pair family, nodes spent),
and what the mechanism costs the other sets in budget.

If the sweep is wired but no shave is caught inside the budget,
report that plainly: which lanes were served on which h1 cubes,
what they cost, and the best lengths seen. A bounded miss is
useful; a silent one is not.
