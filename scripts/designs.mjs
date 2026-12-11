// Design rounds CLI (ADR 0006, #60): JSON for agents proposing Designs. Thin wrapper over the pure modules.
//   npm run designs -- context            what a round needs: program, catalogue, rooms, past Designs and notes
//   npm run designs -- check [id ...]     checkDesign verdicts; exits 1 if any checked Design is rejected or stale
import { readdirSync, readFileSync } from 'node:fs';
import { apartment } from '../src/apartment-model.ts';
import { isOwn } from '../src/layout-ops.ts';
import { checkDesign, CHAIR_ZONE, MAIN_PATH, SIDE_PATH } from '../src/design-check.ts';
import { catalogue, parseDesign, program } from '../src/designs.ts';
import { devices } from '../src/devices.ts';

const dir = new URL('../data/designs/', import.meta.url);
const designs = readdirSync(dir).filter(f => f.endsWith('.json')).map(f => parseDesign(JSON.parse(readFileSync(new URL(f, dir), 'utf8')), catalogue));
const [command = 'check', ...ids] = process.argv.slice(2);
const print = value => console.log(JSON.stringify(value, null, 2));

if (command === 'context') {
  const space = apartment.measurements;
  print({
    rules: { mainPath: MAIN_PATH, sidePath: SIDE_PATH, chairZone: CHAIR_ZONE, adr: 'docs/adr/0006-design-proposals.md',
      rotation: 'degrees; 0 puts the piece front (the side a person uses) towards +z, 90 towards -x, 180 towards -z, 270 towards +x' },
    program, catalogue: catalogue.items,
    rooms: space.rooms.map(r => ({ id: r.id, name: r.name, polygon: apartment.polygon(r.polygon), ceiling: r.ceiling.height })),
    walls: space.walls.map(w => ({ id: w.id, a: apartment.point(w.a), b: apartment.point(w.b), thickness: w.thickness })),
    openings: space.openings.map(o => { const axis = apartment.wallAxis(space.walls.find(w => w.id === o.wall)); return { id: o.id, type: o.type, operation: o.operation, from: axis.at(o.offset), to: axis.at(o.offset + o.width), sill: o.sill, connects: o.connects }; }),
    fixtures: space.fixtures.map(f => ({ id: f.id, centre: [f.position[0], f.position[2]], size: [f.size[0], f.size[2]], height: f.size[1] })),
    soffits: space.soffits.map(s => ({ id: s.id, room: s.room, box: apartment.soffitBox(s) })),
    devices: devices.records.filter(d => d.position).map(d => ({ id: d.id, kind: d.kind, position: d.position })),
    designs: designs.map(d => ({ id: d.id, name: d.name, status: d.status, style: d.style, notes: d.notes, palette: d.palette })),
  });
} else if (command === 'check') {
  const chosen = ids.length ? ids.map(id => designs.find(d => d.id === id) ?? (() => { throw new Error(`No Design ${id}`); })()) : designs;
  const results = chosen.map(d => ({ id: d.id, status: d.status, ...checkDesign(d) }));
  print(results.map(({ id, status, ok, rejections, stale, scorecard }) => ({ id, status, ok, rejections, stale, scorecard: { ...scorecard, optional: undefined,
    optionalMet: scorecard.optional.filter(o => o.met).map(o => `${o.room}:${o.use}`) } })));
  // The owner's hand-made layouts are reported, but need not pass (ADR 0007).
  process.exitCode = results.every(r => r.ok || isOwn(r)) ? 0 : 1;
} else {
  console.error(`Unknown command ${command}. Use: context | check [id ...]`);
  process.exitCode = 2;
}
