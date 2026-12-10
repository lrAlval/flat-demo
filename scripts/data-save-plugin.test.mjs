import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { dataSaveApi, refusal, SAVE_PATH, serialize } from './data-save-plugin.ts';

const shipped = readFileSync(new URL('../data/measurements.json', import.meta.url), 'utf8');
const space = JSON.parse(shipped);

test('guards refuse non-loopback peers, foreign origins and non-JSON bodies', () => {
  const ok = { method: 'PUT', remoteAddress: '127.0.0.1', host: 'localhost:5173', contentType: 'application/json' };
  assert.equal(refusal(ok), null);
  assert.equal(refusal({ ...ok, remoteAddress: '192.168.1.20' }).status, 403);
  assert.equal(refusal({ ...ok, origin: 'http://evil.test' }).status, 403);
  assert.equal(refusal({ ...ok, origin: 'http://localhost:5173' }), null);
  assert.equal(refusal({ ...ok, contentType: 'text/plain' }).status, 415);
  assert.equal(refusal({ ...ok, method: 'POST' }).status, 405);
});

test('serialization keeps the file byte-identical on a no-op save, in either line ending', () => {
  assert.equal(serialize(space, shipped.replace(/\r\n/g, '\n')), shipped.replace(/\r\n/g, '\n'));
  const crlf = shipped.replace(/\r?\n/g, '\r\n');
  assert.equal(serialize(space, crlf), crlf);
});

test('the dev endpoint writes valid Spaces atomically and refuses invalid ones', async t => {
  const dataDir = mkdtempSync(join(tmpdir(), 'flat-save-'));
  const target = join(dataDir, 'measurements.json');
  writeFileSync(target, shipped.replace(/\r?\n/g, '\r\n'));
  const server = await createServer({ configFile: false, root: new URL('..', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'),
    logLevel: 'silent', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } }, plugins: [dataSaveApi({ dataDir })] });
  await server.listen();
  t.after(() => server.close());
  const base = server.resolvedUrls.local[0].replace(/\/$/, '');
  const put = (body, headers = {}) => fetch(base + SAVE_PATH, { method: 'PUT', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

  const status = await fetch(base + '/__data-save/status');
  assert.deepEqual(await status.json(), { saveApi: 1 });

  const served = async () => (await server.transformRequest(`/@fs/${target.replace(/\\/g, '/')}`)).code;
  assert.doesNotMatch(await served(), /save test/);
  const edited = structuredClone(space);
  edited.rooms[0].ceiling = { ...edited.rooms[0].ceiling, status: 'edited', source: 'save test' };
  const saved = await put(edited);
  assert.equal(saved.status, 200, await saved.clone().text());
  assert.equal((await saved.json()).ok, true);
  const written = readFileSync(target, 'utf8');
  assert(written.includes('\r\n') && !/[^\r]\n/.test(written), 'line endings stay CRLF');
  assert.equal(JSON.parse(written).rooms[0].ceiling.source, 'save test');
  assert.match(await served(), /save test/, 'the next page load gets the saved Space, not a cached one');

  const broken = structuredClone(space);
  broken.soffits[0].underside = 9;
  const refused = await put(broken);
  assert.equal(refused.status, 422);
  assert.match((await refused.json()).errors[0].message, /underside/);
  assert.equal(readFileSync(target, 'utf8'), written, 'file unchanged after a refused save');

  assert.equal((await put(edited, { origin: 'http://evil.test' })).status, 403);
  assert.equal((await fetch(base + SAVE_PATH, { method: 'PUT', headers: { 'content-type': 'text/plain' }, body: '{}' })).status, 415);
  const malformed = await put({ rooms: 'nope' });
  assert.equal(malformed.status, 422);
});

test('save routes allow the Space and Design files only', async () => {
  const { routeOf } = await import('./data-save-plugin.ts');
  assert.deepEqual(routeOf('/__data-save/measurements.json'), { file: 'measurements.json', kind: 'space' });
  assert.equal(routeOf('/__data-save/designs/mix-2.json').file, 'designs/mix-2.json');
  for (const url of ['/__data-save/devices.json', '/__data-save/designs/../measurements.json', '/__data-save/designs/A B.json', '/__data-save/designs/x.json?y']) assert.equal(routeOf(url), null, url);
});

test('the dev endpoint writes Design files that parse, and refuses those that do not', async t => {
  const { mkdirSync, existsSync } = await import('node:fs');
  const dataDir = mkdtempSync(join(tmpdir(), 'flat-design-'));
  mkdirSync(join(dataDir, 'designs'));
  const server = await createServer({ configFile: false, root: new URL('..', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'),
    logLevel: 'silent', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null }, plugins: [dataSaveApi({ dataDir })] });
  await server.listen();
  t.after(() => server.close());
  const base = server.resolvedUrls.local[0].replace(/\/$/, '');
  const design = JSON.parse(readFileSync(new URL('../data/designs/example-scandi.json', import.meta.url), 'utf8'));
  const put = (id, body) => fetch(`${base}/__data-save/designs/${id}.json`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const mix = { ...design, id: 'mix-1', status: 'proposed' };
  assert.equal((await put('mix-1', mix)).status, 200);
  assert.equal(JSON.parse(readFileSync(join(dataDir, 'designs/mix-1.json'), 'utf8')).status, 'proposed');
  assert.equal((await put('mix-2', mix)).status, 422, 'id must match the file');
  assert.equal((await put('mix-3', { ...mix, id: 'mix-3', placements: [{ ...mix.placements[0], item: 'throne' }] })).status, 422);
  assert.equal(existsSync(join(dataDir, 'designs/mix-3.json')), false);
});
