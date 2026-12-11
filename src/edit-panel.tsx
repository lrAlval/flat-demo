import type { Measurements } from './apartment-model';
import type { Design } from './designs';
import { findItem, inspectorFields, type Selection } from './editor-state';
import type { LayoutProblem } from './layout-ops';
import type { Validation } from './validate-measurements';

/** Sidebar body in Edit mode: the validation status strip and the inspector for the selection (ADR 0005). */
export function EditPanel({ draft, layout, problems, selection, validation, onSelect, onEdit, history }: {
  draft: Measurements; layout: Design | null; /** Design rules the furniture breaks: warnings here. */ problems: LayoutProblem[]; selection: Selection; validation: Validation; onSelect(selection: Selection): void;
  onEdit(key: string, value: number): void;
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
    {inspected
      ? <section className="inspector" aria-label="Inspector">
        <h2>{inspected.title}</h2>
        {inspected.fields.map(f => <label key={f.key} className="inspector-field">
          <span>{f.label}</span>
          <input type="number" step={f.unit === '°' ? 15 : .01} defaultValue={f.value.toFixed(2)} key={`${inspected.title}:${f.value}`} readOnly={f.derived}
            onBlur={e => {
              const n = Number(e.target.value);
              if (f.derived || !Number.isFinite(n) || n.toFixed(2) === f.value.toFixed(2)) return void (e.target.value = f.value.toFixed(2));
              onEdit(f.key, n);
            }}
            onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
          <small>{f.unit}</small>
          <i className={'badge ' + (f.derived ? 'derived' : f.status)} title={f.derived ? 'Derived from the plan' : f.source}>{f.derived ? 'derived' : f.status}</i>
        </label>)}
      </section>
      : <p className="inspector-empty">Select anything on the plan: a wall, corner, opening, room, soffit, fixture or piece of furniture. Esc deselects.</p>}
  </div>;
}
