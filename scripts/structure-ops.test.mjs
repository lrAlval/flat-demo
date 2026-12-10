import test from 'node:test';
import assert from 'node:assert/strict';
import raw from '../data/measurements.json' with { type: 'json' };
import { addOpening, closeRooms, drawWall, deleteOpening, deleteSoffit, deleteVertex, deleteWall } from '../src/structure-ops.ts';
import { dragVertices } from '../src/editor-state.ts';
import { settle } from '../src/settle.ts';
import { validateMeasurements } from '../src/validate-measurements.ts';
import { createApartmentModel, polygonArea } from '../src/apartment-model.ts';

const errors = d => validateMeasurements(d).errors;
const at = id => raw.vertices[id];
const wallBetween = (a, b) => drawWall(raw, at(a), at(b));
const area = (d, id) => polygonArea(createApartmentModel(d).polygon(d.rooms.find(r => r.id === id).polygon));

test('a wall across the bedroom corner to corner splits it into two valid rooms', () => {
  // Bedroom is N P R S L M: S to M crosses it below the window soffit.
  const draft = wallBetween('S', 'M');
  const parts = draft.rooms.filter(r => r.id.startsWith('bedroom'));
  assert.equal(parts.length, 2);
  assert.deepEqual(errors(draft), []);
  assert(draft.walls.some(w => w.a === 'S' && w.b === 'M'));
});

test('a wall from mid-wall to mid-wall divides the room, with new corners at both ends', () => {
  // Across the living room, from the north wall to the wall above the bedroom.
  const draft = drawWall(raw, [3, 0], [3, 3]);
  assert.deepEqual(draft.rooms.filter(r => r.id.startsWith('living')).map(r => r.id), ['living', 'living-1']);
  assert(Math.abs(area(draft, 'living-1') - 1.02 * 3) < 1e-6, 'the smaller part is the new room');
  assert.deepEqual(errors(draft), []);
  const door = draft.openings.find(o => o.id === 'balcony-access');
  assert.deepEqual(door.connects, ['living-1', 'balcony'], 'the balcony door now opens into the new room');
  assert.equal(draft.walls.filter(w => w.id.startsWith('living-north')).length, 2, 'the wall it meets is split');
});

test('a wall that stops mid-room stays partial until another completes it', () => {
  const partial = drawWall(raw, [3, 0], [3, 1.5]);
  assert.equal(partial.rooms.length, raw.rooms.length);
  assert.deepEqual(errors(partial), []);
  const closed = drawWall(partial, [3, 1.5], [1.98, 1.5]);
  assert.equal(closed.rooms.length, raw.rooms.length + 1);
  assert(Math.abs(area(closed, 'living-1') - 1.02 * 1.5) < 1e-6);
  assert.deepEqual(errors(closed), []);
});

test('dragging a loose wall end onto a wall closes the room too', () => {
  const partial = drawWall(raw, [3, 0], [3, 1.5]);
  const end = Object.keys(partial.vertices).find(id => partial.vertices[id][0] === 3 && partial.vertices[id][1] === 1.5);
  const { draft, snapTo } = dragVertices(partial, [end], [0, 1.45], { snap: .1 });
  assert.equal(snapTo, 'bedroom-top');
  const landed = settle(closeRooms(partial, draft, [end])).draft;
  assert.equal(landed.rooms.length, raw.rooms.length + 1);
  assert.deepEqual(errors(landed), []);
});

test('a wall across several rooms gets a corner at every crossing and divides each', () => {
  const draft = settle(drawWall(raw, [1, 5], [7.03, 5])).draft;
  assert.deepEqual(errors(draft), []);
  for (const id of ['bathroom-1', 'kitchen-1']) assert(draft.rooms.some(r => r.id === id), id);
  assert(!draft.rooms.some(r => r.id === 'bedroom-1'), 'it starts mid-bedroom, so that room stays whole');
  assert.equal(draft.walls.filter(w => w.status === 'edited' && w.id.startsWith('wall-')).length, 3);
});

test('a slanted wall lands on slanted and straight walls alike', () => {
  const draft = settle(drawWall(raw, [6.62, .33], [5.1, 1.7])).draft;
  assert.deepEqual(errors(draft), []);
});

test('a wall only fills the stretches that have none, and refuses to double one', () => {
  assert.throws(() => drawWall(raw, at('N'), at('M')), /already a wall/);
  assert.throws(() => drawWall(raw, [1, 1], [1, 1]), /two different points/);
  const across = drawWall(raw, at('U'), at('D'));
  assert.equal(across.rooms.length, raw.rooms.length, 'living and kitchen were already separate rooms');
  assert(across.walls.some(w => w.a === 'U' && w.b === 'D'));
});

test('a window spanning the meeting point stays whole', () => {
  const draft = drawWall(raw, [1.98, 1], [3, 1]);
  const glass = draft.openings.find(o => o.id === 'living-glass');
  assert.deepEqual([glass.offset, glass.width], [.08, 2]);
  assert.deepEqual(errors(draft), []);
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
  const split = wallBetween('S', 'M'), straight = deleteVertex(raw, 'C');
  assert(!straight.rooms[0].polygon.includes('C') && !straight.perimeter.includes('C'));
  assert(straight.openings.some(o => o.id === 'entrance'));
  assert.equal(straight.walls.length, raw.walls.length - 1);
  assert(split.walls.length > raw.walls.length);
});

test('a soffit can be deleted', () => {
  assert.equal(deleteSoffit(raw, 'kitchen-entry').soffits.length, raw.soffits.length - 1);
});

test('deleting the wall between two rooms merges them back', () => {
  const split = wallBetween('S', 'M');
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

test('a door is placed on a wall with defaults, joins both sides, and makes way for what is there', () => {
  const wall = raw.walls.find(w => w.id === 'exterior-11'), m = createApartmentModel(raw), mid = m.wallAxis(wall).at(m.wallAxis(wall).length / 2);
  const draft = addOpening(raw, 'exterior-11', 'door', mid);
  const door = draft.openings.at(-1);
  assert.deepEqual([door.type, door.width, door.sill, door.status], ['door', .8, 0, 'edited']);
  assert(door.connects.includes('bedroom') && door.connects.includes('outside'));
  assert.deepEqual(errors(draft), []);
  const both = addOpening(draft, 'exterior-11', 'window', mid);
  assert.equal(both.openings.length, raw.openings.length + 2);
  assert.deepEqual(errors(both), []);
  assert.deepEqual(errors(settle(addOpening(raw, 'exterior-0', 'window', at('A'))).draft), [], 'a window fits a low parapet');
  assert.throws(() => addOpening(raw, 'exterior-8', 'door', at('I')), /no room/);
});

test('a wall may pass under a soffit: the band spans both rooms', () => {
  assert.deepEqual(errors(wallBetween('R', 'M')), []);
});
