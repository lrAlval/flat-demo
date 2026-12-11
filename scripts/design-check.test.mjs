import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import raw from './test-data/space.json' with { type: 'json' };
import { catalogue, parseDesign } from '../src/designs.ts';
import { checkDesign as checkIn } from '../src/design-check.ts';
import { drawWall } from '../src/structure-ops.ts';

const example = parseDesign(JSON.parse(readFileSync(new URL('./test-data/example-scandi.json', import.meta.url), 'utf8')), catalogue);
const checkDesign = (design, context) => checkIn(design, { space: raw, ...context });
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
  const space = drawWall(raw, raw.vertices.S, raw.vertices.M);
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

const japandi = parseDesign(JSON.parse(readFileSync(new URL('./test-data/round1-japandi-window-desks.json', import.meta.url), 'utf8')), catalogue);
const turned = (design, id, rotation) => ({ ...design, placements: design.placements.map(p => p.id === id ? { ...p, rotation } : p) });

test('orientation ranks a side-lit desk above one facing the glass, and that above one with its back to the window', () => {
  const layout = rotation => checkDesign(turned(example, 'desk-west', rotation)).scorecard.layout.orientation;
  const [side, facing, back] = [0, 270, 90].map(layout);
  assert(side.score > facing.score && facing.score > back.score, `${side.score} ${facing.score} ${back.score}`);
  assert(back.issues.some(i => /desk-west puts the user's back to the window/.test(i)), back.issues.join('\n'));
  assert(facing.issues.some(i => /desk-west faces the glass/.test(i)), facing.issues.join('\n'));
});

test('dining between the two desks scores lower on zoning, naming the piece', () => {
  const clean = checkDesign(japandi).scorecard.layout.zoning;
  const between = { ...japandi, placements: japandi.placements.map(p => p.id === 'dining' ? { ...p, position: [2.4, 1.1], rotation: 0 } : p) };
  const mixed = checkDesign(between).scorecard.layout.zoning;
  assert(mixed.score < clean.score, `${mixed.score} vs ${clean.score}`);
  assert(mixed.issues.some(i => /^dining \(dining\) sits inside the work zone/.test(i)), mixed.issues.join('\n'));
});

test('free floor and path scores stay within 0-1 and walking is never shorter than a straight line', () => {
  const { freeFloor, paths } = checkDesign(example).scorecard.layout;
  for (const s of [freeFloor.score, paths.score, ...Object.values(freeFloor.rooms)]) assert(s >= 0 && s <= 1, String(s));
  assert(paths.zones.length >= 4 && paths.zones.every(z => z.ratio >= 1 && Number.isFinite(z.ratio)));
});

test('a compact desk is allowed in the bedroom only, and the built-in wardrobe front stays clear', () => {
  const compact = { id: 'desk-bedroom', item: 'desk-80', room: 'bedroom', position: [3.72, 5.37], rotation: 90 };
  const inBedroom = checkDesign(withPieces(compact));
  assert(!inBedroom.rejections.some(x => /smaller than/.test(x.message)), messages(inBedroom));
  const inLiving = checkDesign({ ...example, placements: example.placements.map(p => p.id === 'desk-west' ? { ...p, item: 'desk-80' } : p) });
  assert(inLiving.rejections.some(x => x.id === 'desk-west' && /smaller than a 1.0 × 0.50 m/.test(x.message)), messages(inLiving));
  const blocking = checkDesign(withPieces({ id: 'shelf', item: 'sideboard', room: 'bedroom', position: [3.1, 4.45], rotation: 90 }));
  assert(blocking.rejections.some(x => x.id === 'shelf' && /blocks the front of wardrobe/.test(x.message)), messages(blocking));
});

test('every zone, a bed included, is reachable on foot from the entrance', () => {
  const split = parseDesign(JSON.parse(readFileSync(new URL('./test-data/round2-split-rooms.json', import.meta.url), 'utf8')), catalogue);
  const { zones } = checkDesign(split).scorecard.layout.paths;
  assert(zones.some(z => z.zone === 'bedroom sleep'));
  for (const z of zones) assert(Number.isFinite(z.ratio), `${z.zone} unreachable`);
});

test('a rug lies under the sofa and in the walkway without blocking either, but must stay in its room', () => {
  const r = checkDesign(withPieces({ id: 'rug', item: 'rug-lattice-160', room: 'living', position: [4.4, 1.2], rotation: 90 }));
  assert.equal(r.ok, true, messages(r));
  const out = checkDesign(withPieces({ id: 'rug', item: 'rug-lattice-160', room: 'living', position: [4.4, 3.2], rotation: 90 }));
  assert(out.rejections.some(x => x.id === 'rug' && /outside living/.test(x.message)), messages(out));
});

test('a pendant hangs over the table from the ceiling, away from any wall, and still clears what stands below', () => {
  const r = checkDesign(withPieces({ id: 'pendant', item: 'pendant-dome', room: 'living', position: [2.62, 1.72], rotation: 0 }));
  assert.equal(r.ok, true, messages(r));
  const low = checkDesign(withPieces({ id: 'pendant', item: 'pendant-dome', room: 'living', position: [2.62, 1.72], rotation: 0, height: .5 }));
  assert(low.rejections.some(x => x.id === 'pendant' && /overlaps table/.test(x.message)), messages(low));
});

test('a thin piece hung on the wall in front of a door is rejected', () => {
  const r = checkDesign(withPieces({ id: 'chairs', item: 'guest-chairs-hung', room: 'living', position: [2.15, 2.5], rotation: 270 }));
  assert(r.rejections.some(x => x.id === 'chairs' && /balcony-access/.test(x.message)), messages(r));
});

test('a cushion on the sofa seat sits inside the sofa without overlapping it', () => {
  const sofa = example.placements.find(p => p.id === 'sofa');
  const r = checkDesign(withPieces({ id: 'cushion', item: 'cushion', room: 'living', position: sofa.position, rotation: 180, on: 'piece:sofa', height: .43 }));
  assert.equal(r.ok, true, messages(r));
});
