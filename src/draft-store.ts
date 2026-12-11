import type { Measurements } from './apartment-model.ts';
import { catalogue, parseDesign, type Design } from './designs.ts';
import type { EditorState, Snapshot } from './editor-state.ts';
import { validateMeasurements } from './validate-measurements.ts';

// The unsaved draft, kept in the browser so closing the tab loses nothing (ADR 0007). Pure except for the storage passed in.
const KEY = 'apartment.draft';
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Keep the draft together with what it started from; a clean editor keeps nothing. Unedited furniture is left out. */
export function keepDraft(store: Store, { saved, savedLayout, draft, layout }: Pick<EditorState, 'saved' | 'savedLayout' | 'draft' | 'layout'>) {
  if (saved === draft && savedLayout === layout) store.removeItem(KEY);
  else store.setItem(KEY, JSON.stringify({ saved, draft, ...(layout !== savedLayout && { savedLayout, layout }) }));
}

/** The kept draft and what to tell the owner, or null. Anything unreadable is dropped with a reason. */
export function keptDraft(store: Store, saved: Measurements, savedLayout: Design | null = null): (Snapshot & { notice: string }) | null {
  const text = store.getItem(KEY);
  if (!text) return null;
  try {
    const kept = JSON.parse(text) as { saved: Measurements; draft: Measurements; savedLayout?: Design; layout?: Design };
    if (validateMeasurements(kept.draft).stats === null) throw new Error('it refers to missing corners');
    const layout = kept.layout ? parseDesign(kept.layout, catalogue) : null, differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
    const changed = differs(kept.saved, saved) || (layout !== null && differs(kept.savedLayout, savedLayout));
    return { draft: kept.draft, layout, notice: changed ? 'Restored your unsaved draft. The saved flat has changed since; saving replaces it.' : 'Restored your unsaved draft' };
  } catch (error) {
    console.warn(`Dropped the kept draft: ${(error as Error).message}`);
    store.removeItem(KEY);
    return null;
  }
}
