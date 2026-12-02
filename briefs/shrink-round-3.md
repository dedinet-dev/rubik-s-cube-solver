# Shrink round 3: under ten thousand bytes

## Where the build stands

The counted entry is the fish build ("Cardinal Locus",
practice 843,270 / h1 837,345 / h2 855,772, counted size
155,307). Its packed descendant **Force_last** — round 2's
shrink, banked and staged as the probe — is an 18,197-byte
main.ts scoring identically on all three sets. This
competition's kit requires no transcripts (verified by
running its own check on the staged entry: ok, zero
failures), so the packed form is a legal entry form here.

Force_last's anatomy, measured at home:

- 435-byte loader header
- one Base94 string carrying a single Brotli stream
  (lgwin=16, q11) over the union of:
  - the WASM engine image — 6,368 bytes
  - the move/facelet JSON — 902 bytes
  - the round-1 shell program — 37,706 bytes
  - union raw: 44,976 → stream 14,516 → Base94 17,762

Two facts shape the round: the **Base94 tax is ×1.224** on
every stream byte, and the **shell is 84% of the raw union**.
The payloads are already floors; the shell's code is where
the bytes live.

## The mission

Take Force_last **under 10,000 bytes** of program files,
scores unmoved. Force_last's text is in this repo's history
at `git show 9cc3a5e:main.ts`; the round-1 shell it packs is
at `git show 357e607:main.ts`. (The repo's current main.ts
is the readable fish build — do not golf that; this round
starts from the packed form.)

The arithmetic of the bar: keeping the Base94 form, the
stream must fall from 14,516 to roughly **7,800 bytes** —
which means the shell's raw text must shrink by roughly
half before packing. A raw-bytes sibling data file avoids
the Base94 tax entirely and is permitted (every file in
the entry counts toward its size; the entrypoint stays
main.ts). Golf the shell, re-pack, restructure the storage
— any method that meets the invariants below.

## Invariants

- The **WASM image (6,368 B)** and the **JSON payload
  (902 B)**, as decoded from Force_last, stay
  **byte-identical**. Decode Force_last, hash both payloads
  before you start, hold those hashes constant in your
  variant, and report them.
- Search behaviour is unchanged in effect: the 50M
  charged-node cap, the lane structure, the accountant —
  the golfed shell must be the same program in smaller
  clothes, not a leaner solver.
- Deterministic: two runs byte-identical, no clock
  budgeting, no randomness.

## Hard floors

- Full court bars held: **843,270 / 837,345 / 855,772**,
  with no per-cube length regression on any set.
- Peaks under 400 MB; slowest set ≤ ~28 s in this
  sandbox's court, one-CPU court reported as well.
- Program files total **< 10,000 bytes**. A result between
  10,000 and 18,197 that passes the court is a frontier
  improvement — report it with its exact size — but it
  does not meet this round's bar, and the report must say
  so plainly.

## Checks

- `node court/run.mjs main.ts` (the gate) and
  `taskset -c 0 node court/run.mjs main.ts` (one CPU, the
  grader's shape; report its slowest set).
- The payload hashes, before and after.
- The size: byte counts of every program file you ship.

## Reporting

The final size, the new packing anatomy (raw sizes, stream
size, encoding, loader size), the payload hashes, and the
court output. If the bar is missed, the smallest size you
achieved and where the remaining bytes sit. A confident
summary the numbers don't support is not.
