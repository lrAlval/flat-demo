import { createApartmentModel, polygonContains, segmentDistance, type Measurements, type XZ } from './apartment-model.ts';
import { checkDesign, footprint, openingsObstructed, surveyFloor, TOUCH, type DesignCheck, type Floor } from './design-check.ts';
import { catalogue, type Design, type Placement } from './designs.ts';
import { changePiece, pieceOf } from './layout-ops.ts';

// Furniture makes way for walls (ADR 0007): after a Space edit, each piece it hit goes to the nearest free spot. Pure.
/** Metres between spots tried; how much farther a spot may be rather than turn the piece; spots checked in full per piece. */
const STEP = .05, TURN_COST = .5, TRIES = 12;
/** Spots checked in full are at least this far apart, or they would all fail for the same reason. */
const APART = .2;
type Spot = { position: XZ; rotation: number; cost: number };

/** Pieces that don't fit where they stand: outside their room, overlapping, or in the way of a door or window. */
const misfits = ({ rejections, stale }: DesignCheck) =>
  new Set([...stale.map(s => s.id), ...rejections.filter(r => r.rule === 'fit' || r.rule === 'opening').map(r => r.id)]);

/** Move the pieces that fitted `before` and no longer fit `after`. A locked piece, or one with no free spot, stays for the checker to mark; what stands on another goes with it. */
export function makeWay(layout: Design, before: Measurements, after: Measurements): { layout: Design; moved: string[] } {
  const was = checkDesign(layout, { space: before }), fitted = misfits(was), floor = surveyFloor(after), obstructs = openingsObstructed(after);
  const check = (l: Design) => checkDesign(l, { space: after, floor });
  const area = (p: Placement) => { const f = footprint(p, catalogue); return f.w * f.d; };
  const hit = [...misfits(check(layout))].filter(id => !fitted.has(id) && layout.placements.some(p => p.id === id && !p.locked && !p.on))
    .sort((a, b) => area(pieceOf(layout, b)) - area(pieceOf(layout, a)));
  const known = new Set(was.rejections.map(r => r.message)), moved: string[] = [];
  let next = layout;
  for (const id of hit) {
    const misfitting = misfits(check(next));
    if (!misfitting.has(id)) continue; // an earlier move cleared it
    let best: { layout: Design; trouble: number } | null = null;
    const tried: Spot[] = [];
    for (const spot of spotsFor(pieceOf(layout, id), before, after)) {
      if (tried.length === TRIES) break;
      if (tried.some(t => t.rotation === spot.rotation && Math.hypot(t.position[0] - spot.position[0], t.position[1] - spot.position[1]) < APART)) continue;
      const placed = changePiece(next, id, spot, after);
      if (obstructs(footprint(pieceOf(placed, id), catalogue)).length || !isFree(placed, id, floor)) continue;
      tried.push(spot);
      const result = check(placed), now = misfits(result);
      if ([...now].some(other => other === id || !misfitting.has(other))) continue;
      // Anything else the spot breaks, such as a walkway, makes it a worse choice but not an impossible one.
      const trouble = result.rejections.filter(r => !known.has(r.message)).length;
      if (!best || trouble < best.trouble) best = { layout: placed, trouble };
      if (!trouble) break;
    }
    if (best) { next = best.layout; moved.push(id); }
  }
  return { layout: next, moved };
}

/** A quick look before the full check: free floor in one room, with no other piece on it. Mounted pieces may hang over fixtures. */
export function isFree(layout: Design, id: string, { around, centre, room, blocked, fixturesAt }: Floor) {
  const p = pieceOf(layout, id), f = footprint(p, catalogue);
  const others = layout.placements.filter(o => o !== p).map(o => footprint(o, catalogue)).filter(o => !o.item.rug && !f.item.rug && o.mount < f.top && f.mount < o.top); // nothing collides with a rug
  for (const i of around(f)) {
    const q = centre(i);
    if (!f.contains(q, -TOUCH)) continue;
    if (room[i] !== p.room || (blocked[i] && !(f.mount && fixturesAt[i].length)) || others.some(o => o.contains(q, -TOUCH))) return false;
  }
  return true;
}

/** Where a piece could go, nearest first: floor that was its room, or still is. A piece that stood against a wall gets spots against walls. */
function spotsFor(piece: Placement, before: Measurements, after: Measurements): Spot[] {
  const was = createApartmentModel(before), now = createApartmentModel(after), f = footprint(piece, catalogue);
  const homes = [was, now].flatMap(m => m.measurements.rooms.filter(r => r.id === piece.room).map(r => m.polygon(r.polygon)));
  const spot = (position: XZ, rotation: number): Spot[] => {
    const turn = Math.abs(((rotation - piece.rotation) % 360 + 540) % 360 - 180);
    if (turn > 91 || !homes.some(h => polygonContains(h, position))) return [];
    return [{ position, rotation, cost: Math.hypot(position[0] - piece.position[0], position[1] - piece.position[1]) + (turn > 1 ? TURN_COST : 0) }];
  };
  const back = f.at(0, -f.d / 2);
  const backed = before.walls.some(w => { const { a, b } = was.wallAxis(w); return segmentDistance(back, a, b) < w.thickness / 2 + .1; });
  const spots = backed
    ? after.walls.flatMap(w => {
      const axis = now.wallAxis(w), steps = Math.floor(axis.length / STEP), out = w.thickness / 2 + f.d / 2 + .01;
      return [1, -1].flatMap(side => {
        const n: XZ = [-Math.sin(axis.angle) * side, Math.cos(axis.angle) * side], rotation = Math.round(Math.atan2(-n[0], n[1]) * 180 / Math.PI);
        return Array.from({ length: steps + 1 }, (_, i) => axis.at(i * STEP)).flatMap(([x, z]) => spot([x + n[0] * out, z + n[1] * out], rotation));
      });
    })
    : [piece.rotation, piece.rotation + 90].flatMap(rotation => {
      const xs = homes.flat().map(p => p[0] - piece.position[0]), zs = homes.flat().map(p => p[1] - piece.position[1]);
      const steps = (by: number[]) => { const from = Math.floor(Math.min(...by) / STEP), to = Math.ceil(Math.max(...by) / STEP); return Array.from({ length: to - from + 1 }, (_, i) => (from + i) * STEP); };
      return steps(xs).flatMap(dx => steps(zs).flatMap(dz => spot([piece.position[0] + dx, piece.position[1] + dz], rotation)));
    });
  return spots.sort((a, b) => a.cost - b.cost);
}
