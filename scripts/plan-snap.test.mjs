import test from 'node:test';
import assert from 'node:assert/strict';
import raw from '../data/measurements.json' with { type: 'json' };
import { snapPoint } from '../src/plan-snap.ts';

const snap = .1;

test('a corner wins over a wall, a wall over the grid', () => {
  assert.deepEqual(snapPoint(raw, [4.08, 3.05], { snap }), { at: raw.vertices.R, onto: 'R' });
  assert.deepEqual(snapPoint(raw, [3, 3.05], { snap }), { at: [3, 3], onto: 'bedroom-top' });
  assert.deepEqual(snapPoint(raw, [3.004, 1.507], { snap }), { at: [3, 1.51], onto: null });
});

test('near an axis of the start it runs straight, and still meets a wall exactly', () => {
  assert.deepEqual(snapPoint(raw, [3.06, 1.5], { snap }, [3, 0]), { at: [3, 1.5], onto: null });
  assert.deepEqual(snapPoint(raw, [3.06, 2.95], { snap }, [3, 0]), { at: [3, 3], onto: 'bedroom-top' });
});

test('Shift keeps 15 degree steps and Alt snaps to nothing', () => {
  const { at } = snapPoint(raw, [4, 1.1], { snap, angle: true }, [3, 0]);
  assert(Math.abs(Math.atan2(at[1], at[0] - 3) - Math.PI / 4) < 1e-5);
  assert.deepEqual(snapPoint(raw, [4.0512347, 3.01], { snap, free: true }), { at: [4.051235, 3.01], onto: null });
});

test('corners being moved are not targets, nor are their walls', () => {
  const { onto } = snapPoint(raw, raw.vertices.H, { snap }, null, ['H']);
  assert.equal(onto, null);
});
