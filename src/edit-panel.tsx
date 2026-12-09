import type { Measurements } from './apartment-model';
import { findItem, inspectorFields, type Selection } from './editor-state';
import type { Validation } from './validate-measurements';

/** Sidebar body in Edit mode: the validation status strip and the inspector for the selection (ADR 0005). */
export function EditPanel({ draft, selection, validation, onSelect }: {
  draft: Measurements; selection: Selection; validation: Validation; onSelect(selection: Selection): void;
}) {
  const { errors, warnings } = validation;
  const messages = [...errors.map(f => ({ ...f, level: 'error' })), ...warnings.map(f => ({ ...f, level: 'warning' }))];
  const inspected = inspectorFields(draft, selection);
  return <div className="edit-panel">
    <div className={'status-strip' + (errors.length ? ' has-errors' : '')} role="status" aria-label="Validation">
      <span>{errors.length} {errors.length === 1 ? 'error' : 'errors'}</span>
      <span>{warnings.length} {warnings.length === 1 ? 'warning' : 'warnings'}</span>
    </div>
    {messages.length > 0 && <ul className="status-messages">{messages.map((m, i) => {
      const target = findItem(draft, m.id);
      return <li key={i} className={m.level}>
        {target ? <button onClick={() => onSelect(target)}>{m.message}</button> : <span>{m.message}</span>}
      </li>;
    })}</ul>}
    <div className="eyebrow">EDIT / STRUCTURE</div>
    {inspected
      ? <section className="inspector" aria-label="Inspector">
        <h2>{inspected.title}</h2>
        {inspected.fields.map(f => <label key={f.key} className="inspector-field">
          <span>{f.label}</span>
          <input type="number" step={.01} value={f.value.toFixed(2)} readOnly aria-readonly="true" />
          <small>{f.unit}</small>
          <i className={'badge ' + (f.derived ? 'derived' : f.status)} title={f.derived ? 'Derived from the plan' : f.source}>{f.derived ? 'derived' : f.status}</i>
        </label>)}
      </section>
      : <p className="inspector-empty">Select a vertex, wall, opening, room or soffit on the plan. Esc deselects.</p>}
  </div>;
}
