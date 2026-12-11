import test from 'node:test';
import assert from 'node:assert/strict';
import raw from '../data/measurements.json' with { type: 'json' };
import { createApartmentModel, polygonArea } from '../src/apartment-model.ts';
import { settle } from '../src/settle.ts';
import { pushWall, sidesOf, stretchBetween } from '../src/structure-ops.ts';
import { validateMeasurements } from '../src/validate-measurements.ts';

const area = (draft, id) => { const m = createApartmentModel(draft); return polygonArea(m.polygon(id === 'flat' ? draft.perimeter : m.room(id).polygon)); };
const near = (a, b) => assert(Math.abs(a - b) < 1e-4, `${a} is not ${b}`);
/** Push towards a room (or outside), whichever way the wall was drawn. */
const push = (stretch, towards, depth) => {
  const sides = sidesOf(raw, { wall: stretch.wall, offset: stretch.start, width: stretch.width });
  assert(sides.includes(towards), `${stretch.wall} has ${sides}`);
  return settle(pushWall(raw, stretch, sides[0] === towards ? depth : -depth)).draft;
};
const errors = draft => validateMeasurements(draft).errors.map(e => e.message);
const outer = raw.walls.find(w => { const m = createApartmentModel(raw), { a, b } = m.wallAxis(w); return a[1] === 0 && b[1] === 0 && Math.max(a[0], b[0]) > 5; });

test('a 0.6 m stretch pulled 0.3 m into the living room takes 0.18 m² from it, with no errors', () => {
  const draft = push(stretchBetween(raw, outer.id, [4, 0], [4.6, 0]), 'living', .3);
  near(area(draft, 'living'), area(raw, 'living') - .18);
  near(area(draft, 'flat'), area(raw, 'flat') - .18);
  assert.deepEqual(errors(draft), []);
  assert.equal(draft.walls.length, raw.walls.length + 4);
});

test('an outer wall pushed out grows the flat and warns', () => {
  const draft = push(stretchBetween(raw, outer.id, [4, 0], [4.6, 0]), 'outside', .3);
  near(area(draft, 'living'), area(raw, 'living') + .18);
  assert.deepEqual(errors(draft), []);
  const before = validateMeasurements(raw).warnings.length;
  assert(validateMeasurements(draft).warnings.length > before);
});

test('an inner wall gives to one room what it takes from the other', () => {
  const wall = raw.walls.find(w => { const s = sidesOf(raw, { wall: w.id, offset: .3, width: .4 }); return s.includes('bathroom') && s.includes('kitchen'); });
  const draft = push({ wall: wall.id, start: .3, width: .4 }, 'bathroom', .1);
  near(area(draft, 'bathroom'), area(raw, 'bathroom') - .04);
  near(area(draft, 'kitchen'), area(raw, 'kitchen') + .04);
  near(area(draft, 'flat'), area(raw, 'flat'));
  assert.deepEqual(errors(draft), []);
});

test('a window on the stretch moves with it, whole', () => {
  const o = raw.openings.find(o => o.id === 'bedroom-window'), sides = sidesOf(raw, o);
  const draft = push({ wall: o.wall, start: o.offset + .2, width: .4 }, sides[0], .15), now = draft.openings.find(x => x.id === o.id);
  assert.equal(now.width, o.width);
  const at = (d, x) => { const m = createApartmentModel(d); return m.wallAxis(d.walls.find(w => w.id === x.wall)).at(x.offset + x.width / 2); };
  near(Math.hypot(at(draft, now)[0] - at(raw, o)[0], at(draft, now)[1] - at(raw, o)[1]), .15);
});

test('every wall can be pushed at its start, middle and end, both ways, and stays valid', () => {
  const broken = [];
  for (const w of raw.walls) {
    const { length } = createApartmentModel(raw).wallAxis(w), width = Math.min(.3, length);
    for (const start of [0, (length - width) / 2, length - width]) for (const depth of [.1, -.1]) {
      const found = errors(settle(pushWall(raw, { wall: w.id, start, width }, depth)).draft);
      if (found.length) broken.push(`${w.id} ${start.toFixed(2)} ${depth}: ${found.join('; ')}`);
    }
  }
  assert.deepEqual(broken, []);
});

test('a click marks 0.6 m around it, inside the wall, and nothing to push says so', () => {
  const length = createApartmentModel(raw).wallAxis(outer).length, s = stretchBetween(raw, outer.id, [100, 0], [100, 0]);
  assert.equal(s.width, .6);
  assert(s.start >= 0 && s.start + s.width <= length + 1e-9);
  assert.throws(() => pushWall(raw, s, 0), /depth/);
  assert.throws(() => pushWall(raw, { ...s, width: 0 }, .1), /longer/);
});
