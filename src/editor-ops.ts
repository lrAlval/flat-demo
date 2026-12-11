import { alignItem } from './alignment.ts';
import { createApartmentModel, type Measurements, type XZ } from './apartment-model.ts';
import { catalogue, pieceSize } from './designs.ts';
import { dragVertices, editField, type Selection, type Snapshot } from './editor-state.ts';
import { changePiece, deletePiece, duplicatePiece, pieceOf, resizePiece, roomAt } from './layout-ops.ts';
import { isLocked, lockedMessage, lockItem, requireUnlocked } from './locks.ts';
import { freeId, stopsOn } from './plan-graph.ts';
import { toGrid } from './plan-snap.ts';
import { refit } from './settle.ts';
import { carryOnFixture, settleOn } from './stacking.ts';
import { deleteOpening, deleteSoffit, deleteVertex, deleteWall } from './structure-ops.ts';

// What the editor does to the selected item, whichever half of the draft holds it: the Space (walls, openings,
// fixtures) or the layout (furniture). Pure: each returns a new snapshot, and refuses a locked item (ADR 0008).
type Item = NonNullable<Selection>;
type Fixture = Measurements['fixtures'][number];
export type MoveOptions = { snap: number; free?: boolean; angle?: boolean };

/** A changed fixture, with what stands on it moved along. */
function withFixture(s: Snapshot, id: string, change: (f: Fixture) => void): Snapshot {
  const draft = changeFixture(s.draft, id, change), of = (d: Measurements) => d.fixtures.find(f => f.id === id)!;
  return { draft, layout: s.layout && carryOnFixture(s.layout, of(s.draft), of(draft)) };
}
const layoutOf = (s: Snapshot) => s.layout ?? (() => { throw new Error('There is no layout to edit'); })();

function changeFixture(draft: Measurements, id: string, change: (f: Fixture) => void): Measurements {
  const next = structuredClone(draft), fixture = next.fixtures.find(f => f.id === id);
  if (!fixture) throw new Error(`No fixture ${id}`);
  change(fixture);
  fixture.status = 'edited';
  fixture.room = roomAt(next, [fixture.position[0], fixture.position[2]]) ?? fixture.room;
  return next;
}

/** The corners a drag of this item moves. */
export const movedCorners = (draft: Measurements, { kind, id }: Item): string[] =>
  kind === 'vertex' ? [id] : kind === 'wall' ? stopsOn(draft, draft.walls.find(w => w.id === id)!) : [];
export const isMovable = ({ kind }: Item) => kind !== 'room' && kind !== 'soffit';

/** Drag an item by `delta` from where it was in `start`. Corners and walls reshape rooms; openings slide along their wall. */
export function moveItem(start: Snapshot, item: Item, delta: XZ, options: MoveOptions): { snapshot: Snapshot; snapTo: string | null } {
  requireUnlocked(start, item);
  const { draft } = start, { kind, id } = item;
  const land = (from: XZ): XZ => {
    const p: XZ = [from[0] + delta[0], from[1] + delta[1]];
    if (options.free) return p;
    return alignItem(start, item, [toGrid(p[0]), toGrid(p[1])], options.snap);
  };
  switch (kind) {
    case 'vertex': case 'wall': {
      const { draft: moved, snapTo } = dragVertices(draft, movedCorners(draft, item), delta, options);
      return { snapshot: { ...start, draft: moved }, snapTo };
    }
    case 'opening': {
      const next = structuredClone(draft), o = next.openings.find(o => o.id === id)!;
      const { angle, length } = createApartmentModel(draft).wallAxis(draft.walls.find(w => w.id === o.wall)!);
      const along = toGrid(o.offset + delta[0] * Math.cos(angle) + delta[1] * Math.sin(angle));
      o.offset = Number(Math.max(0, Math.min(length - o.width, along)).toFixed(6));
      o.status = 'edited';
      return { snapshot: { ...start, draft: refit(next).draft }, snapTo: null };
    }
    case 'fixture': {
      const snapshot = withFixture(start, id, f => {
        const [x, z] = land([f.position[0], f.position[2]]);
        f.position = [Number(x.toFixed(3)), f.position[1], Number(z.toFixed(3))];
      });
      return { snapshot, snapTo: null };
    }
    case 'piece': {
      const layout = layoutOf(start), position = land(pieceOf(layout, id).position);
      return { snapshot: { ...start, layout: settleOn(changePiece(layout, id, { position }, draft), id, draft) }, snapTo: null };
    }
    default: return { snapshot: start, snapTo: null };
  }
}

/** Set one typed inspector value. */
export function editItem(s: Snapshot, item: Item, key: string, value: number): Snapshot {
  requireUnlocked(s, item);
  if (['width', 'depth', 'height'].includes(key) && !(value > 0)) throw new Error(`The ${key} must be more than 0`);
  if (item.kind === 'piece') {
    const layout = layoutOf(s), p = pieceOf(layout, item.id), size: [number, number, number] = [...pieceSize(p, catalogue)];
    const side = ['width', 'depth', 'height'].indexOf(key);
    if (side >= 0) {
      size[side] = value;
      return { ...s, layout: resizePiece(layout, item.id, size, s.draft, catalogue) };
    }
    const change = key === 'rotation' ? { rotation: value } : key === 'bottom' ? { height: value, on: undefined } : { position: (key === 'x' ? [value, p.position[1]] : [p.position[0], value]) as XZ };
    const changed = changePiece(layout, item.id, change, s.draft);
    return { ...s, layout: key === 'x' || key === 'z' ? settleOn(changed, item.id, s.draft) : changed };
  }
  if (item.kind === 'fixture') return withFixture(s, item.id, f => {
    // A fixture's position is its centre; height edits keep its bottom where it stands.
    const bottom = key === 'bottom' ? Math.max(0, value) : f.position[1] - f.size[1] / 2, side = ['width', 'height', 'depth'].indexOf(key);
    if (side >= 0) f.size[side] = value;
    else if (key === 'x') f.position[0] = value;
    else if (key === 'z') f.position[2] = value;
    f.position[1] = Number((bottom + f.size[1] / 2).toFixed(3));
  });
  return { ...s, draft: editField(s.draft, item, key, value) };
}

/** Degrees either side of a quarter turn that count as one. */
const SQUARE = 4;
/** The rotation that points a piece's front from its centre to `to`: settling on quarter turns, in 15 degree steps (`angle`), or exactly so (`free`). */
export function rotationTowards(centre: XZ, to: XZ, { free = false, angle = false }: Omit<MoveOptions, 'snap'> = {}): number {
  const degrees = Math.atan2(centre[0] - to[0], to[1] - centre[1]) * 180 / Math.PI, quarter = Math.round(degrees / 90) * 90;
  const turned = free ? degrees : angle ? Math.round(degrees / 15) * 15 : Math.abs(degrees - quarter) <= SQUARE ? quarter : degrees;
  return (Math.round(turned) + 360) % 360;
}

/** Turn furniture or a fixture a quarter on the plan. */
export function rotateItem(s: Snapshot, item: Item): Snapshot {
  requireUnlocked(s, item);
  const { kind, id } = item;
  if (kind === 'piece') return { ...s, layout: changePiece(layoutOf(s), id, { rotation: pieceOf(layoutOf(s), id).rotation + 90 }, s.draft) };
  if (kind === 'fixture') return { ...s, draft: changeFixture(s.draft, id, f => { f.size = [f.size[2], f.size[1], f.size[0]]; }) };
  throw new Error('Only furniture and fixtures can be rotated');
}

/** Copy furniture or a fixture beside itself; `copy` is the new item, unlocked so it can be placed. */
export function duplicateItem(s: Snapshot, { kind, id }: Item): { snapshot: Snapshot; copy: Item } {
  if (kind === 'piece') {
    const { layout, id: copy } = duplicatePiece(layoutOf(s), id, s.draft);
    return { snapshot: { ...s, layout }, copy: { kind, id: copy } };
  }
  if (kind === 'fixture') {
    const next = structuredClone(s.draft), copy = { ...structuredClone(next.fixtures.find(f => f.id === id)!), id: freeId(next.fixtures, id) };
    next.fixtures.push(copy);
    const draft = changeFixture(next, copy.id, f => { f.position = [f.position[0] + .2, f.position[1], f.position[2] + .2]; });
    const made: Item = { kind, id: copy.id };
    return { snapshot: lockItem({ ...s, draft }, made, false), copy: made };
  }
  throw new Error('Only furniture and fixtures can be duplicated');
}

export function deleteItem(s: Snapshot, item: Item): Snapshot {
  requireUnlocked(s, item);
  const { kind, id } = item;
  // A wall takes its doors and windows with it, so a locked one holds it.
  const held = kind === 'wall' && s.draft.openings.find(o => o.wall === id && isLocked(s, { kind: 'opening', id: o.id }));
  if (held) throw new Error(lockedMessage({ kind: 'opening', id: held.id }));
  switch (kind) {
    case 'piece': return { ...s, layout: deletePiece(layoutOf(s), id) };
    case 'fixture': return { ...s, draft: { ...s.draft, fixtures: s.draft.fixtures.filter(f => f.id !== id) } };
    case 'opening': return { ...s, draft: deleteOpening(s.draft, id) };
    case 'wall': return { ...s, draft: deleteWall(s.draft, id) };
    case 'soffit': return { ...s, draft: deleteSoffit(s.draft, id) };
    case 'vertex': return { ...s, draft: deleteVertex(s.draft, id) };
    case 'room': throw new Error('Delete a wall to join two rooms');
  }
}
