import test from 'node:test';
import assert from 'node:assert/strict';
import { devices } from '../src/devices.ts';
import { createMoods, moods } from '../src/moods.ts';
import { initialTwin, reduceTwin } from '../src/twin-contract.ts';

const apply = (state, id) => reduceTwin(state, moods.moodEvent(id));

test('the four shipped moods load', () => {
  assert.deepEqual(moods.records.map(m => m.id), ['reading', 'work', 'movie', 'evening']);
});

test('movie turns the TV on, dims lights and frames the TV', () => {
  const s = apply(initialTwin(devices.states), 'movie');
  assert.equal(s.mood, 'movie');
  assert(s.devices['living-tv'].on);
  assert(s.devices['living-light'].brightness <= 0.1 && !s.devices['bedroom-light'].on);
  assert(s.ambient < 0.3);
  const [, , tvZ] = devices.record('living-tv').position;
  assert(s.focus.target[2] - tvZ < 1.5 && s.focus.position[2] > s.focus.target[2], 'camera looks north at the TV wall');
});

test('a device change after a mood keeps the mood', () => {
  const s = reduceTwin(apply(initialTwin(devices.states), 'reading'), { type: 'SET_DEVICE', id: 'bedroom-light', patch: { on: false } });
  assert.equal(s.mood, 'reading');
  assert.equal(s.devices['bedroom-light'].on, false);
});

test('a new mood is data only, and bad moods fail naming the mood', () => {
  const extra = { id: 'nap', label: 'Nap', ambient: 0.1, palette: { sky: '#101820', fill: '#ffd9a8' }, focus: { position: [1, 5, 9], target: [2, 0, 4] }, devices: { 'bedroom-light': { on: false } } };
  assert.equal(reduceTwin(initialTwin(devices.states), createMoods([extra]).moodEvent('nap')).mood, 'nap');
  assert.throws(() => createMoods([{ ...extra, devices: { fan: {} } }]), /Mood nap: No device fan/);
  assert.throws(() => createMoods([{ ...extra, ambient: 3 }]), /Mood nap: .*ambient/);
  assert.throws(() => createMoods([extra, extra]), /duplicate id/);
  assert.throws(() => moods.moodEvent('party'), /No mood party/);
});

test('each mood carries a palette into the twin, and bad palettes fail naming the mood', () => {
  const movie = apply(initialTwin(devices.states), 'movie');
  assert.match(movie.palette.sky, /^#[0-9a-f]{6}$/i);
  assert.notDeepEqual(movie.palette, initialTwin().palette);
  const base = moods.records[0];
  assert.throws(() => createMoods([{ ...base, palette: { sky: 'blue', fill: '#ffffff' } }]), /Mood reading: .*palette.sky must be a #rrggbb colour/);
  assert.throws(() => createMoods([{ ...base, palette: undefined }]), /Mood reading: palette needs sky and fill/);
});
