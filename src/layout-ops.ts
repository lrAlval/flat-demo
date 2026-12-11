import { createApartmentModel, polygonContains, type Measurements, type XZ } from './apartment-model.ts';
import { checkDesign } from './design-check.ts';
import { pieceSize, type Catalogue, type Design, type Placement } from './designs.ts';
import { carry, restack, settleOn } from './stacking.ts';

// Furniture edits on the owner's own layout (ADR 0007). Pure: each returns a new Design; proposals are never changed.
const OWN = 'my-layout';
export const isOwn = (design: Pick<Design, 'id'>) => design.id === OWN || design.id.startsWith(`${OWN}-`);

/** The layout to edit: the owner's own as it is, or a copy of a proposal under a free id. */
export function ownLayout(design: Design, designs: Design[]): Design {
  if (isOwn(design)) return design;
  let n = 1;
  const id = () => n === 1 ? OWN : `${OWN}-${n}`;
  while (designs.some(d => d.id === id())) n++;
  return { ...structuredClone(design), id: id(), name: n === 1 ? 'My layout' : `My layout ${n}`, status: 'chosen', notes: `Copied from ${design.name} and edited by hand.` };
}

export const roomAt = (space: Measurements, [x, z]: XZ) => {
  const model = createApartmentModel(space);
  return space.rooms.find(r => polygonContains(model.polygon(r.polygon), [x, z]))?.id ?? null;
};
const cm = (n: number) => Number(n.toFixed(2));
/** Positions keep millimetres: half of an odd width, so pieces meet and line up exactly. */
const mm = (n: number) => Number(n.toFixed(3));
const turn = (degrees: number) => ((Math.round(degrees) % 360) + 360) % 360;
const freePiece = (layout: Design, item: string) => {
  for (let n = 1; ; n++) { const id = n === 1 ? item : `${item}-${n}`; if (!layout.placements.some(p => p.id === id)) return id; }
};
export function pieceOf(layout: Design, id: string): Placement {
  const piece = layout.placements.find(p => p.id === id);
  if (!piece) throw new Error(`No piece ${id}`);
  return piece;
}

/** Change one piece, and take along what stands on it. Moved onto another room's floor it belongs to that room; outside the flat it keeps its room and is marked. */
export function changePiece(layout: Design, id: string, change: Partial<Omit<Placement, 'id'>>, space: Measurements): Design {
  const piece = pieceOf(layout, id), next = { ...piece, ...change };
  next.position = [mm(next.position[0]), mm(next.position[1])];
  next.rotation = turn(next.rotation);
  next.room = roomAt(space, next.position) ?? next.room;
  if (!next.size) delete next.size;
  if (next.height === undefined) delete next.height; else next.height = cm(Math.max(0, next.height));
  if (!next.on) delete next.on;
  return restack(carry({ ...layout, placements: layout.placements.map(p => p === piece ? next : p) }, piece, next), space);
}

/** Resize a piece: width, depth, height. Back at the catalogue size it is no longer custom. */
export function resizePiece(layout: Design, id: string, size: [number, number, number], space: Measurements, catalogue: Catalogue): Design {
  const { item } = pieceOf(layout, id), own = pieceSize({ item }, catalogue);
  return changePiece(layout, id, { size: size.every((n, i) => Math.abs(n - own[i]) < 1e-9) ? undefined : size.map(cm) as [number, number, number] }, space);
}

export function addPiece(layout: Design, item: string, at: XZ, space: Measurements): { layout: Design; id: string } {
  const room = roomAt(space, at);
  if (!room) throw new Error('Furniture goes inside a room');
  const id = freePiece(layout, item);
  const added = { ...layout, placements: [...layout.placements, { id, item, room, position: [cm(at[0]), cm(at[1])] as XZ, rotation: 0 }] };
  return { layout: settleOn(added, id, space), id };
}

export function duplicatePiece(layout: Design, id: string, space: Measurements): { layout: Design; id: string } {
  const { focal: _, locked: __, ...piece } = pieceOf(layout, id), copy = freePiece(layout, piece.item), [x, z] = piece.position;
  const added = { ...layout, placements: [...layout.placements, { ...structuredClone(piece), id: copy }] };
  return { layout: settleOn(changePiece(added, copy, { position: [x + .2, z + .2] }, space), copy, space), id: copy };
}

export function deletePiece(layout: Design, id: string): Design {
  const piece = pieceOf(layout, id);
  return { ...layout, placements: layout.placements.filter(p => p !== piece) };
}

/** What the Design rules say about a hand-made layout: shown to the owner, never a reason to refuse an edit or a save. */
export type LayoutProblem = { id: string; message: string; piece: boolean };
export function layoutProblems(layout: Design, space: Measurements): LayoutProblem[] {
  const { rejections, stale } = checkDesign(layout, { space }), piece = (id: string) => layout.placements.some(p => p.id === id);
  return [...rejections.map(({ id, message }) => ({ id, message, piece: piece(id) })), ...stale.map(({ id, reason }) => ({ id, message: `${id}: ${reason}`, piece: true }))];
}

/** After walls changed: pieces that stood in their room and now stand in another follow the floor, not the old name. */
export function followRooms(layout: Design, before: Measurements, after: Measurements): Design {
  const placements = layout.placements.map(p => {
    const now = roomAt(after, p.position);
    return now && now !== p.room && roomAt(before, p.position) === p.room ? { ...p, room: now } : p;
  });
  return placements.some((p, i) => p !== layout.placements[i]) ? { ...layout, placements } : layout;
}
