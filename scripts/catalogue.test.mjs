import test from 'node:test';
import assert from 'node:assert/strict';
import { browse } from '../src/catalogue.ts';
import { catalogue } from '../src/designs.ts';

const found = options => browse(catalogue, options).flatMap(group => group.items.map(i => i.id));

test('every piece is listed once, under a category', () => assert.deepEqual(found().sort(), catalogue.items.map(i => i.id).sort()));

test('a search for "desk" shows only desks', () => assert.deepEqual(found({ search: ' Desk ' }).sort(), ['desk-100', 'desk-120', 'desk-80', 'desk-wall-fold']));

test('a search finds a whole category, needs every word, and can find nothing', () => {
  assert(found({ search: 'bathroom' }).includes('towel-rail'));
  assert.deepEqual(found({ search: 'wall mirror' }), ['mirror']);
  assert.deepEqual(found({ search: 'piano' }), []);
});

test('a swap offers what serves the same use', () => {
  const swaps = found({ instead: 'sofa-2' });
  assert(swaps.includes('sofa-bed-2') && !swaps.includes('sofa-2') && !swaps.includes('desk-100'));
});
