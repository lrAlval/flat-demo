import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import space from './test-data/space.json' with { type: 'json' };
import { catalogue, parseDesign } from '../src/designs.ts';
import { diffDesigns, mixDesigns, setStatus } from '../src/design-actions.ts';

const example = parseDesign(JSON.parse(readFileSync(new URL('./test-data/example-scandi.json', import.meta.url), 'utf8')), catalogue);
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
  const { design, check } = mixDesigns([example, other], { rooms: { living: 'example-scandi', bedroom: 'other', balcony: 'other' }, palette: 'other' }, space);
  assert.equal(design.palette.accent, '#aa3311');
  assert.equal(design.status, 'proposed');
  assert.equal(design.placements.length, example.placements.length);
  assert.equal(new Set(design.placements.map(p => p.id)).size, design.placements.length, 'ids stay unique');
  assert.equal(check.ok, true, check.rejections.map(r => r.message).join('\n'));
});

test('a mix that breaks a rule is reported, not hidden', () => {
  const { check } = mixDesigns([example, third], { rooms: { living: 'third', bedroom: 'example-scandi' }, palette: 'example-scandi' }, space);
  assert.equal(check.ok, false);
  assert(check.rejections.some(r => /does not face/.test(r.message)));
});

test('a diff names the pieces added, removed and moved per room, and the palette roles that change', () => {
  const p = (item, room, position, rotation = 0) => ({ id: `${item}-${position}`, item, room, position, rotation });
  const base = { ...example, placements: [p('sofa', 'living', [1, 1]), p('desk', 'living', [2, 2]), p('bed', 'bedroom', [1, 4])] };
  const next = { ...example, palette: { ...example.palette, accent: '#000000' },
    placements: [p('sofa', 'living', [1, 1]), p('desk', 'living', [3, 2]), p('chair', 'living', [3, 3]), p('bed', 'bedroom', [1, 4], 90)] };
  assert.deepEqual(diffDesigns(base, next), { palette: ['accent'], rooms: [
    { room: 'living', added: ['chair'], removed: [], moved: ['desk'] },
    { room: 'bedroom', added: [], removed: [], moved: ['bed'] },
  ] });
  assert.deepEqual(diffDesigns(base, base), { palette: [], rooms: [] });
  assert.deepEqual(diffDesigns(next, base).rooms[0], { room: 'living', added: [], removed: ['chair'], moved: ['desk'] });
});
