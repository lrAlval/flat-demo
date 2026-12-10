import type { Measurements } from './apartment-model.ts';
import { validateMeasurements } from './validate-measurements.ts';

// The unsaved draft, kept in the browser so closing the tab loses nothing (ADR 0007). Pure except for the storage passed in.
const KEY = 'apartment.draft';
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Keep the draft together with the saved Space it started from; a clean editor keeps nothing. */
export function keepDraft(store: Store, saved: Measurements, draft: Measurements) {
  if (saved === draft) store.removeItem(KEY);
  else store.setItem(KEY, JSON.stringify({ saved, draft }));
}

/** The kept draft and what to tell the owner, or null. Anything unreadable is dropped with a reason. */
export function keptDraft(store: Store, saved: Measurements): { draft: Measurements; notice: string } | null {
  const text = store.getItem(KEY);
  if (!text) return null;
  try {
    const kept = JSON.parse(text) as { saved: Measurements; draft: Measurements };
    if (validateMeasurements(kept.draft).stats === null) throw new Error('it refers to missing corners');
    const changed = JSON.stringify(kept.saved) !== JSON.stringify(saved);
    return { draft: kept.draft, notice: changed ? 'Restored your unsaved draft. The saved flat has changed since; saving replaces it.' : 'Restored your unsaved draft' };
  } catch (error) {
    console.warn(`Dropped the kept draft: ${(error as Error).message}`);
    store.removeItem(KEY);
    return null;
  }
}
