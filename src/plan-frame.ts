import type { XZ } from './apartment-model.ts';

// The part of the Space the plan editor shows, in metres (ADR 0007). Pure.
export type Frame = { x: number; z: number; width: number; depth: number };

/** Narrowest and widest the plan zooms to, in metres across. */
const MIN_WIDTH = .5, MAX_WIDTH = 40;
export const ZOOM_STEP = 1.25;

/** The frame around some points with a margin on every side. */
export function frameAround(points: number[][], margin: number): Frame {
  if (!points.length) throw new Error('A frame needs at least one point');
  const xs = points.map(p => p[0]), zs = points.map(p => p[1]), x = Math.min(...xs) - margin, z = Math.min(...zs) - margin;
  return { x, z, width: Math.max(...xs) + margin - x, depth: Math.max(...zs) + margin - z };
}

/** Zoom by `factor` (above 1 enlarges), keeping the world point `at` where it is on screen. */
export function zoomAt(frame: Frame, at: XZ, factor: number): Frame {
  const width = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, frame.width / factor)), k = width / frame.width;
  return { x: at[0] - (at[0] - frame.x) * k, z: at[1] - (at[1] - frame.z) * k, width, depth: frame.depth * k };
}
export const panBy = (frame: Frame, [dx, dz]: XZ): Frame => ({ ...frame, x: frame.x + dx, z: frame.z + dz });
export const centreOf = (frame: Frame): XZ => [frame.x + frame.width / 2, frame.z + frame.depth / 2];
