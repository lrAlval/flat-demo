import test from 'node:test';
import assert from 'node:assert/strict';
import { apartment } from '../src/apartment-model.ts';
import { createDevices, devices, lightIntensity, LIGHT_INTENSITY } from '../src/devices.ts';
import { reduceTwin, initialTwin } from '../src/twin-contract.ts';

const light = { id: 'l', kind: 'light', room: 'living', position: [4.4, 2, 1.8], status: 'estimated', state: { on: true } };
const make = (...records) => createDevices(records, apartment);

test('the shipped devices load: a light in every room, a speaker, a TV and blinds', () => {
  const kinds = Object.values(devices.states).map(d => d.kind);
  for (const room of apartment.measurements.rooms)
    assert(devices.records.some(r => r.kind === 'light' && r.room === room.id), `no light in ${room.id}`);
  for (const kind of ['speaker', 'tv', 'blinds']) assert(kinds.includes(kind), `no ${kind}`);
});

test('invalid records fail naming the device', () => {
  assert.throws(() => make({ ...light, room: 'attic' }), /Device l: unknown room attic/);
  assert.throws(() => make(light, light), /Device l: duplicate id/);
  assert.throws(() => make({ ...light, kind: 'fan' }), /unknown kind fan/);
  assert.throws(() => make({ ...light, position: [0.5, 2, 0.5] }), /outside room living/);
  assert.throws(() => make({ ...light, position: [4.4, 3, 1.8] }), /height 3 is outside/);
  assert.throws(() => make({ ...light, status: 'verified' }), /must be "estimated"/);
  assert.throws(() => make({ ...light, state: { brightness: 2 } }), /Device l: state: .*brightness must be within 0-1/);
  assert.throws(() => make({ ...light, state: { volume: 1 } }), /has no setting volume/);
  assert.throws(() => make({ id: 'b', kind: 'blinds', room: 'bedroom', openings: ['nope'], status: 'estimated', state: {} }), /unknown opening nope/);
});

test('records fill unset state from kind defaults', () => {
  assert.deepEqual(make(light).states.l, { kind: 'light', on: true, brightness: 1, kelvin: 2700 });
});

test('light output follows its state, whoever sets it', () => {
  // A fake bridge only sends contract events; the render values follow the resulting state.
  const twin = reduceTwin(initialTwin(make(light).states), { type: 'SET_DEVICE', id: 'l', patch: { brightness: 0.2 } });
  assert.equal(lightIntensity(twin.devices.l), 0.2 * LIGHT_INTENSITY);
  assert.equal(lightIntensity(reduceTwin(twin, { type: 'SET_DEVICE', id: 'l', patch: { on: false } }).devices.l), 0);
});
