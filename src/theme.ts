import { useSyncExternalStore } from 'react';
import { DEFAULT_PALETTE, type Palette } from './twin-contract.ts';

// The interface theme. `light-dark()` in style.css does the colouring; `data-theme` on <html> overrides the system's
// choice, and index.html sets it from storage before the first paint.
export type Theme = 'auto' | 'light' | 'dark';
export const THEMES: Theme[] = ['auto', 'light', 'dark'];
const KEY = 'apartment.theme', CHANGED = 'themechange';

const current = () => (document.documentElement.dataset.theme || 'auto') as Theme;
const isDark = () => current() === 'dark' || (current() === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
function watch(changed: () => void) {
  const system = matchMedia('(prefers-color-scheme: dark)');
  system.addEventListener('change', changed);
  addEventListener(CHANGED, changed);
  return () => { system.removeEventListener('change', changed); removeEventListener(CHANGED, changed); };
}
export const useTheme = () => ({ theme: useSyncExternalStore(watch, current), dark: useSyncExternalStore(watch, isDark) });

export function setTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  dispatchEvent(new Event(CHANGED));
  // Blocked storage only means the choice lasts until the page closes.
  try { localStorage.setItem(KEY, theme); } catch (error) { console.warn('The theme cannot be remembered:', error); }
}

/** The 3D background and light while no mood is on. */
export const studyPalette = (dark: boolean): Palette => dark ? { sky: '#18211e', fill: '#ffffff' } : DEFAULT_PALETTE;
