import raw from '../data/moods.json' with { type: 'json' };
import { devices } from './devices.ts';
import { initialTwin, reduceTwin, type DevicePatch, type Palette, type TwinEvent } from './twin-contract.ts';
import type { Pose } from './view-mode.ts';

// Moods: data/moods.json checked against the shipped devices and turned into APPLY_MOOD events. Pure.
export type MoodRecord = { id: string; label: string; ambient: number; palette: Palette; focus: Pose; devices: Record<string, DevicePatch> };

export function createMoods(records: MoodRecord[], states = devices.states) {
  const ids = new Set<string>();
  const event = (m: MoodRecord): TwinEvent => ({ type: 'APPLY_MOOD', mood: m.id, devices: m.devices, focus: m.focus, ambient: m.ambient, palette: m.palette });
  for (const m of records) {
    if (ids.has(m.id)) throw new Error(`Mood ${m.id}: duplicate id`);
    if (!m.palette) throw new Error(`Mood ${m.id}: palette needs sky and fill colours`);
    ids.add(m.id);
    if (![...m.focus.position, ...m.focus.target].every(Number.isFinite) || m.focus.position.length !== 3 || m.focus.target.length !== 3)
      throw new Error(`Mood ${m.id}: focus needs two three-number points`);
    try { reduceTwin(initialTwin(states), event(m)); }
    catch (error) { throw new Error(`Mood ${m.id}: ${(error as Error).message}`); }
  }
  const moodEvent = (id: string) => event(records.find(m => m.id === id) ?? (() => { throw new Error(`No mood ${id}`); })());
  return { records, moodEvent };
}

export const moods = createMoods(raw.moods as unknown as MoodRecord[]); // JSON tuples widen to number[]; createMoods checks the shape.
