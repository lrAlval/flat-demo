import test from 'node:test';
import assert from 'node:assert/strict';
import example from './test-data/example-scandi.json' with { type: 'json' };
import raw from './test-data/space.json' with { type: 'json' };
import { alignmentOf, boxOf } from '../src/alignment.ts';
import { catalogue } from '../src/designs.ts';
import { layoutProblems } from '../src/layout-ops.ts';
import { moveItem } from '../src/editor-ops.ts';

// Two pieces in the open middle of the living room, away from its walls.
const sofa = { kind: 'piece', id: 'sofa' }, table = { kind: 'piece', id: 'table' };
const scene = (at, rotation = 0) => ({ draft: raw, layout: { id: 'my-layout', name: 'x', placements: [
  { id: 'sofa', item: 'sofa-2', room: 'living', position: [4, 1], rotation: 0 }, { id: 'table', item: 'coffee-table-storage', room: 'living', position: at, rotation }] } });
const drag = (s, delta, options) => moveItem(s, table, delta, { snap: .08, ...options }).snapshot;
const at = s => s.layout.placements[1].position;
const near = (a, b) => assert(Math.abs(a - b) < .0015, `${a} is not ${b}`);

test('a table dragged near the sofa\'s centre line lands on it, and a guide joins them', () => {
  const s = drag(scene([4.5, 2.2]), [-.45, 0]);
  near(at(s)[0], 4);
  const guide = alignmentOf(s, table).guides.find(g => g.axis === 0 && Math.abs(g.at - 4) < .0015);
  assert(guide && guide.from <= boxOf(s, sofa).min[1] + 1e-9 && guide.to >= boxOf(s, table).max[1] - 1e-9);
});

test('edges line up exactly, odd widths included', () => {
  const [w] = catalogue.item('coffee-table-storage').size, left = boxOf(scene([0, 0]), sofa).min[0];
  const s = drag(scene([4.5, 2.2]), [left + w / 2 + .04 - 4.5, 0]);
  near(boxOf(s, table).min[0], left);
  assert(alignmentOf(s, table).guides.some(g => g.axis === 0 && Math.abs(g.at - left) < .0015));
});

test('each axis snaps on its own, and Alt snaps neither', () => {
  const to = [-.45, .013], s = drag(scene([4.5, 2.2]), to);
  near(at(s)[0], 4);
  assert(Math.abs(at(s)[1] - 2.2) < .1);
  const free = at(drag(scene([4.5, 2.2]), to, { free: true }));
  near(free[0], 4.05); near(free[1], 2.213);
});

test('a piece snapped flush touches the wall and the piece beside it without overlapping either', () => {
  // Every spot along the north wall, so some fall exactly on the checker's grid.
  for (let x = 3; x < 4.4; x += .05) {
    const s = drag(scene([x, .5]), [0, -.12]), beside = moveItem({ ...s, layout: { ...s.layout, placements: [{ ...s.layout.placements[0], position: [x + 1.23, .6] }, s.layout.placements[1]] } }, sofa, [0, 0], { snap: .08 }).snapshot;
    near(at(s)[1], .25 + raw.walls.find(w => w.id.startsWith('living-north')).thickness / 2);
    const fits = layoutProblems({ ...example, placements: beside.layout.placements }, raw).filter(p => /overlaps/.test(p.message));
    assert.deepEqual(fits, [], `x = ${x}`);
  }
});

test('only the room the item stands in counts', () => {
  const s = scene([1.5, 4.5]);
  s.layout.placements[1].room = 'bedroom';
  assert(!alignmentOf(drag(s, [0, 0], { free: true }), table).guides.some(g => g.from < 2.9), 'nothing joins it to the living room');
});

test('distances run to the wall face on each side, and a turned piece has none', () => {
  const { gaps } = alignmentOf(scene([4, 2]), table), north = gaps.find(g => g.to[1] < g.from[1]);
  const wall = raw.walls.find(w => w.id.startsWith('living-north'));
  near(north.length, 2 - catalogue.item('coffee-table-storage').size[1] / 2 - wall.thickness / 2);
  assert.deepEqual(alignmentOf(scene([4, 2], 30), table), { guides: [], gaps: [] });
});
