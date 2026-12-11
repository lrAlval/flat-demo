import type { Measurements, StructureLocks } from './apartment-model.ts';
import type { ItemKind, Selection, Snapshot } from './editor-state.ts';
import { stopsOn } from './plan-graph.ts';

// Locks against editing by mistake (ADR 0008). Structure and fixtures share one lock, kept in the Space with
// its exceptions; each piece of furniture has its own, kept in the layout. Pure.
type Item = NonNullable<Selection>;
const key = ({ kind, id }: Item) => `${kind}:${id}`;
/** A Space that says nothing about locks is locked. */
const locksOf = ({ locks }: Measurements): StructureLocks => locks ?? { structure: true, except: [] };

export const structureLocked = (draft: Measurements) => locksOf(draft).structure;

/** A corner has no lock of its own: it is locked while any wall on it is. */
export function isLocked({ draft, layout }: Snapshot, item: Item): boolean {
  if (item.kind === 'piece') return Boolean(layout?.placements.find(p => p.id === item.id)?.locked);
  if (item.kind === 'vertex') {
    const walls = draft.walls.filter(w => stopsOn(draft, w).includes(item.id));
    return walls.length ? walls.some(w => isLocked({ draft, layout }, { kind: 'wall', id: w.id })) : structureLocked(draft);
  }
  const { structure, except } = locksOf(draft);
  return structure !== except.includes(key(item));
}

/** Lock or unlock everything built in; it clears the exceptions. */
export const lockStructure = (draft: Measurements, structure: boolean): Measurements => ({ ...draft, locks: { structure, except: [] } });

/**
 * Lock or unlock one item.
 * shortcut: exceptions name ids, so when a wall is split only the part that keeps the id keeps its exception; carry them over in plan-graph if that bites.
 */
export function lockItem(s: Snapshot, item: Item, locked: boolean): Snapshot {
  if (item.kind === 'vertex') throw new Error('A corner is locked with its walls');
  if (isLocked(s, item) === locked) return s;
  if (item.kind === 'piece') {
    const placements = s.layout!.placements.map(p => {
      if (p.id !== item.id) return p;
      const { locked: _, ...piece } = p;
      return locked ? { ...piece, locked } : piece;
    });
    return { ...s, layout: { ...s.layout!, placements } };
  }
  const { structure, except } = locksOf(s.draft), others = except.filter(k => k !== key(item));
  return { ...s, draft: { ...s.draft, locks: { structure, except: locked === structure ? others : [...others, key(item)] } } };
}

const NAMES: Record<ItemKind, string> = { vertex: 'corner', wall: 'wall', opening: 'door or window', room: 'room', soffit: 'soffit', fixture: 'fixture', piece: 'piece of furniture' };
export const lockedMessage = ({ kind, id }: Item) => kind === 'vertex' ? `Corner ${id} is on a locked wall. Unlock the wall to change it` : `This ${NAMES[kind]} (${id}) is locked. Unlock it to change it`;
export function requireUnlocked(s: Snapshot, item: Item) {
  if (isLocked(s, item)) throw new Error(lockedMessage(item));
}
