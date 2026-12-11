import test from 'node:test';
import assert from 'node:assert/strict';
import raw from '../data/measurements.json' with { type: 'json' };
import space from './test-data/space.json' with { type: 'json' };
import { readFileSync } from 'node:fs';
import { createApartmentModel } from '../src/apartment-model.ts';
import { catalogue, parseDesign } from '../src/designs.ts';
import { fixtureFront, fixtureParts } from '../src/fixture-parts.ts';
import { layoutProblems } from '../src/layout-ops.ts';
import { validateMeasurements } from '../src/validate-measurements.ts';

const flat = createApartmentModel(space), fixture = id => space.fixtures.find(f => f.id === id);
const shape = kind => JSON.stringify(fixtureParts({ ...fixture('basin'), kind }, flat).parts);

test('fixtures turn their backs to the wall and their fronts to the room', () => {
  for (const [id, front] of [['sink', [1, 0]], ['hob', [1, 0]], ['washer', [1, 0]], ['fridge', [-1, 0]], ['laundry', [-1, 0]], ['wardrobe', [-1, 0]], ['kitchen-upper-cabinets', [1, 0]], ['water-heater', [0, -1]], ['basin', [-1, 0]]])
    assert.deepEqual(fixtureFront(fixture(id), flat).map(n => n + 0), front, id);
});

test('a toilet is used from a short side, and turning it on the plan turns its front', () => {
  const toilet = fixture('toilet'), [w, h, d] = toilet.size;
  assert.equal(fixtureFront(toilet, flat)[0] + 0, 0);
  assert.deepEqual(fixtureFront({ ...toilet, size: [d, h, w] }, flat).map(n => n + 0), [-1, 0]);
});

test('each kind of fixture has its own shape, and an unknown kind is an error', () => {
  const kinds = ['cabinet', 'sink', 'hob', 'washer', 'fridge', 'heater', 'basin', 'toilet', 'shower'];
  assert.equal(new Set(kinds.map(shape)).size, kinds.length);
  const broken = structuredClone(raw);
  broken.fixtures[0].kind = 'fountain';
  assert.match(validateMeasurements(broken).errors.map(e => e.message).join(), /unknown kind fountain/);
});

test('a mirror cabinet over the basin and a screen on the shower tray pass the checker', () => {
  const layout = { ...parseDesign(JSON.parse(readFileSync(new URL('./test-data/example-scandi.json', import.meta.url), 'utf8')), catalogue), placements: [
    { id: 'mirror-cabinet', item: 'mirror-cabinet', room: 'bathroom', position: [5.12, 4.2], rotation: 90 },
    { id: 'shower-screen', item: 'shower-screen', room: 'bathroom', position: [4.5, 5.4], rotation: 0, on: 'fixture:shower', height: .08 },
  ] };
  assert.deepEqual(layoutProblems(layout, space).map(p => p.message).filter(m => /mirror-cabinet|shower-screen/.test(m)), []);
});
