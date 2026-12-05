// Regression test for the CoArena audit finding (2026-12-05):
// the court's determinism double-run never checked the repeat
// run's error, so a solver that wrote identical answers and then
// exited non-zero on the repeat was reported "determinism OK"
// and the court exited 0. This test builds that exact stub in a
// tmpdir and requires the court to fail instead.
//
//   node --test test/court.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const COURT = fileURLToPath(new URL('../court/court.mjs', import.meta.url));

const SOLVED = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';

const STUB = `
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const marker = join(here, 'stub-ran.marker');
const input = process.env.MAKEFUN_INPUT_DIR;
const output = process.env.MAKEFUN_OUTPUT_DIR;
for (const id of readdirSync(input)) {
  mkdirSync(join(output, id), { recursive: true });
  writeFileSync(join(output, id, 'solution.txt'), '');
}
if (existsSync(marker)) process.exit(7);
writeFileSync(marker, 'ran\\n');
`;

test('court fails determinism when the repeat run exits non-zero', () => {
  const dir = mkdtempSync(join(tmpdir(), 'court-audit-'));
  const setDir = join(dir, 'set');
  mkdirSync(join(setDir, 'input', 'i001'), { recursive: true });
  writeFileSync(join(setDir, 'input', 'i001', 'cube.txt'), SOLVED);
  writeFileSync(join(setDir, 'pars.json'), '{"i001":1}');
  const stub = join(dir, 'stub.mjs');
  writeFileSync(stub, STUB);
  const r = spawnSync('node', [COURT, stub, setDir], { encoding: 'utf8' });
  assert.equal(r.status, 1, `court must exit 1, got ${r.status}\n${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /DETERMINISM FAILED: repeat run failed/);
  assert.doesNotMatch(r.stdout, /determinism OK/);
});
