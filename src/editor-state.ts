import { createApartmentModel, polygonArea, type Measurements, type XZ } from './apartment-model.ts';
import { joinAt, verticesOf } from './plan-graph.ts';
import { refit } from './settle.ts';
import { validateMeasurements } from './validate-measurements.ts';

// Editor state for the structure editor (ADR 0005): the draft Space and the single selection.
// Pure: components render it and send events. Undo history holds whole drafts; the Space is small.
export type ItemKind = 'vertex' | 'wall' | 'opening' | 'room' | 'soffit';
export type Selection = { kind: ItemKind; id: string } | null;
/** A message over the plan. `undoable`: it reports the last edit, so it can offer Undo. */
export type Notice = { text: string; undoable: boolean };
/** `saved` is the Space on disk; the draft is unsaved while it differs. */
export type EditorState = {
  saved: Measurements; draft: Measurements; selection: Selection; notice: Notice | null;
  past: Measurements[]; future: Measurements[];
};
export type EditorEvent =
  | { type: 'SELECT'; selection: Selection }
  /** Show a draft without recording it: drag previews. */
  | { type: 'SET_DRAFT'; draft: Measurements }
  | { type: 'NOTIFY'; notice: Notice | null }
  /** Record an edit; `from` is the draft it started from (a drag's start), default the current draft. */
  | { type: 'COMMIT'; draft: Measurements; from?: Measurements; notice?: string | null }
  | { type: 'UNDO' } | { type: 'REDO' }
  /** The draft was written to disk and is the new baseline. */
  | { type: 'SAVED'; draft: Measurements };

/** The editor on the saved Space, or on a draft kept from an earlier visit, which undo can still take back. */
export const initialEditor = (data: Measurements, kept: { draft: Measurements; notice: string } | null = null): EditorState => {
  const saved = structuredClone(data), base = { saved, draft: saved, selection: null, notice: null, past: [], future: [] };
  return kept ? { ...base, draft: kept.draft, past: [saved], notice: { text: kept.notice, undoable: true } } : base;
};
export const isDirty = (state: EditorState) => state.draft !== state.saved;

const stillThere = (draft: Measurements, selection: Selection) => selection && findItem(draft, selection.id) ? selection : null;

export function reduceEditor(state: EditorState, event: EditorEvent): EditorState {
  switch (event.type) {
    case 'SELECT':
      if (event.selection && !findItem(state.draft, event.selection.id)) throw new Error(`No ${event.selection.kind} ${event.selection.id}`);
      return { ...state, selection: event.selection };
    case 'SET_DRAFT':
      return { ...state, draft: event.draft, notice: null };
    case 'NOTIFY':
      return { ...state, notice: event.notice };
    case 'COMMIT':
      return { ...state, draft: event.draft, notice: event.notice ? { text: event.notice, undoable: true } : null,
        selection: stillThere(event.draft, state.selection), past: [...state.past, event.from ?? state.draft], future: [] };
    case 'UNDO': case 'REDO': {
      const [from, to] = event.type === 'UNDO' ? ['past', 'future'] as const : ['future', 'past'] as const;
      const stack = state[from];
      if (!stack.length) return state;
      const draft = stack[stack.length - 1];
      return { ...state, draft, notice: null, [from]: stack.slice(0, -1), [to]: [...state[to], state.draft],
        selection: stillThere(draft, state.selection) };
    }
    case 'SAVED':
      return { ...state, saved: event.draft, draft: event.draft, notice: null };
  }
}

/** The item an id names, for status-strip messages; null for ids that are not structure (devices, 'perimeter'). */
export function findItem(data: Measurements, id: string): Selection {
  if (id in data.vertices) return { kind: 'vertex', id };
  const lists: [ItemKind, { id: string }[]][] = [['wall', data.walls], ['opening', data.openings], ['room', data.rooms], ['soffit', data.soffits]];
  for (const [kind, items] of lists) if (items.some(item => item.id === id)) return { kind, id };
  return null;
}

/** One inspector row: a value in metres with its provenance. Derived values cannot be edited. */
export type Field = { key: string; label: string; value: number; unit: 'm' | 'm²'; status: string; source: string; derived?: boolean };

/** Title and fields the inspector shows for a selection. */
export function inspectorFields(data: Measurements, selection: Selection): { title: string; fields: Field[] } | null {
  if (!selection) return null;
  const model = createApartmentModel(data);
  const prov = data.provenance as Record<string, string>;
  const source = (status: string, own?: string) => own ?? prov[status] ?? 'No source recorded';
  const field = (key: string, label: string, value: number, status: string, own?: string, extra: Partial<Field> = {}): Field =>
    ({ key, label, value, unit: 'm', status, source: source(status, own), ...extra });
  const { kind, id } = selection;
  if (kind === 'vertex') {
    const [x, z] = model.point(id);
    return { title: `Vertex ${id}`, fields: [field('x', 'X', x, 'estimated'), field('z', 'Z', z, 'estimated')] };
  }
  if (kind === 'wall') {
    const w = data.walls.find(w => w.id === id)!;
    return { title: `Wall ${w.a}–${w.b}`, fields: [
      field('length', 'Length', model.wallAxis(w).length, w.status, undefined, { derived: true }),
      field('thickness', 'Thickness', w.thickness, w.status),
      field('height', 'Height', w.height, w.status, undefined, { derived: Boolean(w.heightRooms) })] };
  }
  if (kind === 'opening') {
    const o = data.openings.find(o => o.id === id)!;
    return { title: `${o.type === 'door' ? 'Door' : 'Window'} ${o.id}`, fields: [
      field('offset', 'Offset', o.offset, o.status), field('width', 'Width', o.width, o.status),
      field('sill', 'Sill', o.sill, o.status), field('height', 'Height', o.height, o.status)] };
  }
  if (kind === 'room') {
    const r = data.rooms.find(r => r.id === id)!;
    return { title: r.name, fields: [
      field('ceiling', 'Ceiling', r.ceiling.height, r.ceiling.status, r.ceiling.source),
      field('area', 'Area', polygonArea(model.polygon(r.polygon)), r.status, undefined, { derived: true, unit: 'm²' })] };
  }
  const s = data.soffits.find(s => s.id === id)!;
  return { title: `Soffit ${s.id}`, fields: [field('depth', 'Depth', s.depth, s.status, s.source), field('underside', 'Underside', s.underside, s.status, s.source)] };
}

// Drag rules (ADR 0002, 0007): a 1 cm grid, vertex snap, Shift for 15° steps, Alt for a free move.
/** SNAP is the default snap distance in metres; the plan passes one measured on screen, at most MAX_SNAP. */
export const GRID = .01, SNAP = .02, MAX_SNAP = .12;
const toGrid = (n: number) => Number((Math.round(n / GRID + 1e-9) * GRID).toFixed(2));

/**
 * The draft after moving `ids` by `delta` from `start`: one vertex, or every vertex on a wall.
 * Walls and outlines passing through a moving corner get a corner there, so they follow. Openings and soffits are refitted.
 */
export function dragVertices(start: Measurements, ids: string[], delta: XZ, { free = false, angle = false, snap = SNAP } = {}) {
  let [dx, dz] = delta;
  if (angle) {
    const step = Math.PI / 12, length = Math.hypot(dx, dz), a = Math.round(Math.atan2(dz, dx) / step) * step;
    [dx, dz] = [length * Math.cos(a), length * Math.sin(a)];
  }
  if (!free) [dx, dz] = [toGrid(dx), toGrid(dz)];
  const draft = structuredClone(start), vertices = verticesOf(draft), moves = (id: string) => ids.includes(id);
  for (const v of Object.keys(vertices)) joinAt(draft, v, (a, b) => (moves(v) || moves(a) || moves(b)) && !(moves(v) && moves(a) && moves(b)));
  let snapTo: string | null = null;
  for (const id of ids) {
    const [x, z] = vertices[id];
    vertices[id] = free ? [x + dx, z + dz] : [toGrid(x + dx), toGrid(z + dz)];
  }
  if (!free && ids.length === 1) {
    const [x, z] = vertices[ids[0]];
    const distance = (v: number[]) => Math.hypot(v[0] - x, v[1] - z);
    const near = Object.entries(vertices).filter(([id, v]) => id !== ids[0] && distance(v) <= snap + 1e-9).sort((a, b) => distance(a[1]) - distance(b[1]))[0];
    if (near) { vertices[ids[0]] = [...near[1]]; snapTo = near[0]; }
  }
  return { draft: refit(draft).draft, snapTo };
}

/** The blocking errors an edit adds to the Space it started from. They are shown, never a reason to refuse it (ADR 0007). */
export function newProblems(start: Measurements, draft: Measurements): string[] {
  const before = new Set(validateMeasurements(start).errors.map(f => f.message));
  return validateMeasurements(draft).errors.map(f => f.message).filter(m => !before.has(m));
}

/** The draft with one inspector field set, rounded to 1 cm and marked `edited` (ADR 0004). */
export function editField(draft: Measurements, selection: NonNullable<Selection>, key: string, value: number): Measurements {
  const v = toGrid(value), { kind, id } = selection;
  if (kind === 'vertex') {
    const [x, z] = (draft.vertices as Record<string, number[]>)[id];
    return dragVertices(draft, [id], key === 'x' ? [v - x, 0] : [0, v - z], { free: true }).draft;
  }
  const next = structuredClone(draft);
  const lists = { wall: next.walls, opening: next.openings, room: next.rooms, soffit: next.soffits };
  const item = (lists[kind] as { id: string }[]).find(i => i.id === id) as unknown as Record<string, unknown> & { status: string };
  if (kind === 'room' && key === 'ceiling') {
    const ceiling = item.ceiling as { height: number; status: string };
    ceiling.height = v; ceiling.status = 'edited';
    // Walls take their height from their rooms' ceilings, so they follow the edit.
    for (const w of next.walls) if (w.heightRooms?.includes(id))
      w.height = Math.max(...w.heightRooms.map(r => next.rooms.find(room => room.id === r)!.ceiling.height));
  } else {
    if (typeof item[key] !== 'number') throw new Error(`${kind} ${id} has no editable ${key}`);
    item[key] = v; item.status = 'edited';
  }
  return next;
}
