import test from 'node:test';
import assert from 'node:assert/strict';
import scandi from './test-data/example-scandi.json' with { type: 'json' };
import { catalogue, parseDesign } from '../src/designs.ts';
import { materialsOf, restyle, styles } from '../src/styles.ts';

test('every style gives a valid layout with the same furniture', () => {
  for (const style of styles) {
    const layout = parseDesign(restyle(scandi, style), catalogue);
    assert.deepEqual(layout.placements, scandi.placements);
    assert.deepEqual([layout.style, layout.palette, materialsOf(layout)], [style.id, style.palette, style.materials]);
  }
});

test('repainting a layout leaves the preset alone, and a mix still has materials', () => {
  const layout = restyle(scandi, styles[1]);
  layout.moods.work.ambient = 0;
  assert.equal(styles[1].moods.work.ambient, 1);
  assert(materialsOf({ style: 'mix' }).metal);
});
