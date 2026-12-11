// Furniture models (#104) as plain parts: what each kind of piece is built from at a given size. Pure, so tests can
// measure them; `furniture-model.tsx` draws them. A piece's frame: x along its width, y up from its underside, front towards +z.
export type Vec3 = [number, number, number];
/** `main` takes the piece's own colour from the palette; the rest are materials of their own. */
export type Finish = 'main' | 'panel' | 'fabric' | 'linen' | 'metal' | 'dark' | 'glass' | 'mirror' | 'leaf' | 'glow' | 'ceramic' | 'stone' | 'hollow' | 'weave';
export type Part = {
  shape: 'box' | 'cylinder' | 'sphere'; /** Centre. */ at: Vec3; size: Vec3; finish: Finish;
  /** Edge radius of a box, in metres. */ round?: number; /** Turn about x, y, z, in radians. */ turn?: Vec3; /** Top radius of a cylinder, relative to its base. */ taper?: number;
};
export type Build = (w: number, d: number, h: number) => Part[];

export const box = (finish: Finish, at: Vec3, size: Vec3, round = 0, turn?: Vec3): Part => ({ shape: 'box', at, size, finish, ...(round && { round }), ...(turn && { turn }) });
export const rod = (finish: Finish, at: Vec3, thickness: number, length: number, turn?: Vec3): Part => ({ shape: 'cylinder', at, size: [thickness, length, thickness], finish, ...(turn && { turn }) });
const across: Vec3 = [0, 0, Math.PI / 2];
const each = <T, R>(items: readonly T[], make: (item: T, i: number) => R[]) => items.flatMap(make);
const SIDES = [-1, 1] as const;

// Details keep their real size however large the piece is, so a resized piece never has stretched legs or handles.
const TOP = .03, LEG = .04, BOARD = .02, GAP = .006, HANDLE = .012;

const legs = (w: number, d: number, height: number, finish: Finish = 'metal', inset = LEG / 2 + .01, thickness = LEG) =>
  each(SIDES, sx => SIDES.map(sz => box(finish, [sx * (w / 2 - inset), height / 2, sz * (d / 2 - inset)], [thickness, height, thickness])));
/** `count` doors or drawer fronts side by side on a front at `z`, each with a handle. */
const fronts = (count: number, w: number, bottom: number, height: number, z: number, handle: 'upright' | 'level' = 'upright') => {
  const width = w / count;
  return each(Array.from({ length: count }, (_, i) => -w / 2 + width * (i + .5)), (x, i) => {
    const side = i % 2 ? -1 : 1, long = Math.min(.16, (handle === 'upright' ? height : width) * .5);
    return [box('panel', [x, bottom + height / 2, z - .009], [width - GAP, height - GAP, .018], .003),
      handle === 'upright' ? rod('metal', [x + side * (width / 2 - .035), bottom + height * .55, z + HANDLE / 2], HANDLE, long) : rod('metal', [x, bottom + height / 2, z + HANDLE / 2], HANDLE, long, across)];
  });
};

const desk: Build = (w, d, h) => {
  const deep = d - .08, drawer = Math.min(.38, w * .4);
  return [box('main', [0, h - TOP / 2, 0], [w, TOP, d], .006), ...legs(w, d, h - TOP), box('main', [0, h - .1, -d / 2 + .03], [w - .1, .1, BOARD]),
    box('main', [w / 2 - .07 - drawer / 2, h - TOP - .06, 0], [drawer, .12, deep]), ...fronts(1, drawer, h - TOP - .12, .12, deep / 2 + .012, 'level').map(p => ({ ...p, at: [p.at[0] + w / 2 - .07 - drawer / 2, p.at[1], p.at[2]] as Vec3 }))];
};
const foldingDesk: Build = (w, d, h) => [box('main', [0, h / 2, -d / 2 + .02], [w, h, .04]), box('main', [0, h - TOP / 2, .02], [w, TOP, d - .04], .006),
  // A strut under each end, from the wall panel to the front of the top.
  ...SIDES.map(s => { const run = d - .2, rise = Math.min(.35, h * .5); return box('metal', [s * (w / 2 - .06), h - TOP - rise / 2 - .02, -d / 2 + .05 + run / 2], [.02, Math.hypot(run, rise) - .03, .02], 0, [Math.atan2(run, rise), 0, 0]); })];
const officeChair: Build = (w, d, h) => {
  const seat = Math.min(.48, h * .55), reach = Math.min(w, d) / 2 - .03;
  return [box('fabric', [0, seat - .035, .02], [w - .1, .07, d - .08], .03), box('fabric', [0, (seat + h) / 2 + .04, -d / 2 + .045], [w - .14, h - seat - .08, .06], .028), box('dark', [0, seat + .04, -d / 2 + .02], [.06, .2, .025]),
    rod('metal', [0, seat / 2, 0], .05, seat - .1), ...Array.from({ length: 5 }, (_, i) => i * Math.PI * 2 / 5).flatMap(a => [box('dark', [Math.sin(a) * reach / 2, .075, Math.cos(a) * reach / 2], [.04, .03, reach], 0, [0, a, 0]),
      { shape: 'sphere', at: [Math.sin(a) * reach, .03, Math.cos(a) * reach], size: [.06, .06, .06], finish: 'dark' } as Part]),
    ...each(SIDES, s => [box('dark', [s * (w / 2 - .025), seat + .19, .02], [.05, .025, d * .45], .01), box('dark', [s * (w / 2 - .03), seat + .08, 0], [.025, .2, .04])])];
};
const sofa: Build = (w, d, h) => {
  const arm = .14, foot = .08, seat = Math.min(.43, h * .55), inner = w - arm * 2, count = inner > 1.7 ? 3 : 2, each1 = inner / count;
  return [box('fabric', [0, foot + (seat - .14 - foot) / 2, 0], [w, seat - .14 - foot, d], .02), box('fabric', [0, (foot + h) / 2, -d / 2 + .08], [w, h - foot, .16], .05),
    ...SIDES.map(s => box('fabric', [s * (w / 2 - arm / 2), (foot + h * .75) / 2, .0], [arm, h * .75 - foot, d], .045)),
    ...Array.from({ length: count }, (_, i) => -inner / 2 + each1 * (i + .5)).flatMap(x => [box('fabric', [x, seat - .07, .07], [each1 - .01, .15, d - .18], .045), box('fabric', [x, seat + (h - seat) * .48, -d / 2 + .22], [each1 - .03, (h - seat) * .9, .15], .06, [-.12, 0, 0])]),
    box('linen', [-inner / 2 + .17, seat + (h - seat) * .46, -d / 2 + .37], [.34, (h - seat) * .75, .1], .045, [-.35, .25, 0]), ...legs(w, d, foot, 'dark', .07, .035)];
};
const coffeeTable: Build = (w, d, h) => [box('main', [0, h - TOP / 2, 0], [w, TOP, d], .01), box('main', [0, h * .35, 0], [w - .06, BOARD, d - .06]), ...legs(w, d, h - TOP, 'main'), box('linen', [-w * .2, h * .35 + .03, 0], [.22, .04, .16], .004, [0, .2, 0])];
const roundTable: Build = (w, d, h) => [{ shape: 'cylinder', at: [0, h - TOP / 2, 0], size: [w, TOP, d], finish: 'main' }, rod('main', [0, h / 2, 0], .08, h - .06), { shape: 'cylinder', at: [0, .0125, 0], size: [w * .55, .025, d * .55], finish: 'metal' }];
const table: Build = (w, d, h) => [...SIDES.map(s => box('main', [s * w / 4, h - TOP / 2, 0], [w / 2 - .0015, TOP, d], .006)), ...SIDES.map(s => box('main', [0, h - TOP - .035, s * (d / 2 - .07)], [w - .12, .07, BOARD])), ...legs(w, d, h - TOP, 'main', .04, .055)];
const dropLeafTable: Build = (w, d, h) => [box('main', [0, h - TOP / 2, 0], [w, TOP, d], .006), box('panel', [0, h * .6, d / 2 - .012], [w - .02, h * .72, BOARD], .004), ...legs(w, d - .05, h - TOP, 'main')];
const chair: Build = (w, d, h) => {
  const seat = Math.min(.46, h * .57);
  return [box('main', [0, seat - .02, .01], [w, .04, d - .02], .015), ...SIDES.map(s => box('main', [s * (w / 2 - .025), seat / 2 - .02, d / 2 - .03], [.035, seat - .04, .035])), ...SIDES.map(s => box('main', [s * (w / 2 - .025), h / 2, -d / 2 + .02], [.035, h, .04])),
    ...[.3, .62, .93].map(t => box('main', [0, seat + (h - seat) * t - .02, -d / 2 + .02], [w - .08, .05, .018], .006))];
};
const foldingChair: Build = (w, d, h) => {
  const seat = Math.min(.45, h * .57), run = d - .1, lean = Math.atan2(run, seat), length = Math.hypot(run, seat) - .03;
  return [box('main', [0, seat - .012, .0], [w - .05, .024, d - .04], .008), ...each(SIDES, s => [box('metal', [s * (w / 2 - .01), seat / 2, 0], [.02, length, .02], 0, [lean, 0, 0]), box('metal', [s * (w / 2 - .032), seat / 2, 0], [.02, length, .02], 0, [-lean, 0, 0]),
    box('metal', [s * (w / 2 - .01), (seat + h) / 2 - .02, -d / 2 + .02], [.02, h - seat + .04, .02])]), box('main', [0, h - .08, -d / 2 + .02], [w - .04, .16, .018], .006), box('metal', [0, .01, d / 2 - .01], [w, .02, .02])];
};
const stool: Build = (w, d, h) => [{ shape: 'cylinder', at: [0, h - .02, 0], size: [w, .04, d], finish: 'main' }, ...legs(w * .78, d * .78, h - .04, 'main', .02, .03), ...SIDES.map(s => box('metal', [0, h * .35, s * (d * .39 - .02)], [w * .78 - .06, .018, .018])), ...SIDES.map(s => box('metal', [s * (w * .39 - .02), h * .35, 0], [.018, .018, d * .78 - .06]))];
const shelf: Build = (w, d, h) => {
  const bays = Math.max(2, Math.round(h / .38)), step = (h - BOARD) / bays;
  return [...SIDES.map(s => box('main', [s * (w / 2 - BOARD / 2), h / 2, 0], [BOARD, h, d])), box('panel', [0, h / 2, -d / 2 + .004], [w - BOARD * 2, h, .008]), ...Array.from({ length: bays + 1 }, (_, i) => box('main', [0, BOARD / 2 + i * step, 0], [w - BOARD * 2, BOARD, d])),
    // Books and boxes, so the scale reads.
    ...Array.from({ length: bays }, (_, i) => i).flatMap(i => i % 2 ? [box('linen', [(i % 4 - 2) * w * .1, i * step + BOARD + .09, 0], [w * .4, .18, d * .7], .01)]
      : Array.from({ length: 5 }, (_, b) => box((['dark', 'fabric', 'linen'] as const)[(b + i) % 3], [-w / 2 + .06 + b * .04, i * step + BOARD + .11 - b % 2 * .01, .02], [.032, .22 - b % 2 * .02, d * .6])))];
};
const sideboard: Build = (w, d, h) => [...legs(w, d, .14, 'dark', .06, .03), box('main', [0, (h + .14) / 2, -.016], [w, h - .14, d - .032], .006), ...fronts(Math.max(2, Math.round(w / .4)), w - .03, .16, h - .19, d / 2 - .012)];
const bed = (drawers: boolean): Build => (w, d, h) => {
  const top = Math.min(.5, h * .56), base = top - .2, foot = drawers ? .02 : .12, length = d - .06;
  return [box('main', [0, h / 2, -d / 2 + .025], [w, h, .05], .015), box('main', [0, (foot + base) / 2, .025], [w, base - foot, d - .05], .01), ...legs(w, d, foot, 'dark', .08, .05),
    box('linen', [0, base + .09, .02], [w - .06, .18, length - .02], .05), box('fabric', [0, top - .035, d * .14], [w - .02, .09, d * .68], .04), ...SIDES.map(s => box('linen', [s * w * .24, top + .02, -d / 2 + .25], [w * .42, .12, .34], .05)),
    ...(drawers ? SIDES.map(s => box('panel', [s * (w / 2 - .004), (foot + base) / 2, .1], [.008, base - foot - .04, d * .6])) : [])];
};
const wallBed: Build = (w, d, h) => {
  const deep = Math.min(.45, d), out = d - deep, back = -d / 2 + deep / 2, shown = [...SIDES.map(s => box('main', [s * (w / 2 - .02), h / 2, back], [.04, h, deep])), box('main', [0, h - .02, back], [w, .04, deep]), box('panel', [0, h / 2, -d / 2 + .01], [w, h, .02])];
  if (out < .5) return [...shown, box('panel', [0, h / 2, -d / 2 + deep - .01], [w - .08, h - .08, .02])];
  return [...shown, box('main', [0, .24, .03], [w - .1, .1, d - .06]), box('linen', [0, .38, .03], [w - .12, .18, d - .08], .05), box('fabric', [0, .46, d * .16], [w - .1, .08, d * .6], .04),
    ...SIDES.map(s => box('linen', [s * w * .23, .51, -d / 2 + .3], [w * .4, .12, .34], .05)), ...SIDES.map(s => box('metal', [s * (w / 2 - .1), .095, d / 2 - .06], [.03, .19, .03]))];
};
const wardrobe: Build = (w, d, h) => [box('main', [0, h / 2, -.016], [w, h, d - .032], .004), ...fronts(Math.max(2, Math.round(w / .5)), w - .02, .06, h - .08, d / 2 - .012)];
const slidingWardrobe: Build = (w, d, h) => [box('main', [0, h / 2, -.03], [w, h, d - .06], .004), box('panel', [-w / 4 + .01, h / 2, d / 2 - .045], [w / 2, h - .06, .02]), box('mirror', [w / 4 - .01, h / 2, d / 2 - .02], [w / 2, h - .06, .02]),
  ...SIDES.map(s => box('metal', [0, s > 0 ? h - .015 : .015, d / 2 - .03], [w, .03, .06]))];
/** Kitchen and bathroom cabinets: a low one carries a worktop, a tall one has two rows of doors. */
export const cabinet: Build = (w, d, h) => {
  const count = Math.max(1, Math.round(w / .5)), low = h > .75 && h < 1.2, top = low ? TOP : 0, foot = low ? .08 : .01, body = h - top - foot, front = d / 2 - .012;
  const rows = h > 1.5 ? [[foot, body * .55], [foot + body * .55, body * .45]] : [[foot, body]];
  return [box('main', [0, foot + body / 2, -.016], [w, body, d - .032]), ...(low ? [box('stone', [0, h - TOP / 2, 0], [w, TOP, d], .004)] : []), box('dark', [0, foot / 2, -.03], [w, foot, d - .06]),
    ...rows.flatMap(([bottom, height]) => fronts(count, w, bottom, height, front))];
};
const bedside: Build = (w, d, h) => [box('main', [0, h - .01, 0], [w, BOARD, d], .004), box('main', [0, .01, 0], [w, BOARD, d], .004), ...SIDES.map(s => box('main', [s * (w / 2 - .01), h / 2, 0], [BOARD, h, d])), box('main', [0, h - .17, 0], [w - .04, BOARD, d]), box('panel', [0, h / 2, -d / 2 + .004], [w, h, .008]),
  ...fronts(1, w - .04, h - .16, .14, d / 2 - .012, 'level')];
const balconyTable: Build = (w, d, h) => [box('main', [0, h - .012, 0], [w, .024, d], .006), box('metal', [0, h - .2, -d / 2 + .01], [w - .06, .03, .02]), ...SIDES.map(s => { const run = d - .08, rise = .3; return box('metal', [s * (w / 2 - .05), h - .03 - rise / 2, 0], [.016, Math.hypot(run, rise) - .03, .016], 0, [Math.atan2(run, rise), 0, 0]); }), ...SIDES.map(s => box('metal', [s * (w / 2 - .02), h / 2, -d / 2 + .01], [.02, h, .02]))];
const wallRail: Build = (w, d, h) => [box('main', [0, h - .01, 0], [w, BOARD, d], .004), box('main', [0, h / 2, -d / 2 + .008], [w, h, .016]), rod('metal', [0, .05, -d / 2 + .05], HANDLE, w - .06, across), ...Array.from({ length: 5 }, (_, i) => rod('metal', [(i / 4 - .5) * (w - .2), .1, -d / 2 + .05], .008, .1)),
  ...[-.3, -.12, .06].map((t, i) => ({ shape: 'cylinder', at: [t * w, h - .07, .02], size: [.07, .1, .07], finish: (['ceramic', 'glass', 'dark'] as const)[i] }) as Part)];
const mirrorCabinet: Build = (w, d, h) => [box('main', [0, h / 2, -.006], [w, h, d - .012], .004), ...SIDES.map(s => box('mirror', [s * w / 4, h / 2, d / 2 - .006], [w / 2 - .004, h - .01, .012]))];
const microwave: Build = (w, d, h) => [box('dark', [0, h / 2, -.015], [w, h, d - .03], .01), box('glass', [-w * .13, h / 2, d / 2 - .012], [w * .66, h - .05, .012]), rod('metal', [w * .24, h / 2, d / 2 - .006], HANDLE, h - .08), ...[.3, .55, .8].map(t => box('glow', [w * .38, h * t, d / 2 - .012], [w * .14, .025, .008]))];
const lamp: Build = (w, d, h) => [{ shape: 'cylinder', at: [0, .01, 0], size: [w * .6, .02, d * .6], finish: 'metal' }, rod('metal', [0, h * .35, 0], .014, h * .7), { shape: 'cylinder', at: [0, h - h * .225, 0], size: [w, h * .45, d], finish: 'glow', taper: .65 }];
const plant: Build = (w, d, h) => [{ shape: 'cylinder', at: [0, h * .18, 0], size: [w * .5, h * .36, d * .5], finish: 'ceramic', taper: 1.25 },
  ...([[0, .78, 0, .44], [-.28, .62, .1, .36], [.27, .66, -.1, .38], [.06, .58, .28, .34], [-.05, .64, -.29, .34]] as const).map(([x, y, z, s]): Part => ({ shape: 'sphere', at: [x * w, y * h, z * d], size: [s * w, s * h, s * d], finish: 'leaf' }))];

const mirror: Build = (w, d, h) => [box('metal', [0, h / 2, -.002], [w, h, d - .004], .004), box('mirror', [0, h / 2, d / 2 - .003], [w - .02, h - .02, .006])];
const towelRail: Build = (w, d, h) => [rod('metal', [0, h / 2, d / 2 - .01], .02, w, across), ...SIDES.map(s => box('metal', [s * (w / 2 - .02), h / 2, 0], [.02, .02, d])), box('linen', [-w * .12, h / 2, d / 2 - .01], [w * .5, h, .02], .009)];
const showerScreen: Build = (w, d, h) => [box('glass', [0, h / 2, 0], [w - .03, h, .008]), box('metal', [-w / 2 + .0125, h / 2, 0], [.025, h, d]), box('metal', [0, h - .01, 0], [w, .02, d])];
const laundryBasket: Build = (w, d, h) => [box('linen', [0, h / 2 - .01, 0], [w - .02, h - .02, d - .02], .03), box('main', [0, h - .02, 0], [w, .04, d], .012), ...SIDES.map(s => box('dark', [s * (w / 2 - .004), h * .75, 0], [.008, .03, d * .35]))];
const dryingRack: Build = (w, d, h) => {
  const lean = Math.atan2(d - .04, h), length = Math.hypot(h, d - .04) - .03;
  return [...each(SIDES, s => SIDES.map(t => box('metal', [s * (w / 2 - .01), h / 2, 0], [.02, length, .016], 0, [t * lean, 0, 0]))), ...Array.from({ length: 7 }, (_, i) => rod('metal', [0, h - .02, (i / 6 - .5) * (d - .03)], HANDLE, w, across)),
    ...SIDES.map(s => box('metal', [s * (w / 2 - .01), h - .02, 0], [.016, .016, d])), box('linen', [-w * .18, h - .2, d * .17], [w * .35, .38, .012], .004)];
};
const shoeCabinet: Build = (w, d, h) => { const rows = Math.max(2, Math.round(h / .4)), row = (h - .08) / rows; return [box('main', [0, h / 2, -.016], [w, h, d - .032], .004), ...Array.from({ length: rows }, (_, i) => fronts(1, w - .02, .04 + i * row, row, d / 2 - .012, 'level')).flat()]; };
const coatHooks: Build = (w, d, h) => { const count = Math.max(3, Math.round(w / .15)); return [box('main', [0, h / 2, -d / 2 + .01], [w, h, BOARD], .005), ...Array.from({ length: count }, (_, i) => (i + .5) / count * w - w / 2).flatMap(x => [box('metal', [x, h * .4, 0], [.016, .016, d]), box('metal', [x, h * .4 + .02, d / 2 - .008], [.016, .05, .016])])]; };
const bins: Build = (w, d, h) => SIDES.flatMap((s, i) => [box(i ? 'dark' : 'leaf', [s * w / 4, (h - .05) / 2, 0], [w / 2 - .01, h - .05, d - .02], .015), box('metal', [s * w / 4, h - .025, 0], [w / 2, .05, d], .012)]);

// Decor, after a designer's flat of the same plan: a lattice rug, pendant lamps, lit floating shelves and a floor lamp.
const rug: Build = (w, d, h) => {
  const pile = d - .1, nx = Math.max(2, Math.round(w / .45)), nz = Math.max(2, Math.round(pile / .45)), cw = w / nx, cd = pile / nz, side = Math.hypot(cw, cd) / 2, tilt = Math.atan2(cd, cw);
  // A diamond in every cell, drawn as four bars from the middle of each edge to the next.
  return [box('linen', [0, h / 2, 0], [w, h, pile], .01), ...Array.from({ length: nx * nz }, (_, i) => [-w / 2 + cw * (i % nx + .5), -pile / 2 + cd * (Math.floor(i / nx) + .5)]).flatMap(([x, z]) =>
    each(SIDES, sx => SIDES.map(sz => box('dark', [x + sx * cw / 4, h + .001, z + sz * cd / 4], [side, .002, .018], 0, [0, sx * sz * tilt, 0])))),
  // The fringe at each end.
  ...SIDES.map(s => box('linen', [0, h / 4, s * (d / 2 - .025)], [w - .04, h / 2, .05]))];
};
const pendant: Build = (w, d, h) => {
  const shade = Math.min(.26, h * .5);
  return [rod('dark', [0, (h + shade) / 2, 0], .008, h - shade), { shape: 'cylinder', at: [0, shade / 2, 0], size: [w, shade, d], finish: 'dark', taper: .35 },
    { shape: 'cylinder', at: [0, .025, 0], size: [w * 1.01, .05, d * 1.01], finish: 'metal' }, { shape: 'cylinder', at: [0, .006, 0], size: [w * .9, .012, d * .9], finish: 'glow' }];
};
const floatingShelf: Build = (w, d, h) => [box('main', [0, h / 2, 0], [w, h, d], .004), box('glow', [0, -.004, -d / 2 + .03], [w - .04, .008, .02])];
const floatingConsole: Build = (w, d, h) => [box('main', [0, h / 2, -.01], [w, h, d - .02], .004), ...fronts(Math.max(1, Math.round(w / .6)), w - .02, .02, h - .04, d / 2 - .012, 'level'), box('glow', [0, -.004, 0], [w - .06, .008, .02])];
const floorLamp: Build = (w, d, h) => {
  const apex = h * .62, r = Math.min(w, d) / 2 - .03, tilt = Math.atan2(r, apex), leg = Math.hypot(r, apex), shade = Math.min(.32, h * .2);
  return [box('main', [0, apex / 2, r / 2], [.025, leg, .025], 0, [-tilt, 0, 0]), ...SIDES.map(s => box('main', [s * r / 2, apex / 2, -r / 3], [.025, leg, .025], 0, [0, 0, s * tilt])),
    rod('main', [0, (apex + h - shade) / 2, 0], .022, h - shade - apex), { shape: 'cylinder', at: [0, h - shade / 2, 0], size: [w, shade, d], finish: 'glow', taper: .8 }];
};
// Cushions and throws in a darker weave of the upholstery, so they show on a sofa of the same colour.
const cushion: Build = (w, d, h) => [box('weave', [0, h / 2, 0], [w, h, d], Math.min(w, h, d) * .4), box('linen', [0, h / 2, d / 2 - .004], [w * .55, h * .1, .008])];
const throwBlanket: Build = (w, d, h) => [box('weave', [0, h / 2, 0], [w, h, d], .006), ...SIDES.map(s => box('linen', [0, h / 2, s * (d / 2 - .04)], [w + .002, h + .002, .02]))];
const bench: Build = (w, d, h) => [box('fabric', [0, h - .04, 0], [w, .08, d], .025), box('main', [0, h - .095, 0], [w, .03, d], .004), ...legs(w, d, h - .11, 'dark', .05, .03)];
// An oval top on hairpin legs, like the one in the show flat.
const hairpinTable: Build = (w, d, h) => [{ shape: 'cylinder', at: [0, h - TOP / 2, 0], size: [w, TOP, d], finish: 'main' },
  ...each(SIDES, sx => SIDES.map(sz => box('dark', [sx * w * .28, (h - TOP) / 2, sz * d * .28], [.012, h - TOP, .012], 0, [sz * .12, 0, -sx * .12])))];
// Two folding chairs folded flat and hung side by side on a rail: guest seats that leave the floor free.
const hungChairs: Build = (w, d, h) => [box('metal', [0, h - .02, -d / 2 + .02], [w, .04, .04]), ...each(SIDES, s => {
  const x = s * w / 4, cw = w / 2 - .06;
  return [...SIDES.map(t => box('metal', [x + t * (cw / 2 - .01), (h - .06) / 2, 0], [.02, h - .06, .02])), box('main', [x, h * .45, d / 2 - .012], [cw - .04, h * .4, .024], .006), box('main', [x, h - .2, d / 2 - .012], [cw - .04, .16, .018], .006)];
})];

export const MODELS = {
  desk, foldingDesk, officeChair, sofa, coffeeTable, roundTable, table, dropLeafTable, chair, foldingChair, stool, shelf, sideboard, bed: bed(false), storageBed: bed(true), wallBed,
  wardrobe, slidingWardrobe, cabinet, mirror, towelRail, showerScreen, laundryBasket, dryingRack, shoeCabinet, coatHooks, bins, bedside, balconyTable, wallRail, mirrorCabinet, microwave, lamp, plant,
  rug, pendant, floatingShelf, floatingConsole, floorLamp, cushion, throwBlanket, bench, hairpinTable, hungChairs,
} satisfies Record<string, Build>;
export type ModelKind = keyof typeof MODELS;
/** The parts of a model at a size: width, depth, height. */
export const partsOf = (model: ModelKind, [w, d, h]: readonly number[]): Part[] => MODELS[model](w, d, h);
