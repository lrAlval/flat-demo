import { createApartmentModel, polygonArea, type Measurements, type XZ } from './apartment-model.ts';
import { validateMeasurements } from './validate-measurements.ts';

// Editor state for the structure editor (ADR 0005): the draft Space and the single selection.
// Pure: components render it and send events; edit operations join in later slices.
export type ItemKind = 'vertex' | 'wall' | 'opening' | 'room' | 'soffit';
export type Selection = { kind: ItemKind; id: string } | null;
/** `saved` is the Space on disk; the draft is unsaved while it differs. `notice` reports a refused edit. */
export type EditorState = { saved: Measurements; draft: Measurements; selection: Selection; notice: string | null };
export type EditorEvent = { type: 'SELECT'; selection: Selection } | { type: 'SET_DRAFT'; draft: Measurements; notice?: string };

export const initialEditor = (data: Measurements): EditorState => {
  const saved = structuredClone(data);
  return { saved, draft: saved, selection: null, notice: null };
};
export const isDirty = (state: EditorState) => state.draft !== state.saved;

export function reduceEditor(state: EditorState, event: EditorEvent): EditorState {
  switch (event.type) {
    case 'SELECT':
      if (event.selection && !findItem(state.draft, event.selection.id)) throw new Error(`No ${event.selection.kind} ${event.selection.id}`);
      return { ...state, selection: event.selection };
    case 'SET_DRAFT':
      return { ...state, draft: event.draft, notice: event.notice ?? null };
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
      field('height', 'Height', w.height, w.status)] };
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

// Drag rules (ADR 0003): a 1 cm grid, vertex snap within 2 cm, Shift for 15° steps, Alt for a free move.
export const GRID = .01, SNAP = .02;
const toGrid = (n: number) => Number((Math.round(n / GRID + 1e-9) * GRID).toFixed(2));

/**
 * The draft after moving `ids` by `delta` from `start`: one vertex, or both ends of a wall.
 * Openings on the affected walls are clamped to fit, never rejected.
 */
export function dragVertices(start: Measurements, ids: string[], delta: XZ, { free = false, angle = false } = {}) {
  let [dx, dz] = delta;
  if (angle) {
    const step = Math.PI / 12, length = Math.hypot(dx, dz), a = Math.round(Math.atan2(dz, dx) / step) * step;
    [dx, dz] = [length * Math.cos(a), length * Math.sin(a)];
  }
  if (!free) [dx, dz] = [toGrid(dx), toGrid(dz)];
  const draft = structuredClone(start), vertices = draft.vertices as Record<string, number[]>;
  let snapTo: string | null = null;
  for (const id of ids) {
    const [x, z] = vertices[id];
    vertices[id] = free ? [x + dx, z + dz] : [toGrid(x + dx), toGrid(z + dz)];
  }
  if (!free && ids.length === 1) {
    const [x, z] = vertices[ids[0]];
    const near = Object.entries(vertices).find(([id, v]) => id !== ids[0] && Math.hypot(v[0] - x, v[1] - z) <= SNAP + 1e-9);
    if (near) { vertices[ids[0]] = [...near[1]]; snapTo = near[0]; }
  }
  const model = createApartmentModel(draft), floor = (n: number) => Math.floor(n / GRID + 1e-9) * GRID;
  for (const o of draft.openings) {
    const wall = draft.walls.find(w => w.id === o.wall)!;
    if (!ids.includes(wall.a) && !ids.includes(wall.b)) continue;
    const length = model.wallAxis(wall).length;
    o.width = Math.min(o.width, floor(length));
    o.offset = Math.max(0, Math.min(o.offset, toGrid(floor(length - o.width))));
  }
  return { draft, snapTo };
}

/** Why a drag result must be refused: it adds blocking errors to the Space it started from. */
export function dragRefusal(start: Measurements, draft: Measurements) {
  const before = new Set(validateMeasurements(start).errors.map(f => f.message));
  return validateMeasurements(draft).errors.find(f => !before.has(f.message))?.message ?? null;
}
