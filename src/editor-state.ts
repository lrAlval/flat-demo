import { createApartmentModel, polygonArea, type Measurements, type XZ } from './apartment-model.ts';
import { catalogue, heightOf, pieceSize, type Design } from './designs.ts';
import { joinAt, verticesOf } from './plan-graph.ts';
import { snapPoint, toGrid } from './plan-snap.ts';
import { refit } from './settle.ts';
import { validateMeasurements } from './validate-measurements.ts';

// Editor state (ADR 0005, 0007): the draft Space, the layout furnishing it, and the single selection.
// Pure: components render it and send events. Undo history holds whole drafts; the Space is small.
export type ItemKind = 'vertex' | 'wall' | 'opening' | 'room' | 'soffit' | 'fixture' | 'piece';
export type Selection = { kind: ItemKind; id: string } | null;
/** A message over the plan. `undoable`: it reports the last edit, so it can offer Undo. */
export type Notice = { text: string; undoable: boolean };
/** What one undo step holds: the draft Space, and the Design whose furniture stands in it. */
export type Snapshot = { draft: Measurements; layout: Design | null };
/** `saved` and `savedLayout` are what is on disk; the draft is unsaved while it differs. */
export type EditorState = Snapshot & {
  saved: Measurements; savedLayout: Design | null; selection: Selection; notice: Notice | null;
  past: Snapshot[]; future: Snapshot[];
};
export type EditorEvent =
  | { type: 'SELECT'; selection: Selection }
  /** Show a draft without recording it: drag previews. */
  | ({ type: 'SET_DRAFT' } & Partial<Snapshot>)
  | { type: 'NOTIFY'; notice: Notice | null }
  /** Record an edit; `from` is the snapshot it started from (a drag's start), default the current one. */
  | ({ type: 'COMMIT'; from?: Snapshot; notice?: string | null } & Partial<Snapshot>)
  | { type: 'UNDO' } | { type: 'REDO' }
  /** These were written to disk and are the new baseline. */
  | ({ type: 'SAVED' } & Partial<Snapshot>)
  /** Another Design was chosen: furnish the flat with it. Unsaved furniture edits stay. */
  | { type: 'ADOPT_LAYOUT'; layout: Design | null };

/** The editor on the saved Space, or on a draft kept from an earlier visit, which undo can still take back. */
export const initialEditor = (data: Measurements, layout: Design | null = null, kept: (Snapshot & { notice: string }) | null = null): EditorState => {
  const saved = structuredClone(data), base = { saved, savedLayout: layout, draft: saved, layout, selection: null, notice: null, past: [], future: [] };
  return kept ? { ...base, draft: kept.draft, layout: kept.layout ?? layout, past: [{ draft: saved, layout }], notice: { text: kept.notice, undoable: true } } : base;
};
export const isDirty = (state: EditorState) => state.draft !== state.saved || state.layout !== state.savedLayout;

const stillThere = ({ draft, layout }: Snapshot, selection: Selection) => {
  if (!selection) return null;
  const { kind, id } = selection;
  if (kind === 'vertex') return id in draft.vertices ? selection : null;
  const items: Record<Exclude<ItemKind, 'vertex'>, { id: string }[]> = { wall: draft.walls, opening: draft.openings, room: draft.rooms, soffit: draft.soffits, fixture: draft.fixtures, piece: layout?.placements ?? [] };
  return items[kind].some(item => item.id === id) ? selection : null;
};

export function reduceEditor(state: EditorState, event: EditorEvent): EditorState {
  const now: Snapshot = { draft: state.draft, layout: state.layout };
  const changed = ({ draft = now.draft, layout = now.layout }: Partial<Snapshot>): Snapshot => ({ draft, layout });
  switch (event.type) {
    case 'SELECT':
      if (event.selection && !stillThere(now, event.selection)) throw new Error(`No ${event.selection.kind} ${event.selection.id}`);
      return { ...state, selection: event.selection };
    case 'SET_DRAFT':
      return { ...state, ...changed(event), notice: null };
    case 'NOTIFY':
      return { ...state, notice: event.notice };
    case 'COMMIT':
      return { ...state, ...changed(event), notice: event.notice ? { text: event.notice, undoable: true } : null,
        selection: stillThere(changed(event), state.selection), past: [...state.past, event.from ?? now], future: [] };
    case 'UNDO': case 'REDO': {
      const [from, to] = event.type === 'UNDO' ? ['past', 'future'] as const : ['future', 'past'] as const;
      const stack = state[from];
      if (!stack.length) return state;
      const target = stack[stack.length - 1];
      return { ...state, ...target, notice: null, [from]: stack.slice(0, -1), [to]: [...state[to], now], selection: stillThere(target, state.selection) };
    }
    case 'SAVED':
      // Edits made while the save ran stay in the draft. The saved layout may differ in status alone, so it takes the draft's place.
      return { ...state, saved: event.draft ?? state.saved, savedLayout: event.layout ?? state.savedLayout, notice: null,
        layout: event.layout && state.layout?.placements === event.layout.placements ? event.layout : state.layout };
    case 'ADOPT_LAYOUT': {
      if (state.layout !== state.savedLayout || state.savedLayout === event.layout) return state;
      const { layout } = event, refurnish = (s: Snapshot) => ({ ...s, layout });
      return { ...state, layout, savedLayout: layout, selection: stillThere({ draft: state.draft, layout }, state.selection), past: state.past.map(refurnish), future: state.future.map(refurnish) };
    }
  }
}

/** The item an id names, for status-strip messages; null for ids that are not structure (devices, 'perimeter'). */
export function findItem(data: Measurements, id: string): Selection {
  if (id in data.vertices) return { kind: 'vertex', id };
  const lists: [ItemKind, { id: string }[]][] = [['wall', data.walls], ['opening', data.openings], ['room', data.rooms], ['soffit', data.soffits], ['fixture', data.fixtures]];
  for (const [kind, items] of lists) if (items.some(item => item.id === id)) return { kind, id };
  return null;
}

/** One inspector row: a value in metres with its provenance. Derived values cannot be edited. */
export type Field = { key: string; label: string; value: number; unit: 'm' | 'm²' | '°'; status: string; source: string; derived?: boolean };

/** Title and fields the inspector shows for a selection. */
export function inspectorFields(data: Measurements, selection: Selection, layout: Design | null = null): { title: string; fields: Field[] } | null {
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
  if (kind === 'fixture') {
    const f = data.fixtures.find(f => f.id === id)!, [x, y, z] = f.position, [w, h, d] = f.size, own = (f as { source?: string }).source;
    const values: [string, string, number][] = [['x', 'X', x], ['z', 'Z', z], ['width', 'Width', w], ['depth', 'Depth', d], ['height', 'Height', h], ['bottom', 'Bottom', y - h / 2]];
    return { title: `Fixture ${f.id}`, fields: values.map(([key, label, value]) => field(key, label, value, f.status, own)) };
  }
  if (kind === 'piece') {
    const p = layout!.placements.find(p => p.id === id)!, item = catalogue.item(p.item), [w, d, h] = pieceSize(p, catalogue);
    const size = p.size ? 'custom' : 'catalogue', from = p.size ? `Resized by hand; the catalogue size is ${pieceSize({ item: p.item }, catalogue).join(' × ')} m` : 'Furniture catalogue size';
    return { title: item.name + (item.proposed ? ' (proposed addition)' : ''), fields: [field('x', 'X', p.position[0], 'layout', layout!.name), field('z', 'Z', p.position[1], 'layout', layout!.name),
      field('rotation', 'Rotation', p.rotation, 'layout', layout!.name, { unit: '°' }),
      field('width', 'Width', w, size, from), field('depth', 'Depth', d, size, from), field('height', 'Height', h, size, from),
      field('bottom', 'Bottom', heightOf(p, catalogue), p.height === undefined ? 'catalogue' : 'custom', 'Height of its underside above the floor')] };
  }
  const s = data.soffits.find(s => s.id === id)!;
  return { title: `Soffit ${s.id}`, fields: [field('depth', 'Depth', s.depth, s.status, s.source), field('underside', 'Underside', s.underside, s.status, s.source)] };
}

// Drag rules (ADR 0002, 0007): a 1 cm grid, snapping a corner to corners and walls, Shift for 15° steps, Alt for a free move.
/** SNAP is the default snap distance in metres; the plan passes one measured on screen, at most MAX_SNAP. */
export const SNAP = .02, MAX_SNAP = .12;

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
    const { at, onto } = snapPoint(draft, vertices[ids[0]] as XZ, { snap }, null, ids);
    if (onto) { vertices[ids[0]] = at; snapTo = onto; }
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
  const lists: Partial<Record<ItemKind, { id: string }[]>> = { wall: next.walls, opening: next.openings, room: next.rooms, soffit: next.soffits };
  const item = lists[kind]!.find(i => i.id === id) as unknown as Record<string, unknown> & { status: string };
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
