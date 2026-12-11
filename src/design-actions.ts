import type { Measurements } from './apartment-model.ts';
import { checkDesign, type DesignCheck } from './design-check.ts';
import type { Design, DesignStatus } from './designs.ts';

// Design mode actions (ADR 0006, #59). Pure: each returns the Designs to write; the caller saves them.

/** The Designs that change when one gets a new status. Choosing one demotes the previous choice to kept. */
export function setStatus(designs: Design[], id: string, status: DesignStatus): Design[] {
  const target = designs.find(d => d.id === id);
  if (!target) throw new Error(`No Design ${id}`);
  if (target.status === status) return [];
  const demoted = status === 'chosen' ? designs.filter(d => d.status === 'chosen' && d.id !== id).map(d => ({ ...d, status: 'kept' as const })) : [];
  return [{ ...target, status }, ...demoted];
}

/** The files to write when the owner saves a layout: it becomes the chosen Design, and the previous choice is kept. */
export function chooseLayout(designs: Design[], layout: Design): [Design, ...Design[]] {
  const chosen: Design = layout.status === 'chosen' ? layout : { ...layout, status: 'chosen' };
  return [chosen, ...designs.filter(d => d.status === 'chosen' && d.id !== layout.id).map(d => ({ ...d, status: 'kept' as const }))];
}

export type MixRecipe = { rooms: Record<string, string>; palette: string };

/**
 * A new Design from each room's pieces in a chosen Design, and the palette and mood palettes of another.
 * It is checked before it can be kept: `check.ok` false means the mix must be refused with `check.rejections`.
 */
export function mixDesigns(designs: Design[], recipe: MixRecipe, space?: Measurements): { design: Design; check: DesignCheck } {
  const byId = (id: string) => designs.find(d => d.id === id) ?? (() => { throw new Error(`No Design ${id}`); })();
  const paletteFrom = byId(recipe.palette), taken = new Set<string>();
  const placements = Object.entries(recipe.rooms).flatMap(([room, source]) => byId(source).placements.filter(p => p.room === room).map(p => {
    let id = p.id;
    for (let n = 2; taken.has(id); n++) id = `${p.id}-${n}`;
    taken.add(id);
    return { ...p, id };
  }));
  if (!Object.keys(recipe.rooms).length) throw new Error('A mix needs at least one room');
  let n = 1;
  while (designs.some(d => d.id === `mix-${n}`)) n++;
  const design: Design = {
    id: `mix-${n}`, name: `Mix ${n}`, status: 'proposed', style: 'mix',
    notes: `Mix: ${Object.entries(recipe.rooms).map(([room, id]) => `${room} from ${id}`).join(', ')}; palette from ${paletteFrom.id}.`,
    palette: { ...paletteFrom.palette }, moods: structuredClone(paletteFrom.moods), placements,
  };
  return { design, check: checkDesign(design, space ? { space } : {}) };
}

export type RoomDiff = { room: string; added: string[]; removed: string[]; moved: string[] };

/**
 * What changes from Design `from` to Design `to`: per room, the catalogue items only `to` has, only `from` has,
 * and those both have but placed or turned differently. Pieces match by item, not id, since ids differ across Designs.
 */
export function diffDesigns(from: Design, to: Design): { palette: (keyof Design['palette'])[]; rooms: RoomDiff[] } {
  const rooms = [...new Set([...from.placements, ...to.placements].map(p => p.room))];
  const diffs = rooms.map(room => {
    const left = from.placements.filter(p => p.room === room), right = to.placements.filter(p => p.room === room);
    const diff: RoomDiff = { room, added: [], removed: [], moved: [] };
    for (const p of right) {
      // Prefer an identical placement, then any unmatched one of the same item.
      const same = (q: typeof p) => Math.hypot(q.position[0] - p.position[0], q.position[1] - p.position[1]) < .05 && q.rotation % 360 === p.rotation % 360;
      const i = left.findIndex(q => q.item === p.item && same(q)), j = i >= 0 ? i : left.findIndex(q => q.item === p.item);
      if (j < 0) diff.added.push(p.item);
      else { if (i < 0) diff.moved.push(p.item); left.splice(j, 1); }
    }
    diff.removed = left.map(p => p.item);
    return diff;
  }).filter(d => d.added.length + d.removed.length + d.moved.length);
  const palette = (Object.keys(to.palette) as (keyof Design['palette'])[]).filter(k => to.palette[k].toLowerCase() !== from.palette[k].toLowerCase());
  return { palette, rooms: diffs };
}
