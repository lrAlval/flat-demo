import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import raw from '../data/measurements.json' with { type: 'json' };
import { checkDesign } from '../src/design-check.ts';
import { catalogue, parseDesign } from '../src/designs.ts';
import { initialEditor, reduceEditor } from '../src/editor-state.ts';
import { landEdit } from '../src/land-edit.ts';
import { drawWall } from '../src/structure-ops.ts';

const layout = parseDesign(JSON.parse(readFileSync(new URL('../data/designs/example-scandi.json', import.meta.url), 'utf8')), catalogue);
const start = { draft: raw, layout }, piece = (l, id) => l.placements.find(p => p.id === id);
const wall = (from, to) => landEdit({ ...start, draft: drawWall(raw, from, to) }, start, [layout]);
const misfit = ({ draft, layout }, id) => { const c = checkDesign(layout, { space: draft }); return c.stale.some(s => s.id === id) || c.rejections.some(r => r.id === id && ['fit', 'opening'].includes(r.rule)); };

test('a wall drawn through the sofa moves it clear, names it, and leaves every other piece alone', () => {
  const [x, z] = piece(layout, 'sofa').position;
  const { snapshot, notice } = wall([x, z - .6], [x, z + .6]);
  assert(!misfit(snapshot, 'sofa'), notice);
  assert.equal(piece(snapshot.layout, 'sofa').room, 'living');
  assert.match(notice, /Moved sofa out of the way/);
  assert.match(notice, /My layout/);
  for (const p of layout.placements) if (p.id !== 'sofa') assert.deepEqual(piece(snapshot.layout, p.id), p);
  assert.deepEqual(piece(layout, 'sofa').position, [x, z], 'the Design it came from is untouched');
  const landed = reduceEditor(initialEditor(raw, layout), { type: 'COMMIT', ...snapshot, notice });
  const undone = reduceEditor(landed, { type: 'UNDO' });
  assert(undone.layout === layout && undone.draft.walls.length === raw.walls.length, 'one undo takes back both');
});

test('a piece against a wall stays against one', () => {
  const wardrobe = piece(layout, 'wardrobe'), [x, z] = wardrobe.position;
  const { snapshot } = wall([x, 5.86], [x, 5.86 - .9]), now = piece(snapshot.layout, 'wardrobe');
  assert(Math.hypot(now.position[0] - x, now.position[1] - z) > .1);
  assert(!misfit(snapshot, 'wardrobe'));
});

test('a bed with no room left stays where it is and is marked', () => {
  // A bed this wide fits the bedroom, but neither half of it.
  const wide = { ...layout, placements: layout.placements.map(p => p.id === 'bed' ? { ...p, size: [2.3, 1.95, .5] } : p) }, bed = piece(wide, 'bed'), [x] = bed.position;
  assert(!misfit({ draft: raw, layout: wide }, 'bed'));
  const { snapshot, notice } = landEdit({ draft: drawWall(raw, [x, 3.16], [x, 5.86]), layout: wide }, { draft: raw, layout: wide }, [wide]);
  assert.deepEqual(piece(snapshot.layout, 'bed').position, bed.position);
  assert(misfit(snapshot, 'bed'));
  assert.match(notice, /bed/);
});

test('an edit that hits no furniture leaves the layout as it is', () => {
  const draft = structuredClone(raw);
  draft.rooms[0].name = 'Lounge';
  assert.equal(landEdit({ draft, layout }, start, [layout]).snapshot.layout, layout);
});
