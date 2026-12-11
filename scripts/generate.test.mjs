import test from 'node:test';
import assert from 'node:assert/strict';
import raw from './test-data/space.json' with { type: 'json' };
import scandi from './test-data/example-scandi.json' with { type: 'json' };
import { generateLayouts } from '../src/generate.ts';

const space = raw, empty = { ...scandi, placements: [] }, piece = (layout, id) => layout.placements.find(p => p.id === id);
const sofa = scandi.placements.find(p => p.item === 'sofa-2');

test('the living room gets its essentials, passes the checker, and the same input gives the same options', () => {
  const request = { layout: empty, space, room: 'living' }, progress = [];
  const { options } = generateLayouts(request, p => progress.push(p));
  assert(options.length >= 2, 'a real choice');
  assert(!options.some(o => o.name === 'A desk each'), 'planning one room promises nothing about another');
  assert(progress.at(-1) === 1 && progress.every((p, i) => !i || p >= progress[i - 1]));
  for (const { name, layout, problems, missing, added } of options) {
    assert.deepEqual([problems, missing.filter(m => m.essential)], [[], []], name);
    assert(layout.placements.every(p => p.room === 'living') && added.length === layout.placements.length);
    for (const [item, count] of [['sofa', 1], ['desk-chair', 2], ['folding-chair', 2]]) assert.equal(layout.placements.filter(p => p.item.startsWith(item)).length, count, `${name}: ${item}`);
  }
  assert.deepEqual(generateLayouts(request).options, options);
});

test('locked furniture and other rooms stay as they are in every option', () => {
  const layout = { ...scandi, placements: scandi.placements.map(p => p === sofa ? { ...p, locked: true } : p) };
  const { options } = generateLayouts({ layout, space, room: 'living' });
  assert(options.length);
  for (const option of options) {
    assert.deepEqual(piece(option.layout, sofa.id).position, sofa.position);
    assert.equal(option.layout.placements.filter(p => p.item === 'sofa-2').length, 1, 'no second sofa');
    for (const p of scandi.placements.filter(p => p.room !== 'living')) assert.deepEqual(piece(option.layout, p.id), p);
  }
});

test('an essential with no room is named with a reason', () => {
  const block = { id: 'crate', item: 'wardrobe-120', room: 'bedroom', position: [1.8, 4.6], rotation: 0, size: [2.4, 1.6, 1], locked: true };
  const { options } = generateLayouts({ layout: { ...empty, placements: [block] }, space, room: 'bedroom' });
  assert(options.length);
  for (const { missing } of options) assert(missing.some(m => m.essential && m.label === 'Double bed' && m.reason));
});

test('keeping my furniture only adds to it', () => {
  const { options } = generateLayouts({ layout: scandi, space, room: 'bathroom', keepAll: true });
  for (const { layout, added } of options) {
    assert(added.length && added.every(id => piece(layout, id).room === 'bathroom'));
    for (const p of scandi.placements) assert.deepEqual(piece(layout, p.id), p);
  }
});
