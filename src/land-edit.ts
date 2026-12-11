import { makeWay } from './auto-move.ts';
import type { Design } from './designs.ts';
import { newProblems, type Snapshot } from './editor-state.ts';
import { followRooms, isOwn, layoutProblems, ownLayout } from './layout-ops.ts';
import { removals, settle } from './settle.ts';
import { restack } from './stacking.ts';

/**
 * Land an edit (ADR 0007): repair the Space, move furniture out of its way, keep furniture edits in the owner's own
 * layout, and say what went, what was refitted or moved, and what is still wrong. Pure; the result is one undo step.
 */
export function landEdit(edited: Snapshot, from: Snapshot, designs: Design[]): { snapshot: Snapshot; notice: string } {
  const notes: (string | null)[] = [];
  let { draft, layout } = edited;
  if (draft !== from.draft) {
    const settled = settle(draft);
    draft = settled.draft;
    notes.push(removals(from.draft, draft), ...settled.changes, ...newProblems(from.draft, draft));
    if (layout) {
      const { layout: cleared, moved } = makeWay(layout, from.draft, draft);
      layout = followRooms(cleared, from.draft, draft);
      if (moved.length) notes.push(`Moved ${moved.join(', ')} out of the way`);
    }
  }
  if (layout) layout = restack(layout, draft); // what stood on something deleted drops to the floor
  if (layout && from.layout && (layout !== from.layout || draft !== from.draft)) {
    const before = new Set(layoutProblems(from.layout, from.draft).map(p => p.message)), kept = layout;
    notes.push(...from.layout.placements.filter(p => !kept.placements.some(k => k.id === p.id)).map(p => `Removed ${p.id}`));
    if (layout !== from.layout && !isOwn(layout)) {
      layout = ownLayout(layout, designs);
      notes.push(`Your furniture edits go to ${layout.name}; ${from.layout.name} stays as it was`);
    }
    notes.push(...layoutProblems(layout, draft).map(p => p.message).filter(m => !before.has(m)).slice(0, 2));
  }
  return { snapshot: { draft, layout }, notice: notes.filter(Boolean).join('. ') };
}
