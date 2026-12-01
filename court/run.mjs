// The court: run a candidate solver on three 10-cube sets and
// score it exactly as the competition does.
//
//   node court/run.mjs [path-to-main.ts]
//
// Sets: practice (the competition's public set) plus two
// holdout sets, h1 and h2, that the current entry was tuned
// against privately. The competition's final is graded on a
// fresh set drawn after entries close, so holdout strength is
// the real target and practice alone proves little.
//
// Practice is run twice: the competition requires two runs to
// be byte-identical, and so does this court.
//
// Bars (the current champion build's measured scores — no set
// may finish below them):
//   practice >= 843,270, h1 >= 837,345, h2 >= 855,772
// Exit code is 0 only when every bar is met. Practice sits at
// its known ceiling (16,17,16,15,17,16,16,17,17,17); the open
// fish is h1 — one shave anywhere on h1 (~+7-8k) passes
// practice's 843,270 (the gap is 5,925; h1's last incumbent
// at 18 is i001).
// Sandbox limits to respect:
// 60 s wall and 512 MB per set on one core; the court reports
// both and flags overruns, but does not fail on them (machines
// differ).

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pointsFor, setScore } from './score.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const candidate = resolve(process.argv[2] ?? join(HERE, '..', 'main.ts'));
const SETS = ['practice', 'h1', 'h2'];
const BAR = { practice: 843270, h1: 837345, h2: 855772 };
const TIMEOUT_MS = 240000;

function runOnce(setName) {
  return new Promise((resolveRun) => {
    const input = join(HERE, 'sets', setName, 'input');
    const out = join(tmpdir(), `court-${setName}-${process.pid}-${Date.now()}`);
    mkdirSync(out, { recursive: true });
    const t0 = Date.now();
    const child = spawn('node', [candidate], {
      env: { ...process.env, MAKEFUN_INPUT_DIR: input, MAKEFUN_OUTPUT_DIR: out },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let peakKb = 0;
    const poll = setInterval(() => {
      try {
        const status = readFileSync(`/proc/${child.pid}/status`, 'utf8');
        const m = /^VmHWM:\s*(\d+) kB/m.exec(status);
        if (m) peakKb = Math.max(peakKb, Number(m[1]));
      } catch { /* process gone */ }
    }, 50);
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += d; });
    const killer = setTimeout(() => child.kill('SIGKILL'), TIMEOUT_MS);
    child.on('error', (err) => {
      clearInterval(poll);
      clearTimeout(killer);
      resolveRun({ out, wall: (Date.now() - t0) / 1000, peakMb: peakKb / 1024, error: String(err) });
    });
    child.on('close', (code) => {
      clearInterval(poll);
      clearTimeout(killer);
      resolveRun({
        out,
        wall: (Date.now() - t0) / 1000,
        peakMb: peakKb / 1024,
        error: code === 0 ? null : `exit ${code}: ${stderr.slice(-400)}`,
      });
    });
  });
}

function scoreSet(setName, outDir) {
  const pars = JSON.parse(readFileSync(join(HERE, 'sets', setName, 'pars.json'), 'utf8'));
  const points = [];
  const lengths = [];
  const solutions = {};
  for (const id of Object.keys(pars).sort()) {
    const cube = readFileSync(join(HERE, 'sets', setName, 'input', id, 'cube.txt'), 'utf8');
    const solPath = join(outDir, id, 'solution.txt');
    const sol = existsSync(solPath) ? readFileSync(solPath, 'utf8') : '';
    solutions[id] = sol;
    const r = pointsFor(cube, pars[id], sol);
    points.push(r.points);
    lengths.push(r.valid ? r.moves : 'x');
  }
  return { score: setScore(points), lengths, solutions };
}

let allOk = true;
for (const setName of SETS) {
  const first = await runOnce(setName);
  if (first.error) {
    console.log(`${setName}: RUN FAILED (${first.error})`);
    allOk = false;
    continue;
  }
  const a = scoreSet(setName, first.out);
  let determinism = '';
  if (setName === 'practice') {
    const second = await runOnce(setName);
    if (second.error) {
      determinism = `, RUN 2 FAILED (${second.error})`;
      allOk = false;
    } else {
      const b = scoreSet(setName, second.out);
      const identical = Object.keys(a.solutions).every((id) => a.solutions[id] === b.solutions[id]);
      determinism = identical ? ', run 2 byte-identical' : ', RUN 2 DIFFERS (not deterministic)';
      if (!identical) allOk = false;
    }
    rmSync(second.out, { recursive: true, force: true });
  }
  const wallFlag = first.wall > 60 ? ' OVER-60s' : '';
  const memFlag = first.peakMb > 512 ? ' OVER-512MB' : '';
  console.log(
    `${setName}: ${a.score}  lengths ${a.lengths.join(',')}  wall ${first.wall.toFixed(1)}s${wallFlag}` +
    `  peak ${first.peakMb ? first.peakMb.toFixed(0) + ' MB' : 'n/a'}${memFlag}${determinism}`,
  );
  const bar = BAR[setName];
  const met = a.score >= bar;
  console.log(`  bar >= ${bar}: ${met ? 'met' : 'NOT MET'}`);
  if (!met) allOk = false;
  rmSync(first.out, { recursive: true, force: true });
}
console.log(allOk ? 'COURT: PASS' : 'COURT: FAIL');
process.exit(allOk ? 0 : 1);
