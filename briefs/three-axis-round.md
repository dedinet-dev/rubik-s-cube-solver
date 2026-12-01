# Three-axis round: a stronger bound, tested honestly

## Where the build stands

main.ts is the fish build, in readable source form (the counted
entry, "Cardinal Locus"): a global 50M charged-node cap per set
under a grant() accountant, plus the paired-lane tier. Frontier,
court-measured:

- practice 843,270 — lengths 16,17,16,15,17,16,16,17,17,17
  (that set's known ceiling; closed)
- h1 837,345 — lengths 18,16,17,16,17,16,16,17,16,17
- h2 855,772 — lengths 17,17,17,17,16,18,16,17,17,15

The h1 map, as currently proven — not folklore:

- i002, i004, i006, i009 (16 moves, par 14): **proven optimal**.
  Exhaustive search ruled out 15 or fewer; replay-confirmed.
- i007 (16, par 16): sits at par. Full points; nothing to gain.
- i003, i005, i008, i010 (17, par 15): **unsettled**. 768 paired
  searches across these four all hit their budgets — no 16
  found, and 17 NOT proven optimal. Each 16 is worth +8,029.
- i001 (18, par 16): resisted every lane shape tried. A 17
  would be +7,655.

837,345 is the best verified h1 score. It is not a proven
ceiling.

## The mission

This round is an **experiment**, not a production change:
implement the three-axis bound described below in the exact
search, and A/B it — same search, rule off vs rule on — on
**h1 i003** at depth 16. Report numbers, not adjectives.

### The rule

Every search in this build commits to one axis (its view).
Inside that search, pruning consults only that axis's exact
phase-1 distance: `p1Exact` over the view-frame (twist, flip,
slice), seeded by the max of the three pairwise tables. The
other two axes' distances are never asked inside the search;
they only get their turn as separate view-searches.

The stronger rule: at a search node, also compute the
position's exact phase-1 distance in the **other two axis
frames** — conjugate the position, as the build already does
for the 48 `allViews` at lane roots — and prune with

  h = max(d_own, d_axis2, d_axis3)

killing any branch where h exceeds the remaining depth.

**Admissibility (the proof the implementation must honor):**
for any axis A, the solved state lies in G1_A, so every
solution of length L reaches a G1_A state within L moves;
hence d_A(position) ≤ L for *every* axis, and the max of the
three is still ≤ L. Pruning on the max can never kill a
solution. The **sum is forbidden**: one turn can advance
several axes at once, so the sum can exceed L and would
murder branches containing real solutions.

**Implementation honesty:** the phase-1 DFS carries only its
own axis's coordinates, so cross-axis distances are not free.
State exactly where the extra bounds are evaluated (every
node, bounded depths, lane roots) and how the position is
obtained in the other frames (tracked state, conjugated
coordinates, replay). Where the rule is evaluated is part of
the experiment — a root-only application and a per-node
application are different measurements, and the report must
say which one was measured.

### The experiment

- Subject: h1 i003 (`court/sets/h1/input/i003/cube.txt`),
  incumbent 17, par 15, **exact search at depth 16** —
  complete to that depth: the outcome is *found*, *proof*
  (exhausted), or *budget* (inconclusive). The 768 budget-hit
  sweeps already on record are what "inconclusive" looks like;
  do not add another one and call it a result.
- Arms: rule OFF vs rule ON, identical search, identical move
  ordering, identical budget accounting. The only difference
  is the rule.
- Report per arm: **nodes expanded** (the primary metric —
  machine-independent), **wall seconds** (same machine, same
  conditions), and the outcome.
- The purse: this is an offline measurement, so the 50M
  production cap does not bind it — but the purse must be
  stated, identical for both arms, and large enough to give
  the search its chance. A *budget* outcome must be reported
  as inconclusive, with the purse named.
- Determinism: re-running an arm reproduces its node count
  exactly.
- If i003 resolves decisively and time remains, i005 is the
  replication subject, same protocol.

### What counts as a result

Any one of these settles something real:

- A **verified 16 for i003** (mapped back, isSolved on the
  original cube): +8,029-class headroom, established.
- **Exhaustion at depth 16** in either arm: i003's 17 is
  optimal, proven.
- A **decisive node reduction** at equal outcome: the rule
  earns a production-wiring round.
- A **wash, or a wall loss despite fewer nodes** (extra
  lookups cost more than the pruning saves): the rule dies
  here, cheaply, with numbers.

Wall warning, stated plainly: this sandbox runs ~1.6× faster
than the grader class of machine. Nodes are the trustworthy
metric; any wall win must survive re-measurement elsewhere
before it is believed.

## Hard floors (only if you also wire the rule into main.ts)

A wired variant is a bonus, never this round's deliverable,
and it ships only if the experiment is decisive AND:

- Full court bars held: 843,270 / 837,345 / 855,772, with no
  per-cube length regression on any set.
- The 50M charged-node cap per set is never raised.
- Two runs byte-identical. Deterministic; no clock budgeting.
- Peaks under 400 MB; slowest set ≤ ~28 s in this sandbox's
  court, one-CPU court reported as well.

## Checks

- Your experiment's run command: you define it, and you must
  document it **verbatim** in your report — how i003 is fed
  to the search, how the rule is toggled, what purse is set.
- If main.ts changed: `node court/run.mjs main.ts` (the gate)
  and `taskset -c 0 node court/run.mjs main.ts` (one CPU, the
  grader's shape; report its slowest set).

## Reporting

The A/B table (nodes, wall, outcome per arm), the rule as
implemented — evaluation points, conjugation method, and the
admissibility argument in your own words — and, if a 16 was
found, the solution with its verification. A bounded or
inconclusive result reported plainly, purse named, is useful.
A confident summary the numbers don't support is not.
