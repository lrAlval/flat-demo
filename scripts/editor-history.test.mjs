import test from 'node:test';
import assert from 'node:assert/strict';
import raw from '../data/measurements.json' with { type: 'json' };
import { editField, initialEditor, isDirty, reduceEditor } from '../src/editor-state.ts';

test('a typed ceiling rounds to 1 cm and becomes edited', () => {
  const draft = editField(raw, { kind: 'room', id: 'living' }, 'ceiling', 2.456);
  const living = draft.rooms.find(r => r.id === 'living');
  assert.equal(living.ceiling.height, 2.46);
  assert.equal(living.ceiling.status, 'edited');
  assert.equal(raw.rooms.find(r => r.id === 'living').ceiling.status, 'estimated', 'the start Space is untouched');
  const door = editField(raw, { kind: 'opening', id: 'entrance' }, 'width', .854).openings.find(o => o.id === 'entrance');
  assert.deepEqual([door.width, door.status], [.85, 'edited']);
  assert.throws(() => editField(raw, { kind: 'opening', id: 'entrance' }, 'type', 1));
});

test('undo returns to the saved Space; redo replays; a new edit clears redo', () => {
  let s = initialEditor(raw);
  for (const h of [2.40, 2.41, 2.42]) s = reduceEditor(s, { type: 'COMMIT', draft: editField(s.draft, { kind: 'room', id: 'living' }, 'ceiling', h) });
  assert(isDirty(s));
  for (let i = 0; i < 3; i++) s = reduceEditor(s, { type: 'UNDO' });
  assert.equal(s.draft, s.saved);
  assert(!isDirty(s));
  assert.equal(reduceEditor(s, { type: 'UNDO' }), s, 'nothing more to undo');
  s = reduceEditor(s, { type: 'REDO' });
  assert.equal(s.draft.rooms.find(r => r.id === 'living').ceiling.height, 2.40);
  s = reduceEditor(s, { type: 'COMMIT', draft: editField(s.draft, { kind: 'room', id: 'living' }, 'ceiling', 2.3) });
  assert.equal(s.future.length, 0);
});

test('saving makes the draft the new baseline', () => {
  let s = reduceEditor(initialEditor(raw), { type: 'COMMIT', draft: editField(raw, { kind: 'room', id: 'living' }, 'ceiling', 2.4) });
  s = reduceEditor(s, { type: 'SAVED', draft: s.draft });
  assert(!isDirty(s));
});

test('undo drops a selection whose item no longer exists', () => {
  const extra = structuredClone(raw);
  extra.vertices.Z = [0, 0];
  let s = reduceEditor(initialEditor(raw), { type: 'COMMIT', draft: extra });
  s = reduceEditor(s, { type: 'SELECT', selection: { kind: 'vertex', id: 'Z' } });
  assert.equal(reduceEditor(s, { type: 'UNDO' }).selection, null);
});

test('a ceiling edit carries to the walls that take their height from it, and stays valid', async () => {
  const { validateMeasurements } = await import('../src/validate-measurements.ts');
  const draft = editField(raw, { kind: 'room', id: 'living' }, 'ceiling', 2.456);
  for (const w of draft.walls.filter(w => w.heightRooms?.includes('living'))) assert.equal(w.height, Math.max(...w.heightRooms.map(id => draft.rooms.find(r => r.id === id).ceiling.height)));
  assert.deepEqual(validateMeasurements(draft).errors, []);
});
