// Regression test: the court must reject a candidate whose second
// practice run fails (nonzero exit) even when its outputs are
// byte-identical to the first run's. Before the run-2 error check
// existed in court/run.mjs, such a candidate got COURT: PASS.
//
// Run with: node --test test/court-repeat.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('court rejects a failed second practice run with identical output', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'court-repeat-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const file of ['run.mjs', 'score.mjs']) {
    copyFileSync(new URL(`../court/${file}`, import.meta.url), join(root, file));
  }
  const solved = [...'URFDLB'].map((face) => face.repeat(9)).join('');
  for (const set of ['practice', 'h1', 'h2']) {
    const dir = join(root, 'sets', set);
    const pars = {};
    for (let i = 1; i <= 10; i++) {
      const id = `i${String(i).padStart(3, '0')}`;
      const cubeDir = join(dir, 'input', id);
      mkdirSync(cubeDir, { recursive: true });
      writeFileSync(join(cubeDir, 'cube.txt'), solved);
      pars[id] = 1;
    }
    writeFileSync(join(dir, 'pars.json'), JSON.stringify(pars));
  }
  const candidate = join(root, 'candidate.mjs');
  writeFileSync(candidate, `
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, basename, join } from 'node:path';
const { MAKEFUN_INPUT_DIR: input, MAKEFUN_OUTPUT_DIR: output } = process.env;
for (const id of readdirSync(input)) {
  mkdirSync(join(output, id), { recursive: true });
  writeFileSync(join(output, id, 'solution.txt'), '\\n');
}
if (basename(dirname(input)) === 'practice') {
  const marker = new URL('./practice-ran', import.meta.url);
  if (existsSync(marker)) process.exitCode = 7;
  else writeFileSync(marker, '');
}
`);
  const result = spawnSync(process.execPath, [join(root, 'run.mjs'), candidate], {
    encoding: 'utf8',
    env: { ...process.env, TMPDIR: root, TMP: root, TEMP: root },
    timeout: 10_000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /RUN 2 FAILED \(exit 7:/);
  assert.match(result.stdout, /COURT: FAIL/);
});
