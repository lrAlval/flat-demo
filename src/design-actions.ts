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
