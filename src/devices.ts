import raw from '../data/devices.json' with { type: 'json' };
import { apartment, type ApartmentModel } from './apartment-model.ts';
import { initialTwin, reduceTwin, type Device, type Light } from './twin-contract.ts';

// Simulated devices: data/devices.json records turned into twin contract state. Where they sit
// in the Space (rooms, openings, positions) is checked by validateMeasurements, because edits move it. A real bridge would send the same SET_DEVICE events. Pure.
export type DeviceRecord = { id: string; kind: string; room: string; position?: number[]; openings?: string[]; status: string; state: Record<string, unknown> };
type Vec3 = [number, number, number];

const DEFAULTS: Record<Device['kind'], Device> = {
  light: { kind: 'light', on: false, brightness: 1, kelvin: 2700 },
  speaker: { kind: 'speaker', playing: false, volume: 0.3 },
  tv: { kind: 'tv', on: false },
  blinds: { kind: 'blinds', open: true },
};
/** Point-light intensity of a light at full brightness, and of daylight through open blinds. */
export const LIGHT_INTENSITY = 3, DAYLIGHT_INTENSITY = 2.5;

export function createDevices(records: DeviceRecord[]) {
  const ids = new Set<string>();
  const states: Record<string, Device> = {};
  for (const r of records) {
    const fail = (why: string) => { throw new Error(`Device ${r.id}: ${why}`); };
    if (ids.has(r.id)) fail('duplicate id');
    ids.add(r.id);
    const base = DEFAULTS[r.kind as Device['kind']];
    if (!base) fail(`unknown kind ${r.kind}`);
    if (r.status !== 'estimated') fail('position status must be "estimated" until measured');
    if (r.kind === 'blinds') {
      if (!r.openings?.length) fail('blinds need the openings they cover');
    } else {
      const p = r.position;
      if (!p || p.length !== 3 || !p.every(Number.isFinite)) fail('position needs three finite coordinates');
    }
    try { states[r.id] = reduceTwin(initialTwin({ [r.id]: base }), { type: 'SET_DEVICE', id: r.id, patch: r.state }).devices[r.id]; }
    catch (error) { fail(`state: ${(error as Error).message}`); }
  }
  const record = (id: string) => records.find(r => r.id === id) ?? (() => { throw new Error(`No device ${id}`); })();
  return { records, states, record };
}

export const devices = createDevices(raw.devices as DeviceRecord[]);

/** World point and wall angle at the middle of an opening, for blinds; null once the owner deleted the opening. */
export function openingFrame(id: string, model: ApartmentModel = apartment) {
  const o = model.measurements.openings.find(o => o.id === id);
  if (!o) return null;
  const axis = model.wallAxis(model.measurements.walls.find(w => w.id === o.wall)!);
  const [x, z] = axis.at(o.offset + o.width / 2);
  return { center: [x, o.sill + o.height / 2, z] as Vec3, angle: axis.angle, width: o.width, height: o.height };
}

export const lightIntensity = (light: Light) => light.on ? light.brightness * LIGHT_INTENSITY : 0;
