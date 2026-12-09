import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

const run = (...args) => spawnSync(process.execPath, ['scripts/designs.mjs', ...args], { encoding: 'utf8', cwd: new URL('..', import.meta.url) });

test('every committed Design passes the checker', () => {
  const result = run('check');
  assert.equal(result.status, 0, result.stdout);
  assert.equal(JSON.parse(result.stdout).length, readdirSync(new URL('../data/designs/', import.meta.url)).length);
});

test('context gives a round what it needs', () => {
  const context = JSON.parse(run('context').stdout);
  for (const key of ['program', 'catalogue', 'rooms', 'openings', 'designs']) assert(context[key], key);
});

test('unknown Designs and commands fail loudly', () => {
  assert.notEqual(run('check', 'nope').status, 0);
  assert.equal(run('bogus').status, 2);
});
