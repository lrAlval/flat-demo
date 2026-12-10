import test from 'node:test';
import assert from 'node:assert/strict';
import { apartment } from '../src/apartment-model.ts';
import { devices } from '../src/devices.ts';
import { validateMeasurements } from '../src/validate-measurements.ts';

const shipped = () => structuredClone(apartment.measurements);
const ids = findings => findings.map(f => f.id);

test('the shipped Space has no errors', () => {
  const { errors, stats } = validateMeasurements(shipped());
  assert.deepEqual(errors, []);
  assert(Math.abs(stats.roomAreaSum - stats.perimeterArea) < 1e-6);
});

test('a self-intersecting room is one error naming the room', () => {
  const data = shipped(), bath = data.rooms.find(r => r.id === 'bathroom');
  [bath.polygon[0], bath.polygon[1]] = [bath.polygon[1], bath.polygon[0]];
  const { errors } = validateMeasurements(data);
  assert(errors.some(e => e.id === 'bathroom' && /intersects itself/.test(e.message)), JSON.stringify(errors));
});

test('area drift past 20% warns but does not block', () => {
  const data = shipped();
  for (const v of Object.values(data.vertices)) { v[0] *= 1.15; v[1] *= 1.15; }
  const { errors, warnings } = validateMeasurements(data);
  assert(warnings.some(w => w.id === 'perimeter' && /more than 20% off/.test(w.message)));
  assert(!errors.some(e => /printed/.test(e.message)));
});

test('edited values are valid; editing without a source warns', () => {
  const data = shipped(), room = data.rooms[0];
  room.ceiling.status = 'edited'; delete room.ceiling.source;
  const { errors, warnings } = validateMeasurements(data);
  assert(!ids(errors).includes(room.id));
  assert(warnings.some(w => w.id === room.id && /without a source/.test(w.message)));
  room.ceiling.status = 'guessed';
  assert(validateMeasurements(data).errors.some(e => e.id === room.id && /not one of/.test(e.message)));
});

test('devices an edit left behind warn and never block', () => {
  const data = shipped();
  data.openings = data.openings.filter(o => o.id !== 'bedroom-window');
  const { errors, warnings } = validateMeasurements(data);
  assert.deepEqual(errors, []);
  assert(warnings.some(e => e.id === 'bedroom-blinds' && /missing opening bedroom-window/.test(e.message)));
  const moved = devices.records.map(r => r.id === 'living-tv' ? { ...r, position: [0.5, 1, 0.5] } : r);
  const result = validateMeasurements(shipped(), moved);
  assert.deepEqual(result.errors, []);
  assert(result.warnings.some(w => w.id === 'living-tv' && /outside room living/.test(w.message)));
});

test('unknown references stop early instead of crashing', () => {
  const data = shipped();
  data.walls[0].a = 'ZZ';
  const { errors, stats } = validateMeasurements(data);
  assert.equal(stats, null);
  assert(errors.some(e => /unknown vertex ZZ/.test(e.message)));
});

test('growing past the original outline warns; shrinking does not', () => {
  const grown = shipped(), shrunk = shipped();
  grown.vertices.M[0] -= .3; grown.vertices.N[0] -= .3;
  shrunk.vertices.M[0] += .3; shrunk.vertices.N[0] += .3;
  const outside = data => validateMeasurements(data).warnings.some(w => /original outline/.test(w.message));
  assert(outside(grown)); assert(!outside(shrunk)); assert(!outside(shipped()));
});
