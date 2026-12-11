import { createApartmentModel, type Measurements, type XZ } from './apartment-model.ts';
import { isFree } from './auto-move.ts';
import { CELL, checkDesign, distanceToObstacle, footprint, ZONES, type DesignCheck } from './design-check.ts';
import { catalogue, type Design, type FurnitureItem } from './designs.ts';
import { devices } from './devices.ts';
import { addPiece, changePiece, pieceOf, roomAt } from './layout-ops.ts';
import { fixtureFront } from './fixture-parts.ts';
import { readRooms, type RoomShape, type StandingRun } from './room-shape.ts';
import { carries, fixtureRef, restack, surfacesOf } from './stacking.ts';

// The layout generator (#109, ADR 0009). It places what a couple working from home needs, most important first, where
// the rooms have space for it, and keeps a piece only if the Design checker finds nothing new wrong. The same Space,
// layout and locks always give the same options. Pure.

type Need = {
  /** What the owner reads. */ label: string; use: string; rooms: string[]; count?: number; /** Catalogue items that meet it, best first. */ items: string[];
  essential?: boolean; /** Placed with it, facing it. */ seats?: { item: string; use: string; count: number }; /** Stands anywhere on the floor, not only against a wall. */ loose?: boolean;
  /** The zone it belongs in, when its use has none. */ zone?: string;
};
const WORKING = { item: 'desk-chair', use: 'desk-seat', count: 1 }, EATING = { item: 'folding-chair', use: 'dining-seat', count: 2 };
/** Needs in the owner's order: essentials, then cooking, clothes and laundry, bathroom, arriving and cleaning, and comforts. */
const NEEDS: Need[] = [
  { label: 'Double bed', use: 'bed-double', rooms: ['bedroom'], items: ['bed-double-140-storage', 'bed-wall-140'], essential: true },
  { label: 'Sofa facing the TV', use: 'seating-2', rooms: ['living'], items: ['sofa-2'], essential: true, loose: true },
  { label: 'Desk', use: 'workstation', rooms: ['living'], items: ['desk-120', 'desk-100', 'desk-wall-fold'], essential: true, seats: WORKING },
  { label: 'Second desk', use: 'workstation', rooms: ['living', 'bedroom'], count: 2, items: ['desk-100', 'desk-wall-fold', 'desk-80'], essential: true, seats: WORKING },
  { label: 'Dining table for two', use: 'dining-2', rooms: ['living'], items: ['table-extending', 'table-round-80', 'table-drop-leaf'], essential: true, loose: true, seats: EATING },
  { label: 'Bathroom mirror', use: 'mirror', rooms: ['bathroom'], items: ['mirror-cabinet', 'mirror'], essential: true },
  { label: 'Food storage', use: 'pantry', rooms: ['kitchen'], items: ['pantry'], essential: true },
  { label: 'TV stand', use: 'tv-stand', rooms: ['living'], items: ['sideboard'] },
  { label: 'Microwave', use: 'microwave', rooms: ['kitchen'], items: ['microwave'] },
  { label: 'Recycling bins', use: 'bins', rooms: ['kitchen'], items: ['bins'] },
  { label: 'More kitchen storage', use: 'storage', rooms: ['kitchen'], count: 2, items: ['cabinet-wall-60', 'kitchen-wall-rail'] },
  { label: 'Laundry basket', use: 'laundry', rooms: ['bedroom'], items: ['laundry-basket'] },
  { label: 'Drying rack', use: 'drying', rooms: ['balcony'], items: ['drying-rack'] },
  { label: 'Towel rail', use: 'towels', rooms: ['bathroom'], items: ['towel-rail'] },
  { label: 'Toiletry storage', use: 'toiletries', rooms: ['bathroom'], items: ['toiletry-cabinet'] },
  { label: 'Shower screen', use: 'shower-screen', rooms: ['bathroom'], items: ['shower-screen'] },
  { label: 'Shoe cabinet', use: 'shoes', rooms: ['living'], items: ['shoe-cabinet'], zone: 'entry' },
  { label: 'Coat hooks', use: 'coats', rooms: ['living'], items: ['coat-hooks'], zone: 'entry' },
  { label: 'Cleaning cupboard', use: 'cleaning', rooms: ['kitchen', 'balcony', 'bedroom'], items: ['cleaning-cupboard'] },
  { label: 'Bedside shelves', use: 'bedside', rooms: ['bedroom'], count: 2, items: ['nightstand-wall'] },
  { label: 'Balcony table', use: 'balcony-table', rooms: ['balcony'], items: ['balcony-fold-table'] },
];

/** Ways to furnish the same flat, so that the options really differ. */
type Idea = { name: string; reason: string; /** The room of the second desk. */ second: string; /** Fold-away pieces first, and nothing on the floor beyond the essentials. */ open?: boolean; /** The room it is about: not an idea for planning another room alone. */ about?: string };
const IDEAS: Idea[] = [
  { name: 'Both desks in the living room', reason: 'The bedroom stays for sleeping.', second: 'living', about: 'living' },
  { name: 'A desk each', reason: 'The second desk goes in the bedroom, so two calls can run at once.', second: 'bedroom', about: 'bedroom' },
  { name: 'Open floor', reason: 'Fold-away pieces and only the essentials on the floor leave the most space to move.', second: 'living', open: true },
  { name: 'Another arrangement', reason: 'The same needs in different places.', second: 'living' },
];
const OPTIONS = 3;

export type Missing = { label: string; essential: boolean; reason: string };
export type LayoutOption = { name: string; reason: string; layout: Design; check: DesignCheck; /** Ids of the pieces it adds. */ added: string[]; missing: Missing[]; /** What was already wrong with the pieces it had to keep. */ problems: string[] };
export type GeneratedLayouts = { options: LayoutOption[]; /** Ideas this flat has no room for. */ dropped: { name: string; reason: string }[] };
export type GenerateRequest = { layout: Design; space: Measurements; /** One room, or the whole flat. */ room?: string | null; /** Keep every piece, as if all were locked. */ keepAll?: boolean };

/** How many partial layouts are followed at once, and how many places are checked in full for each piece. */
const FOLLOWED = 6, TRIES = 7, LOOSE_TRIES = 16;
/** A piece that is not essential must leave this share of its room's floor open. */
const OPEN_FLOOR = .45;
/** Places checked in full are at least this far apart, or they would all pass or fail for the same reason. */
const APART = .35;
/** Cost of standing against fixed glass. */
const ON_GLASS = .4;
/** A table shallower than this folds down from the wall, so both people sit at its front. */
const FOLDING_TABLE = .5;
const STEP = .1, WALL_GAP = .01, SOFA_FROM_TV = 2;

type Spot = { item: string; room: string; position: XZ; rotation: number; cost: number };
type State = { layout: Design; check: DesignCheck; cost: number; missing: Missing[] };
type Site = { space: Measurements; shape: RoomShape; tv: XZ | null; /** Cells from each cell to a zone, by `room name`. */ toZone: Map<string, Float32Array> };

const problems = (check: DesignCheck, space: Measurements) => [...check.rejections.filter(r => !(r.rule === 'program' && space.rooms.some(room => room.id === r.id))).map(r => r.message), ...check.stale.map(s => `${s.id} ${s.reason}`)];
/** How well a layout works: the checker's own practicality scores, 0-1. */
export const practicality = ({ scorecard: { layout: l } }: DesignCheck) => (l.zoning.score + l.freeFloor.score + l.paths.score + l.orientation.score) / 4;
const uses = (layout: Design, use: string, rooms?: string[]) => layout.placements.filter(p => catalogue.item(p.item).uses.includes(use) && (!rooms || rooms.includes(p.room)));
/** The rotation whose front points along a direction. */
const facing = ([x, z]: XZ) => Math.round(Math.atan2(-x, z) * 180 / Math.PI);
const distance = (a: XZ, b: XZ) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** The best 3 options that differ, and the ideas the flat has no room for. `onProgress` hears the share done, 0-1. */
export function generateLayouts({ layout, space, room = null, keepAll = false }: GenerateRequest, onProgress: (done: number) => void = () => {}): GeneratedLayouts {
  const shape = readRooms(space), { nx, nz } = shape.floor, tv = devices.records.find(d => d.kind === 'tv')?.position;
  const toZone = new Map(shape.zones.map(z => { const cells = new Set(z.cells); return [`${z.room} ${z.name}`, distanceToObstacle(nx, nz, i => cells.has(i))]; }));
  const site: Site = { space, shape, tv: tv ? [tv[0], tv[2]] : null, toZone };
  // What is locked stays, and so does what carries it; everything else in scope is planned afresh.
  const carriers = new Set(layout.placements.filter(p => p.locked && p.on).map(p => p.on));
  const base = restack({ ...layout, placements: layout.placements.filter(p => keepAll || p.locked || carriers.has(`piece:${p.id}`) || (room && p.room !== room)) }, space);
  const homes = new Set(space.rooms.map(r => r.id)), needs = NEEDS.map(n => ({ ...n, rooms: n.rooms.filter(r => homes.has(r) && (!room || r === room)) })).filter(n => n.rooms.length);
  const options: LayoutOption[] = [], dropped: GeneratedLayouts['dropped'] = [], ideas = IDEAS.filter(i => !room || !i.about || i.about === room), total = ideas.length * needs.length;
  let steps = 0;
  for (const idea of ideas) {
    if (options.length === OPTIONS) break;
    const found = plan(base, needs, idea, site, options, () => onProgress(Math.min(1, ++steps / total)));
    // An idea the flat has no room for is not offered under its name.
    if (idea.second === 'bedroom' && homes.has('bedroom') && !uses(found.layout, 'workstation', ['bedroom']).length) {
      const desk = found.missing.find(m => m.label === 'Second desk');
      if (desk) dropped.push({ name: idea.name, reason: desk.reason }); // without one, the desks are already elsewhere
      continue;
    }
    if (!options.some(o => same(o.layout, found.layout))) options.push(describe(found, base, idea, space));
  }
  const worth = (o: LayoutOption) => practicality(o.check) - o.missing.filter(m => m.essential).length;
  onProgress(1);
  return { options: options.sort((a, b) => worth(b) - worth(a)), dropped };
}

/** Two layouts an owner would call the same: the same pieces, none moved by more than half a metre. */
const same = (a: Design, b: Design) => a.placements.length === b.placements.length && a.placements.every(p => b.placements.some(q => q.item === p.item && distance(q.position, p.position) < .5));

function describe({ layout, check, missing }: State, base: Design, { name, reason }: Idea, space: Measurements): LayoutOption {
  return { name, reason, layout, check, missing, problems: problems(check, space), added: layout.placements.filter(p => !base.placements.some(q => q.id === p.id)).map(p => p.id) };
}

function plan(base: Design, needs: Need[], idea: Idea, site: Site, earlier: LayoutOption[], step: () => void): State {
  const judge = (layout: Design) => checkDesign(layout, { space: site.space, floor: site.shape.floor });
  let states: State[] = [{ layout: base, check: judge(base), cost: 0, missing: [] }];
  // A desk in the bedroom is settled with the bed, while the bed can still make room for it.
  const second = needs.find(n => n.use === 'workstation' && n.count === 2), bed = needs.find(n => n.use === 'bed-double');
  const ordered = second && bed && idea.second === 'bedroom' ? needs.flatMap(n => n === bed ? [bed, { ...second, rooms: ['bedroom'], count: 1 }] : n === second ? [] : [n]).map(n => n.label === 'Desk' ? { ...n, count: 1 } : n) : needs;
  for (const need of ordered) {
    states = states.flatMap(state => {
      // The second desk counts across the flat, wherever the first one stands.
      const met = uses(state.layout, need.use, need.use === 'workstation' && need.count === 2 ? undefined : need.rooms).length, wanted = (need.count ?? 1) - met;
      let reached = [state];
      for (let n = 0; n < wanted; n++) reached = reached.flatMap(s => meet(s, need, idea, site, earlier, judge)).sort((a, b) => a.cost - b.cost).slice(0, FOLLOWED);
      return need.seats && wanted <= 0 ? reached.map(s => seatHosts(s, need, site, judge)) : reached;
    }).sort((a, b) => a.cost - b.cost).slice(0, need.essential ? FOLLOWED : 1);
    step();
  }
  return { ...states[0], layout: withFocus(states[0].layout) };
}

/** Ways to add one piece for a need, best first; or the state as it was, with the need noted as missing. */
function meet(state: State, need: Need, idea: Idea, site: Site, earlier: LayoutOption[], judge: (l: Design) => DesignCheck): State[] {
  const missing = (reason: string): State[] => [{ ...state, cost: state.cost + (need.essential ? 10 : 0), missing: [...state.missing, { label: need.label, essential: !!need.essential, reason }] }];
  const items = need.items.map(catalogue.item), known = new Set(problems(state.check, site.space)), floor = (i: FurnitureItem) => !i.mount && !i.stacks;
  if (idea.open && !need.essential && items.every(floor)) return missing('left out to keep the floor open');
  const ranked = idea.open ? [...items].sort((a, b) => Number(b.tags.includes('fold-away')) - Number(a.tags.includes('fold-away'))) : items;
  let why = `no free ${ranked[0].mount ? 'wall' : ranked[0].stacks ? 'surface' : need.loose ? 'floor' : 'wall'} with ${ranked.at(-1)!.size[0].toFixed(2)} m to spare`;
  // Rooms in order of preference: the next one only when nothing fits in the one before.
  for (const room of need.rooms) for (const item of ranked) {
    const tried: Spot[] = [], fits: State[] = [];
    for (const spot of spotsFor(item, room, need, state.layout, site)) {
      if (tried.length === (need.loose ? LOOSE_TRIES : TRIES)) break;
      if (tried.some(t => t.rotation === spot.rotation && distance(t.position, spot.position) < APART)) continue;
      const placed = put(state.layout, spot, site);
      if (!placed || !roomFor(placed.layout, placed.id, site)) continue;
      const seated = need.seats ? seat(placed.layout, placed.id, need.seats, site) : placed.layout;
      if (!seated) { why = `no room for ${need.seats!.count > 1 ? 'the chairs' : 'a chair'} with it`; continue; }
      tried.push(spot);
      const check = judge(seated), worse = problems(check, site.space).find(m => !known.has(m));
      if (worse) { why = worse; continue; }
      if (!need.essential && floor(item) && (check.scorecard.layout.freeFloor.rooms[room] ?? 1) < OPEN_FLOOR) { why = `it would leave too little open floor in the ${room}`; continue; }
      // Options already made are pushed away from, so that a small room still gets real alternatives.
      const repeats = earlier.filter(o => o.layout.placements.some(p => p.item === spot.item && distance(p.position, spot.position) < .5)).length;
      fits.push({ layout: seated, check, missing: state.missing, cost: state.cost + spot.cost + (1 - practicality(check)) * 2 + repeats * .5 });
    }
    if (fits.length) return varied(fits.sort((a, b) => a.cost - b.cost));
  }
  return missing(why);
}

/** The best few that put the new piece in clearly different places, so that one bad start cannot spoil them all. */
function varied(states: State[]): State[] {
  const chosen: State[] = [], last = (s: State) => s.layout.placements.at(-1)!.position;
  for (const s of states) if (chosen.length < FOLLOWED && !chosen.some(c => distance(last(c), last(s)) < .6)) chosen.push(s);
  return chosen;
}

/** Seats for desks and tables that were already there without enough of them. */
function seatHosts(state: State, need: Need, site: Site, judge: (l: Design) => DesignCheck): State {
  const { item, use, count } = need.seats!, known = new Set(problems(state.check, site.space));
  let next = state;
  for (const host of uses(state.layout, need.use, need.rooms)) {
    const near = uses(next.layout, use).filter(s => distance(s.position, host.position) < 1.1).length;
    for (let n = near; n < count; n++) {
      const seated = seat(next.layout, host.id, { item, use, count: 1 }, site), check = seated && judge(seated), worse = check && problems(check, site.space).find(m => !known.has(m));
      if (seated && check && !worse) next = { ...next, layout: seated, check };
      else { next = { ...next, missing: [...next.missing, { label: `A seat at ${catalogue.item(host.item).name.toLowerCase()}`, essential: !!need.essential, reason: worse || 'no free floor beside it' }] }; break; }
    }
  }
  return next;
}

/** Put seats at a desk's front, or around a table, facing it. Null when they don't fit. */
function seat(layout: Design, hostId: string, { item, count }: NonNullable<Need['seats']>, site: Site): Design | null {
  const host = pieceOf(layout, hostId), f = footprint(host, catalogue), [, deep] = catalogue.item(item).size, desk = f.item.uses.includes('workstation'), out = deep / 2 + (desk ? .035 : .02);
  const sides: XZ[] = desk ? [[0, f.d / 2 + out]] : f.d < FOLDING_TABLE ? [[-f.w / 4, f.d / 2 + out], [f.w / 4, f.d / 2 + out]] : [[f.w / 2 + out, 0], [-f.w / 2 - out, 0], [0, f.d / 2 + out], [0, -f.d / 2 - out]];
  let next = layout, placed = 0;
  for (const [u, v] of sides) {
    const at = f.at(u, v), to: XZ = f.d < FOLDING_TABLE ? [-f.front[0], -f.front[1]] : [host.position[0] - at[0], host.position[1] - at[1]], added = put(next, { item, room: host.room, position: at, rotation: facing(to), cost: 0 }, site);
    if (!added || !isFree(added.layout, added.id, site.shape.floor)) continue;
    next = added.layout;
    if (++placed === count) return next;
  }
  return null;
}

function put(layout: Design, { item, room, position, rotation }: Spot, { space }: Site): { layout: Design; id: string } | null {
  if (roomAt(space, position) !== room) return null;
  const { layout: added, id } = addPiece(layout, item, position, space);
  return { layout: changePiece(added, id, { position, rotation }, space), id };
}

/** A quick look before the full check: free floor, off the walkways. */
function roomFor(layout: Design, id: string, { shape: { floor, clear } }: Site): boolean {
  const p = pieceOf(layout, id);
  if (p.on) return true; // the checker judges what stands on a surface
  if (!isFree(layout, id, floor)) return false;
  const f = footprint(p, catalogue);
  return !!f.mount || !floor.around(f).some(i => clear[i] && f.contains(floor.centre(i), -CELL / 2));
}

function spotsFor(item: FurnitureItem, room: string, need: Need, layout: Design, site: Site): Spot[] {
  const { shape, space, tv, toZone } = site, [w, d, h] = item.size, top = (item.mount ?? 0) + h, deep = item.deployedDepth ?? d;
  const zone = toZone.get(`${room} ${need.zone ?? ZONES[need.use] ?? room}`), { cellAt } = shape.floor;
  const spot = (position: XZ, rotation: number, extra: number): Spot => ({ item: item.id, room, position, rotation, cost: extra + offTv(position) + (zone ? Math.min(zone[cellAt(position)] * CELL, 5) * .5 : 0) });
  const toTv = (q: XZ) => tv && need.use === 'tv-stand' ? distance(q, tv) * 2 : 0;
  /** The floor before the TV belongs to the lounge. */
  const offTv = (q: XZ) => tv && room === 'living' && !['tv-stand', 'seating-2'].includes(need.use) ? Math.max(0, 1.3 - distance(q, tv)) * 2 : 0;
  const spots: Spot[] = [];
  if (item.stacks) {
    // On the surfaces of the room, turned the way the surface is used.
    const model = createApartmentModel(space), cells = shape.floor.room.flatMap((r, i) => r === room ? [shape.floor.centre(i)] : []);
    for (const s of surfacesOf(layout, space)) {
      const fixture = space.fixtures.find(f => fixtureRef(f.id) === s.ref), host = layout.placements.find(p => `piece:${p.id}` === s.ref);
      if ((fixture?.kind === 'shower') !== (need.use === 'shower-screen') || !carries(s, item)) continue;
      const front = fixture && fixtureFront(fixture, model), turn = front ? facing(front) : host!.rotation, on = cells.filter(s.contains);
      const middle = [0, 1].map(k => on.reduce((sum, q) => sum + q[k], 0) / on.length) as XZ;
      for (const q of on) {
        const [x, z] = [q[0] - middle[0], q[1] - middle[1]], [fx, fz] = front ?? [0, 0];
        // A screen stands along the open edge of the tray, at one end; anything else in the middle of its surface.
        spots.push(spot(q, turn, fixture?.kind === 'shower' ? -3 * (x * fx + z * fz) - .5 * Math.abs(x * fz - z * fx) : distance(q, middle)));
      }
    }
  } else if (need.loose && deep >= FOLDING_TABLE) {
    const cells = shape.floor.room.flatMap((r, i) => r === room && i % 3 === 0 && Math.floor(i / shape.floor.nx) % 3 === 0 ? [shape.floor.centre(i)] : []);
    for (const q of cells) for (const rotation of [0, 90, 180, 270]) {
      const r = rotation * Math.PI / 180, front: XZ = [-Math.sin(r), Math.cos(r)];
      if (need.use !== 'seating-2' || !tv) { if (rotation < 180) spots.push(spot(q, rotation, 0)); continue; }
      const to: XZ = [tv[0] - q[0], tv[1] - q[1]], ahead = to[0] * front[0] + to[1] * front[1], aside = Math.abs(to[0] * front[1] - to[1] * front[0]);
      if (ahead > 1 && aside < ahead * .6) spots.push(spot(q, rotation, aside + Math.abs(ahead - SOFA_FROM_TV) * .5));
    }
  } else {
    const along = (run: StandingRun, t: number): XZ => [run.from[0] + (run.to[0] - run.from[0]) * t / run.length + run.into[0] * (deep / 2 + WALL_GAP), run.from[1] + (run.to[1] - run.from[1]) * t / run.length + run.into[1] * (deep / 2 + WALL_GAP)];
    for (const run of item.mount ? shape.hanging : shape.runs) {
      if (run.room !== room || run.length < w || run.height < top || (run.glass && need.use !== 'workstation')) continue;
      const first = w / 2, last = run.length - w / 2, stops = [...Array.from({ length: Math.floor((last - first) / STEP) + 1 }, (_, i) => first + i * STEP), last];
      // Tucked into a corner leaves the rest of the wall whole.
      for (const t of stops) { const q = along(run, t); spots.push(spot(q, facing(run.into), toTv(q) + (run.glass ? ON_GLASS : 0) + Math.min(t - first, last - t) * .15)); }
    }
    if (need.use === 'mirror') { // over the basin
      const basin = space.fixtures.find(f => f.kind === 'basin' || f.id === 'basin');
      if (basin) for (const s of spots) s.cost += distance(s.position, [basin.position[0], basin.position[2]]) * 2;
    }
    if (need.use === 'bedside') { // beside the head of the bed
      const bed = uses(layout, 'bed-double')[0], f = bed && footprint(bed, catalogue);
      if (!f) return [];
      const heads = [-1, 1].map(s => f.at(s * (f.w / 2 + w / 2 + .05), -f.d / 2 + d / 2));
      for (const s of spots) s.cost += Math.min(...heads.map(q => distance(s.position, q))) * 3;
      return spots.filter(s => heads.some(q => distance(s.position, q) < .3)).sort((a, b) => a.cost - b.cost);
    }
  }
  return spots.sort((a, b) => a.cost - b.cost);
}

/** One focal piece per furnished room, where the owner's own pieces don't name one. */
function withFocus(layout: Design): Design {
  const focal = new Set<string>();
  for (const [room, use] of [['living', 'tv-stand'], ['bedroom', 'bed-double'], ['balcony', 'balcony-table']]) {
    const piece = uses(layout, use, [room])[0];
    if (piece && !layout.placements.some(p => p.room === room && p.focal)) focal.add(piece.id);
  }
  return focal.size ? { ...layout, placements: layout.placements.map(p => focal.has(p.id) ? { ...p, focal: true } : p) } : layout;
}
