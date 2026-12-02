# Shrink round 4 — sub-10K, in text, with the ghosts' numbers as the map

Repo: dedinet-dev/rubik-s-cube-solver. Base: the repo's main.ts (the fish
build) stays untouched as the reference. Your deliverable is a shrunk
program, promoted into this repo, that reproduces the fish build's
behaviour exactly at the smallest total size you can reach.

Force_last — the current banked frontier, 18,197 bytes — is at
`git show 9cc3a5e:main.ts`: one unified Brotli stream (lgwin=16, q11) over
WASM 6,368 B + JSON 902 B + the round-1 shell (at `git show 357e607:main.ts`),
Base94-encoded behind a 435 B header. Beat it.

## Hard validity conditions — a result violating any of these is void

1. **TEXT-ONLY DELIVERABLE.** The whole program ships as text files
   (main.ts and any text siblings). NO binary files. This arena's patch
   export silently drops binary files, which destroyed round 3's winning
   build (12,690 B, unrecoverable). Pack the Brotli stream as Base94 text
   inside main.ts, the way Force_last does.
2. **PER-CUBE EXACTNESS.** The court compares per-cube solution-length
   vectors on all three sets against the fish build, not just totals.
   Identical totals with any single-cube regression FAIL. (A round-3 build
   regressed h1 i009 from a proven-optimal 16 to 17 under identical
   totals — the score caps hide it; the vectors do not.)
3. **PROMOTE AS YOU GO.** Commit every court-passing state into the repo
   immediately. Work left only in /tmp or uncommitted died with its
   sandbox in round 3. An uncommitted result does not exist.

## What round 3 proved (the code is lost; the numbers are the map)

- A validated golf reached shell **30,050 B raw** (Brotli stream 12,388 B
  in raw-binary form; in text form expect a ~15.6K total). Safe,
  disciplined, court-clean.
- A deeper restructuring reached shell **16,535 B raw** (union 23,805 B,
  Brotli stream 9,797 B) — the headroom is real — but it carried the i009
  regression above. Depth without vector discipline is worthless here.
- In text form, sub-10,000 total needs the Brotli stream at ~7,800 B,
  i.e. shell raw near 13–14K at observed ratios. That is the stretch
  target. A courted, vector-exact, text-only result between 10,000 and
  18,197 is a frontier improvement and must be reported as such, with its
  anatomy — not dressed up as a bar-clear.

## Invariants

- The decoded WASM (6,368 B, sha256
  2361946987428d8ef02932b842b12f6f642b8f4b75ca0b2da697e105bafb9497) and
  JSON (902 B, sha256
  b44b9d48bbf09b82b2412b927bc07446030e1420a44dede388b6c027e44f18df) must
  be byte-identical to Force_last's payloads. Report both hashes from
  your decoded build.
- Search behaviour unchanged in effect; output deterministic.

## The gate

`node court/run.mjs main.ts` — totals 843,270 / 837,345 / 855,772, exact
per-cube vectors on all three sets, run 2 byte-identical, peak RSS under
400 MB, slowest set at or under ~28 s on this sandbox.

Report: final total size, the anatomy (loader + stream + payload sizes),
both payload hashes, and the full court output.
