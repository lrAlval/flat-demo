import { createApartmentModel, type Measurements, type XZ } from './apartment-model.ts';
import { catalogue, pieceSize } from './designs.ts';
import type { Selection, Snapshot } from './editor-state.ts';
import { pieceOf, roomAt } from './layout-ops.ts';
import { snapBox, type Box, type Line } from './plan-snap.ts';

// What furniture and fixtures line up with on the plan (#101): flush against what stands beside them, and in line
// with the edges and centres of everything else in the room. Pure.
type Item = NonNullable<Selection>;
/** A line on the plan where the moved item and others agree: `axis` 0 is a line of equal x, 1 of equal z. */
export type Guide = { axis: 0 | 1; at: number; from: number; to: number };
/** Free floor between one side of the item and the wall it faces. */
export type Gap = { from: XZ; to: XZ; length: number };
/** Positions are kept to the millimetre, so lines this close are the same line. */
const SAME = .0015;

const boxAt = ([x, z]: XZ, [hx, hz]: XZ): Box => ({ min: [x - hx, z - hz], max: [x + hx, z + hz] });

/** The box an item takes on the plan, or null when it is turned off the axes and has no sides to line up. */
export function boxOf({ draft, layout }: Snapshot, { kind, id }: Item): Box | null {
  if (kind === 'fixture') {
    const { position: [x, , z], size: [w, , d] } = draft.fixtures.find(f => f.id === id)!;
    return boxAt([x, z], [w / 2, d / 2]);
  }
  if (kind !== 'piece') return null;
  const p = pieceOf(layout!, id), [w, d] = pieceSize(p, catalogue);
  return p.rotation % 90 ? null : boxAt(p.position, p.rotation % 180 ? [d / 2, w / 2] : [w / 2, d / 2]);
}

/** Straight walls as boxes. Slanted ones have no side to stand flush against. */
function wallBoxes(draft: Measurements): Box[] {
  const model = createApartmentModel(draft);
  return draft.walls.flatMap((w): Box[] => {
    const { a, b } = model.wallAxis(w), alongX = Math.abs(a[1] - b[1]) < 1e-6, alongZ = Math.abs(a[0] - b[0]) < 1e-6;
    if (!alongX && !alongZ) return [];
    const px = alongZ ? w.thickness / 2 : 0, pz = alongX ? w.thickness / 2 : 0;
    return [{ min: [Math.min(a[0], b[0]) - px, Math.min(a[1], b[1]) - pz], max: [Math.max(a[0], b[0]) + px, Math.max(a[1], b[1]) + pz] }];
  });
}

const others = (s: Snapshot, self: Item): { room: string; box: Box }[] =>
  [...s.draft.fixtures.map(({ id, room }) => ({ kind: 'fixture' as const, id, room })), ...(s.layout?.placements ?? []).map(({ id, room }) => ({ kind: 'piece' as const, id, room }))]
    .filter(o => !(o.kind === self.kind && o.id === self.id))
    .flatMap(o => { const box = boxOf(s, o); return box ? [{ room: o.room, box }] : []; });

const middle = ({ min, max }: Box, axis: 0 | 1) => (min[axis] + max[axis]) / 2;
const span = (points: XZ[]): Box => ({ min: [Math.min(...points.map(p => p[0])), Math.min(...points.map(p => p[1]))], max: [Math.max(...points.map(p => p[0])), Math.max(...points.map(p => p[1]))] });

/** Everything in a room worth lining up with: its furniture and fixtures, the middle of its doors and windows, and its own middle. */
function linesIn(s: Snapshot, self: Item, room: string): Line[] {
  const model = createApartmentModel(s.draft), outline = model.polygon(model.room(room).polygon), floor = span(outline);
  const standing = others(s, self).filter(o => o.room === room).flatMap(({ box }) => ([0, 1] as const).flatMap((axis): Line[] => [
    { axis, at: middle(box, axis), centre: true, box }, { axis, at: box.min[axis], centre: false, box }, { axis, at: box.max[axis], centre: false, box }]));
  const openings = s.draft.openings.flatMap((o): Line[] => {
    const axis = model.wallAxis(s.draft.walls.find(w => w.id === o.wall)!), at = axis.at(o.offset + o.width / 2), along = Math.abs(axis.a[1] - axis.b[1]) < 1e-6 ? 0 : Math.abs(axis.a[0] - axis.b[0]) < 1e-6 ? 1 : null;
    const beside = (o as { connects?: string[] }).connects?.includes(room) || onEdge(at, outline);
    return along === null || !beside ? [] : [{ axis: along, at: at[along], centre: true, box: { min: at, max: at } }];
  });
  return [...standing, ...openings, ...([0, 1] as const).map((axis): Line => ({ axis, at: middle(floor, axis), centre: true, box: floor }))];
}
/** Whether a point lies on an axis-aligned edge of an outline; windows don't name their rooms. */
const onEdge = (p: XZ, outline: XZ[]) => outline.some((a, i) => {
  const { min, max } = span([a, outline[(i + 1) % outline.length]]);
  return [0, 1].every(k => p[k] >= min[k] - 1e-6 && p[k] <= max[k] + 1e-6);
});

/** Where an item whose box would be centred at `at` lands: flush or in line, within `snap` metres on each axis. */
export function alignItem(s: Snapshot, item: Item, at: XZ, snap: number): XZ {
  const box = boxOf(s, item);
  if (!box) return at;
  const room = roomAt(s.draft, at);
  return snapBox(at, [(box.max[0] - box.min[0]) / 2, (box.max[1] - box.min[1]) / 2], [...wallBoxes(s.draft), ...others(s, item).map(o => o.box)], snap, room ? linesIn(s, item, room) : []);
}

/** The lines an item shares with the rest of its room, and its distance to the wall on each side. */
export function alignmentOf(s: Snapshot, item: Item): { guides: Guide[]; gaps: Gap[] } {
  const box = boxOf(s, item), centre: XZ | null = box && [middle(box, 0), middle(box, 1)], room = centre && roomAt(s.draft, centre);
  if (!box || !centre || !room) return { guides: [], gaps: [] };
  const guides: Guide[] = [];
  for (const line of linesIn(s, item, room)) {
    const { axis } = line, across = axis === 0 ? 1 : 0, own = line.centre ? [centre[axis]] : [box.min[axis], box.max[axis]];
    if (!own.some(n => Math.abs(n - line.at) < SAME)) continue;
    const from = Math.min(box.min[across], line.box.min[across]), to = Math.max(box.max[across], line.box.max[across]);
    const same = guides.find(g => g.axis === axis && Math.abs(g.at - line.at) < SAME);
    if (same) { same.from = Math.min(same.from, from); same.to = Math.max(same.to, to); }
    else guides.push({ axis, at: line.at, from, to });
  }
  const walls = wallBoxes(s.draft), gaps: Gap[] = [];
  for (const axis of [0, 1] as const) for (const side of [-1, 1]) {
    const across = axis === 0 ? 1 : 0, edge = side < 0 ? box.min[axis] : box.max[axis];
    const faced = walls.filter(w => w.max[across] > centre[across] && w.min[across] < centre[across]);
    const length = Math.min(...faced.map(w => side < 0 ? edge - w.max[axis] : w.min[axis] - edge).filter(n => n > -SAME));
    if (!Number.isFinite(length) || length < SAME) continue;
    const point = (n: number): XZ => axis === 0 ? [n, centre[1]] : [centre[0], n];
    gaps.push({ from: point(edge), to: point(edge + side * length), length });
  }
  return { guides, gaps };
}
