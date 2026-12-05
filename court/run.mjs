// The run-2 court runner, handicap round: run a candidate
// solver on the five visible fresh-draw sets and score it
// exactly as the competition does — under this checkout's
// HANDICAPPED court (30 s wall per set; see court.mjs and
// briefs/run2-handicap-round.md for why).
//
//   node court/run.mjs [path-to-main.ts]
//
// Sets: fresh-a..fresh-d plus fresh-v1, a deep draw included so
// the floor problem is visible in the room. Every set is a
// fresh drand draw from the competition's own generator — none
// of them is the set the final is graded on, and the sets that
// decide adoption are held out and never shipped in a checkout.
// These five are for building and measuring, nothing more.
//
// The first set is run twice: the competition requires two
// executions to be byte-identical, and so does this court.
//
// There are deliberately NO pass bars. Reference lines on
// these sets, measured at home on the grader-class box:
//   the fish incumbent (this checkout's main.ts):
//     fresh-a 773,762   fresh-b 820,010   fresh-c 834,674
//     fresh-d 771,558   fresh-v1 759,114
//   references/version-a.ts (the adopted retune and this
//   round's starting build; home walls 46.0-49.5 s per
//   set): 791,311 / 834,105 / 847,529 / 784,765 / 804,579
//     — the bar. It does not fit this handicapped court
//     (its arena walls were ~34 s). Holding its line
//     inside 30 s here, with margin, is the round's first
//     mission; see briefs/run2-handicap-round.md.
// Report the distribution — per-set scores and lengths, mean
// and worst — not a verdict against a single number.
//
// Sandbox limits to respect: the handicapped 30 s wall (which
// prices ~60 s on the grader's class) and 512 MB per set on
// one core. The court enforces the 30 s wall per set.

import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const solver = process.argv[2] ?? join(HERE, '..', 'main.ts');
const SETS = ['fresh-a', 'fresh-b', 'fresh-c', 'fresh-d', 'fresh-v1']
  .map((s) => join(HERE, 'sets', s));

const r = spawnSync('node', [join(HERE, 'court.mjs'), solver, ...SETS], { stdio: 'inherit' });
process.exit(r.status ?? 1);
