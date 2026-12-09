import test from 'node:test';
import assert from 'node:assert/strict';
import raw from '../data/measurements.json' with { type: 'json' };
import { findItem, initialEditor, inspectorFields, reduceEditor } from '../src/editor-state.ts';

test('selection is single, names a real item, and clears', () => {
  let s = initialEditor(raw);
  assert.notEqual(s.draft, raw, 'the draft is a copy, never the shipped data');
  s = reduceEditor(s, { type: 'SELECT', selection: { kind: 'wall', id: raw.walls[0].id } });
  assert.deepEqual(s.selection, { kind: 'wall', id: raw.walls[0].id });
  assert.throws(() => reduceEditor(s, { type: 'SELECT', selection: { kind: 'wall', id: 'nope' } }));
  assert.equal(reduceEditor(s, { type: 'SELECT', selection: null }).selection, null);
});

test('findItem maps finding ids to items and ignores non-structure ids', () => {
  assert.deepEqual(findItem(raw, 'A'), { kind: 'vertex', id: 'A' });
  assert.deepEqual(findItem(raw, 'living'), { kind: 'room', id: 'living' });
  assert.equal(findItem(raw, 'living-light'), null);
});

test('inspector shows provenance per field and marks derived values', () => {
  const room = inspectorFields(raw, { kind: 'room', id: 'living' });
  const ceiling = room.fields.find(f => f.key === 'ceiling');
  assert.equal(ceiling.status, 'estimated');
  assert.match(ceiling.source, /Owner/);
  assert.equal(room.fields.find(f => f.key === 'area').derived, true);
  const wall = inspectorFields(raw, { kind: 'wall', id: raw.walls[0].id });
  assert(wall.fields.find(f => f.key === 'length').value > 0);
  assert.equal(inspectorFields(raw, null), null);
});
