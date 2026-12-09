import { useMemo } from 'react';
import { createApartmentModel, type Measurements } from './apartment-model';
import type { ItemKind, Selection } from './editor-state';

const SCALE = 70, PAD = .6;

/**
 * The draft Space as an editable plan. Draw order is the hover priority of ADR 0002:
 * vertex handles over openings over walls over soffits over room floors.
 */
export function PlanView({ draft, selection, flagged, onSelect }: {
  draft: Measurements; selection: Selection; flagged: Set<string>; onSelect(selection: Selection): void;
}) {
  const model = useMemo(() => createApartmentModel(draft), [draft]);
  const points = Object.values(draft.vertices as Record<string, number[]>);
  const minX = Math.min(...points.map(p => p[0])) - PAD, minZ = Math.min(...points.map(p => p[1])) - PAD;
  const width = (Math.max(...points.map(p => p[0])) - minX + PAD) * SCALE, height = (Math.max(...points.map(p => p[1])) - minZ + PAD) * SCALE;
  const px = ([x, z]: number[]) => [(x - minX) * SCALE, (z - minZ) * SCALE];
  const cls = (kind: ItemKind, id: string, base: string) =>
    `${base}${selection?.kind === kind && selection.id === id ? ' selected' : ''}${flagged.has(id) ? ' flagged' : ''}`;
  const pick = (kind: ItemKind, id: string) => (event: React.PointerEvent) => { event.stopPropagation(); onSelect({ kind, id }); };

  return <svg className="plan-view" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Editable floor plan"
    onPointerDown={() => onSelect(null)}>
    {draft.rooms.map(r => <polygon key={r.id} data-id={r.id} className={cls('room', r.id, 'room')} fill={r.color}
      points={model.polygon(r.polygon).map(p => px(p).join(',')).join(' ')} onPointerDown={pick('room', r.id)} />)}
    {draft.soffits.map(s => {
      const { min, max } = model.soffitBox(s), [x0, z0] = px([min[0], min[2]]), [x1, z1] = px([max[0], max[2]]);
      return <rect key={s.id} data-id={s.id} className={cls('soffit', s.id, 'soffit')} x={Math.min(x0, x1)} y={Math.min(z0, z1)}
        width={Math.abs(x1 - x0)} height={Math.abs(z1 - z0)} onPointerDown={pick('soffit', s.id)} />;
    })}
    {draft.walls.map(w => {
      const [a, b] = [px(model.point(w.a)), px(model.point(w.b))];
      return <line key={w.id} data-id={w.id} className={cls('wall', w.id, 'wall')} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]}
        strokeWidth={Math.max(w.thickness * SCALE, 6)} onPointerDown={pick('wall', w.id)} />;
    })}
    {draft.openings.map(o => {
      const axis = model.wallAxis(draft.walls.find(w => w.id === o.wall)!), [a, b] = [px(axis.at(o.offset)), px(axis.at(o.offset + o.width))];
      return <line key={o.id} data-id={o.id} className={cls('opening', o.id, `opening ${o.type}`)} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]}
        onPointerDown={pick('opening', o.id)} />;
    })}
    {Object.keys(draft.vertices).map(id => {
      const [x, y] = px(model.point(id));
      return <g key={id}>
        <rect data-id={id} className={cls('vertex', id, 'handle')} x={x - 6} y={y - 6} width={12} height={12} onPointerDown={pick('vertex', id)} />
        <text className="vertex-id" x={x + 9} y={y - 8}>{id}</text>
      </g>;
    })}
  </svg>;
}
