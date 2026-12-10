import test from 'node:test';
import assert from 'node:assert/strict';
import raw from '../data/measurements.json' with { type: 'json' };
import { addOpening, addWall, deleteOpening, deleteSoffit, deleteVertex, deleteWall } from '../src/structure-ops.ts';
import { settle } from '../src/settle.ts';
import { validateMeasurements } from '../src/validate-measurements.ts';
import { createApartmentModel } from '../src/apartment-model.ts';

const errors = d => validateMeasurements(d).errors;

test('a wall across the bedroom corner to corner splits it into two valid rooms', () => {
  // Bedroom is N P R S L M: S to M crosses it below the window soffit.
  const draft = addWall(raw, 'S', 'M');
  const parts = draft.rooms.filter(r => r.id.startsWith('bedroom'));
  assert.equal(parts.length, 2);
  assert.deepEqual(errors(draft), []);
  assert(draft.walls.some(w => w.a === 'S' && w.b === 'M'));
});

test('walls outside one room or along an edge are rejected', () => {
  assert.throws(() => addWall(raw, 'A', 'H'), /one room/);
  assert.throws(() => addWall(raw, 'N', 'M'), /already/);
});

test('deleting an outer wall leaves an open edge and takes its openings', () => {
  const draft = deleteWall(raw, 'exterior-2');
  assert(!draft.walls.some(w => w.id === 'exterior-2') && !draft.openings.some(o => o.id === 'entrance'));
  assert.deepEqual(draft.rooms.map(r => r.id), raw.rooms.map(r => r.id));
  assert.deepEqual(errors(draft), []);
});

test('deleting the only wall between two rooms joins them, whatever it carried', () => {
  // Bedroom and bathroom share S-L only.
  const { draft } = settle(deleteWall(raw, 'bedroom-east'));
  assert.deepEqual(draft.rooms.map(r => r.id), ['living', 'bedroom', 'kitchen', 'balcony']);
  assert(draft.openings.find(o => o.id === 'bath-door').connects.includes('bedroom'));
  assert(draft.fixtures.every(f => draft.rooms.some(r => r.id === f.room)));
  assert.deepEqual(errors(draft), []);
});

test('rooms already open to each other, or a wall along three rooms, stay separate', () => {
  for (const id of ['bathroom-approach-return', 'bedroom-top', 'bathroom-hall-front']) {
    const draft = deleteWall(raw, id);
    assert.equal(draft.rooms.length, raw.rooms.length, id);
    assert.deepEqual(errors(draft), [], id);
  }
});

test('a corner between two walls goes and they become one, keeping their openings', () => {
  const split = addWall(raw, 'S', 'M'), straight = deleteVertex(raw, 'C');
  assert(!straight.rooms[0].polygon.includes('C') && !straight.perimeter.includes('C'));
  assert(straight.openings.some(o => o.id === 'entrance'));
  assert.equal(straight.walls.length, raw.walls.length - 1);
  assert(split.walls.length > raw.walls.length);
});

test('a soffit can be deleted', () => {
  assert.equal(deleteSoffit(raw, 'kitchen-entry').soffits.length, raw.soffits.length - 1);
});

test('deleting the wall between two rooms merges them back', () => {
  const split = addWall(raw, 'S', 'M');
  const wall = split.walls.find(w => w.a === 'S' && w.b === 'M');
  const merged = deleteWall(split, wall.id);
  assert.equal(merged.rooms.length, raw.rooms.length);
  assert.equal(new Set(merged.rooms.find(r => r.id === 'bedroom').polygon).size, raw.rooms.find(r => r.id === 'bedroom').polygon.length);
  assert.deepEqual(errors(merged), []);
});

test('deleting an opening the blinds use lands, with a warning naming the device', () => {
  const { errors, warnings } = validateMeasurements(deleteOpening(raw, 'bedroom-window'));
  assert.deepEqual(errors, []);
  assert(warnings.some(w => w.id === 'bedroom-blinds'));
  assert.equal(deleteOpening(raw, 'bath-door').openings.length, raw.openings.length - 1);
});

test('a door is placed on a wall with defaults, joins both sides, and may not overlap', () => {
  const wall = raw.walls.find(w => w.id === 'exterior-11'), m = createApartmentModel(raw), mid = m.wallAxis(wall).at(m.wallAxis(wall).length / 2);
  const draft = addOpening(raw, 'exterior-11', 'door', mid);
  const door = draft.openings.at(-1);
  assert.deepEqual([door.type, door.width, door.sill, door.status], ['door', .8, 0, 'edited']);
  assert(door.connects.includes('bedroom') && door.connects.includes('outside'));
  assert.deepEqual(errors(draft), []);
  assert.throws(() => addOpening(draft, 'exterior-11', 'window', mid), /overlap/);
  const entrance = raw.openings.find(o => o.id === 'entrance'), ax = m.wallAxis(raw.walls.find(w => w.id === entrance.wall));
  assert.throws(() => addOpening(raw, entrance.wall, 'door', ax.at(entrance.offset + .1)), /entrance/);
});

test('a wall may pass under a soffit: the band spans both rooms', () => {
  assert.deepEqual(errors(addWall(raw, 'R', 'M')), []);
});
