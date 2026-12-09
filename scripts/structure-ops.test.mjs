import test from 'node:test';
import assert from 'node:assert/strict';
import raw from '../data/measurements.json' with { type: 'json' };
import { addOpening, addWall, deleteOpening, deleteWall } from '../src/structure-ops.ts';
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

test('perimeter walls cannot be deleted', () => {
  assert.throws(() => deleteWall(raw, 'exterior-11'), /perimeter/);
});

test('deleting the wall between two rooms merges them back', () => {
  const split = addWall(raw, 'S', 'M');
  const wall = split.walls.find(w => w.a === 'S' && w.b === 'M');
  const merged = deleteWall(split, wall.id);
  assert.equal(merged.rooms.length, raw.rooms.length);
  assert.equal(new Set(merged.rooms.find(r => r.id === 'bedroom').polygon).size, raw.rooms.find(r => r.id === 'bedroom').polygon.length);
  assert.deepEqual(errors(merged), []);
});

test('deleting an opening the blinds use is refused, naming the device', () => {
  assert.throws(() => deleteOpening(raw, 'bedroom-window'), /bedroom-blinds/);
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

test('a split through a soffit is left for validation to refuse', () => {
  assert.match(errors(addWall(raw, 'R', 'M')).map(e => e.message).join(), /Soffit/);
});
