import { createApartmentModel, type Measurements, type XZ } from './apartment-model.ts';
import { catalogue, pieceSize } from './designs.ts';
import { dragVertices, editField, type Selection, type Snapshot } from './editor-state.ts';
import { changePiece, deletePiece, duplicatePiece, pieceOf, resizePiece, roomAt } from './layout-ops.ts';
import { isLocked, lockedMessage, lockItem, requireUnlocked } from './locks.ts';
import { freeId, stopsOn } from './plan-graph.ts';
import { snapBox, toGrid, type Box } from './plan-snap.ts';
import { refit } from './settle.ts';
import { deleteOpening, deleteSoffit, deleteVertex, deleteWall } from './structure-ops.ts';

// What the editor does to the selected item, whichever half of the draft holds it: the Space (walls, openings,
// fixtures) or the layout (furniture). Pure: each returns a new snapshot, and refuses a locked item (ADR 0008).
type Item = NonNullable<Selection>;
type Fixture = Measurements['fixtures'][number];
export type MoveOptions = { snap: number; free?: boolean; angle?: boolean };

const layoutOf = (s: Snapshot) => s.layout ?? (() => { throw new Error('There is no layout to edit'); })();

function changeFixture(draft: Measurements, id: string, change: (f: Fixture) => void): Measurements {
  const next = structuredClone(draft), fixture = next.fixtures.find(f => f.id === id);
  if (!fixture) throw new Error(`No fixture ${id}`);
  change(fixture);
  fixture.status = 'edited';
  fixture.room = roomAt(next, [fixture.position[0], fixture.position[2]]) ?? fixture.room;
  return next;
}

const square = (rotation: number) => rotation % 90 === 0;
/** Half the width and depth a piece takes on the plan when it stands square to the axes. */
const reach = (rotation: number, w: number, d: number): XZ => rotation % 180 ? [d / 2, w / 2] : [w / 2, d / 2];

/** What an item can stand flush against: square walls, fixtures and square furniture, without the item itself. */
function neighbours({ draft, layout }: Snapshot, self: Item): Box[] {
  const model = createApartmentModel(draft);
  const walls = draft.walls.flatMap((w): Box[] => {
    const { a, b } = model.wallAxis(w), alongX = Math.abs(a[1] - b[1]) < 1e-6, alongZ = Math.abs(a[0] - b[0]) < 1e-6;
    if (!alongX && !alongZ) return [];
    const px = alongZ ? w.thickness / 2 : 0, pz = alongX ? w.thickness / 2 : 0;
    return [{ min: [Math.min(a[0], b[0]) - px, Math.min(a[1], b[1]) - pz], max: [Math.max(a[0], b[0]) + px, Math.max(a[1], b[1]) + pz] }];
  });
  const fixtures = draft.fixtures.filter(f => !(self.kind === 'fixture' && f.id === self.id))
    .map(({ position: [x, , z], size: [w, , d] }): Box => ({ min: [x - w / 2, z - d / 2], max: [x + w / 2, z + d / 2] }));
  const pieces = (layout?.placements ?? []).filter(p => !(self.kind === 'piece' && p.id === self.id) && square(p.rotation)).map((p): Box => {
    const [w, d] = pieceSize(p, catalogue), [hx, hz] = reach(p.rotation, w, d), [x, z] = p.position;
    return { min: [x - hx, z - hz], max: [x + hx, z + hz] };
  });
  return [...walls, ...fixtures, ...pieces];
}

/** The corners a drag of this item moves. */
export const movedCorners = (draft: Measurements, { kind, id }: Item): string[] =>
  kind === 'vertex' ? [id] : kind === 'wall' ? stopsOn(draft, draft.walls.find(w => w.id === id)!) : [];
export const isMovable = ({ kind }: Item) => kind !== 'room' && kind !== 'soffit';

/** Drag an item by `delta` from where it was in `start`. Corners and walls reshape rooms; openings slide along their wall. */
export function moveItem(start: Snapshot, item: Item, delta: XZ, options: MoveOptions): { snapshot: Snapshot; snapTo: string | null } {
  requireUnlocked(start, item);
  const { draft } = start, { kind, id } = item;
  const land = (from: XZ, half: XZ | null): XZ => {
    const p: XZ = [from[0] + delta[0], from[1] + delta[1]];
    if (options.free) return p;
    const at: XZ = [toGrid(p[0]), toGrid(p[1])];
    return half ? snapBox(at, half, neighbours(start, item), options.snap) : at;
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
      const next = changeFixture(draft, id, f => {
        const [x, z] = land([f.position[0], f.position[2]], [f.size[0] / 2, f.size[2] / 2]);
        f.position = [Number(x.toFixed(3)), f.position[1], Number(z.toFixed(3))];
      });
      return { snapshot: { ...start, draft: next }, snapTo: null };
    }
    case 'piece': {
      const layout = layoutOf(start), p = pieceOf(layout, id), [w, d] = pieceSize(p, catalogue);
      const position = land(p.position, square(p.rotation) ? reach(p.rotation, w, d) : null);
      return { snapshot: { ...start, layout: changePiece(layout, id, { position }, draft) }, snapTo: null };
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
    const change = key === 'rotation' ? { rotation: value } : { position: (key === 'x' ? [value, p.position[1]] : [p.position[0], value]) as XZ };
    return { ...s, layout: changePiece(layout, item.id, change, s.draft) };
  }
  if (item.kind === 'fixture') return { ...s, draft: changeFixture(s.draft, item.id, f => {
    // A fixture's position is its centre; height edits keep its bottom where it stands.
    const bottom = key === 'bottom' ? Math.max(0, value) : f.position[1] - f.size[1] / 2, side = ['width', 'height', 'depth'].indexOf(key);
    if (side >= 0) f.size[side] = value;
    else if (key === 'x') f.position[0] = value;
    else if (key === 'z') f.position[2] = value;
    f.position[1] = Number((bottom + f.size[1] / 2).toFixed(3));
  }) };
  return { ...s, draft: editField(s.draft, item, key, value) };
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
