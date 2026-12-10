import { createApartmentModel, polygonArea, polygonContains, type Measurements, type Wall, type XZ } from './apartment-model.ts';
import { cleanOutline, EPS, freeVertex, outlines, same, soffitFits, verticesOf } from './plan-graph.ts';

// Repairs after a structure edit (ADR 0007): fit what can be fitted and say what changed. Pure.
// Whatever stays wrong is validateMeasurements' to report; nothing here refuses an edit.
export type Settled = { draft: Measurements; changes: string[] };

const floorCm = (n: number) => Math.floor(n * 100 + 1e-6) / 100;
/** A soffit narrower or shallower than this is gone; an opening lower than MIN_HEAD is left for the owner. */
const MIN_BAND = .05, MIN_HEAD = .3;

/** Repairs that keep every vertex: safe to run on each step of a drag. */
export function refit(start: Measurements): Settled {
  const draft = structuredClone(start), changes: string[] = [];
  for (const wall of draft.walls) matchHeight(draft, wall);
  for (const wall of draft.walls) fitOpenings(draft, wall, changes);
  for (const soffit of [...draft.soffits]) fitSoffit(draft, soffit, changes);
  lowerHeads(draft, changes);
  return { draft, changes };
}

/** What an edit took away, named for the owner; null when nothing went. */
export function removals(before: Measurements, after: Measurements): string | null {
  const gone = <T extends { id: string }>(a: T[], b: T[]) => a.filter(x => !b.some(y => y.id === x.id));
  const names = [...gone(before.walls, after.walls).map(w => `wall ${w.a}–${w.b}`), ...gone(before.openings, after.openings).map(o => o.id),
    ...gone(before.soffits, after.soffits).map(s => `soffit ${s.id}`), ...gone(before.fixtures, after.fixtures).map(f => f.id),
    ...gone(before.rooms, after.rooms).map(r => `room ${r.name}`)];
  return names.length ? `Removed ${names.join(', ')}` : null;
}

/** The full repair once an edit lands: corners dropped on each other become one, then everything is refitted. */
export function settle(start: Measurements): Settled {
  const merged = structuredClone(start);
  mergeCorners(merged);
  dropEmpty(merged);
  const result = refit(merged);
  dropUnused(result.draft);
  return result;
}

/** Walls that take their height from rooms follow the rooms that are left. */
function matchHeight(draft: Measurements, wall: Wall) {
  if (!wall.heightRooms) return;
  const rooms = draft.rooms.filter(r => wall.heightRooms!.includes(r.id));
  wall.heightRooms = wall.heightRooms.filter(id => rooms.some(r => r.id === id));
  if (rooms.length) wall.height = Math.max(...rooms.map(r => r.ceiling.height));
  else delete (wall as { heightRooms?: string[] }).heightRooms;
}

/** Doors and windows of a wall that got shorter: shift them, then narrow them, then drop what has no room. */
function fitOpenings(draft: Measurements, wall: Wall, changes: string[]) {
  const model = createApartmentModel(draft), length = model.wallAxis(wall).length, own = model.openingsOf(wall);
  const fits = own.every((o, i) => o.offset >= -EPS && o.offset + o.width <= length + EPS && (!i || o.offset >= own[i - 1].offset + own[i - 1].width - EPS));
  if (fits) return;
  const room = floorCm(length), narrowest = 2 * draft.defaults.frameWidth + .01;
  let left = [...own];
  while (left.length && narrowest * left.length > room) {
    const gone = left.pop()!;
    draft.openings = draft.openings.filter(o => o !== gone);
  }
  const before = new Map(left.map(o => [o, [o.offset, o.width]]));
  const total = left.reduce((s, o) => s + o.width, 0);
  if (total > room) {
    // Narrow in proportion, but never below what a frame needs.
    const spare = total - narrowest * left.length, k = (room - narrowest * left.length) / spare;
    for (const o of left) o.width = floorCm(narrowest + (o.width - narrowest) * k);
  }
  let cursor = 0;
  for (const o of left) { o.offset = Math.max(o.offset, cursor); cursor = o.offset + o.width; }
  let limit = room;
  for (const o of [...left].reverse()) { o.offset = Number(Math.max(0, Math.min(o.offset, limit - o.width)).toFixed(6)); limit = o.offset; }
  for (const o of left) {
    const [offset, width] = before.get(o)!;
    if (offset !== o.offset || width !== o.width) o.status = 'edited';
    if (width !== o.width) changes.push(`Narrowed ${o.id} to ${o.width.toFixed(2)} m`);
    else if (Math.abs(offset - o.offset) > EPS) changes.push(`Moved ${o.id} along its wall`);
  }
}

/** A ceiling band that no longer fits becomes the largest level band near it, on corners of its own. */
function fitSoffit(draft: Measurements, soffit: Measurements['soffits'][number], changes: string[]) {
  const vertices = verticesOf(draft), flat = createApartmentModel(draft).polygon(draft.perimeter);
  const home = draft.rooms.find(r => r.id === soffit.room);
  if (home && soffit.underside >= home.ceiling.height) {
    soffit.underside = Number((home.ceiling.height - .05).toFixed(2));
    changes.push(`Lowered ${soffit.id} below the ceiling`);
  }
  if (soffitFits(draft, soffit)) return;
  const [a, b] = [vertices[soffit.a], vertices[soffit.b]], x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), z = Math.max(a[1], b[1]);
  let best: { x0: number; x1: number; z: number; depth: number; area: number } | null = null;
  const inside = (x: number, y: number) => polygonContains(flat, [x, y] as XZ);
  for (let drop = 0; drop <= .5; drop += .05) for (let depth = soffit.depth; depth >= MIN_BAND; depth -= .05) {
    const z0 = z + drop;
    // Trim each end until its two corners are inside.
    let l = x0, r = x1;
    while (l < r && !(inside(l, z0) && inside(l, z0 + depth))) l += .05;
    while (r > l && !(inside(r, z0) && inside(r, z0 + depth))) r -= .05;
    const area = (r - l) * depth - drop * .01;
    if (r - l >= MIN_BAND && area > (best?.area ?? 0)) best = { x0: l, x1: r, z: z0, depth, area };
  }
  if (!best) {
    draft.soffits = draft.soffits.filter(s => s !== soffit);
    return;
  }
  const corner = (x: number, at: number) => {
    const point = [Number(x.toFixed(6)), Number(at.toFixed(6))], found = Object.keys(vertices).find(id => same(vertices[id], point));
    if (found) return found;
    const id = freeVertex(draft);
    vertices[id] = point;
    return id;
  };
  soffit.a = corner(best.x0, best.z);
  soffit.b = corner(best.x1, best.z);
  soffit.depth = Number(best.depth.toFixed(6));
  soffit.status = 'edited';
  changes.push(`Refitted ${soffit.id}`);
}

/** Openings reach no higher than their wall or a soffit above them. */
function lowerHeads(draft: Measurements, changes: string[]) {
  const model = createApartmentModel(draft);
  for (const o of draft.openings) {
    const wall = draft.walls.find(w => w.id === o.wall);
    if (!wall) continue;
    const [x, z] = model.wallAxis(wall).at(o.offset + o.width / 2);
    const bands = draft.soffits.filter(s => {
      if (!draft.rooms.some(r => r.id === s.room)) return false;
      const { min, max } = model.soffitBox(s);
      return x >= min[0] - EPS && x <= max[0] + EPS && z >= min[2] - EPS && z <= max[2] + EPS;
    });
    const head = Math.min(wall.height, ...bands.map(s => s.underside));
    if (o.sill + o.height <= head + EPS || head - o.sill < MIN_HEAD) continue;
    o.height = floorCm(head - o.sill);
    o.status = 'edited';
    changes.push(`Lowered ${o.id} to ${o.height.toFixed(2)} m`);
  }
}

/** Corners in the same place become one corner; walls and outlines follow. */
function mergeCorners(draft: Measurements) {
  const vertices = verticesOf(draft), ids = Object.keys(vertices), into = new Map<string, string>();
  ids.forEach((id, i) => { const first = ids.slice(0, i).find(other => !into.has(other) && same(vertices[other], vertices[id])); if (first) into.set(id, first); });
  if (!into.size) return;
  const to = (id: string) => into.get(id) ?? id;
  for (const w of draft.walls) { w.a = to(w.a); w.b = to(w.b); }
  for (const s of draft.soffits) { s.a = to(s.a); s.b = to(s.b); }
  for (const ids of outlines(draft)) ids.splice(0, ids.length, ...cleanOutline(ids.map(to)));
  for (const id of into.keys()) delete vertices[id];
}

/** Walls without length, doubled walls, and rooms without floor go, with whatever depended on them. */
function dropEmpty(draft: Measurements) {
  const seen = new Set<string>(), model = createApartmentModel(draft);
  draft.walls = draft.walls.filter(w => {
    const key = [w.a, w.b].sort().join();
    if (w.a === w.b || seen.has(key)) return false;
    return seen.add(key);
  });
  draft.openings = draft.openings.filter(o => draft.walls.some(w => w.id === o.wall));
  const floor = draft.rooms.filter(r => r.polygon.length > 2 && polygonArea(model.polygon(r.polygon)) > EPS);
  if (floor.length === draft.rooms.length) return;
  draft.rooms = floor;
  const outside = (id: string) => floor.some(r => r.id === id) ? id : 'outside';
  for (const o of draft.openings) if (o.connects) o.connects = o.connects.map(outside);
  draft.soffits = draft.soffits.filter(s => floor.some(r => r.id === s.room));
}

/** Forget corners nothing refers to any more. */
function dropUnused(draft: Measurements) {
  const used = new Set([...outlines(draft).flat(), ...draft.walls.flatMap(w => [w.a, w.b]), ...draft.soffits.flatMap(s => [s.a, s.b])]);
  const vertices = verticesOf(draft);
  for (const id of Object.keys(vertices)) if (!used.has(id)) delete vertices[id];
}
