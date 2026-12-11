import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import raw from '../data/measurements.json' with { type: 'json' };
import { chooseLayout } from '../src/design-actions.ts';
import { catalogue, parseDesign } from '../src/designs.ts';
import { footprint } from '../src/design-check.ts';
import { addPiece, changePiece, deletePiece, duplicatePiece, followRooms, layoutProblems, ownLayout, resizePiece } from '../src/layout-ops.ts';

const example = parseDesign(JSON.parse(readFileSync(new URL('../data/designs/example-scandi.json', import.meta.url), 'utf8')), catalogue);
const piece = (layout, id) => layout.placements.find(p => p.id === id);

test('edits never change the Design they started from, and go to one own copy', () => {
  const before = structuredClone(example);
  const own = ownLayout(changePiece(example, 'sofa', { position: [3, 1.5] }, raw), [example]);
  assert.deepEqual(example, before);
  assert.equal(own.id, 'my-layout');
  assert.equal(ownLayout(own, [example, own]), own);
  assert.equal(ownLayout(example, [example, own]).id, 'my-layout-2', 'an earlier layout is never overwritten');
  assert.deepEqual(chooseLayout([example], own).map(d => [d.id, d.status]), [['my-layout', 'chosen'], ['example-scandi', 'kept']]);
  assert.deepEqual(chooseLayout([example], own)[1].placements, before.placements);
});

test('a resized piece keeps its own size until it is back at the catalogue size', () => {
  const [w, d, h] = catalogue.item('sofa-2').size, item = piece(example, 'sofa').item;
  assert.equal(item, 'sofa-2');
  const wide = resizePiece(example, 'sofa', [w + .3, d, h], raw, catalogue);
  assert.equal(footprint(piece(wide, 'sofa'), catalogue).w, w + .3);
  assert.deepEqual(parseDesign(JSON.parse(JSON.stringify(wide)), catalogue).placements, wide.placements);
  assert(!('size' in piece(resizePiece(wide, 'sofa', [w, d, h], raw, catalogue), 'sofa')));
  assert.throws(() => parseDesign({ ...example, placements: [{ ...piece(example, 'sofa'), size: [1, 0, 1] }] }, catalogue), /size/);
});

test('pieces are added, copied and deleted under free ids, in the room they stand in', () => {
  const { layout, id } = addPiece(example, 'stool', [1, 5], raw);
  assert.equal(piece(layout, id).room, 'bedroom');
  assert.throws(() => addPiece(example, 'stool', [40, 40], raw), /inside a room/);
  const copy = duplicatePiece(layout, id, raw);
  assert.notEqual(copy.id, id);
  assert.equal(deletePiece(copy.layout, copy.id).placements.length, layout.placements.length);
  assert.equal(piece(changePiece(example, 'sofa', { position: [1, 5] }, raw), 'sofa').room, 'bedroom');
});

test('broken Design rules are listed per piece, and a room that changes its name keeps its furniture', () => {
  assert.deepEqual(layoutProblems(example, raw), []);
  const bed = piece(example, 'bed').position;
  assert(layoutProblems(changePiece(example, 'sofa', { position: bed }, raw), raw).some(p => p.piece && /overlaps/.test(p.message)));
  const renamed = structuredClone(raw);
  renamed.rooms.find(r => r.id === 'bedroom').id = 'studio';
  assert.equal(piece(followRooms(example, raw, renamed), 'bed').room, 'studio');
  assert.equal(followRooms(example, raw, raw), example);
});
