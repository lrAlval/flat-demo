import test from 'node:test';
import assert from 'node:assert/strict';
import raw from '../data/measurements.json' with { type: 'json' };
import { catalogue } from '../src/designs.ts';
import { furnitureMenu, menuFor } from '../src/edit-menu.ts';
import { settle } from '../src/settle.ts';
import { splitWallAt } from '../src/structure-ops.ts';
import { validateMeasurements } from '../src/validate-measurements.ts';

const actions = kind => menuFor(kind && { kind, id: 'x' }).map(i => i.action);

test('each item offers its own actions, and only what can be deleted offers Delete', () => {
  assert(actions('wall').includes('add-door') && actions('wall').includes('split-wall') && actions('wall').includes('push-pull'));
  assert(!actions('opening').includes('add-door'));
  for (const kind of ['wall', 'opening', 'vertex', 'soffit']) assert(actions(kind).includes('delete'), kind);
  for (const kind of ['room', null]) assert(!actions(kind).includes('delete') && actions(kind).includes('start-wall'), String(kind));
});

test('furniture swaps for what serves the same use, and is added from the whole catalogue', () => {
  assert.equal(furnitureMenu(catalogue).length, catalogue.items.length);
  const swaps = furnitureMenu(catalogue, 'sofa-2').map(i => i.action);
  assert(swaps.includes('sofa-bed-2') && !swaps.includes('sofa-2') && !swaps.includes('desk-100'));
});

test('splitting a wall gives both halves a shared corner and changes no room', () => {
  const draft = settle(splitWallAt(raw, 'exterior-11', [2, 5.9])).draft;
  assert.equal(draft.walls.length, raw.walls.length + 1);
  assert.equal(draft.rooms.length, raw.rooms.length);
  assert(Object.values(draft.vertices).some(([x, z]) => x === 2 && z === 5.86), 'the corner is on the wall, not at the pointer');
  assert.deepEqual(validateMeasurements(draft).errors, []);
  assert.throws(() => splitWallAt(raw, 'bedroom-entry', [4.05, 3.4]), /beside it/);
});
