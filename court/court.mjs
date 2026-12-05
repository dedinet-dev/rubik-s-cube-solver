// Rubik court, run 2 — numbers, not bars.
//
//   node court.mjs <solverMain.ts> <setDir> [<setDir> ...]
//
// Each setDir holds input/<id>/cube.txt and pars.json ({id: par}).
// A set is run the way the grader runs it: one process, one wall
// for the whole set, MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR envs.
// The first set is run twice; outputs must be byte-identical.
// Scores use the competition formula via ./score.mjs (200 +
// 800*min(1, par/moves)^2 per solved cube, x1000 mean over the set).
//
// There is deliberately NO pass bar. The old court's bars were the
// layering machine's cousin: they made a rehearsed set the target.
// Fresh-draw sets are the verdict; report the distribution.
//
// ARENA HANDICAP — the ONE deliberate divergence of this checkout's
// court from the home court: WALL_MS below is 30,000, not 60,000.
// Measured speed ratio between the arena sandbox and the
// grader-class home box is ~2x (Version B's build: ~38 s per set in
// the arena vs 72-79 s at home; the fish incumbent on fresh-v1:
// 16.1 s in the arena vs 27.6 s at home). A build that fits 30 s
// under this handicapped court is therefore priced for ~60 s on
// the grader's hardware class. The home court keeps the true 60 s
// wall and is NOT handicapped; adoption is judged there, never
// here. See briefs/run2-handicap-round.md.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { pointsFor, setScore } from './score.mjs';

const [solverArg, ...setDirs] = process.argv.slice(2);
if (!solverArg || setDirs.length === 0) { console.error('usage: node court.mjs <solver> <setDir> [...]'); process.exit(2); }
const solver = resolve(solverArg);
const WALL_MS = 30_000; // ARENA HANDICAP (home court: 60_000) — see header.

function runOnce(input) {
  return new Promise((res) => {
    const out = join(tmpdir(), `rubik2-court-${process.pid}-${Date.now()}`);
    mkdirSync(out, { recursive: true });
    const t0 = Date.now();
    const child = spawn('node', [solver], { env: { ...process.env, MAKEFUN_INPUT_DIR: input, MAKEFUN_OUTPUT_DIR: out }, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += d; });
    let killed = false;
    const killer = setTimeout(() => { killed = true; child.kill('SIGKILL'); }, WALL_MS);
    child.on('error', (e) => { clearTimeout(killer); res({ out, wall: (Date.now() - t0) / 1000, killed, error: String(e) }); });
    child.on('close', (code) => { clearTimeout(killer); res({ out, wall: (Date.now() - t0) / 1000, killed, error: code === 0 ? null : `exit ${code}: ${stderr.slice(-300)}` }); });
  });
}

function scoreSet(setDir, outDir) {
  const pars = JSON.parse(readFileSync(join(setDir, 'pars.json'), 'utf8'));
  const points = [], lengths = [], sols = {};
  for (const id of Object.keys(pars).sort()) {
    const cube = readFileSync(join(setDir, 'input', id, 'cube.txt'), 'utf8');
    const p = join(outDir, id, 'solution.txt');
    const sol = existsSync(p) ? readFileSync(p, 'utf8') : '';
    sols[id] = sol;
    const r = pointsFor(cube, pars[id], sol);
    points.push(r.points);
    lengths.push(r.valid ? r.moves : 'x');
  }
  return { score: setScore(points), lengths, sols };
}

console.log(`court: ${basename(solver)}  wall/set 30s (ARENA HANDICAP; home wall 60s)`);
let totMin = Infinity, totSum = 0;
for (let si = 0; si < setDirs.length; si++) {
  const setDir = resolve(setDirs[si]);
  const name = basename(setDir);
  const r = await runOnce(join(setDir, 'input'));
  if (r.error) { console.log(`  ${name}: RUN FAILED ${r.error}`); process.exitCode = 1; continue; }
  const a = scoreSet(setDir, r.out);
  let det = '';
  if (si === 0) {
    const r2 = await runOnce(join(setDir, 'input'));
    if (r2.error) {
      det = `, DETERMINISM FAILED: repeat run failed (${r2.error})`;
      process.exitCode = 1;
    } else {
      const b = scoreSet(setDir, r2.out);
      if (JSON.stringify(a.sols) === JSON.stringify(b.sols)) {
        det = ', determinism OK';
      } else {
        det = ', DETERMINISM FAILED';
        process.exitCode = 1;
      }
    }
    rmSync(r2.out, { recursive: true, force: true });
  }
  console.log(`  ${name}: ${a.score.toLocaleString('en-US')}  lengths ${a.lengths.join(',')}  wall ${r.wall.toFixed(1)}s${r.killed ? ' KILLED' : ''}${det}`);
  totMin = Math.min(totMin, a.score); totSum += a.score;
  rmSync(r.out, { recursive: true, force: true });
}
if (setDirs.length > 1) console.log(`  mean ${Math.round(totSum / setDirs.length).toLocaleString('en-US')}  worst ${totMin.toLocaleString('en-US')}`);
