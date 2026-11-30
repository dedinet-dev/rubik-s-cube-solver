# The court

A self-contained scorer for this solver, so a change can be
measured before it is believed.

    node court/run.mjs [path-to-main.ts]

It runs the candidate on three 10-cube sets — `practice` (the
competition's public set) and two holdouts, `h1` and `h2` —
twice on practice (the competition requires two runs to be
byte-identical), and prints each set's score, solution lengths,
wall time and peak memory.

Scoring is the competition's published formula, implemented in
`score.mjs` from the cube's geometry: a solved cube earns
`200 + 800 * min(1, par / moves)^2` points, where par is the
scramble's length less two; an unsolved or malformed answer
earns 0. A set score is 100 x the sum over its ten cubes.

## The bars

These are the current entry's measured scores, and the final
is graded on a fresh set drawn after entries close — so the
holdouts are the point, and practice alone proves little.

| set      | bar        |
|----------|------------|
| practice | >= 835,615 |
| h1       | >= 805,339 |
| h2       | >= 821,046 |

Stretch on practice: **843,270**, the best known vector
(16,17,16,15,17,16,16,17,17,17). Sandbox limits per set:
60 s wall, 512 MB, one core.

Calibration: the current `main.ts` (the champion build)
reproduces the table above exactly under this court, verified
on two independent machines. The earlier build's h2 reading
moved between 806,128 and 814,567 with machine load — search
budgets can be load-sensitive, so treat the bars as floors and
re-run before judging a near miss. A program emitting the best
known practice vector scores exactly 843,270 on practice (and
~0 on the holdouts — a practice answer book is not a solver).

Do not modify anything under `court/` when proposing a change
to the solver; the court is the referee, not a player.
