import type { Measurements, XZ } from './apartment-model.ts';
import { catalogue, heightOf, pieceSize, type Catalogue, type Design, type FurnitureItem, type Placement } from './designs.ts';

// Small things stand on other things (#103): a lamp on a nightstand, a microwave on the counter. Pure.
// A placement's `on` names what carries it and its `height` is that surface's top; these functions keep the two in step.
type Fixture = Measurements['fixtures'][number];
export type Surface = { ref: string; top: number; contains(p: XZ): boolean; /** A seat or mattress: it carries only soft things, such as cushions. */ soft?: boolean };
/** Whether a surface can carry this item. */
export const carries = (s: Surface, item: Pick<FurnitureItem, 'soft'>) => !s.soft || !!item.soft;

/** Counters, worktops, low built-ins and the shower tray, for its screen: standing on the floor, with a top within reach. */
const REACHABLE = 1.2, KINDS = new Set(['cabinet', 'washer', 'shower']);
export const fixtureRef = (id: string) => `fixture:${id}`;
const pieceRef = (id: string) => `piece:${id}`;

const fixtureSurface = ({ id, kind, position: [x, y, z], size: [w, h, d] }: Fixture): Surface | null =>
  KINDS.has(kind) && y - h / 2 < .05 && y + h / 2 <= REACHABLE
    ? { ref: fixtureRef(id), top: y + h / 2, contains: p => Math.abs(p[0] - x) <= w / 2 && Math.abs(p[1] - z) <= d / 2 } : null;

/** A world point in a piece's own frame: along its width, and towards its front. */
function within({ position: [x, z], rotation }: Pick<Placement, 'position' | 'rotation'>, p: XZ): XZ {
  const r = rotation * Math.PI / 180, dx = p[0] - x, dz = p[1] - z;
  return [dx * Math.cos(r) + dz * Math.sin(r), dz * Math.cos(r) - dx * Math.sin(r)];
}
function pieceSurface(p: Placement, catalogue: Catalogue): Surface | null {
  if (!catalogue.item(p.item).surface) return null;
  const [w, d, h] = pieceSize(p, catalogue), { surfaceHeight } = catalogue.item(p.item);
  return { ref: pieceRef(p.id), top: heightOf(p, catalogue) + Math.min(surfaceHeight ?? h, h), ...(surfaceHeight !== undefined && { soft: true }), contains: at => { const [u, v] = within(p, at); return Math.abs(u) <= w / 2 && Math.abs(v) <= d / 2; } };
}
export const surfacesOf = (layout: Pick<Design, 'placements'>, space: Measurements, from: Catalogue = catalogue): Surface[] =>
  [...space.fixtures.map(fixtureSurface), ...layout.placements.map(p => pieceSurface(p, from))].filter(s => s !== null);

const replace = (layout: Design, change: (p: Placement) => Placement): Design => {
  const placements = layout.placements.map(change);
  return placements.some((p, i) => p !== layout.placements[i]) ? { ...layout, placements } : layout;
};
const grounded = ({ on: _, height: __, ...p }: Placement): Placement => p;
const standing = (p: Placement, { ref, top }: Surface): Placement => {
  const height = Number(top.toFixed(3));
  return p.on === ref && p.height === height ? p : { ...p, on: ref, height };
};

/** Put one piece on the highest surface under its middle, or back on the floor. Pieces that don't stack are left alone. */
export function settleOn(layout: Design, id: string, space: Measurements): Design {
  return replace(layout, p => {
    const item = catalogue.item(p.item);
    if (p.id !== id || !item.stacks) return p;
    const under = surfacesOf(layout, space).filter(s => carries(s, item) && s.contains(p.position)).sort((a, b) => b.top - a.top)[0];
    return under ? standing(p, under) : p.on ? grounded(p) : p;
  });
}

/** What stands on a piece goes where the piece goes, turning with it. */
export function carry(layout: Design, before: Placement, after: Placement): Design {
  const r = after.rotation * Math.PI / 180;
  return replace(layout, p => {
    if (p.on !== pieceRef(before.id)) return p;
    const [u, v] = within(before, p.position), mm = (n: number) => Number(n.toFixed(3));
    return { ...p, room: after.room, rotation: ((p.rotation + after.rotation - before.rotation) % 360 + 360) % 360,
      position: [mm(after.position[0] + u * Math.cos(r) - v * Math.sin(r)), mm(after.position[1] + u * Math.sin(r) + v * Math.cos(r))] };
  });
}

/** What stands on a fixture moves along with it. */
export function carryOnFixture(layout: Design, before: Fixture, after: Fixture): Design {
  const dx = after.position[0] - before.position[0], dz = after.position[2] - before.position[2];
  if (!dx && !dz) return layout;
  return replace(layout, p => p.on === fixtureRef(before.id)
    ? { ...p, room: after.room, position: [Number((p.position[0] + dx).toFixed(3)), Number((p.position[1] + dz).toFixed(3))] } : p);
}

/** After any edit: what lost its surface drops to the floor, and what kept it stands at its top. */
export function restack(layout: Design, space: Measurements): Design {
  if (!layout.placements.some(p => p.on)) return layout;
  const surfaces = surfacesOf(layout, space);
  return replace(layout, p => {
    if (!p.on) return p;
    const surface = surfaces.find(s => s.ref === p.on && s.contains(p.position));
    return surface ? standing(p, surface) : grounded(p);
  });
}
