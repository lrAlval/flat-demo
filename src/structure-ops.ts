import { createApartmentModel, polygonArea, polygonContains, segmentDistance, type Measurements, type Opening, type XZ } from './apartment-model.ts';
import { cleanOutline, edgesOf, EPS, freeId, freeVertex, joinAt, joinOutlines, outlines, roomsBeside, roomsOnEdge, same, stopsOn, verticesOf } from './plan-graph.ts';

// Structural edits for the Wall, Door and Window tools and Delete (ADR 0007). Pure: each returns a new draft,
// which the editor then settles. They throw only when there is nothing to do, with a message for the owner.
type Room = Measurements['rooms'][number];
type OpeningType = 'door' | 'window';
const DEFAULTS = { door: { width: .8, height: 2.1, sill: 0 }, window: { width: 1, height: 1.2, sill: .9 } };
/** The narrowest gap worth putting a door or window in. */
const NARROWEST = .4;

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

/** The corner at a point: an existing one, or a new one that joins the outlines and walls it lies on. */
function cornerAt(next: Measurements, p: XZ): string {
  const vertices = verticesOf(next), found = Object.keys(vertices).find(id => same(vertices[id], p));
  if (found) return found;
  const id = freeVertex(next);
  vertices[id] = [...p];
  joinAt(next, id);
  return id;
}
/** Where two segments cross or touch, or null for parallel ones. */
function crossing(a: XZ, b: XZ, c: XZ, d: XZ): XZ | null {
  const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]], k = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(k) < 1e-9) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / k, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / k;
  return t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9 ? null : [Number((a[0] + r[0] * t).toFixed(6)), Number((a[1] + r[1] * t).toFixed(6))];
}
const pairs = (ids: string[]) => ids.slice(1).map((id, i): [string, string] => [ids[i], id]);

/**
 * A wall between any two points. It gets a corner wherever it meets or crosses a wall or outline, leaves
 * stretches that already have a wall alone, and divides every room it closes part of off.
 */
export function drawWall(draft: Measurements, from: XZ, to: XZ): Measurements {
  if (same(from, to)) throw new Error('A wall needs two different points');
  const next = structuredClone(draft), vertices = verticesOf(next), point = (id: string) => vertices[id] as XZ;
  const lines = [...next.walls.map((w): [string, string] => [w.a, w.b]), ...outlines(next).flatMap(edgesOf)];
  const crossed = lines.map(([a, b]) => crossing(from, to, point(a), point(b))).filter(p => p !== null);
  const [a, b] = [cornerAt(next, from), cornerAt(next, to)];
  for (const p of crossed) cornerAt(next, p);
  const stops = stopsOn(next, { a, b });
  for (const id of stops) joinAt(next, id);
  const walled = next.walls.map(w => stopsOn(next, w));
  const bare = pairs(stops).filter(([p, q]) => !walled.some(on => on.includes(p) && on.includes(q)));
  if (!bare.length) throw new Error('There is already a wall there');
  for (const [p, q] of bare) {
    const rooms = roomsBeside(next, { a: p, b: q }), heights = next.rooms.filter(r => rooms.includes(r.id)).map(r => r.ceiling.height);
    next.walls.push({ id: freeId(next.walls, 'wall'), a: p, b: q, thickness: next.defaults.interiorWall, height: heights.length ? Math.max(...heights) : next.defaults.ceilingHeight,
      ...(rooms.length && { heightRooms: rooms }), status: 'edited' } as Measurements['walls'][number]);
    divideRoom(next, p, q);
  }
  return next;
}

/**
 * After a move: where a loose wall end has landed on an outline, its wall may now close off part of a room.
 * Corners that were on an outline already change nothing, so rooms keep their authored shape.
 */
export function closeRooms(before: Measurements, moved: Measurements, ids: string[]): Measurements {
  const next = structuredClone(moved), vertices = verticesOf(next), wasLoose = ids.filter(id => !outlines(before).flat().includes(id));
  for (const id of wasLoose) {
    joinAt(next, id);
    const at = Object.keys(vertices).filter(other => same(vertices[other], vertices[id])).find(other => outlines(next).flat().includes(other));
    if (!at) continue;
    for (const w of next.walls) { if (w.a === id) w.a = at; if (w.b === id) w.b = at; }
    for (const w of [...next.walls]) for (const [p, q] of pairs(stopsOn(next, w))) if (p === at || q === at) divideRoom(next, p, q);
  }
  return next;
}

/** If wall edge a-b completes a chain of walls across a room, divide the room along it. The larger part keeps the room's identity. */
function divideRoom(next: Measurements, a: string, b: string) {
  const model = createApartmentModel(next), middle = ([p, q]: [string, string]): XZ => [(model.point(p)[0] + model.point(q)[0]) / 2, (model.point(p)[1] + model.point(q)[1]) / 2];
  const within = (r: Room, q: XZ) => polygonContains(model.polygon(r.polygon), q) && edgesOf(r.polygon).every(([c, d]) => segmentDistance(q, model.point(c), model.point(d)) > EPS);
  const room = next.rooms.find(r => within(r, middle([a, b])));
  if (!room) return;
  const inner = next.walls.flatMap(w => pairs(stopsOn(next, w))).filter(e => !(e.includes(a) && e.includes(b)) && within(room, middle(e)));
  /** The shortest chain of walls from a corner to the room's outline, avoiding some corners. */
  const reach = (start: string, avoid: string[]): string[] | null => {
    const queue = [[start]], seen = new Set([start, ...avoid]);
    for (let path = queue.shift(); path; path = queue.shift()) {
      const last = path[path.length - 1];
      if (room.polygon.includes(last)) return path;
      for (const e of inner) if (e.includes(last)) {
        const on = e[0] === last ? e[1] : e[0];
        if (!seen.has(on)) { seen.add(on); queue.push([...path, on]); }
      }
    }
    return null;
  };
  // shortcut: walls that enclose floor without joining two points of the outline don't divide it, as an outline can't have a hole.
  const left = reach(a, [b]), right = left && reach(b, left);
  if (!left || !right) return;
  const chain = [...left].reverse().concat(right), [i, j] = [room.polygon.indexOf(chain[0]), room.polygon.indexOf(chain[chain.length - 1])], bends = chain.slice(1, -1);
  const parts = [[...arc(room.polygon, i, j), ...[...bends].reverse()], [...arc(room.polygon, j, i), ...bends]]
    .sort((p, q) => polygonArea(model.polygon(q)) - polygonArea(model.polygon(p)));

  const id = freeId(next.rooms, room.id), name = `${room.name} (${Number(id.split('-').pop()) + 1})`;
  room.polygon = parts[0];
  room.label = centroid(model.polygon(parts[0]));
  next.rooms.push({ ...structuredClone(room), id, name, polygon: parts[1], label: centroid(model.polygon(parts[1])), status: 'edited' });
  // Walls, doors, soffits and fixtures on the new room's side refer to it.
  const holding = (q: XZ) => polygonContains(model.polygon(parts[1]), q) ? id : room.id;
  for (const w of next.walls) if (w.heightRooms?.includes(room.id))
    w.heightRooms = [...w.heightRooms.filter(r => r !== room.id), ...roomsBeside(next, w).filter(r => r === room.id || r === id)];
  for (const o of next.openings) if (o.connects?.includes(room.id)) {
    const sides = sidesOf(next, o), ours = sides.filter(r => r === room.id || r === id);
    o.connects = o.connects.every(r => r === room.id) ? sides : o.connects.map(r => r === room.id ? ours[0] ?? r : r);
  }
  for (const s of next.soffits) if (s.room === room.id) {
    const { min, max } = model.soffitBox(s);
    s.room = holding([(min[0] + max[0]) / 2, (min[2] + max[2]) / 2]);
  }
  for (const f of next.fixtures) if (f.room === room.id) f.room = holding([f.position[0], f.position[2]]);
}

/** What lies on each side of an opening: rooms, or outside. */
export function sidesOf(draft: Measurements, o: Pick<Opening, 'wall' | 'offset' | 'width'>): string[] {
  const model = createApartmentModel(draft), axis = model.wallAxis(draft.walls.find(w => w.id === o.wall)!);
  const [x, z] = axis.at(o.offset + o.width / 2), [nx, nz] = [-Math.sin(axis.angle), Math.cos(axis.angle)];
  return [.2, -.2].map(k => draft.rooms.find(r => polygonContains(model.polygon(r.polygon), [x + nx * k, z + nz * k]))?.id ?? 'outside');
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

/** Part of a wall, in metres from its start. */
export type Stretch = { wall: string; start: number; width: number };
/** The stretch a click marks, in metres, and the shortest one a drag marks. */
const NICHE = .6, SHORTEST = .05;

/** The stretch marked by a drag along a wall, or NICHE metres around a click. */
export function stretchBetween(draft: Measurements, wallId: string, from: XZ, to: XZ): Stretch {
  const { a, angle, length } = createApartmentModel(draft).wallAxis(draft.walls.find(w => w.id === wallId)!);
  const along = ([x, z]: XZ) => Math.max(0, Math.min(length, (x - a[0]) * Math.cos(angle) + (z - a[1]) * Math.sin(angle)));
  const cm = (n: number) => Number(n.toFixed(2)), [s, e] = [along(from), along(to)].sort((p, q) => p - q);
  if (e - s >= SHORTEST) return { wall: wallId, start: cm(s), width: cm(e - s) };
  const width = Math.min(NICHE, length);
  return { wall: wallId, start: cm(Math.max(0, Math.min(s - width / 2, length - width))), width: cm(width) };
}

/**
 * Push a stretch of wall sideways by `depth` metres, towards the wall's left for a positive depth (the first of
 * `sidesOf`): a niche for one room, a built-out for the other. Short walls close its ends and every outline along it
 * follows. Doors and windows on it move with it, so the stretch grows to hold them whole.
 */
export function pushWall(draft: Measurements, stretch: Stretch, depth: number): Measurements {
  const next = structuredClone(draft), wall = next.walls.find(w => w.id === stretch.wall);
  if (!wall) throw new Error(`No wall ${stretch.wall}`);
  if (!Number.isFinite(depth) || Math.abs(depth) < EPS) throw new Error('Give the stretch a depth');
  const vertices = verticesOf(next), axis = createApartmentModel(next).wallAxis(wall);
  let from = Math.max(0, stretch.start), to = Math.min(axis.length, stretch.start + stretch.width);
  if (!(to - from >= SHORTEST - EPS)) throw new Error('Mark a longer stretch of wall');
  for (const o of createApartmentModel(next).openingsOf(wall)) if (o.offset < to - EPS && o.offset + o.width > from + EPS) {
    from = Math.min(from, o.offset);
    to = Math.max(to, o.offset + o.width);
  }
  const exact = ([x, z]: XZ): XZ => [Number(x.toFixed(6)), Number(z.toFixed(6))];
  const out = ([x, z]: number[]): XZ => exact([x - Math.sin(axis.angle) * depth, z + Math.cos(axis.angle) * depth]);
  const ends = [cornerAt(next, exact(axis.at(from))), cornerAt(next, exact(axis.at(to)))];
  const stops = stopsOn(next, { a: ends[0], b: ends[1] }), inner = stops.slice(1, -1);
  for (const id of stops) joinAt(next, id);
  const moving = next.walls.filter(w => stops.includes(w.a) && stops.includes(w.b));
  const pushed = new Map(ends.map(id => [id, cornerAt(next, out(vertices[id]))])), shifted = (id: string) => pushed.get(id) ?? id;

  // Outlines that run along the stretch step out at one end and back at the other.
  for (const ids of outlines(next)) {
    const along = (id: string | undefined) => id !== undefined && stops.includes(id), n = ids.length;
    ids.splice(0, n, ...cleanOutline(ids.flatMap((id, i) => {
      if (!pushed.has(id)) return [id];
      return [...(along(ids[(i + n - 1) % n]) ? [shifted(id)] : []), id, ...(along(ids[(i + 1) % n]) ? [shifted(id)] : [])];
    })));
  }
  for (const id of inner) vertices[id] = out(vertices[id]);
  for (const w of moving) { w.a = shifted(w.a); w.b = shifted(w.b); w.status = 'edited'; }
  for (const [a, b] of pushed) {
    if (next.walls.some(w => { const on = stopsOn(next, w); return on.includes(a) && on.includes(b); })) continue; // a side wall already runs there
    const rooms = roomsBeside(next, { a, b }), { heightRooms: _, ...like } = wall;
    next.walls.push({ ...like, id: freeId(next.walls, 'wall'), a, b, ...(rooms.length && { heightRooms: rooms }), status: 'edited' } as Measurements['walls'][number]);
  }
  return next;
}

/** Put a corner on a wall, so its two halves can move apart. */
export function splitWallAt(draft: Measurements, wallId: string, at: XZ): Measurements {
  const next = structuredClone(draft), wall = next.walls.find(w => w.id === wallId);
  if (!wall) throw new Error(`No wall ${wallId}`);
  const axis = createApartmentModel(next).wallAxis(wall), along = (at[0] - axis.a[0]) * Math.cos(axis.angle) + (at[1] - axis.a[1]) * Math.sin(axis.angle);
  const [x, z] = axis.at(Math.max(0, Math.min(axis.length, Math.round(along * 100) / 100)));
  cornerAt(next, [Number(x.toFixed(6)), Number(z.toFixed(6))]);
  if (next.walls.length === draft.walls.length) throw new Error('A door, window or corner is already there; split the wall beside it');
  return next;
}

/** A door or window as near `at` as the wall has room for, narrower where only a small gap is left. */
export function addOpening(draft: Measurements, wallId: string, type: OpeningType, at: XZ): Measurements {
  const wall = draft.walls.find(w => w.id === wallId);
  if (!wall) throw new Error(`No wall ${wallId}`);
  const model = createApartmentModel(draft), axis = model.wallAxis(wall), size = DEFAULTS[type];
  const along = (at[0] - axis.a[0]) * Math.cos(axis.angle) + (at[1] - axis.a[1]) * Math.sin(axis.angle);
  const spots = model.wallRuns(wall).filter(run => run.end - run.start >= NARROWEST).map(run => {
    const width = Math.min(size.width, Math.floor((run.end - run.start) * 100 + 1e-6) / 100);
    const offset = Math.max(run.start, Math.min(along - width / 2, run.end - width));
    return { width, offset, far: Math.abs(offset + width / 2 - along) + (size.width - width) };
  }).sort((a, b) => a.far - b.far);
  if (!spots[0]) throw new Error(`This wall has no room for a ${type}`);
  const { width, offset } = spots[0], next = structuredClone(draft);
  // A window in a low wall, such as a parapet, sits lower rather than rising above it.
  const sill = Math.max(0, Math.min(size.sill, wall.height - size.height));
  const opening = { id: freeId(next.openings, type), wall: wallId, offset: Number(offset.toFixed(6)), width, height: size.height, sill: Number(sill.toFixed(2)), type, status: 'edited' };
  next.openings.push((type === 'door' ? { ...opening, connects: sidesOf(next, opening) } : opening) as Opening);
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
