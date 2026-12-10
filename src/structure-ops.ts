import { createApartmentModel, polygonContains, type Measurements, type XZ } from './apartment-model.ts';
import { edgesOf, freeId, joinOutlines, roomsOnEdge, stopsOn, verticesOf } from './plan-graph.ts';

// Structural edits for the Wall, Door and Window tools and Delete (ADR 0007). Pure: each returns a new draft,
// which the editor then settles. They throw only when there is nothing to do, with a message for the owner.
type Room = Measurements['rooms'][number];
type OpeningType = 'door' | 'window';
const DEFAULTS = { door: { width: .8, height: 2.1, sill: 0 }, window: { width: 1, height: 1.2, sill: .9 } };

/** The polygon walked from index i to index j (inclusive), wrapping. */
const arc = (ids: string[], i: number, j: number) => {
  const out = [ids[i]];
  for (let k = i; k !== j; ) { k = (k + 1) % ids.length; out.push(ids[k]); }
  return out;
};
const centroid = (ps: XZ[]): [number, number] => {
  const c = ps.reduce((s, p) => [s[0] + p[0] / ps.length, s[1] + p[1] / ps.length], [0, 0]);
  return [Number(c[0].toFixed(2)), Number(c[1].toFixed(2))];
};

/** A wall from vertex a to vertex b inside one room, splitting that room into two authored polygons. */
export function addWall(draft: Measurements, a: string, b: string): Measurements {
  if (a === b) throw new Error('A wall needs two different vertices');
  if (draft.walls.some(w => (w.a === a && w.b === b) || (w.a === b && w.b === a))) throw new Error(`A wall ${a}–${b} already exists`);
  const model = createApartmentModel(draft), [pa, pb] = [model.point(a), model.point(b)];
  const mid: XZ = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2];
  const room = draft.rooms.find(r => r.polygon.includes(a) && r.polygon.includes(b) && polygonContains(model.polygon(r.polygon), mid));
  if (!room) throw new Error(`Wall ${a}–${b} must run between two corners of one room, through that room`);
  const [i, j] = [room.polygon.indexOf(a), room.polygon.indexOf(b)];
  if (roomsOnEdge(draft, a, b).length) throw new Error(`${a}–${b} is already a room edge`);

  const next = structuredClone(draft);
  const kept = next.rooms.find(r => r.id === room.id)!, other = arc(room.polygon, j, i);
  kept.polygon = arc(room.polygon, i, j);
  kept.label = centroid(createApartmentModel(next).polygon(kept.polygon));
  const id = freeId(next.rooms, room.id);
  const added: Room = { ...structuredClone(kept), id, name: `${room.name} (2)`, polygon: other, status: 'edited' };
  next.rooms.push(added);
  added.label = centroid(createApartmentModel(next).polygon(other));
  // Walls, doors and soffits now on the new room's side refer to it.
  const onNew = (x: string, y: string) => roomsOnEdge(next, x, y).some(r => r.id === id);
  for (const w of next.walls) if (w.heightRooms?.includes(room.id) && onNew(w.a, w.b) && !roomsOnEdge(next, w.a, w.b).some(r => r.id === room.id))
    w.heightRooms = w.heightRooms.map(r => r === room.id ? id : r);
  for (const o of next.openings) {
    const w = next.walls.find(w => w.id === o.wall)!;
    if (o.connects?.includes(room.id) && onNew(w.a, w.b)) o.connects = o.connects.map(r => r === room.id ? id : r);
  }
  const split = createApartmentModel(next);
  for (const s of next.soffits) if (s.room === room.id) {
    const { min, max } = model.soffitBox(s);
    if (polygonContains(split.polygon(other), [(min[0] + max[0]) / 2, (min[2] + max[2]) / 2])) s.room = id;
  }
  const height = room.ceiling.height;
  next.walls.push({ id: freeId(next.walls, 'wall'), a, b, thickness: .1, height, heightRooms: [room.id, id], status: 'edited' } as Measurements['walls'][number]);
  return next;
}

/** The outline around two rooms that share edges, or null when together they would enclose a hole. */
function stitch(draft: Measurements, a: string[], b: string[]): string[] | null {
  const vertices = verticesOf(draft);
  const turn = (ids: string[]) => edgesOf(ids).reduce((s, [p, q]) => s + vertices[p][0] * vertices[q][1] - vertices[q][0] * vertices[p][1], 0) < 0 ? [...ids].reverse() : ids;
  const [ea, eb] = [edgesOf(turn(a)), edgesOf(turn(b))], has = (es: [string, string][], [p, q]: [string, string]) => es.some(([x, y]) => x === q && y === p);
  const left = [...ea.filter(e => !has(eb, e)), ...eb.filter(e => !has(ea, e))], next = new Map(left);
  if (!left.length || next.size !== left.length) return null;
  const out = [left[0][0]];
  for (let at = next.get(out[0])!; at !== out[0]; at = next.get(at)!) { if (at === undefined || out.length > left.length) return null; out.push(at); }
  return out.length === left.length ? out : null;
}

/** Make `gone` part of `keep`, with everything that refers to it. */
function mergeRooms(next: Measurements, keep: Room, gone: Room, outline: string[]) {
  keep.polygon = outline;
  keep.label = centroid(createApartmentModel(next).polygon(outline));
  keep.status = 'edited';
  next.rooms = next.rooms.filter(r => r.id !== gone.id);
  const swap = (id: string) => id === gone.id ? keep.id : id;
  for (const w of next.walls) if (w.heightRooms) w.heightRooms = [...new Set(w.heightRooms.map(swap))];
  for (const o of next.openings) if (o.connects) o.connects = o.connects.map(swap);
  for (const s of next.soffits) s.room = swap(s.room);
  for (const f of next.fixtures) f.room = swap(f.room);
}

/**
 * Remove a wall with its openings. Two rooms it alone kept apart become one. Otherwise the outlines stay as
 * open edges: the perimeter, rooms already open to each other, and walls that border more than two rooms.
 */
export function deleteWall(draft: Measurements, wallId: string): Measurements {
  const next = structuredClone(draft), wall = next.walls.find(w => w.id === wallId);
  if (!wall) throw new Error(`No wall ${wallId}`);
  const stops = stopsOn(next, wall);
  for (const id of stops) joinOutlines(next, id);
  const sides = stops.slice(1).map((id, i) => roomsOnEdge(next, stops[i], id));
  const [keep, gone] = sides[0], apart = sides.every(rooms => rooms.length === 2 && rooms[0] === keep && rooms[1] === gone);
  if (apart) {
    const walled = (a: string, b: string) => next.walls.some(w => { const on = stopsOn(next, w); return on.includes(a) && on.includes(b); });
    const open = edgesOf(keep.polygon).some(([a, b]) => roomsOnEdge(next, a, b).includes(gone) && !walled(a, b));
    const outline = open ? null : stitch(next, keep.polygon, gone.polygon);
    if (outline) mergeRooms(next, keep, gone, outline);
  }
  next.walls = next.walls.filter(w => w !== wall);
  next.openings = next.openings.filter(o => o.wall !== wallId);
  return next;
}

/** A door or window centred at `at` on a wall, with default size, clamped to the wall. */
export function addOpening(draft: Measurements, wallId: string, type: OpeningType, at: XZ): Measurements {
  const wall = draft.walls.find(w => w.id === wallId);
  if (!wall) throw new Error(`No wall ${wallId}`);
  const model = createApartmentModel(draft), axis = model.wallAxis(wall), size = DEFAULTS[type];
  const width = Math.min(size.width, Number(axis.length.toFixed(2)));
  const along = (at[0] - axis.a[0]) * Math.cos(axis.angle) + (at[1] - axis.a[1]) * Math.sin(axis.angle);
  const offset = Number(Math.max(0, Math.min(along - width / 2, axis.length - width)).toFixed(2));
  const clash = draft.openings.find(o => o.wall === wallId && o.offset < offset + width && offset < o.offset + o.width);
  if (clash) throw new Error(`The new ${type} would overlap ${clash.id}`);
  const next = structuredClone(draft);
  const opening: Record<string, unknown> = { id: freeId(next.openings, type), wall: wallId, ...size, offset, width, type, status: 'edited' };
  if (type === 'door') {
    // A door joins whatever lies on each side of the wall: rooms, or outside.
    const [cx, cz] = axis.at(offset + width / 2), [nx, nz] = [-Math.sin(axis.angle), Math.cos(axis.angle)];
    const side = (k: number) => next.rooms.find(r => polygonContains(model.polygon(r.polygon), [cx + nx * k, cz + nz * k]))?.id ?? 'outside';
    opening.connects = [side(.2), side(-.2)];
  }
  next.openings.push(opening as Measurements['openings'][number]);
  return next;
}

/** Remove a door or window. A device that covers it, such as blinds, is hidden and reported as a warning. */
export function deleteOpening(draft: Measurements, openingId: string): Measurements {
  if (!draft.openings.some(o => o.id === openingId)) throw new Error(`No opening ${openingId}`);
  return { ...structuredClone(draft), openings: structuredClone(draft.openings.filter(o => o.id !== openingId)) };
}

export function deleteSoffit(draft: Measurements, soffitId: string): Measurements {
  if (!draft.soffits.some(s => s.id === soffitId)) throw new Error(`No soffit ${soffitId}`);
  return { ...structuredClone(draft), soffits: structuredClone(draft.soffits.filter(s => s.id !== soffitId)) };
}

/**
 * Remove a corner. Where two edges meet they become one straight edge, a loose wall end takes its wall along,
 * and a corner where more meet moves onto its nearest neighbour (settling then makes them one).
 */
export function deleteVertex(draft: Measurements, id: string): Measurements {
  const next = structuredClone(draft), vertices = verticesOf(next);
  if (!vertices[id]) throw new Error(`No vertex ${id}`);
  for (const v of Object.keys(vertices)) joinOutlines(next, v);
  const walls = next.walls.filter(w => w.a === id || w.b === id), far = (w: { a: string; b: string }) => w.a === id ? w.b : w.a;
  const around = new Set([...walls.map(far), ...[...next.rooms.map(r => r.polygon), next.perimeter].flatMap(edgesOf).filter(e => e.includes(id)).map(([a, b]) => a === id ? b : a)]);
  if (around.size < 2) return walls.length ? deleteWall(next, walls[0].id) : next;
  if (around.size > 2) {
    const [x, z] = vertices[id], distance = (v: string) => Math.hypot(vertices[v][0] - x, vertices[v][1] - z);
    vertices[id] = [...vertices[[...around].sort((a, b) => distance(a) - distance(b))[0]]];
    return next;
  }
  if (walls.length === 2) {
    const [kept, gone] = walls, model = createApartmentModel(next);
    const centres = next.openings.filter(o => walls.some(w => w.id === o.wall)).map(o => ({ o, at: model.wallAxis(next.walls.find(w => w.id === o.wall)!).at(o.offset + o.width / 2) }));
    [kept.a, kept.b] = [far(kept), far(gone)];
    next.walls = next.walls.filter(w => w !== gone);
    if (gone.heightRooms && kept.heightRooms) kept.heightRooms = [...new Set([...kept.heightRooms, ...gone.heightRooms])];
    const axis = createApartmentModel(next).wallAxis(kept);
    for (const { o, at } of centres) {
      const along = (at[0] - axis.a[0]) * Math.cos(axis.angle) + (at[1] - axis.a[1]) * Math.sin(axis.angle);
      o.wall = kept.id; o.offset = Number((along - o.width / 2).toFixed(2));
    }
  }
  for (const r of next.rooms) r.polygon = r.polygon.filter(v => v !== id);
  next.perimeter = next.perimeter.filter(v => v !== id);
  return next;
}
