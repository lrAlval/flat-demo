import type { Catalogue, FurnitureItem } from './designs.ts';

/** The order categories are shown in. */
export const CATEGORIES = ['Work', 'Living', 'Dining', 'Sleep', 'Storage', 'Kitchen', 'Bathroom', 'Cleaning and laundry', 'Entrance', 'Balcony', 'Decor'] as const;
export type Category = typeof CATEGORIES[number];

/** Catalogue pieces by category: those whose name or category has every word of `search`, and only what can stand in for `instead` (shares a use with it). */
export function browse({ items, item }: Catalogue, { search = '', instead }: { search?: string; instead?: string } = {}): { category: Category; items: FurnitureItem[] }[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean), uses = instead ? item(instead).uses : null;
  const found = items.filter(i => i.id !== instead && (!uses || i.uses.some(u => uses.includes(u))) && words.every(w => `${i.name} ${i.category}`.toLowerCase().includes(w)));
  return CATEGORIES.map(category => ({ category, items: found.filter(i => i.category === category) })).filter(group => group.items.length);
}
