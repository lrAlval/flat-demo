import { createApartmentModel, polygonContains, type Measurements, type XZ } from './apartment-model.ts';
import { devices, type DeviceRecord } from './devices.ts';

// Structural edits for the Wall, Door and Window tools and Delete (ADR 0003, #45). Pure: each returns a new
// draft or throws an Error whose message is shown to the owner. Callers still refuse results that fail validation.
type Room = Measurements['rooms'][number];
type OpeningType = 'door' | 'window';
const DEFAULTS = { door: { width: .8, height: 2.1, sill: 0 }, window: { width: 1, height: 1.2, sill: .9 } };

const freeId = (taken: { id: string }[], base: string) => {
  for (let n = 1; ; n++) if (!taken.some(t => t.id === `${base}-${n}`)) return `${base}-${n}`;
};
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
/** Rooms whose polygon has a-b as an edge, in either direction. */
const roomsOnEdge = (draft: Measurements, a: string, b: string) => draft.rooms.filter(r =>
  r.polygon.some((id, i) => { const next = r.polygon[(i + 1) % r.polygon.length]; return (id === a && next === b) || (id === b && next === a); }));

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

/** Remove a wall shared by exactly two rooms, merging them. Perimeter walls and walls with openings stay. */
export function deleteWall(draft: Measurements, wallId: string): Measurements {
  const wall = draft.walls.find(w => w.id === wallId);
  if (!wall) throw new Error(`No wall ${wallId}`);
  const rooms = roomsOnEdge(draft, wall.a, wall.b);
  if (rooms.length < 2) throw new Error(`Wall ${wall.a}–${wall.b} is part of the perimeter or spans several room edges; it cannot be deleted`);
  const openings = draft.openings.filter(o => o.wall === wallId);
  if (openings.length) throw new Error(`Delete ${openings.map(o => o.id).join(', ')} first`);
  const [keep, gone] = rooms;
  const next = structuredClone(draft), kept = next.rooms.find(r => r.id === keep.id)!;
  // Walk the kept room from b round to a, then the other room from a round to b, dropping the shared edge.
  const ka = keep.polygon.indexOf(wall.a), kb = keep.polygon.indexOf(wall.b);
  const [from, to] = keep.polygon[(ka + 1) % keep.polygon.length] === wall.b ? [kb, ka] : [ka, kb];
  const first = arc(keep.polygon, from, to);
  const second = arc(gone.polygon, gone.polygon.indexOf(first[first.length - 1]), gone.polygon.indexOf(first[0]));
  kept.polygon = [...first, ...second.slice(1, -1)];
  kept.label = centroid(createApartmentModel(next).polygon(kept.polygon));
  kept.status = 'edited';
  next.rooms = next.rooms.filter(r => r.id !== gone.id);
  next.walls = next.walls.filter(w => w.id !== wallId);
  const swap = (ids: string[]) => [...new Set(ids.map(r => r === gone.id ? keep.id : r))];
  for (const w of next.walls) if (w.heightRooms) w.heightRooms = swap(w.heightRooms);
  for (const o of next.openings) if (o.connects) o.connects = swap(o.connects);
  for (const s of next.soffits) if (s.room === gone.id) s.room = keep.id;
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

/** Remove a door or window, unless a device such as blinds covers it (ADR 0005: devices are never auto-edited). */
export function deleteOpening(draft: Measurements, openingId: string, deviceRecords: DeviceRecord[] = devices.records): Measurements {
  if (!draft.openings.some(o => o.id === openingId)) throw new Error(`No opening ${openingId}`);
  const users = deviceRecords.filter(d => d.openings?.includes(openingId));
  if (users.length) throw new Error(`${openingId} is used by ${users.map(d => d.id).join(', ')}; edit data/devices.json first`);
  const next = structuredClone(draft);
  next.openings = next.openings.filter(o => o.id !== openingId);
  return next;
}
