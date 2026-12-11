import test from 'node:test';
import assert from 'node:assert/strict';
import raw from './test-data/space.json' with { type: 'json' };
import { openingsObstructed } from '../src/design-check.ts';
import { readRooms } from '../src/room-shape.ts';

const flat = readRooms(raw), zone = (shape, name) => shape.zones.find(z => `${z.room} ${z.name}` === name);

test('rooms are divided by what happens in them', () => {
  for (const name of ['living entry', 'living work', 'living lounge', 'living dining', 'bedroom sleep', 'kitchen kitchen', 'bathroom bathroom', 'balcony balcony']) assert(zone(flat, name)?.area > .2, name);
  for (const name of ['living work', 'living lounge', 'living dining']) assert(zone(flat, name).area > 1, `${name} is ${zone(flat, name).area} m2`);
});

test('no zone crosses a wall, overlaps another or blocks a door', () => {
  const seen = new Set(), { floor } = flat, doors = openingsObstructed(raw);
  for (const z of flat.zones) {
    for (const i of z.cells) {
      assert(floor.room[i] === z.room && !floor.blocked[i] && !seen.has(i));
      seen.add(i);
      if (z.name !== 'entry') assert.deepEqual(doors({ contains: ([x, y]) => Math.hypot(x - floor.centre(i)[0], y - floor.centre(i)[1]) < .03, top: .1 }), []);
    }
  }
});

test('each zone is one connected part of the floor', () => {
  for (const { room, name, cells } of flat.zones) {
    const left = new Set(cells), queue = [cells[0]];
    left.delete(cells[0]);
    for (const i of queue) for (const j of [i - 1, i + 1, i - flat.floor.nx, i + flat.floor.nx]) if (left.delete(j)) queue.push(j);
    assert.equal(left.size, 0, `${room} ${name}`);
  }
});

test('standing runs know their room, length and the height above them', () => {
  const of = (room, wall) => flat.runs.filter(r => r.room === room && r.wall === wall);
  assert(of('living', 'living-north').some(r => r.length > 3), 'the long north wall');
  assert(!flat.runs.some(r => r.wall === 'bathroom-hall-front' && r.length > .5), 'nothing stands across a doorway');
  assert(of('living', 'balcony-glazing').every(r => r.glass) && of('living', 'living-north').every(r => !r.glass), 'fixed glass is told apart');
  assert(!of('kitchen', 'bath-east').length && flat.hanging.some(r => r.room === 'kitchen' && r.wall === 'bath-east'), 'the counters take the wall, but something can hang above them');
  assert(flat.runs.filter(r => r.wall === 'bedroom-top' && r.room === 'bedroom').every(r => r.height <= 2.13), 'under the soffit');
  assert(flat.runs.filter(r => r.wall === 'exterior-13').some(r => r.height === .9), 'under the window sill');
  for (const r of flat.runs) assert(r.length >= .3 && Math.abs(Math.hypot(r.to[0] - r.from[0], r.to[1] - r.from[1]) - r.length) < 1e-6);
});

test('moving a wall moves the zones', () => {
  const moved = structuredClone(raw);
  for (const id of ['A', 'Q', 'B']) moved.vertices[id][1] -= .5;
  const total = shape => shape.zones.filter(z => z.room === 'living').reduce((s, z) => s + z.area, 0);
  assert(total(readRooms(moved)) > total(flat) + 1);
});

test('the same Space always reads the same', () => {
  const { zones, runs, clear } = readRooms(raw);
  assert.deepEqual({ zones, runs, clear }, { zones: flat.zones, runs: flat.runs, clear: flat.clear });
});
