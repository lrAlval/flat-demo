import test from 'node:test';
import assert from 'node:assert/strict';
import raw from '../data/measurements.json' with { type: 'json' };
import { createApartmentModel } from '../src/apartment-model.ts';
import { newProblems, dragVertices } from '../src/editor-state.ts';
import { validateMeasurements } from '../src/validate-measurements.ts';

const at = (d, id) => d.vertices[id];

test('a vertex drag lands on the 1 cm grid and its walls follow', () => {
  const { draft } = dragVertices(raw, ['H'], [0, 0.505]);
  assert.deepEqual(at(draft, 'H'), [raw.vertices.H[0], Number((raw.vertices.H[1] + .51).toFixed(2))]);
  const wall = draft.walls.find(w => w.a === 'H' || w.b === 'H');
  assert.notEqual(createApartmentModel(draft).wallAxis(wall).length, createApartmentModel(raw).wallAxis(raw.walls.find(w => w.id === wall.id)).length);
  assert.notDeepEqual(raw.vertices.H, at(draft, 'H'), 'start Space untouched');
});

test('ending within 2 cm of another vertex snaps onto it without merging ids', () => {
  const [ax, az] = raw.vertices.A, [qx, qz] = raw.vertices.Q;
  const { draft, snapTo } = dragVertices(raw, ['A'], [qx - ax - .015, qz - az]);
  assert.equal(snapTo, 'Q');
  assert.deepEqual(at(draft, 'A'), raw.vertices.Q);
  assert('A' in draft.vertices && 'Q' in draft.vertices);
  assert.equal(dragVertices(raw, ['A'], [qx - ax - .015, qz - az], { free: true }).snapTo, null, 'Alt disables snapping');
});

test('a move that makes rooms overlap reports the problem; a harmless one reports none', () => {
  const [ux, uz] = raw.vertices.U;
  const crossing = dragVertices(raw, ['R'], [ux - raw.vertices.R[0] + .5, uz - raw.vertices.R[1] + .5]).draft;
  assert(newProblems(raw, crossing).length > 0);
  assert.deepEqual(newProblems(raw, dragVertices(raw, ['H'], [0, .1]).draft), []);
});

test('outlines that pass through a corner follow it: moving B or P leaves no gaps', () => {
  // Q lies on the perimeter edge A-B, and P on the wall O-R, without being a corner of either.
  for (const [id, delta] of [['B', [0, -.2]], ['P', [0, .1]], ['A', [-.1, .1]], ['Q', [.1, 0]]]) {
    const { draft } = dragVertices(raw, [id], delta);
    assert.deepEqual(validateMeasurements(draft).errors, [], id);
  }
});

test('shortening a wall below an opening clamps the opening to it', () => {
  const opening = raw.openings.find(o => o.wall === 'exterior-2');
  const wall = raw.walls.find(w => w.id === 'exterior-2'), [a, b] = [raw.vertices[wall.a], raw.vertices[wall.b]];
  // Pull b most of the way towards a.
  const { draft } = dragVertices(raw, [wall.b], [(a[0] - b[0]) * .8, (a[1] - b[1]) * .8]);
  const length = createApartmentModel(draft).wallAxis(draft.walls.find(w => w.id === wall.id)).length;
  const o = draft.openings.find(x => x.id === opening.id);
  assert(o.offset + o.width <= length + 1e-9, `${o.offset}+${o.width} fits ${length}`);
});

test('Shift constrains the move to 15° steps', () => {
  const { draft } = dragVertices(raw, ['H'], [.3, .02], { angle: true });
  assert.equal(at(draft, 'H')[1], raw.vertices.H[1]);
});
