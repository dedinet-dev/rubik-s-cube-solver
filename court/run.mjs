// The run-2 court runner: run a candidate solver on the five
// visible fresh-draw sets and score it exactly as the
// competition does.
//
//   node court/run.mjs [path-to-main.ts]
//
// Sets: fresh-a..fresh-d plus fresh-v1, a deep draw included so
// the floor problem is visible in the room (see
// briefs/run2-floor-round.md). Every set is a fresh drand draw
// from the competition's own generator — none of them is the
// set the final is graded on, and the sets that decide adoption
// are held out and drawn after builds freeze. These five are
// for building and measuring, nothing more.
//
// The first set is run twice: the competition requires two
// executions to be byte-identical, and so does this court.
//
// There are deliberately NO pass bars. The incumbent's measured
// line on these sets (this checkout's main.ts):
//   fresh-a 773,762   fresh-b 820,010   fresh-c 834,674
//   fresh-d 771,558   fresh-v1 759,114
// Report the distribution — per-set scores and lengths, mean
// and worst — not a verdict against a single number.
//
// Sandbox limits to respect: 60 s wall and 512 MB per set on
// one core. The court enforces the 60 s wall per set.

import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const solver = process.argv[2] ?? join(HERE, '..', 'main.ts');
const SETS = ['fresh-a', 'fresh-b', 'fresh-c', 'fresh-d', 'fresh-v1']
  .map((s) => join(HERE, 'sets', s));

const r = spawnSync('node', [join(HERE, 'court.mjs'), solver, ...SETS], { stdio: 'inherit' });
process.exit(r.status ?? 1);
