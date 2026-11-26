import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const bin = fileURLToPath(
  new URL('../bin/follow-the-feature.mjs', import.meta.url),
);
const run = (...args) =>
  spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' });
test('bundled demo works from the normal CLI in every output format', () => {
  for (const fmt of ['md', 'json', 'html', 'tour']) {
    const result = run(
      'demo',
      '--format',
      fmt,
      '--pick',
      'pocket-list.compact',
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Compact view/);
  }
});
test('CLI protects unrelated output and handles an empty filter', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feature-output-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const out = path.join(dir, 'mine.md');
  fs.writeFileSync(out, 'original');
  assert.notEqual(run('demo', '--out', out).status, 0);
  assert.equal(fs.readFileSync(out, 'utf8'), 'original');
  assert.equal(run('demo', '--out', out, '--force').status, 0);
  assert.equal(run('demo', '--out', out).status, 0);
  assert.notEqual(run('demo', '--pick', 'no-such-feature').status, 0);
});
