import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import raw from './test-data/space.json' with { type: 'json' };
import { catalogue, parseDesign } from '../src/designs.ts';
import { menuFor } from '../src/edit-menu.ts';
import { deleteItem, duplicateItem, editItem, moveItem, rotateItem } from '../src/editor-ops.ts';
import { landEdit } from '../src/land-edit.ts';
import { isLocked, lockItem, lockStructure } from '../src/locks.ts';
import { drawWall } from '../src/structure-ops.ts';
import { validateMeasurements } from '../src/validate-measurements.ts';

const layout = parseDesign(JSON.parse(readFileSync(new URL('./test-data/example-scandi.json', import.meta.url), 'utf8')), catalogue);
const { locks: _, ...unmarked } = raw;
const open = { draft: raw, layout }, shut = { draft: unmarked, layout };
const door = { kind: 'opening', id: 'bedroom-door' }, wall = { kind: 'wall', id: 'bedroom-entry' }, sink = { kind: 'fixture', id: 'sink' }, sofa = { kind: 'piece', id: 'sofa' };
const move = (s, item) => moveItem(s, item, [.1, .1], { snap: 0 });

test('a Space that says nothing about locks has its structure and fixtures locked, and its furniture free', () => {
  for (const item of [door, wall, sink, { kind: 'vertex', id: 'B' }, { kind: 'room', id: 'living' }, { kind: 'soffit', id: 'kitchen-entry' }]) assert(isLocked(shut, item), item.kind);
  assert(!isLocked(shut, sofa));
  assert(!isLocked(open, wall));
});

test('a locked item refuses every change, naming itself', () => {
  for (const s of [shut, lockItem(open, sink, true)]) for (const change of [() => move(s, sink), () => editItem(s, sink, 'width', 1), () => rotateItem(s, sink), () => deleteItem(s, sink)])
    assert.throws(change, /sink.* is locked/);
  const held = lockItem(open, sofa, true);
  for (const change of [() => move(held, sofa), () => editItem(held, sofa, 'x', 3), () => rotateItem(held, sofa), () => deleteItem(held, sofa)]) assert.throws(change, /sofa.* is locked/);
});

test('one item can differ from the structure lock, and the switch clears the differences', () => {
  const s = lockItem(shut, sink, false);
  assert(!isLocked(s, sink) && isLocked(s, wall));
  assert.doesNotThrow(() => move(s, sink));
  assert.deepEqual(lockItem(s, sink, true).draft.locks, { structure: true, except: [] });
  assert(isLocked({ ...s, draft: lockStructure(s.draft, true) }, sink));
  assert.equal(shut.draft.locks, undefined, 'the start is untouched');
});

test('a corner is locked while one of its walls is, and a locked door holds its wall', () => {
  const s = lockItem(open, wall, true), { a } = raw.walls.find(w => w.id === wall.id);
  assert.throws(() => move(s, { kind: 'vertex', id: a }), /locked wall/);
  assert.throws(() => lockItem(open, { kind: 'vertex', id: a }, true), /with its walls/);
  assert.throws(() => deleteItem(lockItem(open, door, true), wall), /bedroom-door.* is locked/);
});

test('a copy of a locked item can be placed', () => {
  for (const [s, item] of [[shut, sink], [lockItem(open, sofa, true), sofa]]) {
    const { snapshot, copy } = duplicateItem(s, item);
    assert(isLocked(snapshot, item) && !isLocked(snapshot, copy), item.kind);
  }
});

test('a wall drawn through a locked sofa leaves it in place and says what is wrong', () => {
  const s = lockItem(open, sofa, true), at = l => l.placements.find(p => p.id === 'sofa'), [x, z] = at(layout).position;
  const { snapshot, notice } = landEdit({ ...s, draft: drawWall(raw, [x, z - .6], [x, z + .6]) }, s, [layout]);
  assert.deepEqual(at(snapshot.layout), { ...at(layout), locked: true });
  assert.match(notice, /sofa.*overlaps/);
});

test('locks survive a save, and malformed ones are refused', () => {
  const s = lockItem(lockItem(shut, sink, false), sofa, true), file = x => JSON.parse(JSON.stringify(x));
  const back = { draft: file(s.draft), layout: parseDesign(file(s.layout), catalogue) };
  assert(!isLocked(back, sink) && isLocked(back, wall) && isLocked(back, sofa));
  assert.deepEqual(validateMeasurements(back.draft).errors, []);
  assert(validateMeasurements({ ...raw, locks: { structure: 'yes' } }).errors.some(e => e.id === 'locks'));
  assert.throws(() => parseDesign({ ...layout, placements: [{ ...layout.placements[0], locked: 'yes' }] }, catalogue), /locked/);
});

test('the menu of a locked item offers Unlock and nothing that changes it', () => {
  const actions = (selection, state) => menuFor(selection, state).map(i => i.action);
  assert.deepEqual(actions(wall, { locked: true, structure: true }), ['zoom', 'lock']);
  assert.deepEqual(actions(sofa, { locked: true }), ['duplicate', 'zoom', 'lock']);
  assert.equal(menuFor(sofa, { locked: true }).at(-1).label, 'Unlock');
  assert.deepEqual(actions(sofa).slice(-2), ['lock', 'delete']);
  assert(!actions(null, { structure: true }).includes('start-wall'));
});
