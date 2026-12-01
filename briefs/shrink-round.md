# Shrink round — same solver, fewer bytes

The build at this head (the fish build) is the counted entry in a
live competition. It scores the practice ceiling and holds both
holdout sets. This round changes **nothing it does** — only how many
bytes it takes to say it. Features intact, behavior frozen: the
paired-lane tier, the global node accountant, every view, every cap.

## The bar

- Scores exactly **843,270 / 837,345 / 855,772** (practice / h1 / h2)
  in the court below — equal to the base build, never above, never
  below.
- Stronger than the scores: **byte-identical output**. Before you
  change anything, save the unmodified build's complete output on
  all three sets. After every change, run yours and diff the full
  outputs. They must match byte for byte — same solutions, same
  order, same everything. A build that merely re-scores the bars
  with different solutions has changed behavior and fails this round.
- Walls and peaks inside the base's family: slowest set ≤ ~28 s in
  this sandbox's court, peaks under 400 MB. A shrink that buys bytes
  with startup time or memory is a trade, not a win — report it as
  one if you make it.

## Allowed levers

- Whitespace, comments, identifier renaming, formatting.
- Dead code removal — only what you can show is unreachable.
- Re-encoding embedded data (tables, packed constants) into a denser
  form, **if** the decoded bytes are exactly the original bytes.
  Ship a runnable check that decodes your form and compares it
  against the original data byte for byte, and report its result.
- String packing of the same flavour: what unfolds at runtime must
  be exactly what was there before.

## Forbidden

- Any change to search order, budgets, caps, pruning, move ordering,
  tie-breaking, lane allocation — anything that can alter which
  solution is found, how long it takes to find it, or how much
  memory it uses beyond noise.
- Recognising inputs, stored answers, per-instance behaviour of any
  kind. The program must remain a general solver.
- New dependencies, extra files in the deliverable, a different
  entry shape: `main.ts` at the repo root, run as the court runs it.

## Checks

Run from the repo root:

- `node court/run.mjs main.ts` — the full court: all three sets,
  practice repeated byte-identical. This is the gate.
- `taskset -c 0 node court/run.mjs main.ts` — the same court pinned
  to one CPU, the grader's shape. Report its slowest set too; the
  build is only done when that number sits well inside 60 s.
- Your own diff: base output vs your output, all three sets, byte
  for byte. Report the verdict, not a summary of it.

## Reporting

Report: the final byte count of `main.ts` (the base is 153,852),
the court scores and walls, the one-CPU slowest set, the peak
memory, the byte-identical diff verdict, which levers you used, and
— for any re-encoded data — the decode-equality check and its
result. Smaller is better only when every line above holds; an
honest "this is as far as it shrinks without touching behavior" is
a complete result.
