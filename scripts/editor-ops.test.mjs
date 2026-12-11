import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import raw from '../data/measurements.json' with { type: 'json' };
import { catalogue, parseDesign } from '../src/designs.ts';
import { keepDraft, keptDraft } from '../src/draft-store.ts';
import { deleteItem, duplicateItem, editItem, moveItem, rotateItem } from '../src/editor-ops.ts';
import { initialEditor, inspectorFields, isDirty, reduceEditor } from '../src/editor-state.ts';
import { validateMeasurements } from '../src/validate-measurements.ts';

const layout = parseDesign(JSON.parse(readFileSync(new URL('../data/designs/example-scandi.json', import.meta.url), 'utf8')), catalogue);
const start = { draft: raw, layout }, fixture = raw.fixtures[0], fixtureItem = { kind: 'fixture', id: fixture.id };
const fixtureOf = (s, id = fixture.id) => s.draft.fixtures.find(f => f.id === id);

test('a door slides along its wall and stops at the end of it', () => {
  const door = raw.openings.find(o => o.id === 'bedroom-entry') ?? raw.openings.find(o => o.type === 'door');
  for (const delta of [[50, 50], [-50, -50]]) {
    const { draft } = moveItem(start, { kind: 'opening', id: door.id }, delta, { snap: .05 }).snapshot;
    assert.equal(draft.openings.find(o => o.id === door.id).wall, door.wall);
    assert.deepEqual(validateMeasurements(draft).errors, []);
  }
});

test('furniture snaps flush to a wall, and Alt moves it freely', () => {
  // exterior-11 runs along z = 5.86, so a stool 0.03 m off its inner face closes the gap.
  const wall = raw.walls.find(w => w.id === 'exterior-11'), face = 5.86 - wall.thickness / 2, [w, d] = catalogue.item('stool').size;
  const s = { draft: raw, layout: { ...layout, placements: [{ id: 'stool', item: 'stool', room: 'bedroom', position: [1.5, 5], rotation: 0 }] } };
  const to = [0, face - d / 2 - .03 - 5], z = options => moveItem(s, { kind: 'piece', id: 'stool' }, to, options).snapshot.layout.placements[0].position[1];
  assert(w > 0 && Math.abs(z({ snap: .08 }) - (face - d / 2)) < .006);
  assert(Math.abs(z({ snap: .08, free: true }) - (5 + to[1])) < .006);
  assert.equal(s.layout.placements[0].position[1], 5);
});

test('fixtures rotate, resize from their base, copy and delete without touching the saved Space', () => {
  const before = structuredClone(raw), [w, h, d] = fixture.size, bottom = fixture.position[1] - h / 2;
  assert.deepEqual(fixtureOf(rotateItem(start, fixtureItem)).size, [d, h, w]);
  const tall = fixtureOf(editItem(start, fixtureItem, 'height', h + .5));
  assert(Math.abs(tall.position[1] - tall.size[1] / 2 - bottom) < .002);
  assert.equal(tall.status, 'edited');
  assert.throws(() => editItem(start, fixtureItem, 'width', 0), /more than 0/);
  const { snapshot, copy } = duplicateItem(start, fixtureItem);
  assert(fixtureOf(snapshot, copy.id) && copy.id !== fixture.id);
  assert.equal(fixtureOf(deleteItem(start, fixtureItem)), undefined);
  assert.deepEqual(raw, before);
});

test('a resized piece reads as custom', () => {
  const badge = s => inspectorFields(s.draft, { kind: 'piece', id: 'sofa' }, s.layout).fields.find(f => f.key === 'width').status;
  assert.equal(badge(start), 'catalogue');
  assert.equal(badge(editItem(start, { kind: 'piece', id: 'sofa' }, 'width', 1.1)), 'custom');
});

test('walls and furniture share one undo history, one draft and one Save', () => {
  let state = initialEditor(raw, layout);
  const moved = moveItem(state, { kind: 'piece', id: 'sofa' }, [.5, 0], { snap: 0 }).snapshot;
  state = reduceEditor(state, { type: 'COMMIT', layout: moved.layout });
  const walled = deleteItem(state, { kind: 'opening', id: 'bedroom-window' });
  state = reduceEditor(state, { type: 'COMMIT', draft: walled.draft });
  const store = new Map(), storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
  keepDraft(storage, state);
  const kept = keptDraft(storage, raw, layout);
  assert.deepEqual(kept.layout, moved.layout);
  state = reduceEditor(reduceEditor(state, { type: 'UNDO' }), { type: 'UNDO' });
  assert(state.layout === layout && !isDirty(state));
  state = reduceEditor(state, { type: 'REDO' });
  const saved = { ...state.layout, status: 'kept' };
  state = reduceEditor(state, { type: 'SAVED', layout: saved });
  assert(!isDirty(state) && state.layout === saved);
});

test('choosing another Design refurnishes the editor, unless furniture edits are unsaved', () => {
  const other = { ...layout, id: 'other', placements: [] };
  const clean = initialEditor(raw, layout);
  assert.equal(reduceEditor(clean, { type: 'ADOPT_LAYOUT', layout: other }).layout, other);
  const edited = reduceEditor(clean, { type: 'COMMIT', layout: other });
  assert.equal(reduceEditor(edited, { type: 'ADOPT_LAYOUT', layout }), edited);
});
