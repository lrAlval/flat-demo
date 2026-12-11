import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { catalogue, createCatalogue, parseDesign, program } from '../src/designs.ts';

const read = f => JSON.parse(readFileSync(new URL(`../data/designs/${f}`, import.meta.url), 'utf8'));
const example = JSON.parse(readFileSync(new URL('./test-data/example-scandi.json', import.meta.url), 'utf8'));

test('every shipped Design parses into typed placements and a palette per mood', () => {
  for (const file of readdirSync(new URL('../data/designs/', import.meta.url))) {
    const d = parseDesign(read(file), catalogue);
    assert(d.placements.length > 0, file);
  }
  const d = parseDesign(example, catalogue);
  assert.deepEqual(Object.keys(d.moods).sort(), ['evening', 'movie', 'reading', 'work']);
  assert.equal(typeof d.placements[0].position[0], 'number');
});

test('a Design placing an item outside the catalogue is refused, naming it', () => {
  const bad = structuredClone(example);
  bad.placements[0].item = 'throne';
  assert.throws(() => parseDesign(bad, catalogue), /throne/);
});

test('malformed colours, statuses, moods and positions are refused', () => {
  const variants = [
    d => { d.palette.accent = 'teal'; },
    d => { d.status = 'maybe'; },
    d => { delete d.moods.movie; },
    d => { d.placements[0].position = [1]; },
    d => { d.placements[1].id = d.placements[0].id; },
  ];
  for (const change of variants) { const d = structuredClone(example); change(d); assert.throws(() => parseDesign(d, catalogue)); }
});

test('the program asks for two desks (one may be in the bedroom), seating for 2 facing the TV and dining for 2 in living', () => {
  const need = Object.fromEntries(program.living.required.map(r => [r.use, r.count]));
  assert.deepEqual(need, { workstation: 1, 'seating-2': 1, 'dining-2': 1 });
  assert.deepEqual(program.living.required.find(r => r.use === 'workstation').flat, { count: 2, rooms: ['living', 'bedroom'] });
  assert.match(program.living.required.find(r => r.use === 'seating-2').rule, /TV/);
  assert(catalogue.items.some(i => i.uses.includes('workstation') && i.size[0] >= 1 && i.size[1] >= .5));
  assert.deepEqual(program.living.required.find(r => r.use === 'workstation').compact, { rooms: ['bedroom'], size: [0.8, 0.45] });
  assert(program.bedroom.optional.some(r => r.use === 'wardrobe') && !program.bedroom.required.some(r => r.use === 'wardrobe'));
});

test('the catalogue refuses bad sizes and unknown tags', () => {
  assert.throws(() => createCatalogue([{ id: 'x', name: 'x', size: [1, 0, 1], tags: [], uses: ['u'] }]), /size/);
  assert.throws(() => createCatalogue([{ id: 'x', name: 'x', size: [1, 1, 1], tags: ['shiny'], uses: ['u'] }]), /shiny/);
});
