import type { XZ } from './apartment-model.ts';
import type { ItemKind, Selection } from './editor-state.ts';

// What the editor's right-click menu offers for each item (ADR 0007). Pure: the editor runs the chosen action.
/** Where a menu was asked for: the item, the point on the plan, and the pointer on screen. */
export type MenuTarget = { selection: Selection; at: XZ; x: number; y: number };
export type EditAction = 'add-door' | 'add-window' | 'split-wall' | 'start-wall' | 'zoom' | 'fit-flat' | 'delete';
export type MenuItem = { action: EditAction; label: string; shortcut?: string };

const ZOOM: MenuItem = { action: 'zoom', label: 'Zoom to this', shortcut: 'F' }, FIT: MenuItem = { action: 'fit-flat', label: 'Show the whole flat', shortcut: '0' };
const START: MenuItem = { action: 'start-wall', label: 'Start a wall here' };
const remove = (label: string): MenuItem => ({ action: 'delete', label, shortcut: 'Del' });
const MENUS: Record<ItemKind, MenuItem[]> = {
  wall: [{ action: 'add-door', label: 'Add a door here' }, { action: 'add-window', label: 'Add a window here' }, { action: 'split-wall', label: 'Split the wall here' }, START, ZOOM, remove('Delete wall')],
  opening: [ZOOM, remove('Delete opening')],
  vertex: [START, ZOOM, remove('Delete corner')],
  soffit: [ZOOM, remove('Delete soffit')],
  room: [START, { ...ZOOM, label: 'Zoom to this room' }, FIT],
};
export const menuFor = (selection: Selection): MenuItem[] => selection ? MENUS[selection.kind] : [START, FIT];
