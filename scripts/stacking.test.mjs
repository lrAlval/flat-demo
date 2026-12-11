import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import raw from './test-data/space.json' with { type: 'json' };
import { catalogue, heightOf, parseDesign } from '../src/designs.ts';
import { deleteItem, duplicateItem, editItem, moveItem, rotateItem } from '../src/editor-ops.ts';
import { landEdit } from '../src/land-edit.ts';
import { addPiece, layoutProblems } from '../src/layout-ops.ts';

const layout = { ...parseDesign(JSON.parse(readFileSync(new URL('./test-data/example-scandi.json', import.meta.url), 'utf8')), catalogue), id: 'my-layout' };
const of = (s, id) => s.layout.placements.find(p => p.id === id), fixture = (s, id) => s.draft.fixtures.find(f => f.id === id);
const put = (item, at, from = layout) => ({ draft: raw, layout: addPiece(from, item, at, raw).layout });
const free = { snap: 0, free: true }, table = { kind: 'piece', id: 'table' }, lamp = { kind: 'piece', id: 'table-lamp' };
const about = (s, id) => layoutProblems(s.layout, s.draft).map(p => p.message).filter(m => m.includes(id));
const land = (next, from) => landEdit(next, from, [layout]).snapshot;
const onTable = put('table-lamp', of({ layout }, 'table').position);

test('a microwave put on the counter stands at its top, overlapping nothing', () => {
  // The counter's estimated footprint reaches into the wall, so the microwave stands a little forward of its middle.
  const counter = raw.fixtures.find(f => f.id === 'kitchen-east-base'), s = put('microwave', [counter.position[0] - .07, counter.position[2]]);
  assert.equal(of(s, 'microwave').on, 'fixture:kitchen-east-base');
  assert.equal(heightOf(of(s, 'microwave'), catalogue), .9);
  assert.deepEqual(about(s, 'microwave'), []);
});

test('only small things stack, and only on surfaces', () => {
  assert.equal(of(put('stool', of({ layout }, 'table').position), 'stool').on, undefined);
  assert.equal(of(put('table-lamp', of({ layout }, 'sofa').position), 'table-lamp').on, undefined);
  const fridge = raw.fixtures.find(f => f.id === 'fridge');
  assert.equal(of(put('plant-small', [fridge.position[0], fridge.position[2]]), 'plant-small').on, undefined, 'the fridge is too tall');
});

test('moving, turning and raising a table takes the lamp along', () => {
  const offset = s => of(s, 'table-lamp').position.map((n, i) => Number((n - of(s, 'table').position[i]).toFixed(3)));
  const aside = moveItem(onTable, lamp, [.2, 0], free).snapshot;
  assert.deepEqual(offset(aside), [.2, 0]);
  const moved = moveItem(aside, table, [1, .1], free).snapshot;
  assert.deepEqual(offset(moved), [.2, 0]);
  const turned = rotateItem(aside, table);
  assert.deepEqual(offset(turned), [0, .2]);
  assert.equal(of(turned, 'table-lamp').rotation, 90);
  assert.equal(of(editItem(aside, table, 'height', .9), 'table-lamp').height, .9);
});

test('a counter takes along what stands on it', () => {
  const id = 'kitchen-east-base', counter = raw.fixtures.find(f => f.id === id), s = put('microwave', [counter.position[0], counter.position[2]]);
  const { snapshot } = moveItem(s, { kind: 'fixture', id }, [-.3, 0], free);
  assert.equal(fixture(snapshot, id).position[0], Number((counter.position[0] - .3).toFixed(3)));
  assert.equal(of(snapshot, 'microwave').position[0], Number((counter.position[0] - .3).toFixed(3)));
  const gone = land(deleteItem(s, { kind: 'fixture', id }), s);
  assert.equal(of(gone, 'microwave').on, undefined);
});

test('dragged off it returns to the floor, and so does everything on a deleted table', () => {
  const off = moveItem(onTable, lamp, [0, .9], free).snapshot;
  assert.deepEqual([of(off, 'table-lamp').on, heightOf(of(off, 'table-lamp'), catalogue)], [undefined, 0]);
  const gone = land(deleteItem(onTable, table), onTable);
  assert.deepEqual([of(gone, 'table-lamp').on, heightOf(of(gone, 'table-lamp'), catalogue)], [undefined, 0]);
});

test('a copy of a stacked item stands where it lands, and a raised one no longer stands on anything', () => {
  const { snapshot, copy } = duplicateItem(onTable, lamp);
  assert.equal(of(snapshot, copy.id).on, 'piece:table');
  const raised = editItem(onTable, lamp, 'bottom', 1.5);
  assert.deepEqual([of(raised, 'table-lamp').on, of(raised, 'table-lamp').height], [undefined, 1.5]);
});

test('a saved layout keeps its stacks, and the checker reports one with nothing under it', () => {
  const back = parseDesign(JSON.parse(JSON.stringify(onTable.layout)), catalogue);
  assert.deepEqual(back.placements, onTable.layout.placements);
  assert.deepEqual(about(onTable, 'table-lamp'), []);
  const loose = { ...onTable, layout: { ...layout, placements: onTable.layout.placements.map(p => p.id === 'table-lamp' ? { ...p, on: 'piece:nothing' } : p) } };
  assert.match(about(loose, 'table-lamp').join(), /nothing under it/);
});

test('a cushion sits on the sofa seat and a throw on the bed, but a lamp is never put on either', () => {
  const sofa = of({ layout }, 'sofa'), bed = of({ layout }, 'bed');
  const cushion = of(put('cushion', sofa.position), 'cushion');
  assert.deepEqual([cushion.on, cushion.height], ['piece:sofa', .43]);
  assert.deepEqual([of(put('throw', bed.position), 'throw').on, of(put('throw', bed.position), 'throw').height], ['piece:bed', .51]);
  assert.equal(of(put('table-lamp', bed.position), 'table-lamp').on, undefined);
});
