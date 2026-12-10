import { useEffect, useMemo, useRef, useState } from 'react';
import { createApartmentModel, type Measurements, type XZ } from './apartment-model';
import { editRefusal, dragVertices, MAX_SNAP, type ItemKind, type Selection } from './editor-state';
import { frameAround, ZOOM_STEP } from './plan-frame';
import { isTyping, planPoint, usePlanFrame } from './use-plan-frame';

/** SVG units per metre, and the margins around the flat and around a focused item, in metres. */
const SCALE = 70, PAD = .6, FOCUS_PAD = .35;
/** Snap distance on screen, in pixels (ADR 0007). */
const SNAP_PIXELS = 10;
export type Tool = 'select' | 'wall' | 'door' | 'window';
/** Where a tool was used: a vertex (Wall tool) or a point on a wall (Door and Window tools). */
export type ToolTarget = { vertex: string } | { wall: string; at: XZ };
type Drag = { ids: string[]; start: Measurements; origin: XZ; snapTo: string | null; refused: string | null };

/** World points that span the selected item, to zoom the plan to it. */
function pointsOf(model: ReturnType<typeof createApartmentModel>, selection: NonNullable<Selection>): XZ[] {
  const { walls, openings, rooms, soffits } = model.measurements, { kind, id } = selection;
  switch (kind) {
    case 'vertex': return [model.point(id)];
    case 'wall': { const w = walls.find(w => w.id === id)!; return [model.point(w.a), model.point(w.b)]; }
    case 'opening': { const o = openings.find(o => o.id === id)!, axis = model.wallAxis(walls.find(w => w.id === o.wall)!); return [axis.at(o.offset), axis.at(o.offset + o.width)]; }
    case 'room': return model.polygon(rooms.find(r => r.id === id)!.polygon);
    case 'soffit': { const { min, max } = model.soffitBox(soffits.find(s => s.id === id)!); return [[min[0], min[2]], [max[0], max[2]]]; }
  }
}

/**
 * The draft Space as an editable plan. Draw order is the hover priority of ADR 0002:
 * vertex handles over openings over walls over soffits over room floors.
 * Vertices and walls drag on the 1 cm grid; a move that breaks the Space snaps back (ADR 0003).
 */
export function PlanView({ draft, selection, flagged, tool, chain, onTool, onSelect, onDraft, onCommit, onFocusRoom }: {
  draft: Measurements; selection: Selection; flagged: Set<string>; tool: Tool; chain: string | null; onTool(target: ToolTarget): void;
  onSelect(selection: Selection): void; onDraft(draft: Measurements, notice?: string): void;
  onCommit(draft: Measurements, from: Measurements): void;
  /** The plan now fills with one room, or shows the whole flat again (null). */
  onFocusRoom(id: string | null): void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const model = useMemo(() => createApartmentModel(draft), [draft]);
  // Frame the plan on the drag's start, so the view holds still under the pointer.
  const { frame, pixel, zoom, show, pan, panning } = usePlanFrame(svg, frameAround(Object.values((drag?.start ?? draft).vertices as Record<string, number[]>), PAD), SCALE);
  const px = ([x, z]: number[]) => [x * SCALE, z * SCALE];
  /** SVG units per screen pixel: handles and labels keep their size at any zoom. */
  const u = pixel * SCALE;
  const world = (e: React.PointerEvent): XZ => planPoint(svg.current!, e, SCALE);
  const focusRoom = (id: string | null) => {
    show(id ? frameAround(model.polygon(model.room(id).polygon), FOCUS_PAD) : null);
    onFocusRoom(id);
  };
  const focusSelection = () => {
    if (selection?.kind === 'room') focusRoom(selection.id);
    else if (selection) show(frameAround(pointsOf(model, selection), FOCUS_PAD));
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (isTyping(e) || e.ctrlKey || e.metaKey) return;
      if (e.key === '0') focusRoom(null);
      else if (e.key.toLowerCase() === 'f') focusSelection();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });
  const cls = (kind: ItemKind, id: string, base: string) =>
    `${base}${selection?.kind === kind && selection.id === id ? ' selected' : ''}${flagged.has(id) ? ' flagged' : ''}`;
  const pick = (kind: ItemKind, id: string, ids?: string[]) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (tool !== 'select') {
      if (kind === 'vertex' && tool === 'wall') onTool({ vertex: id });
      else if (kind === 'wall' && tool !== 'wall') onTool({ wall: id, at: world(e) });
      return;
    }
    onSelect({ kind, id });
    if (!ids) return;
    svg.current!.setPointerCapture(e.pointerId);
    setDrag({ ids, start: draft, origin: world(e), snapTo: null, refused: null });
  };
  const move = (e: React.PointerEvent) => {
    if (!drag) return;
    const [x, z] = world(e);
    const { draft: next, snapTo } = dragVertices(drag.start, drag.ids, [x - drag.origin[0], z - drag.origin[1]], { free: e.altKey, angle: e.shiftKey, snap: Math.min(MAX_SNAP, SNAP_PIXELS * pixel) });
    setDrag({ ...drag, snapTo, refused: editRefusal(drag.start, next) });
    onDraft(next);
  };
  const drop = () => {
    if (!drag) return;
    if (drag.refused) onDraft(drag.start, `Move refused: ${drag.refused}`);
    else if (draft !== drag.start) onCommit(draft, drag.start);
    setDrag(null);
  };
  const moving = drag ? draft.walls.filter(w => drag.ids.includes(w.a) || drag.ids.includes(w.b)) : [];

  return <div className="plan-canvas">
  <svg ref={svg} className={`plan-view tool-${tool}` + (drag?.refused ? ' refused' : '') + (panning ? ' panning' : '')} {...pan}
    viewBox={[frame.x, frame.z, frame.width, frame.depth].map(n => n * SCALE).join(' ')} role="img" aria-label="Editable floor plan"
    onPointerDown={e => e.button === 0 && tool === 'select' && onSelect(null)} onPointerMove={move} onPointerUp={drop} onPointerCancel={drop}>
    {draft.rooms.map(r => <polygon key={r.id} data-id={r.id} className={cls('room', r.id, 'room')} fill={r.color}
      points={model.polygon(r.polygon).map(p => px(p).join(',')).join(' ')} onPointerDown={pick('room', r.id)} onDoubleClick={() => tool === 'select' && focusRoom(r.id)} />)}
    {draft.soffits.map(s => {
      const { min, max } = model.soffitBox(s), [x0, z0] = px([min[0], min[2]]), [x1, z1] = px([max[0], max[2]]);
      return <rect key={s.id} data-id={s.id} className={cls('soffit', s.id, 'soffit')} x={Math.min(x0, x1)} y={Math.min(z0, z1)}
        width={Math.abs(x1 - x0)} height={Math.abs(z1 - z0)} onPointerDown={pick('soffit', s.id)} />;
    })}
    {draft.walls.map(w => {
      const [a, b] = [px(model.point(w.a)), px(model.point(w.b))];
      return <line key={w.id} data-id={w.id} className={cls('wall', w.id, 'wall') + (moving.includes(w) ? ' moving' : '')} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]}
        strokeWidth={Math.max(w.thickness * SCALE, 6 * u)} onPointerDown={pick('wall', w.id, [w.a, w.b])} />;
    })}
    {draft.openings.map(o => {
      const axis = model.wallAxis(draft.walls.find(w => w.id === o.wall)!), [a, b] = [px(axis.at(o.offset)), px(axis.at(o.offset + o.width))];
      return <line key={o.id} data-id={o.id} className={cls('opening', o.id, `opening ${o.type}`)} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]}
        strokeWidth={7 * u} onPointerDown={pick('opening', o.id)} />;
    })}
    {moving.map(w => {
      const axis = model.wallAxis(w), [x, y] = px(axis.at(axis.length / 2));
      return <text key={w.id} className="dimension" x={x} y={y - 9 * u} style={{ fontSize: 12 * u, strokeWidth: 4 * u }}>{axis.length.toFixed(2)} m</text>;
    })}
    {Object.keys(draft.vertices).map(id => {
      const [x, y] = px(model.point(id));
      return <g key={id}>
        <rect data-id={id} className={cls('vertex', id, 'handle') + (drag?.snapTo === id || chain === id ? ' snap' : '')} x={x - 6 * u} y={y - 6 * u} width={12 * u} height={12 * u}
          onPointerDown={pick('vertex', id, [id])} />
        <text className="vertex-id" x={x + 9 * u} y={y - 8 * u} style={{ fontSize: 10 * u }}>{id}</text>
      </g>;
    })}
  </svg>
  <div className="plan-zoom" role="group" aria-label="Zoom">
    <select aria-label="Focus a room" value="" onChange={e => focusRoom(e.target.value)}>
      <option value="" disabled>Focus a room</option>
      {draft.rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
    </select>
    <button onClick={() => zoom(1 / ZOOM_STEP)} aria-label="Zoom out" title="Zoom out (-)">−</button>
    <button onClick={() => zoom(ZOOM_STEP)} aria-label="Zoom in" title="Zoom in (+)">+</button>
    <button onClick={focusSelection} disabled={!selection} title="Fit the selection (F)">Fit selection</button>
    <button onClick={() => focusRoom(null)} title="Fit the whole flat (0)">Fit flat</button>
  </div>
  </div>;
}
