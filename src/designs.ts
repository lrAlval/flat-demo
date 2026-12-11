import catalogueRaw from '../data/furniture.json' with { type: 'json' };
import programRaw from '../data/program.json' with { type: 'json' };
import { apartment, type Measurements } from './apartment-model.ts';
import type { Category } from './catalogue.ts';
import type { ModelKind } from './furniture-parts.ts';
import { moods } from './moods.ts';
import type { Palette } from './twin-contract.ts';

// Designs (ADR 0006): furniture catalogue, room program and Design files. Parsers are pure and fail loudly;
// whether a Design fits the Space is the checker's job (#57).
export type FurnitureItem = { id: string; name: string; /** Where the catalogue lists it. */ category: Category; /** How it is drawn. */ model: ModelKind; size: [number, number, number]; tags: string[]; uses: string[]; deployedDepth?: number; mount?: number;
  /** Small things can stand on it. */ surface?: boolean; /** Metres from its underside to that surface, when lower than its top, such as a sofa's seat. */ surfaceHeight?: number; /** Soft enough for a seat or mattress, such as a cushion. */ soft?: boolean; /** It stands on a surface when put over one. */ stacks?: boolean; /** Fitted to the flat, which has none today: marked as a proposed addition. */ proposed?: boolean;
  /** Lies flat on the floor: people walk over it and furniture stands on it. */ rug?: boolean; /** Hangs from the ceiling at its mount height, not from a wall. */ hangs?: boolean };
/** `flat`: the use also counts across these rooms, which together need `flat.count` (ADR 0006 amendment, #73). */
export type Requirement = { use: string; count: number; flat?: { count: number; rooms: string[] }; compact?: { rooms: string[]; size: [number, number] }; rule?: string };
/** A fixture face that must stay clear `depth` metres out, e.g. the doors of a built-in wardrobe. `side` is the face's outward x/z direction. */
export type KeepClear = { fixture: string; side: [number, number]; depth: number; rule?: string };
export type Program = Record<string, { required: Requirement[]; optional: Requirement[]; keepClear?: KeepClear[]; rule?: string }>;
export type DesignStatus = 'proposed' | 'kept' | 'rejected' | 'chosen';
export type Placement = { id: string; item: string; room: string; position: [number, number]; rotation: number; focal?: boolean; /** Width, depth and height in metres, when the owner resized the piece. */ size?: [number, number, number]; /** Metres from the floor to its underside, when the owner raised or lowered it; otherwise the catalogue's mount height, or 0. */ height?: number; /** The surface it stands on, `piece:id` or `fixture:id`, whose top sets its height. */ on?: string; /** Nothing moves or changes a locked piece (ADR 0008). */ locked?: boolean };
export type Design = {
  id: string; name: string; status: DesignStatus; style: string; notes: string;
  palette: { dominant: string; secondary: string; accent: string; floor: string; walls: string };
  moods: Record<string, { palette: Palette; ambient: number }>;
  placements: Placement[];
  /** Walls drawn in textured plaster, a darker shade of the wall colour. A wall gone from the Space is ignored. */ featureWalls?: string[];
};

const TAGS = new Set(['multifunctional', 'storage', 'fold-away']), STATUSES = new Set(['proposed', 'kept', 'rejected', 'chosen']);
const HEX = /^#[0-9a-f]{6}$/i;
const positive = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n > 0;

export function createCatalogue(items: FurnitureItem[]) {
  const byId = new Map<string, FurnitureItem>();
  for (const item of items) {
    if (byId.has(item.id)) throw new Error(`Furniture ${item.id}: duplicate id`);
    if (item.size?.length !== 3 || !item.size.every(positive)) throw new Error(`Furniture ${item.id}: size must be three positive metres`);
    const tag = item.tags.find(t => !TAGS.has(t));
    if (tag) throw new Error(`Furniture ${item.id}: unknown tag ${tag}`);
    if (!item.uses.length) throw new Error(`Furniture ${item.id}: needs at least one use`);
    if (item.mount !== undefined && !positive(item.mount)) throw new Error(`Furniture ${item.id}: mount must be a positive height in metres`);
    if (item.surfaceHeight !== undefined && (!item.surface || !positive(item.surfaceHeight) || item.surfaceHeight > item.size[2])) throw new Error(`Furniture ${item.id}: surfaceHeight needs a surface, within its height`);
    if (item.soft && !item.stacks) throw new Error(`Furniture ${item.id}: only a piece that stacks can be soft`);
    if (item.hangs && !item.mount) throw new Error(`Furniture ${item.id}: a hanging piece needs a mount height`);
    byId.set(item.id, item);
  }
  const item = (id: string) => byId.get(id) ?? (() => { throw new Error(`No furniture ${id}`); })();
  return { items, item };
}
export type Catalogue = ReturnType<typeof createCatalogue>;

/** A piece's width, depth as used (folded out where it folds) and height: its own size, or the catalogue's. */
export function pieceSize(p: Pick<Placement, 'item' | 'size'>, catalogue: Catalogue): [number, number, number] {
  const { size: [w, d, h], deployedDepth } = catalogue.item(p.item);
  return p.size ?? [w, deployedDepth ?? d, h];
}

/** How far above the floor a piece starts: where the owner put it, or where its catalogue item hangs. */
export const heightOf = (p: Pick<Placement, 'item' | 'height'>, catalogue: Catalogue) => p.height ?? catalogue.item(p.item).mount ?? 0;

/**
 * The program, checked against the uses the catalogue can meet. Rooms and fixtures the owner has edited out of
 * the Space are left out, so an edited flat still loads (ADR 0007).
 */
export function createProgram(program: Program, catalogue: Catalogue, space: Measurements = apartment.measurements) {
  const uses = new Set(catalogue.items.flatMap(i => i.uses));
  const has = (id: string) => space.rooms.some(r => r.id === id);
  const present: Program = Object.fromEntries(Object.entries(program).filter(([room]) => has(room))
    .map(([room, spec]) => [room, { ...spec, ...(spec.keepClear && { keepClear: spec.keepClear.filter(k => space.fixtures.some(f => f.id === k.fixture)) }) }]));
  for (const [room, spec] of Object.entries(present)) {
    for (const r of [...spec.required, ...spec.optional]) {
      if (!uses.has(r.use)) throw new Error(`Program ${room}: no furniture provides ${r.use}`);
      if (!(Number.isInteger(r.count) && r.count > 0)) throw new Error(`Program ${room}: ${r.use} count must be a positive integer`);
      if (r.flat) {
        if (!(Number.isInteger(r.flat.count) && r.flat.count >= r.count)) throw new Error(`Program ${room}: ${r.use} flat count must be an integer of at least ${r.count}`);
        if (!r.flat.rooms.includes(room)) throw new Error(`Program ${room}: ${r.use} flat rooms must include ${room}`);
      }
    }
  }
  return present;
}

/**
 * A Design file, checked for shape: known items, colours, statuses, a palette for every mood, numeric placements.
 * Rooms are not checked here: a Design whose room was removed in the editor is stale (#57), not malformed.
 */
export function parseDesign(raw: unknown, catalogue: Catalogue, moodIds = moods.records.map(m => m.id)): Design {
  const d = raw as Design, where = `Design ${d?.id ?? '(no id)'}`;
  if (!d?.id || !/^[a-z0-9-]+$/.test(d.id)) throw new Error(`${where}: id must be lowercase letters, digits and dashes`);
  if (!STATUSES.has(d.status)) throw new Error(`${where}: unknown status ${d.status}`);
  for (const [key, value] of Object.entries(d.palette ?? {})) if (!HEX.test(value)) throw new Error(`${where}: palette ${key} must be #rrggbb`);
  for (const key of ['dominant', 'secondary', 'accent', 'floor', 'walls'] as const) if (!d.palette?.[key]) throw new Error(`${where}: palette needs ${key}`);
  if (d.featureWalls !== undefined && !(Array.isArray(d.featureWalls) && d.featureWalls.every((w: unknown) => typeof w === 'string'))) throw new Error(`${where}: featureWalls must be wall ids`);
  for (const mood of moodIds) {
    const m = d.moods?.[mood];
    if (!m) throw new Error(`${where}: no palette for mood ${mood}`);
    if (!HEX.test(m.palette?.sky) || !HEX.test(m.palette?.fill)) throw new Error(`${where}: mood ${mood} palette must be #rrggbb sky and fill`);
    if (!(m.ambient >= 0 && m.ambient <= 1)) throw new Error(`${where}: mood ${mood} ambient must be 0-1`);
  }
  const ids = new Set<string>();
  for (const p of d.placements ?? []) {
    if (ids.has(p.id)) throw new Error(`${where}: duplicate placement ${p.id}`);
    ids.add(p.id);
    catalogue.item(p.item);
    if (p.position?.length !== 2 || !p.position.every(Number.isFinite) || !Number.isFinite(p.rotation))
      throw new Error(`${where}: placement ${p.id} needs a numeric [x, z] position and rotation`);
    if (p.size !== undefined && (p.size?.length !== 3 || !p.size.every(positive))) throw new Error(`${where}: placement ${p.id} size must be three positive metres`);
    if (p.height !== undefined && !(Number.isFinite(p.height) && p.height >= 0)) throw new Error(`${where}: placement ${p.id} height must be 0 or more metres`);
    if (p.on !== undefined && !/^(piece|fixture):./.test(p.on)) throw new Error(`${where}: placement ${p.id} must stand on piece:id or fixture:id`);
    if (p.locked !== undefined && typeof p.locked !== 'boolean') throw new Error(`${where}: placement ${p.id} locked must be true or false`);
  }
  return d;
}

export const catalogue = createCatalogue(catalogueRaw.items as unknown as FurnitureItem[]); // JSON tuples widen; createCatalogue checks.
export const program = createProgram(programRaw.rooms as unknown as Program, catalogue);
