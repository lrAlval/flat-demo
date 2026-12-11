import { segmentDistance, type Measurements, type XZ } from './apartment-model.ts';
import { stopsOn, verticesOf } from './plan-graph.ts';

// Where a pointer lands on the plan (ADR 0002, 0007): a corner, else a wall, else the 1 cm grid. Pure.
export type SnapOptions = { /** Snap distance in metres. */ snap: number; /** Alt: no snapping. */ free?: boolean; /** Shift: 15° steps from `from`. */ angle?: boolean };
/** `onto` is the corner or wall the point landed on. */
export type Snapped = { at: XZ; onto: string | null };

export const GRID = .01;
/** Snap distance on screen, in pixels (ADR 0007). */
export const SNAP_PIXELS = 10;
export const toGrid = (n: number) => Number((Math.round(n / GRID + 1e-9) * GRID).toFixed(2));
const exact = (n: number) => Number(n.toFixed(6));
const STEP = Math.PI / 12;

/** The nearest point to `p` on the segment a-b. */
function project(p: XZ, a: XZ, b: XZ): XZ {
  const d = [b[0] - a[0], b[1] - a[1]], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2)));
  return [a[0] + d[0] * t, a[1] + d[1] * t];
}
/** Where the line through `from` and `p` meets the segment a-b, or null. */
function meet(from: XZ, p: XZ, a: XZ, b: XZ): XZ | null {
  const r = [p[0] - from[0], p[1] - from[1]], s = [b[0] - a[0], b[1] - a[1]], k = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(k) < 1e-9) return null;
  const u = ((a[0] - from[0]) * r[1] - (a[1] - from[1]) * r[0]) / k;
  return u < 0 || u > 1 ? null : [a[0] + s[0] * u, a[1] + s[1] * u];
}

/**
 * Snap `p`, the end of something that starts at `from` (if any). Within reach it lines up with `from`'s axes first,
 * then takes a corner, then a wall, keeping its direction. `skip` names corners that are moving and can't be targets.
 */
export function snapPoint(draft: Measurements, p: XZ, { snap, free = false, angle = false }: SnapOptions, from: XZ | null = null, skip: string[] = []): Snapped {
  if (free) return { at: [exact(p[0]), exact(p[1])], onto: null };
  const vertices = verticesOf(draft);
  const corner = (q: XZ) => Object.entries(vertices).map(([id, v]) => ({ id, at: v as XZ, far: Math.hypot(v[0] - q[0], v[1] - q[1]) }))
    .filter(c => !skip.includes(c.id) && c.far <= snap + 1e-9).sort((a, b) => a.far - b.far)[0];
  let q = p, straight = false;
  if (from && angle) {
    const length = toGrid(Math.hypot(p[0] - from[0], p[1] - from[1])), a = Math.round(Math.atan2(p[1] - from[1], p[0] - from[0]) / STEP) * STEP;
    q = [from[0] + length * Math.cos(a), from[1] + length * Math.sin(a)]; straight = true;
  } else {
    const near = corner(p);
    if (near) return { at: [near.at[0], near.at[1]], onto: near.id };
    if (from) {
      const [dx, dz] = [Math.abs(p[0] - from[0]), Math.abs(p[1] - from[1])];
      if (Math.min(dx, dz) <= snap && Math.max(dx, dz) > snap) { q = dx < dz ? [from[0], toGrid(p[1])] : [toGrid(p[0]), from[1]]; straight = true; }
    }
  }
  const walls = draft.walls.filter(w => !stopsOn(draft, w).some(id => skip.includes(id))).map(w => {
    const [a, b] = [vertices[w.a] as XZ, vertices[w.b] as XZ], at = straight && from ? meet(from, q, a, b) : project(q, a, b);
    return { id: w.id, at, far: at && segmentDistance(q, a, b) <= snap ? Math.hypot(at[0] - q[0], at[1] - q[1]) : Infinity };
  }).filter(w => w.far <= snap * 2).sort((a, b) => a.far - b.far);
  if (walls[0]) {
    const at = walls[0].at!, end = corner(at);
    // A corner a hair away from the meeting point is what the owner means.
    return end && end.far < GRID ? { at: [end.at[0], end.at[1]], onto: end.id } : { at: [exact(at[0]), exact(at[1])], onto: walls[0].id };
  }
  return { at: straight ? [exact(q[0]), exact(q[1])] : [toGrid(q[0]), toGrid(q[1])], onto: null };
}

export type Box = { min: XZ; max: XZ };
/** Something to line up with: the line x = at (axis 0) or z = at (axis 1), along the edge or through the centre of `box`. */
export type Line = { axis: 0 | 1; at: number; centre: boolean; box: Box };
/**
 * Move a box centred at `at` flush against the nearest boxes beside it, or in line with an edge (edges) or a centre
 * (centres), each axis on its own, within `snap` metres. The nearest wins; standing flush wins a tie.
 */
export function snapBox(at: XZ, half: XZ, boxes: Box[], snap: number, lines: Line[] = []): XZ {
  const out: XZ = [at[0], at[1]];
  for (const [axis, other] of [[0, 1], [1, 0]] as const) {
    let best = snap + 1e-9;
    const reach = (target: number) => {
      const by = Math.abs(target - at[axis]);
      if (by < best - 1e-9) { best = by; out[axis] = exact(target); }
    };
    for (const box of boxes) {
      // Only what stands beside the box counts, not something further along the wall.
      if (box.max[other] <= at[other] - half[other] || box.min[other] >= at[other] + half[other]) continue;
      reach(box.max[axis] + half[axis]);
      reach(box.min[axis] - half[axis]);
    }
    for (const line of lines) if (line.axis === axis) {
      if (line.centre) reach(line.at);
      else { reach(line.at + half[axis]); reach(line.at - half[axis]); }
    }
  }
  return out;
}
