import type { ApartmentModel, Measurements, XZ } from './apartment-model.ts';
import { box, cabinet, rod, type Build, type Part, type Vec3 } from './furniture-parts.ts';

// What exists in the kitchen and bathroom today (#105), as plain parts. Sizes stay the Space's estimates; taps, the
// cistern and the shower riser rise above a fixture's own box, and are only there to tell fixtures apart.
type Fixture = Measurements['fixtures'][number];

const tap = (y: number, z: number): Part[] => [rod('metal', [0, y + .11, z], .025, .22), box('metal', [0, y + .21, z + .07], [.022, .022, .15], .008)];
const sink: Build = (w, d, h) => [...cabinet(w, d, h), box('metal', [0, h + .004, .02], [w * .78, .012, d * .7], .004), box('hollow', [0, h + .011, .03], [w * .68, .006, d * .54]), ...tap(h, -d / 2 + .06)];
const hob: Build = (w, d, h) => {
  const plate = Math.min(.6, w - .04), top = h + .006;
  return [...cabinet(w, d, h), box('dark', [0, top, 0], [plate, .014, d - .08], .004),
    ...[-1, 1].flatMap(sx => [-1, 1].map((sz): Part => ({ shape: 'cylinder', at: [sx * plate * .25, top + .012, sz * d * .2 - .02], size: [.17, .012, .17], finish: 'metal' }))),
    ...[-1.5, -.5, .5, 1.5].map((n): Part => ({ shape: 'cylinder', at: [n * .06, top + .014, d / 2 - .065], size: [.028, .018, .028], finish: 'ceramic' }))];
};
const FACING_OUT: Vec3 = [Math.PI / 2, 0, 0];
const washer: Build = (w, d, h) => [box('ceramic', [0, h / 2, -.01], [w, h, d - .02], .012), box('hollow', [0, h - .07, d / 2 - .009], [w - .04, .09, .01]), rod('metal', [w * .3, h - .07, d / 2 - .004], .05, .02, FACING_OUT),
  rod('metal', [0, h * .45, d / 2 - .01], Math.min(w, h) * .62, .03, FACING_OUT), rod('dark', [0, h * .45, d / 2 - .004], Math.min(w, h) * .48, .03, FACING_OUT)];
const fridge: Build = (w, d, h) => [box('ceramic', [0, h / 2, -.025], [w, h, d - .05], .012), ...([[.02, h * .66], [h * .67, h - .01]] as const).flatMap(([from, to]) => [
  box('ceramic', [0, (from + to) / 2, d / 2 - .025], [w, to - from, .05], .014), rod('metal', [-w / 2 + .06, (from + to) / 2, d / 2 + .012], .018, (to - from) * .5)])];
const heater: Build = (w, d, h) => [box('ceramic', [0, h / 2, 0], [w, h, d], .03), box('dark', [0, h * .22, d / 2 + .002], [w * .4, .05, .006]), rod('metal', [-w * .25, -.12, -d / 4], .02, .24), rod('metal', [w * .25, -.12, -d / 4], .02, .24)];
const basin: Build = (w, d, h) => [{ shape: 'cylinder', at: [0, (h - .14) / 2, -d * .1], size: [w * .38, h - .14, d * .4], finish: 'ceramic', taper: .8 }, { shape: 'cylinder', at: [0, h - .08, 0], size: [w, .16, d], finish: 'ceramic', taper: 1.5 },
  { shape: 'cylinder', at: [0, h + .001, .015], size: [w * .78, .006, d * .68], finish: 'hollow' }, ...tap(h, -d / 2 + .045)];
const toilet: Build = (w, d, h) => [box('ceramic', [0, h + .16, -d / 2 + .09], [w * .95, .36, .18], .03), rod('metal', [0, h + .345, -d / 2 + .09], .045, .012), { shape: 'cylinder', at: [0, (h - .04) / 2, .06], size: [w * .85, h - .04, d * .72], finish: 'ceramic', taper: 1.45 },
  box('ceramic', [0, h * .45, -d / 2 + .13], [w * .55, h * .9, .26], .04), { shape: 'cylinder', at: [0, h - .02, .08], size: [w, .04, d - .18], finish: 'ceramic' }, { shape: 'cylinder', at: [0, h + .003, .1], size: [w * .62, .008, d * .46], finish: 'hollow' }];
const shower: Build = (w, d, h) => [box('ceramic', [0, h / 2, 0], [w, h, d], .015), box('hollow', [0, h, 0], [w - .1, .006, d - .1]), rod('metal', [0, h + .005, 0], .09, .008), rod('metal', [0, 1.5, -d / 2 + .03], .022, 1.2), box('metal', [0, 2.09, -d / 2 + .13], [.02, .02, .22]),
  rod('metal', [0, 2.07, -d / 2 + .24], .2, .02), box('metal', [0, 1.05, -d / 2 + .04], [.2, .05, .05], .015)];

const KINDS: Record<string, Build> = { cabinet, sink, hob, washer, fridge, heater, basin, toilet, shower };
export const isFixtureKind = (kind: string) => kind in KINDS;

const SIDES: XZ[] = [[0, 1], [1, 0], [0, -1], [-1, 0]];
/** A fixture keeps no front, so it is worked out: its back to the nearest wall, unless that points it into another fixture. A toilet is longer than wide. */
export function fixtureFront(f: Fixture, space: ApartmentModel): XZ {
  const { position: [x, y, z], size: [w, h, d] } = f, { walls, fixtures } = space.measurements;
  const gap = ([sx, sz]: XZ) => Math.min(...walls.map(wall => {
    const { a, b } = space.wallAxis(wall), p: XZ = [x - sx * w / 2, z - sz * d / 2], run: XZ = [b[0] - a[0], b[1] - a[1]];
    if (Math.abs(run[0] * sx + run[1] * sz) > .75 * Math.hypot(...run)) return Infinity; // it runs past that side, not along it
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * run[0] + (p[1] - a[1]) * run[1]) / (run[0] ** 2 + run[1] ** 2)));
    return Math.abs(Math.hypot(p[0] - a[0] - t * run[0], p[1] - a[1] - t * run[1]) - wall.thickness / 2);
  }));
  const faces = ([sx, sz]: XZ) => fixtures.some(o => o.id !== f.id && Math.abs(o.position[1] - y) < (o.size[1] + h) / 2
    && Math.abs(x + sx * (w / 2 + .3) - o.position[0]) <= o.size[0] / 2 && Math.abs(z + sz * (d / 2 + .3) - o.position[2]) <= o.size[2] / 2);
  // A shower tray is stepped into from its open side, the one farthest from a wall.
  if (f.kind === 'shower') return [...SIDES].sort((a, b) => gap([-b[0], -b[1]]) - gap([-a[0], -a[1]]))[0];
  const possible = f.kind === 'toilet' && w !== d ? SIDES.filter(([sx]) => (sx !== 0) === (w > d)) : SIDES;
  return possible.map(side => ({ side, cost: gap(side) + (faces(side) ? 1 : 0) })).sort((a, b) => a.cost - b.cost)[0].side;
}
/** A fixture's parts in its own frame, its front towards +z, and the turn about y that puts it in the flat. */
export function fixtureParts(f: Fixture, space: ApartmentModel) {
  const [sx, sz] = fixtureFront(f, space), [w, h, d] = f.size;
  return { parts: KINDS[f.kind](sx ? d : w, sx ? w : d, h), turn: Math.atan2(sx, sz) };
}
