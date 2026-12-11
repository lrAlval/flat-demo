import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { catalogue, pieceSize } from '../src/designs.ts';
import { MODELS, partsOf } from '../src/furniture-parts.ts';

/** The box a model fills. Round parts are measured by the box around them, unless they are upright. */
function bounds(parts) {
  const all = new THREE.Box3();
  for (const { at, size, turn = [0, 0, 0] } of parts) all.union(new THREE.Box3(new THREE.Vector3(-.5, -.5, -.5), new THREE.Vector3(.5, .5, .5))
    .applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(...size))));
  return all;
}
const fits = (name, model, [w, d, h]) => {
  const { min, max } = bounds(partsOf(model, [w, d, h])), want = [[-w / 2, w / 2], [0, h], [-d / 2, d / 2]];
  ['x', 'y', 'z'].forEach((axis, i) => {
    assert(min[axis] >= want[i][0] - .012 && max[axis] <= want[i][1] + .012, `${name} sticks out along ${axis}: ${min[axis].toFixed(3)} to ${max[axis].toFixed(3)}, allowed ${want[i].map(n => n.toFixed(3))}`);
    assert(max[axis] - min[axis] >= (want[i][1] - want[i][0]) * .9, `${name} is too small along ${axis}: ${(max[axis] - min[axis]).toFixed(3)}`);
  });
};

test('every catalogue item has a model that fills its size and stays inside it', () => {
  for (const item of catalogue.items) {
    assert(MODELS[item.model], `${item.id} has no model ${item.model}`);
    fits(item.id, item.model, pieceSize({ item: item.id }, catalogue));
  }
});

test('a resized piece still fits its size, and its parts stay solid', () => {
  for (const item of catalogue.items) for (const by of [.8, 1.4]) {
    const size = pieceSize({ item: item.id }, catalogue).map(n => n * by);
    fits(`${item.id} ×${by}`, item.model, size);
    for (const part of partsOf(item.model, size)) assert(part.size.every(n => n > 0), `${item.id} ×${by} has a part of size ${part.size}`);
  }
});

test('legs and handles keep their real size', () => {
  const thinnest = size => Math.min(...partsOf('desk', size).filter(p => p.finish === 'metal').flatMap(p => p.size));
  assert.equal(thinnest([1, .5, .74]), thinnest([1.6, .8, .74]));
});
