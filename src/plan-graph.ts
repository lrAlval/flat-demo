import { createApartmentModel, polygonContains, segmentDistance, type Measurements, type Soffit, type Wall, type XZ } from './apartment-model.ts';

// The Space's plan as a graph of vertices, outline edges and walls: the helpers structure edits share.
// Functions that take a `draft` change it in place; callers own the copy.
/** Points closer than this are the same point, and a point this close to a line is on it. */
export const EPS = 1e-5;
export const same = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < EPS;
export const verticesOf = (draft: Measurements) => draft.vertices as Record<string, number[]>;

export const freeId = (taken: { id: string }[], base: string) => {
  for (let n = 1; ; n++) if (!taken.some(t => t.id === `${base}-${n}`)) return `${base}-${n}`;
};
/** The next unused corner name: A to Z, then A2, B2 and so on. */
export function freeVertex(draft: Measurements) {
  for (let n = 1; ; n++) for (let c = 65; c <= 90; c++) {
    const id = String.fromCharCode(c) + (n > 1 ? n : '');
    if (!(id in draft.vertices)) return id;
  }
}
/** Every closed outline: the rooms and the perimeter. */
export const outlines = (draft: Measurements) => [...draft.rooms.map(r => r.polygon), draft.perimeter];
export const edgesOf = (ids: string[]) => ids.map((id, i): [string, string] => [id, ids[(i + 1) % ids.length]]);
const isEdge = (ids: string[], a: string, b: string) => edgesOf(ids).some(([x, y]) => (x === a && y === b) || (x === b && y === a));
/** Rooms whose outline has a-b as an edge, in either direction. */
export const roomsOnEdge = (draft: Measurements, a: string, b: string) => draft.rooms.filter(r => isEdge(r.polygon, a, b));

/** The vertices lying on a wall, its ends included, in order from a to b. */
export function stopsOn(draft: Measurements, wall: { a: string; b: string }): string[] {
  const vertices = verticesOf(draft), a = vertices[wall.a] as XZ, b = vertices[wall.b] as XZ;
  return Object.keys(vertices).filter(id => id === wall.a || id === wall.b || (segmentDistance(vertices[id] as XZ, a, b) < EPS && !same(vertices[id], a) && !same(vertices[id], b)))
    .sort((p, q) => Math.hypot(vertices[p][0] - a[0], vertices[p][1] - a[1]) - Math.hypot(vertices[q][0] - a[0], vertices[q][1] - a[1]));
}

/** Split a wall at a vertex on it, sharing out its openings. A wall whose door or window spans the point stays whole. */
export function splitWall(draft: Measurements, wall: Wall, at: string): boolean {
  const [x, z] = verticesOf(draft)[at], [ax, az] = verticesOf(draft)[wall.a], d = Math.hypot(x - ax, z - az);
  const own = draft.openings.filter(o => o.wall === wall.id);
  if (own.some(o => o.offset < d - EPS && o.offset + o.width > d + EPS)) return false;
  const rest = { ...structuredClone(wall), id: freeId(draft.walls, wall.id), a: at };
  wall.b = at;
  draft.walls.splice(draft.walls.indexOf(wall) + 1, 0, rest);
  for (const o of own) if (o.offset >= d - EPS) { o.wall = rest.id; o.offset = Number(Math.max(0, o.offset - d).toFixed(6)); }
  return true;
}

/** Whether a vertex lies between a and b, away from both. */
const between = (draft: Measurements, id: string, a: string, b: string) => {
  const vertices = verticesOf(draft), q = vertices[id] as XZ;
  return a !== id && b !== id && !same(q, vertices[a]) && !same(q, vertices[b]) && segmentDistance(q, vertices[a] as XZ, vertices[b] as XZ) < EPS;
};
type Through = (a: string, b: string) => boolean;
/** Make a vertex a corner of every outline it lies on. */
export function joinOutlines(draft: Measurements, id: string, through: Through = () => true) {
  const passes = (a: string, b: string) => between(draft, id, a, b) && through(a, b);
  for (const ids of outlines(draft)) if (!ids.includes(id)) {
    const i = edgesOf(ids).findIndex(([a, b]) => passes(a, b));
    if (i >= 0) ids.splice(i + 1, 0, id);
  }
}
/** Make a vertex a corner of every outline it lies on, and split every wall it lies on. */
export function joinAt(draft: Measurements, id: string, through: Through = () => true) {
  joinOutlines(draft, id, through);
  for (const wall of [...draft.walls]) if (between(draft, id, wall.a, wall.b) && through(wall.a, wall.b)) splitWall(draft, wall, id);
}

/** Drop repeated corners and there-and-back spurs from an outline. */
export function cleanOutline(ids: string[]): string[] {
  const out = [...ids];
  for (let i = 0; out.length > 2 && i < out.length;) {
    const n = out.length, next = out[(i + 1) % n], after = out[(i + 2) % n];
    if (out[i] === next) { out.splice((i + 1) % n, 1); i = 0; }
    else if (out[i] === after) { const drop = [(i + 1) % n, (i + 2) % n].sort((a, b) => b - a); for (const d of drop) out.splice(d, 1); i = 0; }
    else i++;
  }
  return out;
}

/** Rooms on either side of a wall, sampled along it. */
export function roomsBeside(draft: Measurements, wall: { a: string; b: string }): string[] {
  const model = createApartmentModel(draft), a = model.point(wall.a), b = model.point(wall.b), length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (length < EPS) return [];
  const n = [-(b[1] - a[1]) / length * .02, (b[0] - a[0]) / length * .02], found = new Set<string>();
  for (const t of [.1, .3, .5, .7, .9]) for (const s of [1, -1]) {
    const q: XZ = [a[0] + (b[0] - a[0]) * t + n[0] * s, a[1] + (b[1] - a[1]) * t + n[1] * s];
    const room = draft.rooms.find(r => polygonContains(model.polygon(r.polygon), q));
    if (room) found.add(room.id);
  }
  return [...found];
}

/** Whether a soffit is a level band running from a to b inside the flat. It may pass over several rooms. */
export function soffitFits(draft: Measurements, s: Pick<Soffit, 'a' | 'b' | 'depth'>): boolean {
  const model = createApartmentModel(draft), a = model.point(s.a), b = model.point(s.b), flat = model.polygon(draft.perimeter);
  // shortcut: soffits support horizontal rectangular bands only; extend when measured footprints need other shapes.
  return Number.isFinite(s.depth) && s.depth > 0 && Math.abs(a[1] - b[1]) < EPS && b[0] > a[0]
    && [a, b, [a[0], a[1] + s.depth], [b[0], b[1] + s.depth]].every(q => polygonContains(flat, q as XZ));
}
