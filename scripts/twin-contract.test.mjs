import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initialTwin, reduceTwin } from '../src/twin-contract.ts';

const seeded = () => initialTwin({
  lamp: { kind: 'light', on: true, brightness: 1, kelvin: 2700 },
  tv: { kind: 'tv', on: false },
});

test('a device event changes only that device', () => {
  const next = reduceTwin(seeded(), { type: 'SET_DEVICE', id: 'lamp', patch: { brightness: 0.2 } });
  assert.deepEqual(next.devices.lamp, { kind: 'light', on: true, brightness: 0.2, kelvin: 2700 });
  assert.deepEqual(next.devices.tv, seeded().devices.tv);
});

test('invalid device events throw and name the problem', () => {
  assert.throws(() => reduceTwin(seeded(), { type: 'SET_DEVICE', id: 'fan', patch: { on: true } }), /No device fan/);
  assert.throws(() => reduceTwin(seeded(), { type: 'SET_DEVICE', id: 'tv', patch: { volume: 0.5 } }), /tv \(tv\) has no setting volume/);
  assert.throws(() => reduceTwin(seeded(), { type: 'SET_DEVICE', id: 'lamp', patch: { brightness: 2 } }), /brightness must be within 0-1/);
  assert.throws(() => reduceTwin(seeded(), { type: 'SET_DEVICE', id: 'lamp', patch: { on: 'yes' } }), /on must be a boolean/);
  assert.throws(() => reduceTwin(seeded(), { type: 'NOPE' }), /Unknown twin event NOPE/);
});

test('a mood sets devices and focus; a later device change keeps the mood', () => {
  const focus = { position: [1, 2, 3], target: [0, 0, 0] };
  const movie = reduceTwin(seeded(), { type: 'APPLY_MOOD', mood: 'movie', devices: { tv: { on: true }, lamp: { brightness: 0.1 } }, focus });
  assert.equal(movie.mood, 'movie');
  assert.deepEqual(movie.focus, focus);
  assert(movie.devices.tv.on);
  assert.equal(reduceTwin(movie, { type: 'SET_DEVICE', id: 'lamp', patch: { on: false } }).mood, 'movie');
  assert.throws(() => reduceTwin(seeded(), { type: 'APPLY_MOOD', mood: 'work', devices: { fan: {} } }), /No device fan/);
});

test('mode switches between live and edit only', () => {
  assert.equal(reduceTwin(seeded(), { type: 'SET_MODE', mode: 'edit' }).mode, 'edit');
  assert.throws(() => reduceTwin(seeded(), { type: 'SET_MODE', mode: 'walk' }), /Unknown mode walk/);
});

// The UI and the scene meet only in main.tsx and twin-contract.ts, never by importing each other.
const SCENE = ['scene', 'camera-rig', 'devices-scene'], UI = ['sidebar', 'twin-overlay'];
const imports = file => [...readFileSync(new URL(`../src/${file}.tsx`, import.meta.url), 'utf8').matchAll(/from '\.\/([\w-]+)'/g)].map(m => m[1]);

test('UI and scene files do not import each other', () => {
  for (const file of UI) assert.deepEqual(imports(file).filter(i => SCENE.includes(i)), [], `${file} imports scene code`);
  for (const file of SCENE) assert.deepEqual(imports(file).filter(i => UI.includes(i)), [], `${file} imports UI code`);
});

test('moods set ambient within 0-1, and selection names an existing device or none', () => {
  assert.equal(reduceTwin(seeded(), { type: 'APPLY_MOOD', mood: 'movie', devices: {}, ambient: 0.2 }).ambient, 0.2);
  assert.equal(reduceTwin(seeded(), { type: 'APPLY_MOOD', mood: 'movie', devices: {} }).ambient, 1);
  assert.throws(() => reduceTwin(seeded(), { type: 'APPLY_MOOD', mood: 'x', devices: {}, ambient: 2 }), /ambient must be within 0-1/);
  const picked = reduceTwin(seeded(), { type: 'SELECT_DEVICE', id: 'tv' });
  assert.equal(picked.selected, 'tv');
  assert.equal(reduceTwin(picked, { type: 'SELECT_DEVICE', id: null }).selected, null);
  assert.throws(() => reduceTwin(seeded(), { type: 'SELECT_DEVICE', id: 'fan' }), /No device fan/);
});

test('the default palette is the daylight study look and a mood without one returns to it', () => {
  assert.deepEqual(seeded().palette, { sky: '#eeede8', fill: '#ffffff' });
  const dark = reduceTwin(seeded(), { type: 'APPLY_MOOD', mood: 'x', devices: {}, palette: { sky: '#000000', fill: '#112233' } });
  assert.equal(dark.palette.sky, '#000000');
  assert.deepEqual(reduceTwin(dark, { type: 'APPLY_MOOD', mood: 'y', devices: {} }).palette, seeded().palette);
});
