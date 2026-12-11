import { createApartmentModel, polygonContains, type Measurements, type XZ } from './apartment-model.ts';
import { CELL, distanceToObstacle, surveyFloor, ZONES, type Floor } from './design-check.ts';
import { program as shippedProgram, type Program } from './designs.ts';
import { devices as shippedDevices, type DeviceRecord } from './devices.ts';
import { fixtureFront } from './fixture-parts.ts';

// How the rooms are shaped and divided (#108): where furniture can stand against a wall, which floor people need, and
// what each part of the rest is for. Worked out from the Space and the room program on the checker's grid. Pure.

/** A stretch of wall in a room that furniture can stand against: its ends on the wall's face, the direction into the room, and the height free above the floor. */
export type StandingRun = { room: string; wall: string; from: XZ; to: XZ; into: XZ; length: number; height: number; /** Along fixed glass: something low can stand there, at the cost of the view. */ glass: boolean };
/** Part of a room's floor for one activity: `entry`, `work`, `lounge`, `dining`, `sleep`, or the room's own id where nothing divides it. */
export type Zone = { room: string; name: string; cells: number[]; area: number; /** A point inside it, near its middle. */ middle: XZ };
export type RoomShape = { floor: Floor; runs: StandingRun[]; /** The same for pieces hung on the wall, which may hang over fixtures. */ hanging: StandingRun[]; zones: Zone[]; /** Cells to keep free: walkways, door swings and the floor in front of fixtures. */ clear: Uint8Array };

/** Width of the way from the entrance to every room; floor kept free in front of a fixture; reach of the entry zone. */
const WALKWAY = .75, IN_FRONT = .6, ENTRY = 1.1;
const SHORTEST_RUN = .3;
const distance = (a: XZ, b: XZ) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function readRooms(space: Measurements, { program = shippedProgram, devices = shippedDevices.records }: { program?: Program; devices?: DeviceRecord[] } = {}): RoomShape {
  const floor = surveyFloor(space), clear = keepClear(space, floor);
  return { floor, runs: runsOf(space, floor, false), hanging: runsOf(space, floor, true), clear, zones: zonesOf(space, floor, clear, program, devices) };
}

/** Floor this deep, in metres, must be free along a wall for anything to stand there. */
const DEPTHS = [.05, .15, .25];
function runsOf(space: Measurements, { cellAt, room, blocked, fixturesAt }: Floor, hung: boolean): StandingRun[] {
  const model = createApartmentModel(space), soffits = space.soffits.map(s => ({ ...model.soffitBox(s), underside: s.underside }));
  return space.walls.flatMap(wall => {
    const { angle, at, length } = model.wallAxis(wall), openings = model.openingsOf(wall), within = (t: number) => openings.filter(o => t > o.offset && t < o.offset + o.width);
    const free = (i: number) => !blocked[i] || (hung && fixturesAt[i].length > 0);
    return [1, -1].flatMap(side => {
      const into: XZ = [-Math.sin(angle) * side, Math.cos(angle) * side], steps = Math.floor(length / CELL);
      const out = (t: number, by: number): XZ => { const [x, z] = at(t); return [x + into[0] * by, z + into[1] * by]; };
      /** The room and free height at a point along the wall, or null where nothing can stand. */
      const standing = (t: number) => {
        const q = out(t, wall.thickness / 2 + CELL), id = room[cellAt(q)], home = space.rooms.find(r => r.id === id), gaps = within(t);
        if (!home || gaps.some(o => o.type === 'door') || !DEPTHS.every(by => { const i = cellAt(out(t, wall.thickness / 2 + by)); return free(i) && room[i] === id; })) return null;
        const over = soffits.filter(({ min, max }) => q[0] > min[0] && q[0] < max[0] && q[1] > min[2] && q[1] < max[2]).map(s => s.underside);
        return { room: home.id, height: Math.min(home.ceiling.height, ...over, ...gaps.filter(o => o.operation === 'sliding').map(o => o.sill)), glass: gaps.some(o => o.operation !== 'sliding') };
      };
      const found: { start: number; end: number; room: string; height: number; glass: boolean }[] = [];
      let last: ReturnType<typeof standing> = null;
      for (let n = 0; n < steps; n++) {
        const here = standing((n + .5) * CELL);
        if (here && last && last.room === here.room && last.height === here.height && last.glass === here.glass) found.at(-1)!.end = (n + 1) * CELL;
        else if (here) found.push({ start: n * CELL, end: (n + 1) * CELL, ...here });
        last = here;
      }
      return found.filter(r => r.end - r.start >= SHORTEST_RUN).map(({ start, end, room, height, glass }) => ({ room, wall: wall.id, from: out(start, wall.thickness / 2), to: out(end, wall.thickness / 2), into, length: end - start, height, glass }));
    });
  }).filter(run => run.height > .2); // nothing stands where a sliding window reaches the floor
}

type Doorway = { mid: XZ; width: number; normal: XZ; outside: boolean };
const doorwaysOf = (space: Measurements): Doorway[] => {
  const model = createApartmentModel(space);
  return space.openings.filter(o => o.type === 'door').map(o => {
    const { angle, at } = model.wallAxis(space.walls.find(w => w.id === o.wall)!);
    return { mid: at(o.offset + o.width / 2), width: o.width, normal: [-Math.sin(angle), Math.cos(angle)], outside: !!o.connects?.includes('outside') };
  });
};

/** Where two rooms meet without a wall: the middle of each such edge. */
function openEdges({ nx, nz, centre, room, blocked }: Floor): XZ[] {
  const edges = new Map<string, XZ[]>();
  for (let i = 0; i < nx * nz; i++) for (const j of [i + 1, i + nx]) {
    if (j >= nx * nz || blocked[i] || blocked[j] || !room[i] || !room[j] || room[i] === room[j]) continue;
    const key = [room[i], room[j]].sort().join();
    const edge = edges.get(key);
    if (edge) edge.push(centre(i)); else edges.set(key, [centre(i)]);
  }
  return [...edges.values()].map(points => points[Math.floor(points.length / 2)]);
}

function keepClear(space: Measurements, floor: Floor): Uint8Array {
  const { nx, nz, centre, room, blocked } = floor, clear = new Uint8Array(nx * nz), doorways = doorwaysOf(space);
  const isFloor = (i: number) => blocked[i] !== 1 && (!!room[i] || blocked[i] === 2);
  // Door swings, on both sides: the checker keeps furniture out of them too.
  const swings = (q: XZ) => doorways.some(({ mid, normal: [nx, nz], width }) => {
    const dx = q[0] - mid[0], dz = q[1] - mid[1];
    return Math.abs(dx * nx + dz * nz) <= width && Math.abs(dx * nz - dz * nx) <= width / 2;
  });
  const model = createApartmentModel(space), fronts = space.fixtures.filter(f => f.position[1] - f.size[1] / 2 < .05).map(f => ({ f, front: fixtureFront(f, model) }));
  const used = (q: XZ) => fronts.some(({ f: { position: [x, , z], size: [w, , d] }, front: [fx, fz] }) => {
    const ahead = (q[0] - x) * fx + (q[1] - z) * fz - (fx ? w : d) / 2, aside = Math.abs((q[0] - x) * fz + (q[1] - z) * fx);
    return ahead > 0 && ahead <= IN_FRONT && aside <= (fx ? d : w) / 2;
  });
  for (let i = 0; i < clear.length; i++) if (!blocked[i] && room[i] && (swings(centre(i)) || used(centre(i)))) clear[i] = 1;

  // Walkways: the way from the entrance to every doorway and open edge, kept off the walls where there is space to.
  const entrance = doorways.find(d => d.outside);
  if (!entrance) return clear;
  const toWall = distanceToObstacle(nx, nz, i => !isFloor(i)), half = WALKWAY / 2 / CELL;
  const cost = (i: number) => toWall[i] >= half ? 1 : 1 + (half - toWall[i]);
  const { back } = spread(floor, [floor.cellAt(entrance.mid)], isFloor, cost), onWay = new Uint8Array(nx * nz);
  for (const q of [...doorways.map(d => d.mid), ...openEdges(floor)]) for (let i = floor.cellAt(q); i >= 0 && !onWay[i]; i = back[i]) onWay[i] = 1;
  const toWay = distanceToObstacle(nx, nz, i => !!onWay[i]);
  for (let i = 0; i < clear.length; i++) if (!blocked[i] && room[i] && toWay[i] <= half) clear[i] = 1;
  return clear;
}

/** Spread over the floor from `starts`, nearest first: which start reached each cell, and the cell it was reached from. */
function spread({ nx, nz }: Floor, starts: number[], open: (i: number) => boolean, cost: (i: number) => number = () => 1) {
  const total = new Float64Array(nx * nz).fill(Infinity), from = new Int32Array(nx * nz).fill(-1), back = new Int32Array(nx * nz).fill(-1), buckets: number[][] = [[]];
  starts.forEach((i, n) => { if (i >= 0 && total[i] > 0) { total[i] = 0; from[i] = n; buckets[0].push(i); } });
  for (let b = 0; b < buckets.length; b++) for (const i of buckets[b] ?? []) {
    if (Math.floor(total[i] * 10) < b) continue;
    for (const [dx, dz, far] of [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4], [1, -1, 1.4], [-1, 1, 1.4], [-1, -1, 1.4]]) {
      const x = i % nx + dx, j = i + dz * nx + dx;
      if (x < 0 || x >= nx || j < 0 || j >= nx * nz || !open(j)) continue;
      if (dx && dz && (!open(i + dx) || !open(i + dz * nx))) continue; // not between two corners
      const next = total[i] + far * cost(j);
      if (next < total[j] - 1e-9) { total[j] = next; from[j] = from[i]; back[j] = i; (buckets[Math.floor(next * 10)] ??= []).push(j); }
    }
  }
  return { from, back };
}

/** The largest connected part of some cells: scraps beyond a walkway or fixture are no use to a zone. */
function largestPart({ nx }: Floor, cells: number[]): number[] {
  const left = new Set(cells);
  let largest: number[] = [];
  for (const start of cells) {
    if (!left.delete(start)) continue;
    const part = [start];
    for (const i of part) for (const j of [i - 1, i + 1, i - nx, i + nx]) if (left.delete(j)) part.push(j);
    if (part.length > largest.length) largest = part;
  }
  return largest;
}

function zonesOf(space: Measurements, floor: Floor, clear: Uint8Array, program: Program, devices: DeviceRecord[]): Zone[] {
  const { nx, nz, centre, room, blocked } = floor, model = createApartmentModel(space), doorways = doorwaysOf(space), edges = openEdges(floor);
  const entrance = doorways.find(d => d.outside);
  const windows = space.openings.filter(o => o.type === 'window').map(o => model.wallAxis(space.walls.find(w => w.id === o.wall)!).at(o.offset + o.width / 2));
  return space.rooms.flatMap(({ id, polygon }) => {
    const cells = Array.from({ length: nx * nz }, (_, i) => i).filter(i => room[i] === id && !blocked[i]), outline = model.polygon(polygon);
    if (!cells.length) return [];
    const nearestTo = (q: XZ | undefined) => q && cells.reduce((best, i) => distance(centre(i), q) < distance(centre(best), q) ? i : best);
    const within = (points: XZ[]) => points.filter(q => { const i = nearestTo(q)!; return distance(centre(i), q) < .3; });
    const far = (q: XZ | undefined) => q && cells.reduce((best, i) => distance(centre(i), q) > distance(centre(best), q) ? i : best);
    const tv = devices.find(d => d.kind === 'tv' && d.position && polygonContains(outline, [d.position[0], d.position[2]]))?.position, door = within(doorways.map(d => d.mid))[0];
    // Where each activity wants to be: work by the daylight, the lounge before the TV, dining next to the kitchen, sleep away from the door.
    const anchors: Record<string, number | undefined> = { work: nearestTo(within(windows)[0]), lounge: nearestTo(tv && [tv[0], tv[2]]), dining: nearestTo(within(edges)[0]), sleep: far(door) };
    const names = [...new Set((program[id]?.required ?? []).map(r => ZONES[r.use]).filter(Boolean))].filter(name => anchors[name] !== undefined);
    const starts = names.map(name => anchors[name]!), mine = new Set(cells);
    const { from } = names.length > 1 ? spread(floor, starts, i => mine.has(i)) : { from: null };
    const entered = entrance && within([entrance.mid])[0], inEntry = (i: number) => !!entered && distance(centre(i), entered) <= ENTRY;
    const groups = new Map<string, number[]>();
    for (const i of cells) {
      const name = inEntry(i) ? 'entry' : from ? names[from[i]] : names[0] ?? id;
      if (!name || (clear[i] && name !== 'entry')) continue;
      const group = groups.get(name);
      if (group) group.push(i); else groups.set(name, [i]);
    }
    return [...groups].map(([name, all]) => {
      const cells = largestPart(floor, all);
      const mean: XZ = [0, 1].map(k => cells.reduce((s, i) => s + centre(i)[k], 0) / cells.length) as XZ;
      return { room: id, name, cells, area: cells.length * CELL * CELL, middle: centre(cells.reduce((best, i) => distance(centre(i), mean) < distance(centre(best), mean) ? i : best)) };
    });
  });
}
