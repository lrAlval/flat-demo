import { createApartmentModel, polygonArea, type Measurements } from './apartment-model.ts';

// Editor state for the structure editor (ADR 0005): the draft Space and the single selection.
// Pure: components render it and send events; edit operations join in later slices.
export type ItemKind = 'vertex' | 'wall' | 'opening' | 'room' | 'soffit';
export type Selection = { kind: ItemKind; id: string } | null;
export type EditorState = { draft: Measurements; selection: Selection };
export type EditorEvent = { type: 'SELECT'; selection: Selection };

export const initialEditor = (data: Measurements): EditorState => ({ draft: structuredClone(data), selection: null });

export function reduceEditor(state: EditorState, event: EditorEvent): EditorState {
  switch (event.type) {
    case 'SELECT':
      if (event.selection && !findItem(state.draft, event.selection.id)) throw new Error(`No ${event.selection.kind} ${event.selection.id}`);
      return { ...state, selection: event.selection };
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
