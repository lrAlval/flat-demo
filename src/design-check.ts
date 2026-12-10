import { apartment, createApartmentModel, polygonContains, segmentDistance, type Measurements, type XZ } from './apartment-model.ts';
import { catalogue as shippedCatalogue, program as shippedProgram, type Catalogue, type Design, type Placement, type Program } from './designs.ts';
import { devices as shippedDevices, type DeviceRecord } from './devices.ts';

// The Design checker (ADR 0006, #57). Pure. Hard rules reject a Design; the scorecard only informs.
// Geometry is judged on a 5 cm grid over the Space: walls, fixtures and pieces occupy cells; people walk the rest.
export const CELL = .05, MAIN_PATH = .75, SIDE_PATH = .6, CHAIR_ZONE = .75, BED_ACCESS = .6;
const DOOR_ZONE = .35;
const REACH = .6; // a wall-mounted piece can be reached this far in front of it, across a counter.
const EYE_SEATED = 1.2; // a piece hung above a seated eye does not block the view to the TV. // right at a door the frame narrows any path, so the doorway itself always passes.

export type Rejection = { rule: 'fit' | 'opening' | 'device' | 'circulation' | 'program'; id: string; message: string };
export type Scorecard = {
  colour: { shares: { colour: string; share: number }[]; score: number };
  focal: Record<string, boolean>;
  multifunction: number;
  optional: { room: string; use: string; met: boolean }[];
};
export type DesignCheck = { ok: boolean; rejections: Rejection[]; stale: { id: string; reason: string }[]; scorecard: Scorecard };
type Context = { space: Measurements; catalogue: Catalogue; program: Program; devices: DeviceRecord[] };

/**
 * A placed piece: its catalogue size, footprint corners, and front direction (the side a person uses).
 * A wall-mounted piece hangs from `mount` to `top`; a floor piece has mount 0.
 */
export function footprint(p: Placement, catalogue: Catalogue) {
  const item = catalogue.item(p.item), [w, , h] = item.size, d = item.deployedDepth ?? item.size[1], mount = item.mount ?? 0;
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

export function checkDesign(design: Design, ctx: Partial<Context> = {}): DesignCheck {
  const { space, catalogue, program, devices } = { space: apartment.measurements, catalogue: shippedCatalogue, program: shippedProgram, devices: shippedDevices.records, ...ctx };
  const model = createApartmentModel(space);
  const rejections: Rejection[] = [], stale: DesignCheck['stale'] = [];
  const reject = (rule: Rejection['rule'], id: string, message: string) => rejections.push({ rule, id, message });

  // Pieces whose room is gone, or that the editor left outside their room, are stale: reported, never moved.
  const placed = design.placements.flatMap(p => {
    const room = space.rooms.find(r => r.id === p.room);
    if (!room) return stale.push({ id: p.id, reason: `room ${p.room} no longer exists` }), [];
    if (!polygonContains(model.polygon(room.polygon), p.position)) return stale.push({ id: p.id, reason: `no longer inside ${p.room}` }), [];
    return [{ p, f: footprint(p, catalogue), polygon: model.polygon(room.polygon) }];
  });

  // The grid: each cell knows its room, whether a wall, opening or fixture fills it, and which piece stands on it.
  const pts = Object.values(space.vertices as Record<string, number[]>);
  const x0 = Math.min(...pts.map(p => p[0])) - CELL, z0 = Math.min(...pts.map(p => p[1])) - CELL;
  const nx = Math.ceil((Math.max(...pts.map(p => p[0])) - x0) / CELL) + 2, nz = Math.ceil((Math.max(...pts.map(p => p[1])) - z0) / CELL) + 2;
  const centre = (i: number): XZ => [x0 + (i % nx + .5) * CELL, z0 + (Math.floor(i / nx) + .5) * CELL];
  const cellAt = ([x, z]: XZ) => Math.floor((z - z0) / CELL) * nx + Math.floor((x - x0) / CELL);
  const room = new Array<string | null>(nx * nz).fill(null), blocked = new Uint8Array(nx * nz), owner = new Array<string | null>(nx * nz).fill(null);
  const fixturesAt = Array.from({ length: nx * nz }, () => [] as { id: string; bottom: number; top: number }[]);
  const doorways = space.openings.filter(o => o.type === 'door').map(o => {
    const wall = space.walls.find(w => w.id === o.wall)!, axis = model.wallAxis(wall);
    return { o, wall, axis, mid: axis.at(o.offset + o.width / 2), normal: [-Math.sin(axis.angle), Math.cos(axis.angle)] as XZ };
  });
  for (let i = 0; i < nx * nz; i++) {
    const q = centre(i);
    room[i] = space.rooms.find(r => polygonContains(model.polygon(r.polygon), q))?.id ?? null;
    for (const w of space.walls) {
      const axis = model.wallAxis(w);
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

  // Fit: on free floor of its own room, clear of walls, doorways, fixtures, other pieces and lower soffits.
  // A wall-mounted piece hangs on a wall instead: it clears whatever stands below or above it, and leaves the floor free.
  const overlaps = (a: { mount: number; top: number }, b: { bottom: number; top: number }) => a.mount < b.top && b.bottom < a.top;
  for (const { p, f } of placed.filter(x => x.f.mount)) {
    const hits = new Set<string>(), back = f.at(0, -f.d / 2 - CELL);
    if (!space.walls.some(w => { const axis = model.wallAxis(w); return segmentDistance(back, axis.a, axis.b) <= w.thickness / 2 + CELL; }))
      reject('fit', p.id, `${p.id} (${f.item.name}) is wall-mounted but its back is not against a wall`);
    for (let i = 0; i < nx * nz; i++) {
      const q = centre(i);
      if (!f.contains(q)) continue;
      if (blocked[i] === 1 && !fixturesAt[i].length) hits.add('a wall');
      else if (blocked[i] === 2) hits.add('a doorway');
      else if (room[i] !== p.room) hits.add(room[i] ? `room ${room[i]}` : 'outside the flat');
      else for (const fx of fixturesAt[i]) if (overlaps(f, fx)) hits.add(fx.id);
      for (const other of placed) if (other.p !== p && other.f.contains(q) && overlaps(f, { bottom: other.f.mount, top: other.f.top })) hits.add(other.p.id);
    }
    if (hits.size) reject('fit', p.id, `${p.id} (${f.item.name}) overlaps ${[...hits].join(', ')}`);
  }
  for (const { p, f } of placed.filter(x => !x.f.mount)) {
    const hits = new Set<string>();
    for (let i = 0; i < nx * nz; i++) {
      if (!f.contains(centre(i))) continue;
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

  // Openings: a door's swing (its width deep, both sides) stays clear; nothing tall stands against a sliding window.
  for (const { o, axis, mid, normal } of doorways) for (const side of [1, -1]) for (const { p, f } of placed) {
    const reach = (k: number) => [mid[0] + normal[0] * side * k, mid[1] + normal[1] * side * k] as XZ;
    const along = (t: number, k: number): XZ => { const [x, z] = reach(k); return [x + Math.cos(axis.angle) * t, z + Math.sin(axis.angle) * t]; };
    const swept = [-.45, -.25, 0, .25, .45].some(t => [.1, o.width / 2, o.width - .05].some(k => f.contains(along(t * o.width, k))));
    if (swept) { reject('opening', p.id, `${p.id} blocks the swing of door ${o.id}`); break; }
  }
  for (const o of space.openings.filter(o => o.type === 'window' && o.operation === 'sliding')) {
    const axis = model.wallAxis(space.walls.find(w => w.id === o.wall)!), normal: XZ = [-Math.sin(axis.angle), Math.cos(axis.angle)];
    for (const { p, f } of placed) for (let t = o.offset; t <= o.offset + o.width; t += CELL) {
      const [x, z] = axis.at(t);
      if (f.top > o.sill && [1, -1].some(side => f.contains([x + normal[0] * side * .2, z + normal[1] * side * .2]))) {
        reject('opening', p.id, `${p.id} stands against sliding window ${o.id}`); break;
      }
    }
  }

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
  const flood = (width: number) => {
    const seen = new Uint8Array(nx * nz), queue: number[] = [];
    const ok = (i: number) => !owner[i] && blocked[i] !== 1 && (room[i] || blocked[i] === 2) && (clearance[i] * CELL >= width / 2 || nearDoor(centre(i)));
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
      if (f.w < 1 || f.d < .5) reject('program', p.id, `${p.id} is smaller than a 1.0 × 0.5 m workstation`);
      const zone = [.15, .4, .65].flatMap(v => [-.4, 0, .4].map(u => f.at(u * f.w, f.d / 2 + v * CHAIR_ZONE / .75)));
      const intruder = placed.find(x => x.p !== p && !x.f.item.uses.includes('desk-seat') && zone.some(q => x.f.contains(q)));
      if (intruder || zone.some(q => blocked[cellAt(q)] === 1)) reject('program', p.id, `${p.id} lacks a ${CHAIR_ZONE} m chair zone${intruder ? ` (${intruder.p.id})` : ''}`);
    }
    if (f.item.uses.includes('bed-double')) {
      if (f.w < 1.4 || (f.item.deployedDepth ?? f.d) < 1.9) reject('program', p.id, `${p.id} is smaller than a 1.40 × 1.90 m double`);
      for (const s of [-1, 1]) {
        const strip = [-.4, 0, .4].flatMap(v => [.1, .3, .5].map(u => f.at(s * (f.w / 2 + u), v * f.d)));
        const block = placed.find(x => x.p !== p && !x.f.item.uses.includes('bedside') && strip.some(q => x.f.contains(q)));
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
  const desks = placed.filter(x => x.f.item.uses.includes('workstation'));
  for (let i = 0; i < desks.length; i++) for (let j = i + 1; j < desks.length; j++) {
    const [a, b] = [desks[i], desks[j]], dot = a.f.front[0] * b.f.front[0] + a.f.front[1] * b.f.front[1];
    if (dot < -.9 && Math.hypot(a.p.position[0] - b.p.position[0], a.p.position[1] - b.p.position[1]) < (a.f.d + b.f.d) / 2 + .2)
      reject('program', b.p.id, `${a.p.id} and ${b.p.id} are back to back`);
  }

  return { ok: !rejections.length && !stale.length, rejections, stale, scorecard: score(design, placed.map(x => x.p), space, catalogue, program) };
}

/** Cells from each cell to the nearest obstacle (city-block, two passes). */
function distanceToObstacle(nx: number, nz: number, obstacle: (i: number) => boolean) {
  const d = new Float32Array(nx * nz);
  for (let i = 0; i < d.length; i++) d[i] = obstacle(i) ? 0 : 1e9;
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) { const i = z * nx + x; if (x) d[i] = Math.min(d[i], d[i - 1] + 1); if (z) d[i] = Math.min(d[i], d[i - nx] + 1); }
  for (let z = nz - 1; z >= 0; z--) for (let x = nx - 1; x >= 0; x--) { const i = z * nx + x; if (x < nx - 1) d[i] = Math.min(d[i], d[i + 1] + 1); if (z < nz - 1) d[i] = Math.min(d[i], d[i + nx] + 1); }
  return d;
}

/** The scorecard: 60-30-10 shares over visible surfaces, a focal point per room with floor furniture, multifunction ratio, optional uses. */
function score(design: Design, pieces: Placement[], space: Measurements, catalogue: Catalogue, program: Program): Scorecard {
  const model = createApartmentModel(space), areas = new Map<string, number>();
  const add = (colour: string, area: number) => areas.set(colour.toLowerCase(), (areas.get(colour.toLowerCase()) ?? 0) + area);
  for (const w of space.walls) add(design.palette.walls, model.wallAxis(w).length * w.height * 2);
  for (const r of space.rooms) {
    const ps = model.polygon(r.polygon);
    add(design.palette.floor, Math.abs(ps.reduce((s, a, i) => { const b = ps[(i + 1) % ps.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2);
  }
  for (const p of pieces) {
    const [w, d, h] = catalogue.item(p.item).size;
    add(p.focal ? design.palette.accent : design.palette.secondary, w * d + 2 * (w + d) * h);
  }
  const total = [...areas.values()].reduce((s, a) => s + a, 0);
  const shares = [...areas].map(([colour, a]) => ({ colour, share: a / total })).sort((a, b) => b.share - a.share);
  const target = [.6, .3, .1], off = target.reduce((s, t, i) => s + Math.abs((shares[i]?.share ?? 0) - t), 0);
  // A room is furnished by what stands on its floor; a mirror or wall rail alone does not call for a focal point.
  const rooms = [...new Set(pieces.filter(p => !catalogue.item(p.item).mount).map(p => p.room))];
  const tagged = pieces.filter(p => catalogue.item(p.item).tags.length).length;
  return {
    colour: { shares, score: Math.max(0, 1 - off / 2) },
    focal: Object.fromEntries(rooms.map(r => [r, pieces.filter(p => p.room === r && p.focal).length === 1])),
    multifunction: pieces.length ? tagged / pieces.length : 0,
    optional: Object.entries(program).flatMap(([room, spec]) => spec.optional.map(o => ({
      room, use: o.use, met: pieces.filter(p => p.room === room && catalogue.item(p.item).uses.includes(o.use)).length >= o.count }))),
  };
}
