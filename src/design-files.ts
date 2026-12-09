import { catalogue, parseDesign, type Design } from './designs';

// The Design files bundled with the app (Vite only; node tests read data/designs/ directly).
const files = import.meta.glob('../data/designs/*.json', { eager: true, import: 'default' });
export const designs: Design[] = Object.values(files).map(raw => parseDesign(raw, catalogue));
/** The Design Live shows: the one marked `chosen`, if any. */
export const chosenDesign = designs.find(d => d.status === 'chosen') ?? null;
