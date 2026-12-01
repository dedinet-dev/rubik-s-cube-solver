# Round 3 brief: the 48-view sweep

## Where the frontier stands

main.ts is the round-2 winner's build (GPT-6.1 Sol): the inherited schedule
(~85M charged nodes) + a 48-lane prefix lottery deep lane (24M pool, 500k
caps, target = incumbent − 2) + a pre-turn lottery tier family (one shared
24M pool: ≤12M target-16 hunts, ≤3M two-ended one-move shaves, remainder
two-left-turn one-move shaves; 50k lane caps; round-robin one lane per cube).

Court bars (this repo's court/run.mjs): practice 835,615 / h1 837,345 /
h2 841,123. Every cube's incumbent length is in the court output. No cube
may regress; the two runs must stay byte-identical; the whole set must stay
inside the sandbox limits (60 s wall, 512 MB, 1 CPU — a run past the wall
scores NOTHING, so node budgets, never clocks, ration the work).

## The open thread: 42 views nobody searches

Every search phase in this lineage looks at a cube through only 6 views
(state.variants). state.allViews holds all 48, and they are built anyway.
An independent measurement pass over the previous frontier (Gemini 4
Carbon's arena probes, home-verified arithmetic) found real improvements
sitting in the unsearched views, on incumbents the current build did NOT
change — so all three should still be live:

- practice i009, incumbent 18 → a 17 exists via a PAIRED lane:
  allViews[28], pre-move 6 with pair family 2, the engine's alt sibling
  (move 8) is the one used, phase-1 bound 10, 1,413,347 nodes. Only 4
  hitting lanes exist (views 28 / 16 / 8 / 4 at 1.41M / 1.49M / 1.66M /
  1.74M nodes). Worth +7,655 on practice.
- h2 i005, incumbent 17 → a 16 exists via a PLAIN search of allViews[34]
  (p1 = 9), 337,017 nodes, no pre-move at all. Worth +7,030 on h2.
- h2 i004, incumbent 18 → a 17 exists via a PLAIN search of allViews[16]
  (p1 = 10), 211,890 nodes. Worth +7,655 on h2.

Also measured, for calibration: h1 i006's 16 has 8 hitting paired lanes
across the 48 views (cheapest 430,205 nodes, view 43) — the current build
already reaches 16 there by another road. h1 i001 (18) and h2 i006 (18)
resisted every lane shape tried (plain-48 at 2M caps, paired at 400k–2M,
two-pre-move top-120 at 150k): treat them as deep or absent, not promised.

## The pair mechanism

wasmEngine.tryTotal already accepts a 5th argument, pair (1–4): the side
half-turn families [4, 7, 13, 16] pair the quarter turns [3, 6, 12, 15]
with their +2 siblings, and one paired search tree covers BOTH first
moves; the engine reports which sibling was used via its alt output. The
top-level tryTotal wrapper does not forward pair or surface alt today —
wiring that through (defaulting pair = 0 so every existing call is
unchanged) is part of the task. A paired lane's candidate is the returned
moves followed by (alt ? m + 2 : m), mapped back through the view and
merged, exactly as the existing prefix lanes reconstruct theirs. Every
candidate must be verified (isSolved on the original cube) and adopted
only if strictly shorter — the pair machinery has bitten before: a raw
partner length is not a solution to the original cube until the mapped,
merged candidate verifies.

## Layer economics (measured, independent lane)

A 400k-node cap buys phase-1 layers ≤ 13; clearing layer 13 costs ~2.5M
nodes. The 50k caps in the pre-turn tiers only work because the pre-turns
relocate the split into shallow water. Size any new lane caps from the
census above (212k / 337k / 430k / 1.41M), not from habit, and bound the
whole new phase with one shared pool, served round-robin across eligible
cubes so a failed hunt on one cube cannot starve the others (that failure
mode was measured in round 2's first drafts — do not reintroduce it).

## Mission

Add a general all-view sweep — plain lanes, paired lanes, or a measured
mix — that hunts one-move shaves (and deeper targets where the economics
argue for them) across all 48 views, inside a hard shared node budget.
Fund it honestly: total charged nodes may grow only if the wall stays
safe, or trim a phase whose spend is provably re-walking proven ground.
Success = the court passes with the three census finds reproduced (or
beaten by other finds of equal value), no cube regressed, run 2
byte-identical, peak ≤ 512 MB.

## Dead ends — do not re-walk

- Lowering DEEPLANE_MIN_TARGET 17 → 16 in the existing deep lane:
  measured twice, independently, identical totals — the 24M pool exhausts
  with zero finds on all three sets.
- Two-pre-move lanes at 150k caps: nothing, everywhere they were tried.
- Any per-cube uncapped allowance: the pool is shared or the wall dies.

## Hard rules

Deterministic only (budgets and fixed orders, no clocks, no randomness).
No cube-specific data, no stored solutions, no answer tables. No new
dependencies. Change main.ts only. The court is the judge: bars met or
beaten, byte-identical repeat, and report charged nodes per phase
(RUBIK_NODE_REPORT=1) so the spend is auditable.
