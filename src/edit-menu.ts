import type { XZ } from './apartment-model.ts';
import type { Catalogue } from './designs.ts';
import type { ItemKind, Selection } from './editor-state.ts';

// What the editor's right-click menu offers for each item (ADR 0007). Pure: the editor runs the chosen action.
/** Where a menu was asked for: the item, the point on the plan, and the pointer on screen. */
export type MenuTarget = { selection: Selection; at: XZ; x: number; y: number };
export type EditAction = 'add-door' | 'add-window' | 'split-wall' | 'push-pull' | 'start-wall' | 'add-furniture' | 'rotate' | 'duplicate' | 'swap' | 'zoom' | 'fit-flat' | 'lock' | 'delete';
export type MenuItem = { action: EditAction; label: string; shortcut?: string };

const ZOOM: MenuItem = { action: 'zoom', label: 'Zoom to this', shortcut: 'F' }, FIT: MenuItem = { action: 'fit-flat', label: 'Show the whole flat', shortcut: '0' };
const START: MenuItem = { action: 'start-wall', label: 'Start a wall here' };
const FURNISH: MenuItem = { action: 'add-furniture', label: 'Add furniture here…' };
const ROTATE: MenuItem = { action: 'rotate', label: 'Rotate 90°', shortcut: 'R' }, DUPLICATE: MenuItem = { action: 'duplicate', label: 'Duplicate', shortcut: 'Ctrl D' };
const remove = (label: string): MenuItem => ({ action: 'delete', label, shortcut: 'Del' });
const MENUS: Record<ItemKind, MenuItem[]> = {
  wall: [{ action: 'add-door', label: 'Add a door here' }, { action: 'add-window', label: 'Add a window here' }, { action: 'split-wall', label: 'Split the wall here' }, { action: 'push-pull', label: 'Push or pull here' }, START, ZOOM, remove('Delete wall')],
  opening: [ZOOM, remove('Delete opening')],
  vertex: [START, ZOOM, remove('Delete corner')],
  soffit: [ZOOM, remove('Delete soffit')],
  fixture: [ROTATE, DUPLICATE, ZOOM, remove('Delete fixture')],
  piece: [ROTATE, DUPLICATE, { action: 'swap', label: 'Swap for…' }, ZOOM, remove('Delete furniture')],
  room: [FURNISH, START, { ...ZOOM, label: 'Zoom to this room' }, FIT],
};
const CHANGES = new Set<EditAction>(['add-door', 'add-window', 'split-wall', 'push-pull', 'rotate', 'swap', 'delete']);
/** A locked item offers nothing that changes it, and locked structure takes no new walls (ADR 0008). */
export function menuFor(selection: Selection, { locked = false, structure = false } = {}): MenuItem[] {
  const items = (selection ? MENUS[selection.kind] : [START, FIT]).filter(i => !(locked && CHANGES.has(i.action)) && !(structure && i.action === 'start-wall'));
  if (!selection || selection.kind === 'vertex') return items;
  const isDelete = (i: MenuItem) => i.action === 'delete';
  return [...items.filter(i => !isDelete(i)), { action: 'lock', label: locked ? 'Unlock' : 'Lock', shortcut: 'L' }, ...items.filter(isDelete)];
}

/** Catalogue furniture to choose from: everything, or what can stand in for `instead` (shares a use with it). */
export function furnitureMenu({ items, item }: Catalogue, instead?: string) {
  const uses = instead ? item(instead).uses : null;
  return items.filter(i => i.id !== instead && (!uses || i.uses.some(u => uses.includes(u))))
    .map(i => ({ action: i.id, label: i.name, shortcut: `${i.size[0].toFixed(2)} × ${i.size[1].toFixed(2)}` }));
}
