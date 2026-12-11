import { apartment, createApartmentModel, polygonContains, segmentDistance, type Measurements, type XZ } from './apartment-model.ts';
import { heightOf, pieceSize, catalogue as shippedCatalogue, program as shippedProgram, type Catalogue, type Design, type Placement, type Program } from './designs.ts';
import { surfacesOf } from './stacking.ts';
import { devices as shippedDevices, type DeviceRecord } from './devices.ts';

// The Design checker (ADR 0006, #57). Pure. Hard rules reject a Design; the scorecard only informs.
// Geometry is judged on a 5 cm grid over the Space: walls, fixtures and pieces occupy cells; people walk the rest.
export const CELL = .05, MAIN_PATH = .75, SIDE_PATH = .6, CHAIR_ZONE = .75, BED_ACCESS = .6;
/** Pieces and walls this close, in metres, touch; they don't overlap. */
export const TOUCH = .002;
const DOOR_ZONE = .35;
const REACH = .6; // a wall-mounted piece can be reached this far in front of it, across a counter.
const EYE_SEATED = 1.2; // a piece hung above a seated eye does not block the view to the TV. // right at a door the frame narrows any path, so the doorway itself always passes.

export type Rejection = { rule: 'fit' | 'opening' | 'device' | 'circulation' | 'program'; id: string; message: string };
export type Scorecard = {
  colour: { shares: { colour: string; share: number }[]; score: number };
  focal: Record<string, boolean>;
  multifunction: number;
  optional: { room: string; use: string; met: boolean }[];
  layout: Layout;
};
/** Practicality scores (ADR 0006 amendment, #74): 0-1, higher is better, never rejecting. Issues say what to fix. */
export type Layout = {
  zoning: { score: number; issues: string[] };
  freeFloor: { score: number; rooms: Record<string, number> };
  paths: { score: number; zones: { zone: string; ratio: number }[] };
  orientation: { score: number; issues: string[] };
};
export type DesignCheck = { ok: boolean; rejections: Rejection[]; stale: { id: string; reason: string }[]; scorecard: Scorecard };
type Context = { space: Measurements; catalogue: Catalogue; program: Program; devices: DeviceRecord[]; /** `surveyFloor(space)`, to check many layouts of one Space. */ floor: Floor };

/**
 * A placed piece: its catalogue size, footprint corners, and front direction (the side a person uses).
 * A wall-mounted or raised piece hangs from `mount` to `top`; a floor piece has mount 0.
 */
export function footprint(p: Placement, catalogue: Catalogue) {
  const item = catalogue.item(p.item), [w, d, h] = pieceSize(p, catalogue), mount = heightOf(p, catalogue);
  const r = p.rotation * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  const at = (u: number, v: number): XZ => [p.position[0] + u * c - v * s, p.position[1] + u * s + v * c];
  const corners = [at(-w / 2, -d / 2), at(w / 2, -d / 2), at(w / 2, d / 2), at(-w / 2, d / 2)];
  /** Whether a world point lies within the footprint grown by `pad` (same frame). */
  const contains = ([x, z]: XZ, pad = 0) => {
    const dx = x - p.position[0], dz = z - p.position[1], u = dx * c + dz * s, v = -dx * s + dz * c;
    return Math.abs(u) <= w / 2 + pad && Math.abs(v) <= d / 2 + pad;
  };
  return { item, w, d, h, mount, top: mount + h, corners, at, contains, front: [-s, c] as XZ };
}

/** The flat as a grid of cells, without furniture: each cell's room, and whether a wall (1), doorway (2) or fixture (1) fills it. */
export type Floor = ReturnType<typeof surveyFloor>;
export function surveyFloor(space: Measurements) {
  const model = createApartmentModel(space);
  const pts = Object.values(space.vertices as Record<string, number[]>);
  const x0 = Math.min(...pts.map(p => p[0])) - CELL, z0 = Math.min(...pts.map(p => p[1])) - CELL;
  const nx = Math.ceil((Math.max(...pts.map(p => p[0])) - x0) / CELL) + 2, nz = Math.ceil((Math.max(...pts.map(p => p[1])) - z0) / CELL) + 2;
  const centre = (i: number): XZ => [x0 + (i % nx + .5) * CELL, z0 + (Math.floor(i / nx) + .5) * CELL];
  const cellAt = ([x, z]: XZ) => Math.floor((z - z0) / CELL) * nx + Math.floor((x - x0) / CELL);
  /** The cells around a footprint, in order: every cell it contains and a few more. */
  const around = ({ corners }: ReturnType<typeof footprint>): number[] => {
    const span = (k: 0 | 1, from: number, count: number) => { const at = corners.map(c => (c[k] - from) / CELL); return [Math.max(0, Math.floor(Math.min(...at)) - 1), Math.min(count - 1, Math.ceil(Math.max(...at)) + 1)]; };
    const [left, right] = span(0, x0, nx), [top, bottom] = span(1, z0, nz), cells: number[] = [];
    for (let z = top; z <= bottom; z++) for (let x = left; x <= right; x++) cells.push(z * nx + x);
    return cells;
  };
  const room = new Array<string | null>(nx * nz).fill(null), blocked = new Uint8Array(nx * nz);
  const fixturesAt = Array.from({ length: nx * nz }, () => [] as { id: string; bottom: number; top: number }[]);
  const floors = space.rooms.map(r => ({ id: r.id, polygon: model.polygon(r.polygon) })), lines = space.walls.map(w => ({ w, axis: model.wallAxis(w) }));
  for (let i = 0; i < nx * nz; i++) {
    const q = centre(i);
    room[i] = floors.find(r => polygonContains(r.polygon, q))?.id ?? null;
    for (const { w, axis } of lines) {
      if (segmentDistance(q, axis.a, axis.b) > w.thickness / 2) continue;
      const along = (q[0] - axis.a[0]) * Math.cos(axis.angle) + (q[1] - axis.a[1]) * Math.sin(axis.angle);
      const door = space.openings.some(o => o.wall === w.id && o.type === 'door' && along > o.offset && along < o.offset + o.width);
      blocked[i] = door ? 2 : 1; // 2: a doorway, walkable but not floor for furniture.
      if (!door) break;
    }
  }
  for (const fx of space.fixtures) {
    const [x, , z] = fx.position, [sx, , sz] = fx.size;
    const [, y] = fx.position, [, sy] = fx.size;
    for (let i = 0; i < nx * nz; i++) {
      const [cx, cz] = centre(i);
      if (Math.abs(cx - x) > sx / 2 || Math.abs(cz - z) > sz / 2) continue;
      if (blocked[i] !== 1 || fixturesAt[i].length) fixturesAt[i].push({ id: fx.id, bottom: y - sy / 2, top: y + sy / 2 });
      blocked[i] = 1;
    }
  }
  return { nx, nz, centre, cellAt, around, room, blocked, fixturesAt };
}

/** What a footprint does to the openings: a door's swing (its width deep, both sides) stays clear; nothing tall stands against a sliding window. */
export function openingsObstructed(space: Measurements) {
  const model = createApartmentModel(space), lines = space.openings.map(o => {
    const wall = space.walls.find(w => w.id === o.wall)!, axis = model.wallAxis(wall), nx = -Math.sin(axis.angle), nz = Math.cos(axis.angle);
    /** The point `along` the wall and `out` from it. */
    // Just off the wall's face, where a thin wall-hung piece would cover the opening.
    return { o, face: [.02, .1].map(gap => wall.thickness / 2 + gap), at: (along: number, out: number): XZ => { const [x, z] = axis.at(along); return [x + nx * out, z + nz * out]; } };
  });
  return (f: ReturnType<typeof footprint>): string[] => lines.flatMap(({ o, face, at }) => {
    if (o.type === 'door') return [1, -1].some(side => [.05, .25, .5, .75, .95].some(t => [...face, o.width / 2, o.width - .05].some(k => f.contains(at(o.offset + t * o.width, side * k)))))
      ? [`blocks the swing of door ${o.id}`] : [];
    if (o.operation !== 'sliding' || f.top <= o.sill) return [];
    for (let t = o.offset; t <= o.offset + o.width; t += CELL) if ([.2, -.2].some(k => f.contains(at(t, k)))) return [`stands against sliding window ${o.id}`];
    return [];
  });
}

export function checkDesign(design: Design, ctx: Partial<Context> = {}): DesignCheck {
  const { space, catalogue, program, devices, floor } = { space: apartment.measurements, catalogue: shippedCatalogue, program: shippedProgram, devices: shippedDevices.records, ...ctx };
  const model = createApartmentModel(space);
  const rejections: Rejection[] = [], stale: DesignCheck['stale'] = [];
  const reject = (rule: Rejection['rule'], id: string, message: string) => rejections.push({ rule, id, message });

  // Pieces whose room is gone, or that the editor left outside their room, are stale: reported, never moved.
  const placed = design.placements.flatMap(p => {
    const room = space.rooms.find(r => r.id === p.room);
    if (!room) return stale.push({ id: p.id, reason: `room ${p.room} no longer exists` }), [];
    if (!polygonContains(model.polygon(room.polygon), p.position)) return stale.push({ id: p.id, reason: `no longer inside ${p.room}` }), [];
    return [{ p, f: footprint(p, catalogue), polygon: model.polygon(room.polygon) }];
  }).filter(({ p, f, polygon }) => {
    // A rug only has to lie within its room: everything else stands on it or walks over it.
    if (!f.item.rug) return true;
    if (!f.corners.every(q => polygonContains(polygon, q))) reject('fit', p.id, `${p.id} (${f.item.name}) runs outside ${p.room}`);
    return false;
  });

  const { nx, nz, centre, cellAt, around, room, blocked, fixturesAt } = floor ?? surveyFloor(space);
  const owner = new Array<string | null>(nx * nz).fill(null); // the piece standing on each cell
  const doorways = space.openings.filter(o => o.type === 'door').map(o => {
    const wall = space.walls.find(w => w.id === o.wall)!, axis = model.wallAxis(wall);
    return { o, wall, axis, mid: axis.at(o.offset + o.width / 2), normal: [-Math.sin(axis.angle), Math.cos(axis.angle)] as XZ };
  });

  // Fit: on free floor of its own room, clear of walls, doorways, fixtures, other pieces and lower soffits.
  // A wall-mounted piece hangs on a wall instead: it clears whatever stands below or above it, and leaves the floor free.
  const surfaces = surfacesOf(design, space, catalogue);
  const overlaps = (a: { mount: number; top: number }, b: { bottom: number; top: number }) => a.mount < b.top && b.bottom < a.top;
  for (const { p, f } of placed.filter(x => x.f.mount)) {
    const hits = new Set<string>(), back = f.at(0, -f.d / 2 - CELL);
    if (p.on) {
      if (!surfaces.some(s => s.ref === p.on && s.contains(p.position) && Math.abs(s.top - f.mount) < .01)) reject('fit', p.id, `${p.id} (${f.item.name}) has nothing under it`);
    } else if (!f.item.hangs && !space.walls.some(w => { const axis = model.wallAxis(w); return segmentDistance(back, axis.a, axis.b) <= w.thickness / 2 + CELL; }))
      reject('fit', p.id, `${p.id} (${f.item.name}) ${f.item.mount ? 'is wall-mounted' : 'hangs above the floor'} but its back is not against a wall`);
    for (const i of around(f)) {
      const q = centre(i);
      if (!f.contains(q, -TOUCH)) continue;
      if (blocked[i] === 1 && !fixturesAt[i].length) hits.add('a wall');
      else if (blocked[i] === 2) hits.add('a doorway');
      else if (room[i] !== p.room) hits.add(room[i] ? `room ${room[i]}` : 'outside the flat');
      else for (const fx of fixturesAt[i]) if (overlaps(f, fx)) hits.add(fx.id);
      // What carries a piece reaches above it when its surface is a seat or mattress below its top.
      for (const other of placed) if (other.p !== p && p.on !== `piece:${other.p.id}` && other.f.contains(q, -TOUCH) && overlaps(f, { bottom: other.f.mount, top: other.f.top })) hits.add(other.p.id);
    }
    if (hits.size) reject('fit', p.id, `${p.id} (${f.item.name}) overlaps ${[...hits].join(', ')}`);
  }
  for (const { p, f } of placed.filter(x => !x.f.mount)) {
    const hits = new Set<string>();
    for (const i of around(f)) {
      if (!f.contains(centre(i))) continue;
      if (!f.contains(centre(i), -TOUCH)) { owner[i] ??= p.id; continue; } // its very edge: in the way on foot, but no overlap
      if (blocked[i] === 1) hits.add(room[i] === p.room ? 'a wall or fixture' : 'a wall');
      else if (blocked[i] === 2) hits.add('a doorway');
      else if (room[i] !== p.room) hits.add(room[i] ? `room ${room[i]}` : 'outside the flat');
      else if (owner[i]) hits.add(owner[i]!);
      else owner[i] = p.id;
    }
    if (hits.size) reject('fit', p.id, `${p.id} (${f.item.name}) overlaps ${[...hits].join(', ')}`);
    for (const s of space.soffits) {
      const { min, max } = model.soffitBox(s);
      const under = f.corners.some(([x, z]) => x > min[0] && x < max[0] && z > min[2] && z < max[2]) || f.contains([(min[0] + max[0]) / 2, (min[2] + max[2]) / 2]);
      if (under && f.top > s.underside) reject('fit', p.id, `${p.id} reaches ${f.top.toFixed(2)} m under soffit ${s.id} (${s.underside} m)`);
    }
  }

  for (const { p, f } of placed) {
    const { height } = space.rooms.find(r => r.id === p.room)!.ceiling;
    if (f.top > height + TOUCH) reject('fit', p.id, `${p.id} reaches ${f.top.toFixed(2)} m, above the ${height} m ceiling`);
  }

  const obstructs = openingsObstructed(space);
  for (const { p, f } of placed) for (const what of obstructs(f)) reject('opening', p.id, `${p.id} ${what}`);

  // Devices: nothing covers a device, and the TV can be seen from the sofa.
  const tv = devices.find(d => d.kind === 'tv');
  for (const dev of devices) if (dev.position) for (const { p, f } of placed)
    if (f.contains([dev.position[0], dev.position[2]], .05) && f.top >= dev.position[1] - .1 && f.mount <= dev.position[1] + .1) reject('device', p.id, `${p.id} covers ${dev.id}`);
  const seats = placed.filter(x => x.f.item.uses.includes('seating-2'));
  if (tv?.position) for (const seat of seats) {
    const eye = seat.f.at(0, 0), target: XZ = [tv.position[0], tv.position[2]];
    for (const { p, f } of placed) {
      if (p === seat.p || f.top < 1 || f.mount > EYE_SEATED) continue;
      if ([.2, .4, .6, .8].some(t => f.contains([eye[0] + (target[0] - eye[0]) * t, eye[1] + (target[1] - eye[1]) * t])))
        reject('device', p.id, `${p.id} blocks the view from ${seat.p.id} to ${tv.id}`);
    }
  }

  // Circulation: flood-fill from the entrance over cells with room for a person of the path's width.
  const clearance = distanceToObstacle(nx, nz, i => blocked[i] === 1 || !!owner[i] || (!room[i] && blocked[i] !== 2));
  const nearDoor = (q: XZ) => doorways.some(d => Math.hypot(q[0] - d.mid[0], q[1] - d.mid[1]) <= DOOR_ZONE);
  const entrance = doorways.find(d => d.o.connects?.includes('outside'));
  const passable = (width: number) => (i: number): boolean => !owner[i] && blocked[i] !== 1 && (!!room[i] || blocked[i] === 2) && (clearance[i] * CELL >= width / 2 || nearDoor(centre(i)));
  const flood = (width: number) => {
    const seen = new Uint8Array(nx * nz), queue: number[] = [];
    const ok = passable(width);
    if (entrance) for (let i = 0; i < nx * nz; i++) if (ok(i) && Math.hypot(centre(i)[0] - entrance.mid[0], centre(i)[1] - entrance.mid[1]) <= DOOR_ZONE) { seen[i] = 1; queue.push(i); }
    while (queue.length) {
      const i = queue.pop()!, x = i % nx;
      for (const j of [i - 1, i + 1, i - nx, i + nx]) if (j >= 0 && j < nx * nz && Math.abs((j % nx) - x) <= 1 && !seen[j] && ok(j)) { seen[j] = 1; queue.push(j); }
    }
    // An access point is served when the path passes within 0.3 m of it.
    const near = Math.round(.3 / CELL);
    return (q: XZ) => {
      const i = cellAt(q);
      for (let dz = -near; dz <= near; dz++) for (let dx = -near; dx <= near; dx++) if (Math.hypot(dx, dz) <= near && seen[i + dz * nx + dx]) return true;
      return false;
    };
  };
  const main = flood(MAIN_PATH), side = flood(SIDE_PATH);
  for (const { o, mid } of doorways) if (!main(mid)) reject('circulation', o.id, `No ${MAIN_PATH} m path from the entrance to door ${o.id}`);
  for (const { p, f } of placed) {
    const access = f.item.uses.includes('bed-double') ? [f.at(-f.w / 2 - BED_ACCESS / 2, 0), f.at(f.w / 2 + BED_ACCESS / 2, 0)]
      : f.item.uses.includes('workstation') ? [f.at(0, f.d / 2 + CHAIR_ZONE)] // beyond the chair zone
      : p.on || f.item.hangs ? [] // reached with what carries it, or switched from the wall
      : f.mount ? [f.at(0, f.d / 2 + REACH)] // reached across whatever stands below, such as a counter
      : f.item.uses.some(u => ['seating-2', 'storage', 'wardrobe'].includes(u)) ? [f.at(0, f.d / 2 + SIDE_PATH / 2)] : [];
    for (const q of access) if (!side(q)) reject('circulation', p.id, `No ${SIDE_PATH} m path to ${p.id}`);
  }

  // Program: required uses per room, and the rules that come with them.
  for (const [roomId, spec] of Object.entries(program)) for (const req of spec.required) {
    const pieces = placed.filter(x => x.p.room === roomId && x.f.item.uses.includes(req.use));
    if (pieces.length < req.count) reject('program', roomId, `${roomId} needs ${req.count} × ${req.use}, has ${pieces.length}`);
    if (req.flat) {
      const across = placed.filter(x => req.flat!.rooms.includes(x.p.room) && x.f.item.uses.includes(req.use)).length;
      if (across < req.flat.count) reject('program', roomId, `the flat needs ${req.flat.count} × ${req.use} in ${req.flat.rooms.join(' or ')}, has ${across}`);
    }
  }
  for (const { p, f } of placed) {
    if (f.item.uses.includes('workstation')) {
      const desk = Object.values(program).flatMap(s => s.required).find(r => r.use === 'workstation');
      const [mw, md] = desk?.compact?.rooms.includes(p.room) ? desk.compact.size : [1, .5];
      if (f.w < mw - 1e-9 || f.d < md - 1e-9) reject('program', p.id, `${p.id} is smaller than a ${mw.toFixed(1)} × ${md.toFixed(2)} m workstation`);
      const zone = [.15, .4, .65].flatMap(v => [-.4, 0, .4].map(u => f.at(u * f.w, f.d / 2 + v * CHAIR_ZONE / .75)));
      const intruder = placed.find(x => x.p !== p && !x.p.on && !x.f.item.uses.includes('desk-seat') && zone.some(q => x.f.contains(q)));
      if (intruder || zone.some(q => blocked[cellAt(q)] === 1)) reject('program', p.id, `${p.id} lacks a ${CHAIR_ZONE} m chair zone${intruder ? ` (${intruder.p.id})` : ''}`);
    }
    if (f.item.uses.includes('bed-double')) {
      if (f.w < 1.4 || f.d < 1.9) reject('program', p.id, `${p.id} is smaller than a 1.40 × 1.90 m double`);
      for (const s of [-1, 1]) {
        const strip = [-.4, 0, .4].flatMap(v => [.1, .3, .5].map(u => f.at(s * (f.w / 2 + u), v * f.d)));
        const block = placed.find(x => x.p !== p && !x.p.on && !x.f.item.uses.includes('bedside') && strip.some(q => x.f.contains(q)));
        if (block || strip.some(q => blocked[cellAt(q)] === 1 || room[cellAt(q)] !== p.room))
          reject('program', p.id, `${p.id} lacks ${BED_ACCESS} m access on its ${s < 0 ? 'left' : 'right'} side${block ? ` (${block.p.id})` : ''}`);
      }
    }
    if (f.item.uses.includes('wardrobe') && f.w < 1.2) reject('program', p.id, `${p.id} is narrower than a 1.2 m wardrobe`);
    if (f.item.uses.includes('seating-2') && tv?.position) {
      const to: XZ = [tv.position[0] - p.position[0], tv.position[2] - p.position[1]], len = Math.hypot(...to);
      if ((f.front[0] * to[0] + f.front[1] * to[1]) / len < Math.cos(Math.PI / 4)) reject('program', p.id, `${p.id} does not face ${tv.id}`);
    }
  }
  // Fixture fronts that must stay clear, such as the doors of a built-in wardrobe.
  for (const [roomId, spec] of Object.entries(program)) for (const k of spec.keepClear ?? []) {
    const fx = space.fixtures.find(f => f.id === k.fixture);
    if (!fx) continue; // edited out of the Space
    const [x, , z] = fx.position, [sx, , sz] = fx.size, [dx, dz] = k.side;
    const face: XZ = [x + dx * sx / 2, z + dz * sz / 2], half = dx ? sz / 2 : sx / 2;
    const samples = [.1, k.depth / 2, k.depth - .05].flatMap(out => [-.8, 0, .8].map(t => [face[0] + dx * out + (dx ? 0 : t * half), face[1] + dz * out + (dz ? 0 : t * half)] as XZ));
    for (const { p, f } of placed) if (!f.mount && samples.some(q => f.contains(q))) reject('opening', p.id, `${p.id} blocks the front of ${k.fixture} in ${roomId}`);
  }
  const desks = placed.filter(x => x.f.item.uses.includes('workstation'));
  for (let i = 0; i < desks.length; i++) for (let j = i + 1; j < desks.length; j++) {
    const [a, b] = [desks[i], desks[j]], dot = a.f.front[0] * b.f.front[0] + a.f.front[1] * b.f.front[1];
    if (dot < -.9 && Math.hypot(a.p.position[0] - b.p.position[0], a.p.position[1] - b.p.position[1]) < (a.f.d + b.f.d) / 2 + .2)
      reject('program', b.p.id, `${a.p.id} and ${b.p.id} are back to back`);
  }

  // Layout scores: zones per room, open floor, walking detours from the entrance, and orientations.
  const windows = space.openings.filter(o => o.type === 'window').map(o => { const axis = model.wallAxis(space.walls.find(w => w.id === o.wall)!); return [axis.at(o.offset), axis.at(o.offset + o.width)] as [XZ, XZ]; });
  const layout = scoreLayout({ placed, nx, nz, centre, cellAt, room, floor: i => blocked[i] === 0, free: i => blocked[i] === 0 && !owner[i], clearance, walk: passable(SIDE_PATH),
    entrance: entrance?.mid ?? null, doors: doorways.map(d => ({ mid: d.mid, rooms: d.o.connects ?? [] })), windows });
  return { ok: !rejections.length && !stale.length, rejections, stale, scorecard: { ...score(design, placed.map(x => x.p), space, catalogue, program), layout } };
}

/** Cells from each cell to the nearest obstacle (city-block, two passes). */
export function distanceToObstacle(nx: number, nz: number, obstacle: (i: number) => boolean) {
  const d = new Float32Array(nx * nz);
  for (let i = 0; i < d.length; i++) d[i] = obstacle(i) ? 0 : 1e9;
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) { const i = z * nx + x; if (x) d[i] = Math.min(d[i], d[i - 1] + 1); if (z) d[i] = Math.min(d[i], d[i - nx] + 1); }
  for (let z = nz - 1; z >= 0; z--) for (let x = nx - 1; x >= 0; x--) { const i = z * nx + x; if (x < nx - 1) d[i] = Math.min(d[i], d[i + 1] + 1); if (z < nz - 1) d[i] = Math.min(d[i], d[i + nx] + 1); }
  return d;
}

/** The scorecard: 60-30-10 shares over visible surfaces, a focal point per room with floor furniture, multifunction ratio, optional uses. */
function score(design: Design, pieces: Placement[], space: Measurements, catalogue: Catalogue, program: Program): Omit<Scorecard, 'layout'> {
  const model = createApartmentModel(space), areas = new Map<string, number>();
  const add = (colour: string, area: number) => areas.set(colour.toLowerCase(), (areas.get(colour.toLowerCase()) ?? 0) + area);
  for (const w of space.walls) add(design.palette.walls, model.wallAxis(w).length * w.height * 2);
  for (const r of space.rooms) {
    const ps = model.polygon(r.polygon);
    add(design.palette.floor, Math.abs(ps.reduce((s, a, i) => { const b = ps[(i + 1) % ps.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2);
  }
  for (const p of pieces) {
    const [w, d, h] = p.size ?? catalogue.item(p.item).size;
    add(p.focal ? design.palette.accent : design.palette.secondary, w * d + 2 * (w + d) * h);
  }
  const total = [...areas.values()].reduce((s, a) => s + a, 0);
  const shares = [...areas].map(([colour, a]) => ({ colour, share: a / total })).sort((a, b) => b.share - a.share);
  const target = [.6, .3, .1], off = target.reduce((s, t, i) => s + Math.abs((shares[i]?.share ?? 0) - t), 0);
  // A room is furnished by what stands on its floor; a mirror or wall rail alone does not call for a focal point.
  const rooms = [...new Set(pieces.filter(p => !heightOf(p, catalogue)).map(p => p.room))];
  const tagged = pieces.filter(p => catalogue.item(p.item).tags.length).length;
  return {
    colour: { shares, score: Math.max(0, 1 - off / 2) },
    focal: Object.fromEntries(rooms.map(r => [r, pieces.filter(p => p.room === r && p.focal).length === 1])),
    multifunction: pieces.length ? tagged / pieces.length : 0,
    optional: Object.entries(program).flatMap(([room, spec]) => spec.optional.map(o => ({
      room, use: o.use, met: pieces.filter(p => p.room === room && catalogue.item(p.item).uses.includes(o.use)).length >= o.count }))),
  };
}

// Each use belongs to one zone; a piece takes the zone of its first zoned use. Storage alone has no zone.
export const ZONES: Record<string, string> = {
  workstation: 'work', 'desk-seat': 'work', 'seating-2': 'lounge', 'coffee-table': 'lounge', 'tv-stand': 'lounge', 'guest-sleep': 'lounge',
  'dining-2': 'dining', 'dining-4': 'dining', 'dining-seat': 'dining', 'bed-double': 'sleep', bedside: 'sleep', wardrobe: 'sleep',
};
const USABLE = .6; // open floor narrower than this is a sliver, not usable space.
type Placed = { p: Placement; f: ReturnType<typeof footprint> };
type Grid = {
  placed: Placed[]; nx: number; nz: number; centre(i: number): XZ; cellAt(q: XZ): number; room: (string | null)[];
  floor(i: number): boolean; free(i: number): boolean; clearance: Float32Array; walk(i: number): boolean;
  entrance: XZ | null; doors: { mid: XZ; rooms: string[] }[]; windows: [XZ, XZ][];
};
const unit = (a: XZ, b: XZ): XZ => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
const dot = (a: XZ, b: XZ) => a[0] * b[0] + a[1] * b[1];
const closest = (q: XZ, a: XZ, b: XZ): XZ => {
  const ab: XZ = [b[0] - a[0], b[1] - a[1]], t = Math.max(0, Math.min(1, dot([q[0] - a[0], q[1] - a[1]], ab) / (dot(ab, ab) || 1)));
  return [a[0] + ab[0] * t, a[1] + ab[1] * t];
};
const mean = (xs: number[]) => xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 1;

function scoreLayout(g: Grid): Layout {
  const floor = g.placed.filter(x => !x.f.mount);
  // Zones: the bounding box of each zone's pieces per room. A piece standing inside another zone's box interleaves them.
  const zones = new Map<string, { room: string; zone: string; min: XZ; max: XZ }>();
  const zoneOf = (x: Placed) => x.f.item.uses.map(u => ZONES[u]).find(Boolean);
  for (const x of floor) {
    const zone = zoneOf(x);
    if (!zone) continue;
    const key = `${x.p.room}:${zone}`, z = zones.get(key) ?? { room: x.p.room, zone, min: [Infinity, Infinity] as XZ, max: [-Infinity, -Infinity] as XZ };
    for (const [cx, cz] of x.f.corners) { z.min = [Math.min(z.min[0], cx), Math.min(z.min[1], cz)]; z.max = [Math.max(z.max[0], cx), Math.max(z.max[1], cz)]; }
    zones.set(key, z);
  }
  const zoned = floor.filter(zoneOf), zoningIssues: string[] = [];
  for (const x of zoned) {
    const [px, pz] = x.p.position;
    const inside = [...zones.values()].find(z => z.room === x.p.room && z.zone !== zoneOf(x) && px > z.min[0] + .05 && px < z.max[0] - .05 && pz > z.min[1] + .05 && pz < z.max[1] - .05);
    if (inside) zoningIssues.push(`${x.p.id} (${zoneOf(x)}) sits inside the ${inside.zone} zone`);
  }

  // Free floor: per furnished room, the share of its floor (not walls or fixtures) covered by an open circle USABLE wide (slivers don't count).
  const radius = Math.round(USABLE / 2 / CELL), fits = (i: number) => g.free(i) && g.clearance[i] >= radius;
  const toFit = distanceToObstacle(g.nx, g.nz, i => fits(i));
  const furnished = new Set(floor.map(x => x.p.room)), cells = new Map<string, [number, number]>();
  for (let i = 0; i < g.nx * g.nz; i++) {
    const r = g.room[i];
    if (!r || !furnished.has(r) || !g.floor(i)) continue;
    const c = cells.get(r) ?? [0, 0];
    c[0]++;
    if (g.free(i) && toFit[i] <= radius) c[1]++;
    cells.set(r, c);
  }
  const freeRooms = Object.fromEntries([...cells].map(([r, [all, open]]) => [r, open / all]));

  // Paths: walking distance (8-connected, Dial's buckets) from the entrance to each zone, over its straight-line distance.
  const zonesWalked: Layout['paths']['zones'] = [];
  if (g.entrance) {
    const dist = new Float64Array(g.nx * g.nz).fill(Infinity), buckets: number[][] = [];
    const start = g.cellAt(g.entrance);
    dist[start] = 0; buckets[0] = [start];
    for (let b = 0; b < buckets.length; b++) for (const i of buckets[b] ?? []) {
      if (dist[i] * 10 < b) continue;
      const x = i % g.nx;
      for (const [dx, dz, cost] of [[1, 0, 10], [-1, 0, 10], [0, 1, 10], [0, -1, 10], [1, 1, 14], [1, -1, 14], [-1, 1, 14], [-1, -1, 14]]) {
        const j = i + dz * g.nx + dx;
        if (x + dx < 0 || x + dx >= g.nx || j < 0 || j >= dist.length || !g.walk(j)) continue;
        const next = dist[i] * 10 + cost;
        if (next < dist[j] * 10) { dist[j] = next / 10; (buckets[next] ??= []).push(j); }
      }
    }
    for (const z of zones.values()) {
      // Measure to the zone's edge, not its centre: a bed's centre is out of reach of any walkable cell.
      const toZone = (q: XZ) => Math.hypot(Math.max(z.min[0] - q[0], 0, q[0] - z.max[0]), Math.max(z.min[1] - q[1], 0, q[1] - z.max[1]));
      let walked = Infinity;
      for (let i = 0; i < dist.length; i++) if (dist[i] < Infinity) {
        const rest = toZone(g.centre(i));
        if (rest <= .8) walked = Math.min(walked, dist[i] * CELL + rest);
      }
      const straight = toZone(g.entrance);
      zonesWalked.push({ zone: `${z.room} ${z.zone}`, ratio: walked === Infinity ? Infinity : Math.max(1, walked / Math.max(straight, .5)) });
    }
  }

  // Orientation: desks side-lit by the nearest window, sofas not backing onto the entrance, beds facing their door.
  const turns: number[] = [], orientationIssues: string[] = [];
  for (const x of floor) {
    const uses = x.f.item.uses, at = x.p.position;
    if (uses.includes('workstation') && g.windows.length) {
      const near = g.windows.map(([a, b]) => closest(at, a, b)).sort((a, b) => Math.hypot(a[0] - at[0], a[1] - at[1]) - Math.hypot(b[0] - at[0], b[1] - at[1]))[0];
      const d = dot(x.f.front, unit(at, near));
      // The front is where the person sits, so the window is ahead of the user when the front points away from it.
      turns.push(d < -.7 ? .7 : d > .7 ? 0 : 1);
      if (d > .7) orientationIssues.push(`${x.p.id} puts the user's back to the window (backlit on calls)`);
      else if (d < -.7) orientationIssues.push(`${x.p.id} faces the glass (glare)`);
    }
    if (uses.includes('seating-2') && g.entrance) {
      const behind = dot(x.f.front, unit(at, g.entrance)) < -.7;
      turns.push(behind ? 0 : 1);
      if (behind) orientationIssues.push(`${x.p.id} has its back to the entrance`);
    }
    if (uses.includes('bed-double')) {
      const door = g.doors.find(d => d.rooms.includes(x.p.room));
      if (door) {
        const sees = dot(x.f.front, unit(at, door.mid)) > -.3;
        turns.push(sees ? 1 : 0);
        if (!sees) orientationIssues.push(`${x.p.id} cannot see the door`);
      }
    }
  }

  return {
    zoning: { score: zoned.length ? 1 - zoningIssues.length / zoned.length : 1, issues: zoningIssues },
    freeFloor: { score: mean(Object.values(freeRooms)), rooms: freeRooms },
    paths: { score: mean(zonesWalked.map(z => 1 / z.ratio)), zones: zonesWalked },
    orientation: { score: mean(turns), issues: orientationIssues },
  };
}
