import test from 'node:test';
import assert from 'node:assert/strict';
import raw from '../data/measurements.json' with { type: 'json' };
import { createApartmentModel } from '../src/apartment-model.ts';
import { dragVertices, editField } from '../src/editor-state.ts';
import { stopsOn } from '../src/plan-graph.ts';
import { removals, settle } from '../src/settle.ts';
import { deleteOpening, deleteSoffit, deleteVertex, deleteWall, drawWall } from '../src/structure-ops.ts';
import { validateMeasurements } from '../src/validate-measurements.ts';

const errors = d => validateMeasurements(d).errors.map(e => e.message);

test('a sound Space settles unchanged', () => {
  assert.deepEqual(settle(raw), { draft: raw, changes: [] });
});

test('a wall too short for its openings shifts them, then narrows them, then drops what is left over', () => {
  const at = to => settle(dragVertices(raw, ['R'], [to - raw.vertices.R[0], 0]).draft);
  const glass = length => { const d = structuredClone(raw); d.vertices.P[1] = length; return settle(d); };
  const narrowed = glass(1.5);
  assert.match(narrowed.changes.join(), /Narrowed living-glass/);
  const wall = narrowed.draft.walls.find(w => w.id === 'balcony-glazing'), model = createApartmentModel(narrowed.draft), own = model.openingsOf(wall);
  assert.equal(own.length, 2);
  assert(own[0].offset + own[0].width <= own[1].offset + 1e-6 && own[1].offset + own[1].width <= model.wallAxis(wall).length + 1e-6);
  const tiny = glass(.07);
  assert.match(removals(raw, tiny.draft), /living-glass|balcony-access/);
  assert.equal(at(4).draft.walls.length >= raw.walls.length, true);
});

test('a soffit whose carrying corners no longer line up is refitted as a level band', () => {
  const { draft } = dragVertices(raw, ['D'], [0, .3]);
  assert(!errors(draft).some(e => /Soffit/.test(e)), errors(draft).join());
  assert(draft.soffits.some(s => s.id === 'kitchen-entry'));
});

test('a lower ceiling brings soffits and opening heads down with it', () => {
  const { draft, changes } = settle(editField(raw, { kind: 'room', id: 'bedroom' }, 'ceiling', 2));
  assert.match(changes.join(), /bedroom-window-wall/);
  assert.deepEqual(errors(draft), []);
});

test('a corner dropped on another becomes one corner', () => {
  const { draft } = settle(dragVertices(raw, ['I'], [0, .155]).draft);
  assert(!('I' in draft.vertices && 'J' in draft.vertices));
  assert(!draft.walls.some(w => w.id === 'exterior-8'), 'the wall between them is gone');
  assert.deepEqual(errors(draft), []);
});

test('no move or delete throws, and every result can be drawn', () => {
  const edits = [
    ...Object.keys(raw.vertices).flatMap(id => [[.4, 0], [-.4, .3], [0, -1.5], [3, 3]].map(by => [`move ${id} ${by}`, () => dragVertices(raw, [id], by).draft])),
    ...raw.walls.flatMap(w => [[.3, 0], [0, -.3], [1, 1]].map(by => [`move ${w.id} ${by}`, () => dragVertices(raw, stopsOn(raw, w), by).draft])),
    ...raw.walls.map(w => [`delete ${w.id}`, () => deleteWall(raw, w.id)]),
    ...Object.keys(raw.vertices).map(id => [`delete ${id}`, () => deleteVertex(raw, id)]),
    ...raw.openings.map(o => [`delete ${o.id}`, () => deleteOpening(raw, o.id)]),
    ...raw.soffits.map(s => [`delete ${s.id}`, () => deleteSoffit(raw, s.id)]),
  ];
  for (const [name, edit] of edits) {
    const { draft } = settle(edit()), verdict = validateMeasurements(draft);
    assert(verdict.stats, name);
    const model = createApartmentModel(draft);
    for (const s of draft.soffits) model.soffitBox(s);
    for (const w of draft.walls) assert(model.wallAxis(w).length > 0, name);
    if (name.startsWith('delete')) assert.deepEqual(verdict.errors, [], name);
  }
});

test('walls drawn anywhere land without errors, one after another', () => {
  // A fixed pseudo-random sequence, so a failure reproduces.
  let seed = 7;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const cm = n => Number(n.toFixed(2));
  for (let flat = 0; flat < 25; flat++) {
    let draft = raw;
    for (let i = 0; i < 5; i++) {
      const [a, b] = [[cm(random() * 7.6), cm(random() * 6)], [cm(random() * 7.6), cm(random() * 6)]];
      draft = settle(drawWall(draft, a, b)).draft;
      assert.deepEqual(errors(draft), [], `flat ${flat}, wall ${i}: ${a} to ${b}`);
    }
  }
});
