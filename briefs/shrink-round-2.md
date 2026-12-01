# Shrink round 2 — same solver, fewer bytes again

The build at this head is the round-1 shrink of the counted entry in
a live competition: 41,488 bytes, down from 153,852, with behavior
proven byte-identical to the build it shrank. It scores the practice
ceiling and holds both holdout sets. This round changes **nothing
it does** — only how many bytes it takes to say it. Features intact,
behavior frozen: the paired-lane tier, the global node accountant,
every view, every cap, and every payload the current build carries.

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

## Where the remaining bytes are

Round 1 already took the easy fat: names, formatting, dead code,
and a first Brotli packing of the WASM image and the move/facelet
definitions (the runnable decode check for those payloads lives in
README.md — extend it, never weaken it). What is left is dense.
Further wins have to come from *representation*, not deletion:

- Re-encoding the already-packed payloads into a denser form —
  a better codec, a shared dictionary, a smarter framing — if the
  decoded bytes stay exactly the bytes the current build decodes to.
- Generating a payload procedurally at startup instead of storing
  it, if what is generated is byte-equal to what is stored now and
  the startup cost stays inside the wall family above.
- Folding the remaining shell structure harder, where the folded
  form provably unfolds to the same program.

## Allowed levers

- Whitespace, comments, identifier renaming, formatting.
- Dead code removal — only what you can show is unreachable.
- Re-encoding embedded data (tables, packed constants, the round-1
  payloads) into a denser form, **if** the decoded bytes are exactly
  the bytes the current build decodes to. Ship a runnable check
  that decodes your form and compares it byte for byte, and report
  its result.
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

## Working discipline (learned in round 1)

- **Promote early, validate as you go.** A validated 30,000-byte
  build beats an unvalidated 20,000-byte candidate every time: the
  round-1 runner-up built a smaller candidate in a side directory
  and never promoted it, so it scored nothing. Keep `main.ts`
  itself as your best *proven* build at all times; experiment in a
  copy, promote only what has passed the full court and the diff.
- Save the base outputs first. Diff after every single change, not
  at the end — when a diff appears, the last change is the suspect.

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

Report: the final byte count of `main.ts` (the base is 41,488),
the court scores and walls, the one-CPU slowest set, the peak
memory, the byte-identical diff verdict, which levers you used, and
— for any re-encoded data — the decode-equality check and its
result. Smaller is better only when every line above holds; an
honest "this is as far as it shrinks without touching behavior" is
a complete result.
