import { useMemo, useRef, useState } from 'react';
import { createApartmentModel, type Measurements, type XZ } from './apartment-model';
import { editRefusal, dragVertices, type ItemKind, type Selection } from './editor-state';

const SCALE = 70, PAD = .6;
export type Tool = 'select' | 'wall' | 'door' | 'window';
/** Where a tool was used: a vertex (Wall tool) or a point on a wall (Door and Window tools). */
export type ToolTarget = { vertex: string } | { wall: string; at: XZ };
type Drag = { ids: string[]; start: Measurements; origin: XZ; snapTo: string | null; refused: string | null };

/**
 * The draft Space as an editable plan. Draw order is the hover priority of ADR 0002:
 * vertex handles over openings over walls over soffits over room floors.
 * Vertices and walls drag on the 1 cm grid; a move that breaks the Space snaps back (ADR 0003).
 */
export function PlanView({ draft, selection, flagged, tool, chain, onTool, onSelect, onDraft, onCommit }: {
  draft: Measurements; selection: Selection; flagged: Set<string>; tool: Tool; chain: string | null; onTool(target: ToolTarget): void;
  onSelect(selection: Selection): void; onDraft(draft: Measurements, notice?: string): void;
  onCommit(draft: Measurements, from: Measurements): void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const model = useMemo(() => createApartmentModel(draft), [draft]);
  // Frame the plan on the drag's start, so the view holds still under the pointer.
  const frame = drag?.start ?? draft;
  const points = Object.values(frame.vertices as Record<string, number[]>);
  const minX = Math.min(...points.map(p => p[0])) - PAD, minZ = Math.min(...points.map(p => p[1])) - PAD;
  const width = (Math.max(...points.map(p => p[0])) - minX + PAD) * SCALE, height = (Math.max(...points.map(p => p[1])) - minZ + PAD) * SCALE;
  const px = ([x, z]: number[]) => [(x - minX) * SCALE, (z - minZ) * SCALE];
  const world = (e: React.PointerEvent): XZ => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());
    return [p.x / SCALE + minX, p.y / SCALE + minZ];
  };
  const cls = (kind: ItemKind, id: string, base: string) =>
    `${base}${selection?.kind === kind && selection.id === id ? ' selected' : ''}${flagged.has(id) ? ' flagged' : ''}`;
  const pick = (kind: ItemKind, id: string, ids?: string[]) => (e: React.PointerEvent) => {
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
    const { draft: next, snapTo } = dragVertices(drag.start, drag.ids, [x - drag.origin[0], z - drag.origin[1]], { free: e.altKey, angle: e.shiftKey });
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

  return <svg ref={svg} className={`plan-view tool-${tool}` + (drag?.refused ? ' refused' : '')} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Editable floor plan"
    onPointerDown={() => tool === 'select' && onSelect(null)} onPointerMove={move} onPointerUp={drop} onPointerCancel={drop}>
    {draft.rooms.map(r => <polygon key={r.id} data-id={r.id} className={cls('room', r.id, 'room')} fill={r.color}
      points={model.polygon(r.polygon).map(p => px(p).join(',')).join(' ')} onPointerDown={pick('room', r.id)} />)}
    {draft.soffits.map(s => {
      const { min, max } = model.soffitBox(s), [x0, z0] = px([min[0], min[2]]), [x1, z1] = px([max[0], max[2]]);
      return <rect key={s.id} data-id={s.id} className={cls('soffit', s.id, 'soffit')} x={Math.min(x0, x1)} y={Math.min(z0, z1)}
        width={Math.abs(x1 - x0)} height={Math.abs(z1 - z0)} onPointerDown={pick('soffit', s.id)} />;
    })}
    {draft.walls.map(w => {
      const [a, b] = [px(model.point(w.a)), px(model.point(w.b))];
      return <line key={w.id} data-id={w.id} className={cls('wall', w.id, 'wall') + (moving.includes(w) ? ' moving' : '')} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]}
        strokeWidth={Math.max(w.thickness * SCALE, 6)} onPointerDown={pick('wall', w.id, [w.a, w.b])} />;
    })}
    {draft.openings.map(o => {
      const axis = model.wallAxis(draft.walls.find(w => w.id === o.wall)!), [a, b] = [px(axis.at(o.offset)), px(axis.at(o.offset + o.width))];
      return <line key={o.id} data-id={o.id} className={cls('opening', o.id, `opening ${o.type}`)} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]}
        onPointerDown={pick('opening', o.id)} />;
    })}
    {moving.map(w => {
      const axis = model.wallAxis(w), [x, y] = px(axis.at(axis.length / 2));
      return <text key={w.id} className="dimension" x={x} y={y - 9}>{axis.length.toFixed(2)} m</text>;
    })}
    {Object.keys(draft.vertices).map(id => {
      const [x, y] = px(model.point(id));
      return <g key={id}>
        <rect data-id={id} className={cls('vertex', id, 'handle') + (drag?.snapTo === id || chain === id ? ' snap' : '')} x={x - 6} y={y - 6} width={12} height={12}
          onPointerDown={pick('vertex', id, [id])} />
        <text className="vertex-id" x={x + 9} y={y - 8}>{id}</text>
      </g>;
    })}
  </svg>;
}
