import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import { alignmentOf } from './alignment';
import type { MenuTarget } from './edit-menu';
import { createApartmentModel, type Measurements, type XZ } from './apartment-model';
import { CELL, footprint } from './design-check';
import { catalogue, heightOf, type Design, type Placement } from './designs';
import { editItem, isMovable, movedCorners, moveItem, rotationTowards } from './editor-ops';
import { newProblems, MAX_SNAP, type ItemKind, type Selection, type Snapshot } from './editor-state';
import { isLocked } from './locks';
import type { RoomShape } from './room-shape';
import { SNAP_PIXELS, snapPoint, toGrid, type Snapped } from './plan-snap';
import { centreOf, frameAround, ZOOM_STEP } from './plan-frame';
import { pushWall, stretchBetween, type Stretch } from './structure-ops';
import { isTyping, planPoint, usePlanFrame } from './use-plan-frame';

/** SVG units per metre, and the margins around the flat and around a focused item, in metres. */
const SCALE = 70, PAD = .6, FOCUS_PAD = .35;
/** A press that travels further than this, in pixels, draws a wall by dragging. */
const DRAG_PIXELS = 8;
/** A press on an item moves it only once the pointer has travelled this far, so a click never edits. */
const HOLD_PIXELS = 3;
export type Tool = 'select' | 'wall' | 'door' | 'window' | 'push' | 'furniture';
/** Where a tool was used: a wall drawn between two points (`done` ends the chain of walls), a point on a wall for a door or window, or a point for furniture with the pointer on screen. */
export type ToolTarget = { from: XZ; to: XZ; done: boolean } | { wall: string; at: XZ } | { floor: XZ; x: number; y: number };
/** `corners` are the plan corners the item moves; `held` until the pointer really moves. */
type Drag = { item: NonNullable<Selection>; corners: string[]; start: Snapshot; origin: XZ; pointer: XZ; held: boolean; snapTo: string | null; breaks: boolean };
/** A marked stretch being pulled: `offset` is how far, in metres, towards the wall's left. */
type Pull = { start: Snapshot; stretch: Stretch; origin: XZ; offset: number };

/** What the editor can ask of the plan. */
export type PlanHandle = { zoomTo(selection: Selection): void; /** Open the menu on the selected item, for the keyboard. */ openMenu(): void; /** The plan's point under a point on screen, or null off the plan. */ pointAt(x: number, y: number): XZ | null; /** The point in the middle of what the plan shows. */ middle(): XZ };

/** World points that span the selected item, to zoom the plan to it. */
function pointsOf(model: ReturnType<typeof createApartmentModel>, layout: Design | null, selection: NonNullable<Selection>): XZ[] {
  const { walls, openings, rooms, soffits, fixtures } = model.measurements, { kind, id } = selection;
  switch (kind) {
    case 'vertex': return [model.point(id)];
    case 'wall': { const w = walls.find(w => w.id === id)!; return [model.point(w.a), model.point(w.b)]; }
    case 'opening': { const o = openings.find(o => o.id === id)!, axis = model.wallAxis(walls.find(w => w.id === o.wall)!); return [axis.at(o.offset), axis.at(o.offset + o.width)]; }
    case 'room': return model.polygon(rooms.find(r => r.id === id)!.polygon);
    case 'soffit': { const { min, max } = model.soffitBox(soffits.find(s => s.id === id)!); return [[min[0], min[2]], [max[0], max[2]]]; }
    case 'fixture': { const { position: [x, , z], size: [w, , d] } = fixtures.find(f => f.id === id)!; return [[x - w / 2, z - d / 2], [x + w / 2, z + d / 2]]; }
    case 'piece': return footprint(layout!.placements.find(p => p.id === id)!, catalogue).corners;
  }
}

/**
 * The draft Space and its furniture as an editable plan. Draw order is the hover priority of ADR 0002:
 * vertex handles over openings over walls over furniture over fixtures over soffits over room floors.
 * Items drag on the 1 cm grid. Every move lands; one that leaves a problem shows red meanwhile (ADR 0007).
 */
export function PlanView({ shape, ref, draft, layout, selection, flagged, tool, chain, onChain, onTool, onSelect, onDraft, onCommit, onFocusRoom, onMenu, onLocked, stretch, onStretch }: {
  ref: Ref<PlanHandle>; onMenu(target: MenuTarget): void;
  /** Someone tried to drag this locked item. */
  onLocked(item: NonNullable<Selection>): void;
  draft: Measurements; layout: Design | null; selection: Selection; tool: Tool;
  /** Ids of items with a problem; furniture ids carry a `piece:` prefix. */
  flagged: Set<string>;
  /** Where the wall being drawn starts. */
  chain: XZ | null; onChain(start: XZ): void; onTool(target: ToolTarget): void;
  /** Zones and walkways to show over the floor. */
  shape: RoomShape | null;
  /** The stretch of wall the Push/pull tool has marked. */
  stretch: Stretch | null; onStretch(stretch: Stretch | null): void;
  onSelect(selection: Selection): void; onDraft(next: Snapshot): void;
  /** A drag ended: the snapshot it started from, and the corners it moved. */
  onCommit(from: Snapshot, moved: string[]): void;
  /** The plan now fills with one room, or shows the whole flat again (null). */
  onFocusRoom(id: string | null): void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [marking, setMarking] = useState<{ wall: string; from: XZ } | null>(null), [pull, setPull] = useState<Pull | null>(null);
  /** A piece being turned by its handle: the snapshot it started from. */
  const [turning, setTurning] = useState<{ id: string; start: Snapshot } | null>(null);
  const [hover, setHover] = useState<Snapped | null>(null);
  const pressed = useRef<{ x: number; y: number; at: XZ } | null>(null);
  const model = useMemo(() => createApartmentModel(draft), [draft]);
  // Frame the plan on the drag's start, so the view holds still under the pointer.
  const { frame, pixel, zoom, show, pan, panning } = usePlanFrame(svg, frameAround(Object.values(((drag ?? pull)?.start.draft ?? draft).vertices as Record<string, number[]>), PAD), SCALE);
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
    else show(frameAround(pointsOf(model, layout, target), FOCUS_PAD));
  };
  const menu = (target: Selection) => (e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation();
    onMenu({ selection: target, at: planPoint(svg.current!, e, SCALE), x: e.clientX, y: e.clientY });
  };
  const toPlan = (x: number, y: number): XZ => { const p = new DOMPoint(x, y).matrixTransform(svg.current!.getScreenCTM()!.inverse()); return [p.x / SCALE, p.y / SCALE]; };
  useImperativeHandle(ref, () => ({
    zoomTo,
    pointAt: (x, y) => {
      const box = svg.current!.getBoundingClientRect();
      return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom ? toPlan(x, y) : null;
    },
    middle: () => { const box = svg.current!.getBoundingClientRect(); return toPlan(box.x + box.width / 2, box.y + box.height / 2); },
    openMenu: () => {
      if (!selection) return;
      const at = centreOf(frameAround(pointsOf(model, layout, selection), 0)), p = new DOMPoint(at[0] * SCALE, at[1] * SCALE).matrixTransform(svg.current!.getScreenCTM()!);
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
    `${base}${selection?.kind === kind && selection.id === id ? ' selected' : ''}${flagged.has(kind === 'piece' ? `piece:${id}` : id) ? ' flagged' : ''}${isLocked({ draft, layout }, { kind, id }) ? ' locked' : ''}`;
  const pick = (kind: ItemKind, id: string) => (e: React.PointerEvent) => {
    if (e.button !== 0 || tool === 'wall' || tool === 'furniture') return; // these tools work anywhere, so the plan itself handles them
    e.stopPropagation();
    if (tool === 'push') {
      const wall = kind === 'opening' ? draft.openings.find(o => o.id === id)!.wall : kind === 'wall' ? id : null;
      if (!wall) return onStretch(null);
      if (isLocked({ draft, layout }, { kind: 'wall', id: wall })) return onLocked({ kind: 'wall', id: wall });
      svg.current!.setPointerCapture(e.pointerId);
      setMarking({ wall, from: world(e) });
      return onStretch(stretchBetween(draft, wall, world(e), world(e)));
    }
    if (tool !== 'select') {
      if (kind === 'wall') onTool({ wall: id, at: world(e) });
      return;
    }
    const item = { kind, id };
    onSelect(item);
    if (!isMovable(item)) return;
    svg.current!.setPointerCapture(e.pointerId);
    setDrag({ item, corners: movedCorners(draft, item), start: { draft, layout }, origin: world(e), pointer: [e.clientX, e.clientY], held: true, snapTo: null, breaks: false });
  };
  const snap = Math.min(MAX_SNAP, SNAP_PIXELS * pixel);
  const wallPoint = (e: React.PointerEvent) => snapPoint(draft, world(e), { snap, free: e.altKey, angle: e.shiftKey }, chain);
  const finishWall = (from: XZ, { at, onto }: Snapped) => onTool({ from, to: at, done: !!onto });
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    if (tool === 'select') return onSelect(null);
    if (tool === 'push') return onStretch(null);
    if (tool !== 'wall') return;
    const point = wallPoint(e);
    if (chain) return finishWall(chain, point);
    onChain(point.at);
    pressed.current = { x: e.clientX, y: e.clientY, at: point.at };
  };
  const up = (e: React.PointerEvent) => {
    if (tool === 'furniture' && e.button === 0) return onTool({ floor: world(e), x: e.clientX, y: e.clientY });
    const start = pressed.current;
    pressed.current = null;
    if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > DRAG_PIXELS) return finishWall(start.at, wallPoint(e));
    drop();
  };
  const move = (e: React.PointerEvent) => {
    if (tool === 'wall') return setHover(wallPoint(e));
    if (marking) return onStretch(stretchBetween(draft, marking.wall, marking.from, world(e)));
    if (pull) {
      const { start, stretch, origin } = pull, { angle } = stretchAxis(start.draft, stretch), [x, z] = world(e);
      const offset = toGrid((z - origin[1]) * Math.cos(angle) - (x - origin[0]) * Math.sin(angle));
      if (offset === pull.offset) return;
      setPull({ ...pull, offset });
      return onDraft(offset ? { ...start, draft: pushWall(start.draft, stretch, offset) } : start);
    }
    if (turning) {
      const { position } = layout!.placements.find(p => p.id === turning.id)!, rotation = rotationTowards(position, world(e), { free: e.altKey, angle: e.shiftKey });
      return onDraft(editItem(turning.start, { kind: 'piece', id: turning.id }, 'rotation', rotation));
    }
    if (!drag) return;
    if (drag.held && Math.hypot(e.clientX - drag.pointer[0], e.clientY - drag.pointer[1]) < HOLD_PIXELS) return;
    if (isLocked(drag.start, drag.item)) { setDrag(null); return onLocked(drag.item); }
    const [x, z] = world(e);
    const { snapshot, snapTo } = moveItem(drag.start, drag.item, [x - drag.origin[0], z - drag.origin[1]], { free: e.altKey, angle: e.shiftKey, snap });
    setDrag({ ...drag, held: false, snapTo, breaks: drag.corners.length > 0 && newProblems(drag.start.draft, snapshot.draft).length > 0 });
    onDraft(snapshot);
  };
  const startPull = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    svg.current!.setPointerCapture(e.pointerId);
    setPull({ start: { draft, layout }, stretch: stretch!, origin: world(e), offset: 0 });
    onStretch(null); // the typed sizes describe the wall before the pull
  };
  const startTurn = (id: string) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    svg.current!.setPointerCapture(e.pointerId);
    setTurning({ id, start: { draft, layout } });
  };
  const drop = () => {
    setMarking(null);
    if (turning) {
      setTurning(null);
      if (layout !== turning.start.layout) onCommit(turning.start, []);
    }
    if (pull) {
      setPull(null);
      if (pull.offset) onCommit(pull.start, []);
      else onStretch(pull.stretch);
    }
    if (!drag) return;
    if (!drag.held) onCommit(drag.start, drag.corners);
    setDrag(null);
  };
  const marked = pull?.stretch ?? (stretch && draft.walls.some(w => w.id === stretch.wall) ? stretch : null);
  const turnable = tool === 'select' && !drag && selection?.kind === 'piece' && !isLocked({ draft, layout }, selection) ? layout?.placements.find(p => p.id === selection.id) : undefined;
  const moving = drag ? draft.walls.filter(w => drag.corners.includes(w.a) || drag.corners.includes(w.b)) : [];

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
    {shape && <Zones shape={shape} />}
    {draft.fixtures.map(({ id, kind, position: [x, , z], size: [w, , d] }) => <rect key={id} data-id={id} className={cls('fixture', id, 'fixture')} x={(x - w / 2) * SCALE} y={(z - d / 2) * SCALE}
      width={w * SCALE} height={d * SCALE} onPointerDown={pick('fixture', id)} onContextMenu={menu({ kind: 'fixture', id })}><title>{`Fixture ${id} (${kind})`}</title></rect>)}
    {/* Higher pieces are drawn over, and picked before, what carries them. */}
    {layout && [...layout.placements].sort((a, b) => heightOf(a, catalogue) - heightOf(b, catalogue)).map(p => {
      const f = footprint(p, catalogue), [a, b] = [px(f.at(-f.w * .35, f.d / 2 - .05)), px(f.at(f.w * .35, f.d / 2 - .05))];
      return <g key={p.id} data-piece={p.id} className={cls('piece', p.id, 'piece') + (p.on ? ' stacked' : f.mount ? ' mounted' : '') + (f.item.proposed ? ' proposed' : '')} onPointerDown={pick('piece', p.id)} onContextMenu={menu({ kind: 'piece', id: p.id })}>
        <title>{f.item.name + (f.item.proposed ? ' (proposed addition)' : '')}</title>
        <polygon points={f.corners.map(c => px(c).join(',')).join(' ')} />
        {/* The front: the side a person uses. */}
        <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />
      </g>;
    })}
    {shape && <g className="zones zone-names">{shape.zones.map(z => <text key={`${z.room} ${z.name}`} x={z.middle[0] * SCALE} y={z.middle[1] * SCALE} style={{ fontSize: 11 * u, strokeWidth: 3 * u }}>{z.name}</text>)}</g>}
    {draft.walls.map(w => {
      const [a, b] = [px(model.point(w.a)), px(model.point(w.b))];
      return <line key={w.id} data-id={w.id} className={cls('wall', w.id, 'wall') + (moving.includes(w) ? ' moving' : '') + (drag?.snapTo === w.id || (tool === 'wall' && hover?.onto === w.id) ? ' snap' : '')} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]}
        strokeWidth={Math.max(w.thickness * SCALE, 6 * u)} onPointerDown={pick('wall', w.id)} onContextMenu={menu({ kind: 'wall', id: w.id })} />;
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
          onPointerDown={pick('vertex', id)} onContextMenu={menu({ kind: 'vertex', id })} />
        <text className="vertex-id" x={x + 9 * u} y={y - 8 * u} style={{ fontSize: 10 * u }}>{id}</text>
      </g>;
    })}
    {turnable && <TurnHandle piece={turnable} u={u} turning={!!turning} onPointerDown={startTurn(turnable.id)} />}
    {drag && !drag.held && <Alignment of={{ draft, layout }} item={drag.item} u={u} />}
    {tool === 'push' && marked && <MarkedStretch draft={pull?.start.draft ?? draft} stretch={marked} offset={pull?.offset ?? 0} u={u} onPointerDown={startPull} />}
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

/** A knob in front of the selected piece: drag it around the piece to turn it. */
function TurnHandle({ piece, u, turning, onPointerDown }: { piece: Placement; u: number; turning: boolean; onPointerDown(e: React.PointerEvent): void }) {
  const f = footprint(piece, catalogue), [a, b] = [f.at(0, f.d / 2), f.at(0, f.d / 2 + 22 * u / SCALE)].map(p => p.map(n => n * SCALE));
  return <g className="turn-handle" onPointerDown={onPointerDown}>
    <title>Drag to turn. Shift: 15° steps. Alt: any angle.</title>
    <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth={1.5 * u} />
    <circle cx={b[0]} cy={b[1]} r={6 * u} strokeWidth={1.5 * u} />
    {turning && <text className="dimension" x={b[0]} y={b[1] - 12 * u} style={{ fontSize: 12 * u, strokeWidth: 4 * u }}>{piece.rotation}°</text>}
  </g>;
}

/** While an item moves: the lines it shares with the rest of the room, and its distance to the wall on each side. */
function Alignment({ of, item, u }: { of: Snapshot; item: NonNullable<Selection>; u: number }) {
  const { guides, gaps } = alignmentOf(of, item), style = { fontSize: 11 * u, strokeWidth: 4 * u };
  return <g className="alignment">
    {gaps.map(({ from, to, length }, i) => <g key={i} className="gap">
      <line x1={from[0] * SCALE} y1={from[1] * SCALE} x2={to[0] * SCALE} y2={to[1] * SCALE} />
      <text className="dimension" x={(from[0] + to[0]) / 2 * SCALE} y={(from[1] + to[1]) / 2 * SCALE} style={style}>{length.toFixed(2)}</text>
    </g>)}
    {guides.map(({ axis, at, from, to }) => {
      const [a, b] = (axis === 0 ? [[at, from], [at, to]] : [[from, at], [to, at]]).map(p => p.map(n => n * SCALE));
      return <line key={`${axis} ${at}`} className="guide" x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />;
    })}
  </g>;
}

const stretchAxis = (draft: Measurements, { wall }: Stretch) => createApartmentModel(draft).wallAxis(draft.walls.find(w => w.id === wall)!);
/** The stretch the Push/pull tool has marked, where it has been pulled to, with its width or the depth so far. */
function MarkedStretch({ draft, stretch, offset, u, onPointerDown }: { draft: Measurements; stretch: Stretch; offset: number; u: number; onPointerDown(e: React.PointerEvent): void }) {
  const axis = stretchAxis(draft, stretch), n: XZ = [-Math.sin(axis.angle), Math.cos(axis.angle)];
  const at = (along: number, out: number) => { const [x, z] = axis.at(Math.min(along, axis.length)); return [(x + n[0] * out) * SCALE, (z + n[1] * out) * SCALE]; };
  const [a, b] = [at(stretch.start, offset), at(stretch.start + stretch.width, offset)], middle = at(stretch.start + stretch.width / 2, offset);
  return <g className="stretch" data-stretch={stretch.wall} onPointerDown={onPointerDown}>
    <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth={14 * u} />
    {/* Arrows show which way it can go. */}
    {[1, -1].map(side => { const [dx, dz] = [n[0] * side, n[1] * side], tip = [middle[0] + dx * 24 * u, middle[1] + dz * 24 * u];
      return <path key={side} strokeWidth={2 * u} d={`M${middle[0] + dx * 9 * u} ${middle[1] + dz * 9 * u}L${tip[0]} ${tip[1]}M${tip[0] - dx * 6 * u + dz * 5 * u} ${tip[1] - dz * 6 * u - dx * 5 * u}L${tip[0]} ${tip[1]}L${tip[0] - dx * 6 * u - dz * 5 * u} ${tip[1] - dz * 6 * u + dx * 5 * u}`} />; })}
    <text className="dimension" x={middle[0]} y={middle[1] - 30 * u} style={{ fontSize: 12 * u, strokeWidth: 4 * u }}>{offset ? `${Math.abs(offset).toFixed(2)} m deep` : `${stretch.width.toFixed(2)} m`}</text>
  </g>;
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

/** Cells of the checker's grid as one path, a rectangle per unbroken row. */
function cellsPath({ nx, centre }: RoomShape['floor'], cells: number[]) {
  const sorted = [...cells].sort((a, b) => a - b), half = CELL / 2, parts: string[] = [];
  for (let n = 0; n < sorted.length;) {
    let last = n;
    while (sorted[last + 1] === sorted[last] + 1 && sorted[last + 1] % nx) last++;
    const [x0, z] = centre(sorted[n]), [x1] = centre(sorted[last]);
    parts.push(`M${(x0 - half) * SCALE} ${(z - half) * SCALE}H${(x1 + half) * SCALE}V${(z + half) * SCALE}H${(x0 - half) * SCALE}Z`);
    n = last + 1;
  }
  return parts.join('');
}

/** How the rooms are divided (#108): a colour per activity, and the floor that stays free. */
function Zones({ shape: { floor, zones, clear } }: { shape: RoomShape }) {
  const paths = useMemo(() => ({ clear: cellsPath(floor, [...clear.keys()].filter(i => clear[i])), zones: zones.map(z => cellsPath(floor, z.cells)) }), [floor, zones, clear]);
  return <g className="zones" aria-label="Zones">
    <path className="walkway" d={paths.clear} />
    {zones.map((z, i) => <path key={`${z.room} ${z.name}`} data-zone={`${z.room} ${z.name}`} className={`zone ${z.name}`} d={paths.zones[i]} />)}
  </g>;
}
