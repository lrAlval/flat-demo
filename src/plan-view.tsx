import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import type { MenuTarget } from './edit-menu';
import { createApartmentModel, type Measurements, type XZ } from './apartment-model';
import { newProblems, dragVertices, MAX_SNAP, type ItemKind, type Selection } from './editor-state';
import { snapPoint, type Snapped } from './plan-snap';
import { stopsOn } from './plan-graph';
import { centreOf, frameAround, ZOOM_STEP } from './plan-frame';
import { isTyping, planPoint, usePlanFrame } from './use-plan-frame';

/** SVG units per metre, and the margins around the flat and around a focused item, in metres. */
const SCALE = 70, PAD = .6, FOCUS_PAD = .35;
/** Snap distance on screen, in pixels (ADR 0007). */
const SNAP_PIXELS = 10;
/** A press that travels further than this, in pixels, draws a wall by dragging. */
const DRAG_PIXELS = 8;
export type Tool = 'select' | 'wall' | 'door' | 'window';
/** Where a tool was used: a wall drawn between two points, or a point on a wall for a door or window. `done` ends the chain of walls. */
export type ToolTarget = { from: XZ; to: XZ; done: boolean } | { wall: string; at: XZ };
type Drag = { ids: string[]; start: Measurements; origin: XZ; snapTo: string | null; breaks: boolean };

/** What the editor can ask of the plan. */
export type PlanHandle = { zoomTo(selection: Selection): void; /** Open the menu on the selected item, for the keyboard. */ openMenu(): void };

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
 * Vertices and walls drag on the 1 cm grid. Every move lands; one that leaves a problem shows red meanwhile (ADR 0007).
 */
export function PlanView({ ref, draft, selection, flagged, tool, chain, onChain, onTool, onSelect, onDraft, onCommit, onFocusRoom, onMenu }: {
  ref: Ref<PlanHandle>; onMenu(target: MenuTarget): void;
  draft: Measurements; selection: Selection; flagged: Set<string>; tool: Tool;
  /** Where the wall being drawn starts. */
  chain: XZ | null; onChain(start: XZ): void; onTool(target: ToolTarget): void;
  onSelect(selection: Selection): void; onDraft(draft: Measurements): void;
  /** A drag ended: the draft, the one it started from, and the corners it moved. */
  onCommit(draft: Measurements, from: Measurements, moved: string[]): void;
  /** The plan now fills with one room, or shows the whole flat again (null). */
  onFocusRoom(id: string | null): void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [hover, setHover] = useState<Snapped | null>(null);
  const pressed = useRef<{ x: number; y: number; at: XZ } | null>(null);
  const model = useMemo(() => createApartmentModel(draft), [draft]);
  // Frame the plan on the drag's start, so the view holds still under the pointer.
  const { frame, pixel, zoom, show, pan, panning } = usePlanFrame(svg, frameAround(Object.values((drag?.start ?? draft).vertices as Record<string, number[]>), PAD), SCALE);
  const px = ([x, z]: number[]) => [x * SCALE, z * SCALE];
  /** SVG units per screen pixel: handles and labels keep their size at any zoom. */
  const u = pixel * SCALE;
  const world = (e: React.MouseEvent): XZ => planPoint(svg.current!, e, SCALE);
  const focusRoom = (id: string | null) => {
    show(id ? frameAround(model.polygon(model.room(id).polygon), FOCUS_PAD) : null);
    onFocusRoom(id);
  };
  const zoomTo = (target: Selection) => {
    if (!target || target.kind === 'room') focusRoom(target?.id ?? null);
    else show(frameAround(pointsOf(model, target), FOCUS_PAD));
  };
  const menu = (target: Selection) => (e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation();
    onMenu({ selection: target, at: planPoint(svg.current!, e, SCALE), x: e.clientX, y: e.clientY });
  };
  useImperativeHandle(ref, () => ({
    zoomTo,
    openMenu: () => {
      if (!selection) return;
      const at = centreOf(frameAround(pointsOf(model, selection), 0)), p = new DOMPoint(at[0] * SCALE, at[1] * SCALE).matrixTransform(svg.current!.getScreenCTM()!);
      onMenu({ selection, at, x: p.x, y: p.y });
    },
  }));
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (isTyping(e) || e.ctrlKey || e.metaKey) return;
      if (e.key === '0') focusRoom(null);
      else if (e.key.toLowerCase() === 'f' && selection) zoomTo(selection);
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  });
  const cls = (kind: ItemKind, id: string, base: string) =>
    `${base}${selection?.kind === kind && selection.id === id ? ' selected' : ''}${flagged.has(id) ? ' flagged' : ''}`;
  const pick = (kind: ItemKind, id: string, ids?: string[]) => (e: React.PointerEvent) => {
    if (e.button !== 0 || tool === 'wall') return; // the Wall tool starts anywhere, so the plan itself handles it
    e.stopPropagation();
    if (tool !== 'select') {
      if (kind === 'wall') onTool({ wall: id, at: world(e) });
      return;
    }
    onSelect({ kind, id });
    if (!ids) return;
    svg.current!.setPointerCapture(e.pointerId);
    setDrag({ ids, start: draft, origin: world(e), snapTo: null, breaks: false });
  };
  const snap = Math.min(MAX_SNAP, SNAP_PIXELS * pixel);
  const wallPoint = (e: React.PointerEvent) => snapPoint(draft, world(e), { snap, free: e.altKey, angle: e.shiftKey }, chain);
  const finishWall = (from: XZ, { at, onto }: Snapped) => onTool({ from, to: at, done: !!onto });
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if (tool === 'select') return onSelect(null);
    if (tool !== 'wall') return;
    const point = wallPoint(e);
    if (chain) return finishWall(chain, point);
    onChain(point.at);
    pressed.current = { x: e.clientX, y: e.clientY, at: point.at };
  };
  const up = (e: React.PointerEvent) => {
    const start = pressed.current;
    pressed.current = null;
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > DRAG_PIXELS) return finishWall(start.at, wallPoint(e));
    drop();
  };
  const move = (e: React.PointerEvent) => {
    if (tool === 'wall') return setHover(wallPoint(e));
    if (!drag) return;
    const [x, z] = world(e);
    const { draft: next, snapTo } = dragVertices(drag.start, drag.ids, [x - drag.origin[0], z - drag.origin[1]], { free: e.altKey, angle: e.shiftKey, snap });
    setDrag({ ...drag, snapTo, breaks: newProblems(drag.start, next).length > 0 });
    onDraft(next);
  };
  const drop = () => {
    if (!drag) return;
    if (draft !== drag.start) onCommit(draft, drag.start, drag.ids);
    setDrag(null);
  };
  const moving = drag ? draft.walls.filter(w => drag.ids.includes(w.a) || drag.ids.includes(w.b)) : [];

  return <div className="plan-canvas">
  <svg ref={svg} className={`plan-view tool-${tool}` + (drag?.breaks ? ' breaks' : '') + (panning ? ' panning' : '')} {...pan}
    viewBox={[frame.x, frame.z, frame.width, frame.depth].map(n => n * SCALE).join(' ')} role="img" aria-label="Editable floor plan"
    onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={drop} onPointerLeave={() => setHover(null)} onContextMenu={menu(null)}>
    {draft.rooms.map(r => <polygon key={r.id} data-id={r.id} className={cls('room', r.id, 'room')} fill={r.color}
      points={model.polygon(r.polygon).map(p => px(p).join(',')).join(' ')} onPointerDown={pick('room', r.id)} onContextMenu={menu({ kind: 'room', id: r.id })} onDoubleClick={() => tool === 'select' && focusRoom(r.id)} />)}
    {draft.soffits.map(s => {
      const { min, max } = model.soffitBox(s), [x0, z0] = px([min[0], min[2]]), [x1, z1] = px([max[0], max[2]]);
      return <rect key={s.id} data-id={s.id} className={cls('soffit', s.id, 'soffit')} x={Math.min(x0, x1)} y={Math.min(z0, z1)}
        width={Math.abs(x1 - x0)} height={Math.abs(z1 - z0)} onPointerDown={pick('soffit', s.id)} onContextMenu={menu({ kind: 'soffit', id: s.id })} />;
    })}
    {draft.walls.map(w => {
      const [a, b] = [px(model.point(w.a)), px(model.point(w.b))];
      return <line key={w.id} data-id={w.id} className={cls('wall', w.id, 'wall') + (moving.includes(w) ? ' moving' : '') + (drag?.snapTo === w.id || (tool === 'wall' && hover?.onto === w.id) ? ' snap' : '')} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]}
        strokeWidth={Math.max(w.thickness * SCALE, 6 * u)} onPointerDown={e => pick('wall', w.id, stopsOn(draft, w))(e)} onContextMenu={menu({ kind: 'wall', id: w.id })} />;
    })}
    {draft.openings.map(o => {
      const axis = model.wallAxis(draft.walls.find(w => w.id === o.wall)!), [a, b] = [px(axis.at(o.offset)), px(axis.at(o.offset + o.width))];
      return <line key={o.id} data-id={o.id} className={cls('opening', o.id, `opening ${o.type}`)} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]}
        strokeWidth={7 * u} onPointerDown={pick('opening', o.id)} onContextMenu={menu({ kind: 'opening', id: o.id })} />;
    })}
    {moving.map(w => {
      const axis = model.wallAxis(w), [x, y] = px(axis.at(axis.length / 2));
      return <text key={w.id} className="dimension" x={x} y={y - 9 * u} style={{ fontSize: 12 * u, strokeWidth: 4 * u }}>{axis.length.toFixed(2)} m</text>;
    })}
    {Object.keys(draft.vertices).map(id => {
      const [x, y] = px(model.point(id));
      return <g key={id}>
        <rect data-id={id} className={cls('vertex', id, 'handle') + (drag?.snapTo === id || (tool === 'wall' && hover?.onto === id) ? ' snap' : '')} x={x - 6 * u} y={y - 6 * u} width={12 * u} height={12 * u}
          onPointerDown={pick('vertex', id, [id])} onContextMenu={menu({ kind: 'vertex', id })} />
        <text className="vertex-id" x={x + 9 * u} y={y - 8 * u} style={{ fontSize: 10 * u }}>{id}</text>
      </g>;
    })}
    {tool === 'wall' && <WallInProgress from={chain && px(chain)} to={hover && px(hover.at)} length={chain && hover ? Math.hypot(hover.at[0] - chain[0], hover.at[1] - chain[1]) : 0}
      width={draft.defaults.interiorWall * SCALE} u={u} />}
  </svg>
  <div className="plan-zoom" role="group" aria-label="Zoom">
    <select aria-label="Focus a room" value="" onChange={e => focusRoom(e.target.value)}>
      <option value="" disabled>Focus a room</option>
      {draft.rooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
    </select>
    <button onClick={() => zoom(1 / ZOOM_STEP)} aria-label="Zoom out" title="Zoom out (-)">−</button>
    <button onClick={() => zoom(ZOOM_STEP)} aria-label="Zoom in" title="Zoom in (+)">+</button>
    <button onClick={() => zoomTo(selection)} disabled={!selection} title="Fit the selection (F)">Fit selection</button>
    <button onClick={() => focusRoom(null)} title="Fit the whole flat (0)">Fit flat</button>
  </div>
  </div>;
}

/** The wall being drawn: its start, the line to the pointer and its length. `u` is SVG units per screen pixel. */
function WallInProgress({ from, to, length, width, u }: { from: number[] | null; to: number[] | null; length: number; width: number; u: number }) {
  return <g className="wall-in-progress">
    {from && to && <>
      <line x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]} strokeWidth={Math.max(width, 4 * u)} />
      <text className="dimension" x={(from[0] + to[0]) / 2} y={(from[1] + to[1]) / 2 - 9 * u} style={{ fontSize: 12 * u, strokeWidth: 4 * u }}>{length.toFixed(2)} m</text>
    </>}
    {[from, to].map((p, i) => p && <circle key={i} cx={p[0]} cy={p[1]} r={5 * u} />)}
  </g>;
}
