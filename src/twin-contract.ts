// Scene/UI contract for the smart-home twin (#22). The UI and the 3D scene exchange
// only these types and events; change this file on purpose and call it out in the PR. Pure.
import type { Pose } from './view-mode';

export type Mode = 'live' | 'edit' | 'design';
export const MODES: Mode[] = ['live', 'edit', 'design'];
/** A mood id from data/moods.json; moods are data, so this is open. */
export type MoodId = string;

export type Light = { kind: 'light'; on: boolean; brightness: number; kelvin: number };
export type Speaker = { kind: 'speaker'; playing: boolean; volume: number };
export type Tv = { kind: 'tv'; on: boolean };
export type Blinds = { kind: 'blinds'; open: boolean };
export type Device = Light | Speaker | Tv | Blinds;
/** Settable fields of a device; `kind` is fixed once the device exists. */
export type DevicePatch = Partial<Omit<Light, 'kind'> & Omit<Speaker, 'kind'> & Omit<Tv, 'kind'> & Omit<Blinds, 'kind'>>;

/** Mood colours: `sky` is the background, `fill` tints the room-wide ambient and sun light. */
export type Palette = { sky: string; fill: string };
/** Today's daylight study look, used until a mood sets its own palette. */
export const DEFAULT_PALETTE: Palette = { sky: '#eeede8', fill: '#ffffff' };
const HEX = /^#[0-9a-f]{6}$/i;

export type TwinState = {
  mode: Mode;
  mood: MoodId | null;
  /** Camera framing the scene should move to, or null to leave the camera alone. */
  focus: Pose | null;
  /** Room-wide fill light, 0-1 of the default; moods lower it so device lights read. */
  ambient: number;
  palette: Palette;
  /** Device whose controls are open, picked in the scene or the overlay. */
  selected: string | null;
  devices: Record<string, Device>;
};

export type TwinEvent =
  | { type: 'SET_MODE'; mode: Mode }
  | { type: 'SET_DEVICE'; id: string; patch: DevicePatch }
  | { type: 'APPLY_MOOD'; mood: MoodId; devices: Record<string, DevicePatch>; focus?: Pose; ambient?: number; palette?: Palette }
  | { type: 'SELECT_DEVICE'; id: string | null };

export const initialTwin = (devices: Record<string, Device> = {}): TwinState =>
  ({ mode: 'live', mood: null, focus: null, ambient: 1, palette: DEFAULT_PALETTE, selected: null, devices });

const RANGES: Record<string, [number, number]> = { brightness: [0, 1], volume: [0, 1], kelvin: [1800, 6500] };

function patched(id: string, device: Device | undefined, patch: DevicePatch): Device {
  if (!device) throw new Error(`No device ${id}`);
  for (const [key, value] of Object.entries(patch)) {
    if (!(key in device) || key === 'kind') throw new Error(`Device ${id} (${device.kind}) has no setting ${key}`);
    if (typeof value !== typeof device[key as keyof Device]) throw new Error(`Device ${id} ${key} must be a ${typeof device[key as keyof Device]}`);
    const range = RANGES[key];
    if (range && !(Number.isFinite(value) && (value as number) >= range[0] && (value as number) <= range[1]))
      throw new Error(`Device ${id} ${key} must be within ${range[0]}-${range[1]}`);
  }
  return { ...device, ...patch } as Device;
}

/** Next twin state. Throws on an invalid event, so check untrusted events before dispatching. */
export function reduceTwin(state: TwinState, event: TwinEvent): TwinState {
  switch (event.type) {
    case 'SET_MODE':
      if (!MODES.includes(event.mode)) throw new Error(`Unknown mode ${event.mode}`);
      return { ...state, mode: event.mode };
    case 'SET_DEVICE':
      return { ...state, devices: { ...state.devices, [event.id]: patched(event.id, state.devices[event.id], event.patch) } };
    case 'APPLY_MOOD': {
      const devices = { ...state.devices };
      for (const [id, patch] of Object.entries(event.devices)) devices[id] = patched(id, devices[id], patch);
      const ambient = event.ambient ?? 1;
      if (!(Number.isFinite(ambient) && ambient >= 0 && ambient <= 1)) throw new Error(`Mood ${event.mood} ambient must be within 0-1`);
      const palette = event.palette ?? DEFAULT_PALETTE;
      for (const key of ['sky', 'fill'] as const)
        if (!HEX.test(palette[key] ?? '')) throw new Error(`Mood ${event.mood} palette.${key} must be a #rrggbb colour`);
      // A fresh focus object, so reapplying a mood moves the camera again.
      return { ...state, mood: event.mood, focus: event.focus ? { ...event.focus } : null, ambient, palette: { sky: palette.sky, fill: palette.fill }, devices };
    }
    case 'SELECT_DEVICE': {
      if (event.id !== null && !state.devices[event.id]) throw new Error(`No device ${event.id}`);
      return { ...state, selected: event.id };
    }
    default:
      throw new Error(`Unknown twin event ${(event as { type?: unknown }).type}`);
  }
}
