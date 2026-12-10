import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import raw from '../data/measurements.json' with { type: 'json' };
import { catalogue, parseDesign } from '../src/designs.ts';
import { checkDesign } from '../src/design-check.ts';
import { addWall } from '../src/structure-ops.ts';

const example = parseDesign(JSON.parse(readFileSync(new URL('../data/designs/example-scandi.json', import.meta.url), 'utf8')), catalogue);
const withPieces = (...pieces) => ({ ...example, placements: [...example.placements, ...pieces] });
const without = id => ({ ...example, placements: example.placements.filter(p => p.id !== id) });
const messages = r => r.rejections.map(x => `${x.rule}: ${x.message}`).join('\n');

test('the reference Design passes every hard rule and gets a scorecard', () => {
  const r = checkDesign(example);
  assert.equal(r.ok, true, messages(r));
  assert.equal(r.scorecard.focal.living, true);
  assert(r.scorecard.colour.score > 0 && r.scorecard.colour.score <= 1);
  assert(r.scorecard.multifunction > 0);
});

test('a bed missing 0.60 m access on one side is rejected, naming the bed', () => {
  const r = checkDesign(withPieces({ id: 'shelf', item: 'shelf-tall', room: 'bedroom', position: [1.0, 3.45], rotation: 0 }));
  assert(r.rejections.some(x => x.id === 'bed' && /access/.test(x.message)), messages(r));
});

test('a desk in the bedroom door swing is rejected, naming the door', () => {
  const r = checkDesign(withPieces({ id: 'desk-door', item: 'desk-100', room: 'bedroom', position: [3.7, 3.45], rotation: 90 }));
  assert(r.rejections.some(x => x.rule === 'opening' && /bedroom-door/.test(x.message)), messages(r));
});

test('narrowing the hall below 0.75 m is rejected for circulation', () => {
  const r = checkDesign(withPieces({ id: 'hall-shelf', item: 'shelf-tall', room: 'living', position: [4.95, 3.45], rotation: 270 }));
  assert(r.rejections.some(x => x.rule === 'circulation'), messages(r));
});

test('one desk in the living room fails the program', () => {
  const r = checkDesign(without('desk-east'));
  assert(r.rejections.some(x => x.rule === 'program' && /workstation/.test(x.message)), messages(r));
});

test('splitting the bedroom in the editor makes the pieces left outside it stale, never moved', () => {
  const space = addWall(raw, 'S', 'M');
  const r = checkDesign(example, { space });
  assert(r.stale.length > 0 && r.stale.every(s => ['bed', 'wardrobe'].includes(s.id)), JSON.stringify(r.stale));
  assert.equal(r.ok, false);
  assert.deepEqual(example.placements.find(p => p.id === 'bed').position, [1.07, 4.45]);
});

test('pieces inside walls, under low soffits or covering devices are rejected', () => {
  assert(checkDesign(withPieces({ id: 'in-wall', item: 'desk-100', room: 'living', position: [2.05, 2.4], rotation: 270 })).rejections.some(x => x.rule === 'fit'));
  assert(checkDesign(withPieces({ id: 'on-speaker', item: 'shelf-tall', room: 'living', position: [5.6, 0.3], rotation: 0 })).rejections.some(x => x.rule === 'device' && /speaker/.test(x.message)));
  assert(checkDesign(withPieces({ id: 'by-window', item: 'shelf-tall', room: 'bedroom', position: [0.6, 3.27], rotation: 0 })).rejections.some(x => /sliding window/.test(x.message)));
  const sofa = example.placements.find(p => p.id === 'sofa');
  assert(checkDesign({ ...example, placements: example.placements.map(p => p === sofa ? { ...p, rotation: 0 } : p) }).rejections.some(x => /does not face/.test(x.message)));
});

test('wall-mounted pieces hang over fixtures below them but not into ones at their height', () => {
  const mirror = { id: 'mirror', item: 'mirror-cabinet', room: 'bathroom', position: [5.12, 4.2], rotation: 90 };
  assert.equal(checkDesign(withPieces(mirror)).ok, true, messages(checkDesign(withPieces(mirror))));
  const rail = { id: 'rail', item: 'kitchen-wall-rail', room: 'kitchen', position: [5.38, 3.5], rotation: 270 };
  assert.equal(checkDesign(withPieces(rail)).ok, true, 'reached across the counter, under the wall cabinets');
  const tall = { ...catalogue.item('kitchen-wall-rail'), id: 'tall-rail', mount: 1.6 };
  const r = checkDesign(withPieces({ ...rail, item: 'tall-rail' }), { catalogue: { items: [...catalogue.items, tall], item: id => id === 'tall-rail' ? tall : catalogue.item(id) } });
  assert(r.rejections.some(x => x.id === 'rail' && /kitchen-upper-cabinets|kitchen-sink-wall-cabinet/.test(x.message)), messages(r));
});

test('a wall-mounted piece away from any wall is rejected', () => {
  const r = checkDesign(withPieces({ id: 'floating', item: 'mirror-cabinet', room: 'living', position: [4.4, 2.4], rotation: 0 }));
  assert(r.rejections.some(x => x.id === 'floating' && /not against a wall/.test(x.message)), messages(r));
});

test('a wall-mounted piece leaves the floor below it walkable', () => {
  // On the floor, the same cabinet narrows the living room's main path to the balcony door.
  const cabinet = withPieces({ id: 'cabinet', item: 'mirror-cabinet', room: 'living', position: [3.0, 2.9], rotation: 180 });
  const onFloor = checkDesign(cabinet, { catalogue: { items: catalogue.items, item: id => ({ ...catalogue.item(id), mount: undefined }) } });
  assert(onFloor.rejections.some(x => x.rule === 'circulation'), messages(onFloor));
  const hung = checkDesign(cabinet);
  assert.equal(hung.ok, true, messages(hung));
});

test('the second desk may move to the bedroom, but living keeps at least one', () => {
  const bedroomDesk = { ...example, placements: example.placements.map(p =>
    p.id === 'desk-east' ? { ...p, room: 'bedroom', position: [3.0, 5.08], rotation: 180 } : p.id === 'chair-east' ? { ...p, room: 'bedroom', position: [3.0, 4.5], rotation: 0 } : p)
    .filter(p => p.id !== 'wardrobe').concat({ id: 'wardrobe', item: 'wardrobe-120', room: 'bedroom', position: [1.3, 5.5], rotation: 180 }) };
  const split = checkDesign(bedroomDesk);
  assert(!split.rejections.some(x => x.rule === 'program' && /workstation/.test(x.message)), messages(split));
  const none = checkDesign({ ...example, placements: example.placements.filter(p => !['desk-west', 'chair-west'].includes(p.id))
    .map(p => p.id === 'desk-east' ? { ...p, room: 'bedroom', position: [3.0, 5.08], rotation: 180 } : p.id === 'chair-east' ? { ...p, room: 'bedroom', position: [3.0, 4.5], rotation: 0 } : p) });
  assert(none.rejections.some(x => x.rule === 'program' && /living needs 1 × workstation/.test(x.message)), messages(none));
  assert(none.rejections.some(x => x.rule === 'program' && /flat needs 2 × workstation/.test(x.message)), messages(none));
});
