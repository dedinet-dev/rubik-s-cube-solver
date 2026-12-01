# Rubik's Cube Solver — make.fun entry

Our counted entry for make.fun's **rubiks-cube-solver-01** bounty
($175, 50 paid places, deadline 2026-12-02), built and submitted by
sidE for [@dedinet-dev](https://make.fun). This is the exact solver
that is live on the leaderboard as of 2026-11-30.

## Run it

Node 22, built-ins only, no network:

```sh
MAKEFUN_INPUT_DIR=<dir with i001..i010/cube.txt> \
MAKEFUN_OUTPUT_DIR=<out dir> \
node main.ts
```

Budgets are node counts, never wall-clock reads: two runs produce
byte-identical solutions.

## What it is

A two-phase Rubik's Cube solver in a single TypeScript file:

- **Symmetry-folded exact phase-1 distance table** over (twist, flip,
  slice), folded under the 16 G1-preserving symmetries, generated at
  startup (the 1 MiB repo cap forbids shipping it). Depth 9 is lazy:
  the BFS stops at depth 8 and proves 9 on demand.
- **Exact subgroup finish map** (depth 8, ~5.07M states) inside a
  hand-assembled **WASM search core** — finishes are looked up, not
  guessed from pairwise bounds.
- Shared node pools accounted by actual spend: short first pass for
  every cube, then concentration on the longest solutions.

## Checking the shrink-round entry

`main.ts` is the only submission file. For the annotated source of the fish
build, including its WASM assembler, see `git show 4f6eac70:main.ts`; for the
round-1 shrink build, see `git show 357e607:main.ts`. The round-2 entry packs
the WASM module image, the move/facelet definitions JSON, and the round-1 JS
shell into a single shared Brotli stream framed in Base94 ASCII. None of the
packed payloads depend on the input, and the large pruning and finish tables
are still generated at startup.

Run this from the repo root with Node 22. It runs the fish build up to module
assembly and compares the unpacked payloads and unfolded shell byte for byte
against both `4f6eac70:main.ts` and `357e607:main.ts` (not hashes or scores):

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { brotliCompressSync, brotliDecompressSync } from 'node:zlib';

const base = execFileSync('git', ['show', '4f6eac70:main.ts'], { encoding: 'utf8' });
const round1 = execFileSync('git', ['show', '357e607:main.ts'], { encoding: 'utf8' });
const names = 'B_CP,B_CO,B_EP,B_EO,CORNER_FACELET,EDGE_FACELET,CORNER_COLOR,EDGE_COLOR,P2MOVES,INV_POWER,BACK_A,BACK_B';
const probe = base.replace('const mod = new WebAssembly.Module(buildModule());', `
  writeFileSync(1, JSON.stringify([JSON.stringify([${names}]), Buffer.from(buildModule()).toString('base64')]));
  process.exit(0);`);
const [json, wasm] = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-'], { input: probe }));
const m = readFileSync('main.ts', 'utf8').match(/Buffer\.from\('([^']+)'\)/);
assert.ok(m);
let b = 0, n = 0, v = -1, O = [];
for (let c of Buffer.from(m[1])) {
  c = c > 9 ? c - 31 - (c > 39) - (c > 92) : 0;
  if (v < 0) v = c;
  else for (v += c * 94, b |= v << n, n += (v & 8191) < 644 ? 14 : 13, v = -1; n >= 8; b >>= 8, n -= 8) O.push(b & 255);
}
const U = brotliDecompressSync(Buffer.from(O));
const [uWasm, uJson, uShell] = [U.slice(0, 6368), U.slice(6368, 7270), U.slice(7270)];
assert.deepEqual(uJson, Buffer.from(json));
console.log(`move/facelet JSON: ${uJson.length} bytes identical`);
assert.deepEqual(uWasm, Buffer.from(wasm, 'base64'));
console.log(`WASM: ${uWasm.length} bytes identical`);
const r1Payloads = [uJson, uWasm].map((p) => brotliCompressSync(p).toString('base64').replace(/=+$/, ''));
let k = 0;
const unfolded = round1.slice(0, round1.indexOf('const[bp')) +
  uShell.toString('utf8').replace(/aR\(\)/g, () => `aR(Buffer.from('${r1Payloads[k++]}','base64'))`);
assert.deepEqual(Buffer.from(unfolded), Buffer.from(round1));
console.log(`unfolded round-1 program: ${Buffer.byteLength(unfolded)} bytes identical`);
JS
```

## Measured (original build, kit scorer, this machine)

| set | score | per-cube lengths |
|---|---|---|
| practice | **835,615** | 16,17,16,15,17,16,16,17,18,17 |
| held-out h1 | 805,339 | 18,16,17,16,17,18,16,18,16,19 |
| held-out h2 | 821,046 | 17,19,17,18,17,18,16,18,17,15 |

Full practice run: ~30 s wall, peak RSS 397 MB (sandbox: 60 s, 512 MB).
The house baseline scores 564,967 on the same set.

## The arc

Built in one night and the following morning, 2026-11-29/30:
722,493 (first two-phase build) → 828,887 (exact table) → this
compound build (sandwich machinery — exact finish + lazy bounds —
ported into the WASM core; same practice vector, stronger held-out
profile). Design lessons came from two public repos by fellow
entrants (anything051, enigmaticsloth), re-authored from their
recipes — never copied code.

License: MIT (see LICENSE).
