import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import raw from './test-data/space.json' with { type: 'json' };
import { catalogue, heightOf, parseDesign } from '../src/designs.ts';
import { editItem, moveItem, rotationTowards } from '../src/editor-ops.ts';
import { layoutProblems } from '../src/layout-ops.ts';

const layout = parseDesign(JSON.parse(readFileSync(new URL('./test-data/example-scandi.json', import.meta.url), 'utf8')), catalogue);
const start = { draft: raw, layout }, sofa = { kind: 'piece', id: 'sofa' };
const of = (s, id = 'sofa') => s.layout.placements.find(p => p.id === id);
const problems = s => layoutProblems(s.layout, s.draft).map(p => p.message).join('\n');

test('a piece turns to face the pointer: any angle, 15 degree steps, or settling on quarter turns', () => {
  for (const [to, degrees] of [[[0, 1], 0], [[-1, 0], 90], [[0, -1], 180], [[1, 0], 270]]) assert.equal(rotationTowards([0, 0], to), degrees);
  const at = degrees => [-Math.sin(degrees * Math.PI / 180), Math.cos(degrees * Math.PI / 180)];
  assert.equal(rotationTowards([0, 0], at(33)), 33);
  assert.equal(rotationTowards([0, 0], at(33), { angle: true }), 30);
  assert.equal(rotationTowards([0, 0], at(87)), 90);
  assert.equal(rotationTowards([0, 0], at(87), { free: true }), 87);
  assert.equal(rotationTowards([0, 0], at(359.8), { free: true }), 0);
});

test('a nudge moves by exactly its step, however close something to snap to is', () => {
  const [x, z] = of(start).position, s = moveItem(start, sofa, [.1, -.01], { snap: 0, free: true }).snapshot;
  assert.deepEqual(of(s).position, [Number((x + .1).toFixed(3)), Number((z - .01).toFixed(3))]);
});

test('a piece keeps the height the owner gives it, and the checker judges it there', () => {
  assert.equal(heightOf(of(start), catalogue), 0);
  const raised = editItem(start, sofa, 'bottom', 1.2);
  assert.equal(of(raised).height, 1.2);
  assert.deepEqual(parseDesign(JSON.parse(JSON.stringify(raised.layout)), catalogue).placements, raised.layout.placements);
  assert.match(problems(raised), /sofa .*hangs above the floor but its back is not against a wall/);
  assert.match(problems(editItem(start, sofa, 'bottom', 2)), /sofa reaches 2.80 m, above the 2.44 m ceiling/);
  assert.equal(of(editItem(raised, sofa, 'bottom', -1)).height, 0, 'never below the floor');
  assert.throws(() => parseDesign({ ...layout, placements: [{ ...of(start), height: -1 }] }, catalogue), /height/);
});

test('a wall-mounted piece can be hung lower than its catalogue height', () => {
  const s = { draft: raw, layout: { ...layout, placements: [...layout.placements, { id: 'mirror', item: 'mirror-cabinet', room: 'bathroom', position: [5.12, 4.2], rotation: 90 }] } }, mirror = { kind: 'piece', id: 'mirror' };
  assert.equal(heightOf(of(s, 'mirror'), catalogue), 1.2);
  assert(!/mirror/.test(problems(s)));
  assert.match(problems(editItem(s, mirror, 'bottom', .5)), /mirror .*overlaps basin/);
});
