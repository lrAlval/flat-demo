import test from 'node:test';
import assert from 'node:assert/strict';
import space from './test-data/space.json' with { type: 'json' };
import { createApartmentModel } from '../src/apartment-model.ts';
import { frontWalls } from '../src/cutaway.ts';

const flat = createApartmentModel(space), from = (camera, room = null) => frontWalls(flat, camera, room);

test('only the outer walls facing the camera are in front, from every side', () => {
  for (const [camera, near, far] of [[[3.8, 14], 'exterior-11', 'living-north'], [[3.8, -8], 'living-north', 'exterior-11'], [[15, 3], 'exterior-2', 'exterior-14'], [[-8, 3], 'exterior-14', 'exterior-2']]) {
    assert(from(camera).includes(near), `${near} from ${camera}`);
    assert(!from(camera).includes(far), `${far} from ${camera}`);
    assert(!from(camera).includes('bath-east'), 'inner walls stay');
  }
});

test('going to a room also lowers the inner walls between it and the camera', () => {
  assert(from([15, 4.8], 'bathroom').includes('bath-east'));
  assert(!from([-8, 4.8], 'bathroom').includes('bath-east'));
});

test('a camera inside the flat has nothing in front', () => assert.deepEqual(from([4.5, 1.5]), []));
