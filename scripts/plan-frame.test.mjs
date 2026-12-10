import test from 'node:test';
import assert from 'node:assert/strict';
import { centreOf, frameAround, panBy, zoomAt } from '../src/plan-frame.ts';

const near = (a, b) => assert(Math.abs(a - b) < 1e-9, `${a} ~ ${b}`);
const frame = frameAround([[0, 0], [7, 6]], .5);

test('a frame surrounds its points with the margin', () => {
  assert.deepEqual(frame, { x: -.5, z: -.5, width: 8, depth: 7 });
});

test('zooming keeps the point under the pointer still and the shape of the frame', () => {
  const at = [4.65, 5], zoomed = zoomAt(frame, at, 2);
  near(zoomed.width, 4);
  near(zoomed.width / zoomed.depth, frame.width / frame.depth);
  near((at[0] - zoomed.x) / zoomed.width, (at[0] - frame.x) / frame.width);
  near((at[1] - zoomed.z) / zoomed.depth, (at[1] - frame.z) / frame.depth);
});

test('zoom stops at its limits without drifting', () => {
  const closest = zoomAt(frame, [1, 1], 1e6);
  assert.equal(closest.width, .5);
  const again = zoomAt(closest, [1, 1], 2);
  near(again.x, closest.x); near(again.z, closest.z);
  assert.equal(zoomAt(frame, [1, 1], 1e-6).width, 40);
});

test('panning moves the centre', () => {
  const [x, z] = centreOf(panBy(frame, [1, -2]));
  near(x, 4.5); near(z, 1);
});
