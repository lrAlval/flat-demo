import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { catalogue, parseDesign } from '../src/designs.ts';
import { mixDesigns, setStatus } from '../src/design-actions.ts';

const example = parseDesign(JSON.parse(readFileSync(new URL('../data/designs/example-scandi.json', import.meta.url), 'utf8')), catalogue);
const other = { ...structuredClone(example), id: 'other', status: 'proposed', palette: { ...example.palette, accent: '#aa3311' } };
const third = { ...structuredClone(example), id: 'third', status: 'kept',
  placements: example.placements.map(p => p.id === 'sofa' ? { ...p, rotation: 0 } : p) }; // sofa turned away from the TV

test('choosing a Design demotes the previous choice to kept', () => {
  const changed = setStatus([example, other], 'other', 'chosen');
  assert.deepEqual(changed.map(d => [d.id, d.status]), [['other', 'chosen'], ['example-scandi', 'kept']]);
  assert.deepEqual(setStatus([example], 'example-scandi', 'chosen'), []);
  assert.throws(() => setStatus([example], 'nope', 'kept'));
});

test('a mix takes rooms and palette from different Designs and is checked', () => {
  const { design, check } = mixDesigns([example, other], { rooms: { living: 'example-scandi', bedroom: 'other', balcony: 'other' }, palette: 'other' });
  assert.equal(design.palette.accent, '#aa3311');
  assert.equal(design.status, 'proposed');
  assert.equal(design.placements.length, example.placements.length);
  assert.equal(new Set(design.placements.map(p => p.id)).size, design.placements.length, 'ids stay unique');
  assert.equal(check.ok, true, check.rejections.map(r => r.message).join('\n'));
});

test('a mix that breaks a rule is reported, not hidden', () => {
  const { check } = mixDesigns([example, third], { rooms: { living: 'third', bedroom: 'example-scandi' }, palette: 'example-scandi' });
  assert.equal(check.ok, false);
  assert(check.rejections.some(r => /does not face/.test(r.message)));
});
