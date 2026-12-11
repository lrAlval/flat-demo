import type { Measurements } from './apartment-model';
import type { Design } from './designs';
import { findItem, inspectorFields, type Selection } from './editor-state';
import type { LayoutProblem } from './layout-ops';
import { styles, type Style } from './styles';
import { sidesOf, type Stretch } from './structure-ops';
import type { Validation } from './validate-measurements';

/** Sidebar body in Edit mode: the validation status strip and the inspector for the selection (ADR 0005). */
export function EditPanel({ draft, layout, problems, selection, validation, onSelect, onEdit, locked, onLock, pushing, stretch, onPush, onStyle, onFeature, history }: {
  draft: Measurements; layout: Design | null; /** Design rules the furniture breaks: warnings here. */ problems: LayoutProblem[]; selection: Selection; validation: Validation; onSelect(selection: Selection): void;
  onEdit(key: string, value: number): void;
  /** The selection is locked; `onLock` switches that, and is null for what has no lock of its own (corners). */
  locked: boolean; onLock: (() => void) | null;
  /** The Push/pull tool is on, with the stretch it has marked; `depth` is towards the wall's left. */
  pushing: boolean; stretch: Stretch | null; onPush(stretch: Stretch, depth: number): void;
  onStyle(style: Style): void;
  /** Makes the selected wall a feature wall of the layout, or plain again; null when no wall is selected. */ onFeature: (() => void) | null;
  history: { canUndo: boolean; canRedo: boolean; dirty: boolean; saving: boolean; onUndo(): void; onRedo(): void; onSave(): void };
}) {
  const { errors } = validation, warnings = [...validation.warnings, ...problems];
  const entry = (level: string) => (f: { id: string; message: string; piece?: boolean }) =>
    ({ level, message: f.message, target: f.piece ? { kind: 'piece' as const, id: f.id } : findItem(draft, f.id) });
  const messages = [...errors.map(entry('error')), ...warnings.map(entry('warning'))];
  const inspected = inspectorFields(draft, selection, layout);
  return <div className="edit-panel">
    <div className={'status-strip' + (errors.length ? ' has-errors' : '')} role="status" aria-label="Validation">
      <span>{errors.length} {errors.length === 1 ? 'error' : 'errors'}</span>
      <span>{warnings.length} {warnings.length === 1 ? 'warning' : 'warnings'}</span>
      <button disabled={!history.canUndo} onClick={history.onUndo} title="Ctrl+Z" aria-label="Undo">↶</button>
      <button disabled={!history.canRedo} onClick={history.onRedo} title="Ctrl+Shift+Z" aria-label="Redo">↷</button>
      <button className="save" disabled={errors.length > 0 || !history.dirty || history.saving} onClick={history.onSave}
        title={errors.length ? 'Fix the errors before saving' : 'Ctrl+S'}>{history.saving ? 'Saving…' : 'Save'}</button>
    </div>
    {messages.length > 0 && <ul className="status-messages">{messages.map(({ level, message, target }, i) => <li key={i} className={level}>
        {target ? <button onClick={() => onSelect(target)}>{message}</button> : <span>{message}</span>}
      </li>)}</ul>}
    <div className="eyebrow">EDIT / PLAN</div>
    {pushing ? <PushPullForm draft={draft} stretch={stretch} onPush={onPush} /> : inspected
      ? <section className="inspector" aria-label="Inspector">
        <h2>{inspected.title}</h2>
        {onLock ? <button className="lock" aria-pressed={locked} onClick={onLock} title="L">{locked ? 'Locked - unlock to edit' : 'Lock'}</button>
          : locked && <p className="inspector-empty">On a locked wall. Unlock the wall to move this corner.</p>}
        {onFeature && layout && selection?.kind === 'wall' && <button className="lock" aria-pressed={!!layout.featureWalls?.includes(selection.id)} onClick={onFeature}>Feature wall</button>}
        {inspected.fields.map(f => <label key={f.key} className="inspector-field">
          <span>{f.label}</span>
          <input type="number" step={f.unit === '°' ? 15 : .01} defaultValue={f.value.toFixed(2)} key={`${inspected.title}:${f.value}`} readOnly={f.derived || locked}
            onBlur={e => {
              const n = Number(e.target.value);
              if (f.derived || locked || !Number.isFinite(n) || n.toFixed(2) === f.value.toFixed(2)) return void (e.target.value = f.value.toFixed(2));
              onEdit(f.key, n);
            }}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
          <small>{f.unit}</small>
          <i className={'badge ' + (f.derived ? 'derived' : f.status)} title={f.derived ? 'Derived from the plan' : f.source}>{f.derived ? 'derived' : f.status}</i>
        </label>)}
      </section>
      : <p className="inspector-empty">Select anything on the plan: a wall, corner, opening, room, soffit, fixture or piece of furniture. Esc deselects.</p>}
    {layout && <section aria-label="Style"><h2>Style</h2>
      <div className="styles">{styles.map(s => <button key={s.id} aria-pressed={layout.style === s.id} onClick={() => onStyle(s)}>
        <span className="swatches">{[s.palette.walls, s.palette.floor, s.palette.secondary, s.palette.accent].map((c, i) => <i key={i} style={{ background: c }} />)}</span>{s.name}</button>)}</div>
    </section>}
  </div>;
}

/** Exact numbers for the Push/pull tool: where on the wall, how wide, how deep and towards which side. */
function PushPullForm({ draft, stretch, onPush }: { draft: Measurements; stretch: Stretch | null; onPush(stretch: Stretch, depth: number): void }) {
  if (!stretch || !draft.walls.some(w => w.id === stretch.wall)) return <p className="inspector-empty">Drag along a wall to mark a stretch, or click for 0.60 m. Then drag the stretch in or out, or type its size here.</p>;
  const sides = sidesOf(draft, { wall: stretch.wall, offset: stretch.start, width: stretch.width }).map(id => draft.rooms.find(r => r.id === id)?.name ?? 'Outside');
  const names = sides[0] === sides[1] ? sides.map((s, i) => `${s}, side ${i + 1}`) : sides;
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget), value = (key: string) => Number(form.get(key));
    onPush({ wall: stretch.wall, start: value('start'), width: value('width') }, value('depth') * (form.get('towards') === '0' ? 1 : -1));
  };
  return <form className="inspector" aria-label="Push or pull" key={JSON.stringify(stretch)} onSubmit={submit}>
    <h2>Push or pull</h2>
    {([['start', 'Start', stretch.start], ['width', 'Width', stretch.width], ['depth', 'Depth', .3]] as const).map(([name, label, value]) => <label key={name} className="inspector-field">
      <span>{label}</span><input type="number" name={name} min={name === 'start' ? 0 : .01} step={.01} required defaultValue={value.toFixed(2)} /><small>m</small>
    </label>)}
    <label className="inspector-field towards"><span>Towards</span><select name="towards">{names.map((name, i) => <option key={i} value={i}>{name}</option>)}</select></label>
    <button className="apply">Apply</button>
  </form>;
}
