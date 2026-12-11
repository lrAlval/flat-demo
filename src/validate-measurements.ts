import { isFixtureKind } from './fixture-parts.ts';
import { createApartmentModel, polygonArea, polygonContains, segmentDistance, type Measurements, type XZ } from './apartment-model.ts';
import { soffitFits } from './plan-graph.ts';
import { devices, type DeviceRecord } from './devices.ts';

// validateMeasurements: one pure judgement of a Space, shared by the editor, the save
// middleware and `npm run validate` (ADR 0004). Errors block saving; warnings do not.
export type Finding = { id: string; message: string };
export type Validation = { errors: Finding[]; warnings: Finding[]; stats: ReturnType<typeof stats> | null };

/** The printed total area on the source plan, a fixed reference the trace is compared with. */
export const PRINTED_AREA = 41.64;
const AREA_DRIFT = .2, EPS = 1e-8;
/** Area in m² that rounding corners to a micrometre can open up; a real gap on the 1 cm grid is larger. */
const AREA_EPS = 2e-5;
const PROVENANCE = ['estimated', 'edited', 'verified'];
/** Rooms a resident must be able to reach from the entrance through doors. */
const MUST_REACH = ['living', 'bedroom', 'bathroom', 'balcony'];

const cross = (a: XZ, b: XZ, c: XZ) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const intersect = (a: XZ, b: XZ, c: XZ, e: XZ) => cross(a, b, c) * cross(a, b, e) < -1e-9 && cross(c, e, a) * cross(c, e, b) < -1e-9;
const edges = (ps: XZ[]) => ps.map((p, i): [XZ, XZ] => [p, ps[(i + 1) % ps.length]]);

function stats(data: Measurements, area: (ids: string[]) => number) {
  const gross = area(data.perimeter), sum = data.rooms.reduce((s, r) => s + area(r.polygon), 0);
  return { perimeterArea: gross, roomAreaSum: sum, printedArea: PRINTED_AREA, differencePercent: 100 * (gross / PRINTED_AREA - 1),
    rooms: data.rooms.map(r => ({ id: r.id, area: area(r.polygon) })) };
}

export function validateMeasurements(data: Measurements, deviceRecords: DeviceRecord[] = devices.records): Validation {
  const errors: Finding[] = [], warnings: Finding[] = [];
  const error = (id: string, message: string) => { errors.push({ id, message }); };
  const warn = (id: string, message: string) => { warnings.push({ id, message }); };
  const model = createApartmentModel(data);
  // Unknown vertex ids make every later geometric check meaningless, so stop at them.
  if (data.locks && (typeof data.locks.structure !== 'boolean' || !Array.isArray(data.locks.except))) error('locks', 'Locks need structure (true or false) and a list of exceptions');
  const vertexRefs = [...data.perimeter.map(v => ['perimeter', v]), ...data.rooms.flatMap(r => r.polygon.map(v => [r.id, v])),
    ...data.walls.flatMap(w => [[w.id, w.a], [w.id, w.b]]), ...data.soffits.flatMap(s => [[s.id, s.a], [s.id, s.b]])];
  for (const [id, v] of vertexRefs) if (!(v in data.vertices)) error(id, `${id} references unknown vertex ${v}`);
  if (errors.length) return { errors, warnings, stats: null };
  const area = (ids: string[]) => polygonArea(model.polygon(ids));
  const provenance = (id: string, what: string, status: string, source: unknown) => {
    if (!PROVENANCE.includes(status)) error(id, `${what} status ${status} is not one of ${PROVENANCE.join(', ')}`);
    else if (!source && status === 'edited') warn(id, `${what} was edited without a source`);
    else if (!source) error(id, `${what} needs a source`);
  };

  for (const r of [...data.rooms, { id: 'perimeter', polygon: data.perimeter }]) {
    if (!(area(r.polygon) > 0)) error(r.id, `${r.id} polygon has no area`);
    const es = edges(model.polygon(r.polygon));
    for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++)
      if (intersect(...es[i], ...es[j])) { error(r.id, `${r.id} polygon intersects itself`); break; }
  }
  for (let i = 0; i < data.rooms.length; i++) for (let j = i + 1; j < data.rooms.length; j++) {
    const a = data.rooms[i], b = data.rooms[j];
    if (edges(model.polygon(a.polygon)).some(e => edges(model.polygon(b.polygon)).some(f => intersect(...e, ...f))))
      error(a.id, `Rooms ${a.id} and ${b.id} cross`);
  }
  for (const r of data.rooms) {
    if (!(Number.isFinite(r.ceiling.height) && r.ceiling.height > 0)) error(r.id, `${r.id} ceiling height must be a positive number`);
    provenance(r.id, `${r.id} ceiling`, r.ceiling.status, r.ceiling.source);
  }
  for (const s of data.soffits) {
    const room = data.rooms.find(r => r.id === s.room);
    if (!room) { error(s.id, `Soffit ${s.id} is in unknown room ${s.room}`); continue; }
    if (!(Number.isFinite(s.underside) && s.underside > 0 && s.underside < room.ceiling.height)) error(s.id, `Soffit ${s.id} underside must be between the floor and its ceiling`);
    if (!soffitFits(data, s)) error(s.id, `Soffit ${s.id} is not a level band inside the flat`);
    provenance(s.id, `Soffit ${s.id}`, s.status, s.source);
  }
  if (!(data.defaults.frameWidth > 0 && data.defaults.frameDepth > 0)) error('defaults', 'Frame width and depth must be positive');

  for (const w of data.walls) {
    if (w.heightRooms) {
      const heights = w.heightRooms.map(id => data.rooms.find(r => r.id === id)?.ceiling.height);
      if (heights.some(h => h === undefined)) error(w.id, `Wall ${w.id} takes its height from an unknown room`);
      else if (w.height !== Math.max(...heights as number[])) error(w.id, `Wall ${w.id} height ${w.height} does not match its rooms' ceiling`);
    }
    const length = model.wallAxis(w).length;
    if (!(length > 0)) error(w.id, `Wall ${w.id} has no length`);
    if (!(w.thickness > 0)) error(w.id, `Wall ${w.id} needs a thickness`);
    let end = 0;
    for (const o of model.openingsOf(w)) {
      if (o.offset < end - EPS) error(o.id, `Opening ${o.id} overlaps the previous opening on ${w.id}`);
      if (o.offset < -EPS || o.offset + o.width > length + EPS) error(o.id, `Opening ${o.id} runs past wall ${w.id}`);
      if (o.sill + o.height > w.height + EPS) error(o.id, `Opening ${o.id} is taller than wall ${w.id}`);
      end = o.offset + o.width;
    }
  }
  for (const o of data.openings) {
    const wall = data.walls.find(w => w.id === o.wall);
    if (!wall) { error(o.id, `Opening ${o.id} is on unknown wall ${o.wall}`); continue; }
    if (!(Number.isFinite(o.width) && o.width > 2 * data.defaults.frameWidth)) error(o.id, `Opening ${o.id} is too narrow for its frame`);
    if (o.operation === 'sliding' && o.panels !== 2) error(o.id, `Opening ${o.id} must have 2 sliding panels`);
    const center = model.wallAxis(wall).at(o.offset + o.width / 2);
    for (const s of data.soffits) {
      if (!data.rooms.some(r => r.id === s.room)) continue;
      const { min, max } = model.soffitBox(s);
      const under = center[0] >= min[0] - EPS && center[0] <= max[0] + EPS && center[1] >= min[2] - EPS && center[1] <= max[2] + EPS;
      if (under && o.sill + o.height > s.underside + EPS) error(o.id, `Soffit ${s.id} blocks opening ${o.id}`);
    }
  }

  for (const f of data.fixtures) {
    if (!f.size.every(n => n > 0) || !f.position.every(Number.isFinite)) { error(f.id, `Fixture ${f.id} needs a position and a size`); continue; }
    if (!isFixtureKind(f.kind)) { error(f.id, `Fixture ${f.id} has an unknown kind ${f.kind}`); continue; }
    const [x, , z] = f.position, [w, , d] = f.size, room = data.rooms.find(r => r.id === f.room);
    // A fixture may stand against a wall or into its thickness, but not across its centre line.
    const inWall = data.walls.some(wall => {
      const axis = model.wallAxis(wall), steps = Math.ceil(axis.length / .05);
      return Array.from({ length: steps + 1 }, (_, i) => axis.at(axis.length * i / steps)).some(q => Math.abs(q[0] - x) < w / 2 - .02 && Math.abs(q[1] - z) < d / 2 - .02);
    });
    if (!room || !polygonContains(model.polygon(room.polygon), [x, z])) warn(f.id, `Fixture ${f.id} is outside its room`);
    else if (inWall) warn(f.id, `Fixture ${f.id} stands in a wall`);
  }

  const result = stats(data, area);
  if (Math.abs(result.roomAreaSum - result.perimeterArea) > AREA_EPS) error('perimeter', 'Room polygons must partition the perimeter');
  if (Math.abs(result.perimeterArea - PRINTED_AREA) / PRINTED_AREA > AREA_DRIFT)
    warn('perimeter', `Traced area ${result.perimeterArea.toFixed(2)} m2 is more than ${AREA_DRIFT * 100}% off the printed ${PRINTED_AREA} m2`);
  const original = data.originalOutline.polygon as XZ[];
  if (model.polygon(data.perimeter).some(p => !polygonContains(original, p) && edges(original).every(([a, b]) => segmentDistance(p, a, b) > .01)))
    warn('perimeter', 'The flat reaches past its original outline');
  const reached = new Set(['outside']);
  for (let changed = true; changed;) {
    changed = false;
    for (const o of data.openings) if (o.connects?.some(r => reached.has(r))) for (const r of o.connects) if (!reached.has(r)) { reached.add(r); changed = true; }
  }
  for (const r of MUST_REACH) if (data.rooms.some(room => room.id === r) && !reached.has(r)) warn(r, `${r} cannot be reached through doors`);

  for (const d of deviceRecords) {
    const room = data.rooms.find(r => r.id === d.room);
    // The editor never writes devices.json, so a device left behind by an edit must not block saving (ADR 0007).
    if (!room) { warn(d.id, `Device ${d.id} is in missing room ${d.room}`); continue; }
    for (const id of d.openings ?? []) if (!data.openings.some(o => o.id === id)) warn(d.id, `Device ${d.id} covers missing opening ${id}`);
    const p = d.position;
    if (p && !polygonContains(model.polygon(room.polygon), [p[0], p[2]])) warn(d.id, `Device ${d.id} is outside room ${d.room}`);
    if (p && (p[1] < 0 || p[1] > room.ceiling.height)) warn(d.id, `Device ${d.id} height ${p[1]} is outside 0-${room.ceiling.height}`);
  }
  return { errors, warnings, stats: result };
}
