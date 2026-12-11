import { useEffect, useMemo, useRef, useState } from 'react';
import { createApartmentModel, type Measurements } from './apartment-model';
import { footprint } from './design-check';
import { LayoutScores } from './design-panel';
import { catalogue, type Design } from './designs';
import type { GeneratedLayouts, LayoutOption } from './generate';
import type { GenerateReply } from './generate-worker';
import { frameAround } from './plan-frame';

type Plan = { draft: Measurements; layout: Design | null };
type Run = { from: Plan; room: string | null; progress: number; result?: GeneratedLayouts; error?: string };

/** Suggested layouts beside the plan (#109): what to plan, then up to three options with their plan, scores and what did not fit. */
export function GeneratePanel({ now, hidden, onUse, onClose }: {
  now: Plan; hidden: boolean; /** Put an option on the plan; returns how the layout landed. */ onUse(option: LayoutOption): Design | null; onClose(): void;
}) {
  const [room, setRoom] = useState<string | null>(null), [keepAll, setKeepAll] = useState(false), [run, setRun] = useState<Run | null>(null);
  const [used, setUsed] = useState<{ option: LayoutOption; layout: Design | null } | null>(null);
  const worker = useRef<Worker>(undefined);
  useEffect(() => () => worker.current?.terminate(), []);
  const planning = run && !run.result && !run.error;
  const stop = () => { worker.current?.terminate(); setRun(null); };
  const start = () => {
    worker.current?.terminate();
    const { draft, layout } = now, w = worker.current = new Worker(new URL('./generate-worker.ts', import.meta.url), { type: 'module' });
    setUsed(null);
    setRun({ from: now, room, progress: 0 });
    w.onmessage = ({ data }: MessageEvent<GenerateReply>) => {
      setRun(r => r && ('progress' in data ? { ...r, progress: data.progress } : { ...r, result: data.result }));
      if ('result' in data) w.terminate();
    };
    w.onerror = e => { setRun(r => r && { ...r, error: e.message || 'the planner could not start' }); w.terminate(); };
    w.postMessage({ layout: layout!, space: draft, room, keepAll });
  };
  // An option replaces what it was planned from, so it must not overwrite edits made since.
  const current = run && now.draft === run.from.draft && (now.layout === run.from.layout || (used !== null && now.layout === used.layout));
  return <section className="catalogue-panel suggestions" aria-label="Suggested layouts" hidden={hidden}
    onKeyDown={e => { if (e.ctrlKey || e.metaKey) return; e.stopPropagation(); if (e.key === 'Escape') onClose(); }}>
    <header><h2>Suggest a layout</h2><button onClick={onClose} aria-label="Close the suggestions">×</button>
      <div className="suggest-form">
        <label>Plan <select value={room ?? ''} onChange={e => setRoom(e.target.value || null)} disabled={!!planning}>
          <option value="">the whole flat</option>{now.draft.rooms.map(r => <option key={r.id} value={r.id}>{r.id}</option>)}
        </select></label>
        <label><input type="checkbox" checked={keepAll} onChange={e => setKeepAll(e.target.checked)} disabled={!!planning} /> Keep my furniture, only add what is missing</label>
        {!keepAll && <small>Locked pieces stay where they are. The rest is planned afresh.</small>}
        {planning ? <button className="suggest" onClick={stop}>Stop</button>
          : <button className="suggest" onClick={start} disabled={!now.layout} title={now.layout ? undefined : 'Choose a Design first'}>Suggest layouts</button>}
        {planning && <progress value={run.progress} aria-label="Planning" />}
      </div></header>
    <div className="catalogue-list" aria-live="polite">
      {run?.error && <p role="alert">No suggestions: {run.error}</p>}
      {run?.result && !current && <p role="alert">The plan changed since these were made. Suggest again to use one, or undo your edits.</p>}
      {run?.result?.options.map(option => !option.added.length ? <article key={option.name}><h3>Nothing to add</h3><p>Everything that fits is already there.</p><Missing option={option} /></article> : <article key={option.name} aria-label={option.name}>
        <OptionPlan option={option} space={run.from.draft} room={run.room} />
        <h3>{option.name}</h3><p>{option.reason}</p>
        <LayoutScores layout={option.check.scorecard.layout} />
        {option.problems.length > 0 && <p className="bad">Already wrong: {option.problems.join('; ')}</p>}
        <Missing option={option} />
        <button className="suggest" aria-pressed={current === true && used?.option === option && now.layout === used.layout} disabled={!current}
          onClick={() => setUsed({ option, layout: onUse(option) })}>{current && used?.option === option && now.layout === used.layout ? 'On the plan' : 'Use this layout'}</button>
      </article>)}
      {run?.result?.dropped.map(d => <p key={d.name}><b>{d.name}</b> is not possible here: {d.reason}</p>)}
    </div>
  </section>;
}

function Missing({ option: { missing, added } }: { option: LayoutOption }) {
  const essential = missing.filter(m => m.essential), rest = missing.filter(m => !m.essential);
  const list = (items: typeof missing) => <ul className="missing">{items.map((m, i) => <li key={i}><b>{m.label}</b> {m.reason}</li>)}</ul>;
  return <>
    {essential.length > 0 && <div className="bad"><b>Essentials that do not fit</b>{list(essential)}</div>}
    <details><summary>Adds {added.length} {added.length === 1 ? 'piece' : 'pieces'}{rest.length > 0 && `, leaves out ${rest.length}`}</summary>{list(rest)}</details>
  </>;
}

/** The option seen from above. Pieces it adds stand out from those that were kept. */
function OptionPlan({ option: { layout, added, name }, space, room }: { option: LayoutOption; space: Measurements; room: string | null }) {
  const model = useMemo(() => createApartmentModel(space), [space]), fresh = new Set(added);
  const frame = frameAround(room ? model.polygon(model.room(room).polygon) : Object.values(space.vertices), .15);
  return <svg className="option-plan" viewBox={`${frame.x} ${frame.z} ${frame.width} ${frame.depth}`} role="img" aria-label={`Plan of ${name}`}>
    {space.rooms.map(r => <polygon key={r.id} className="floor" points={model.polygon(r.polygon).join(' ')} />)}
    {space.fixtures.map(f => <rect key={f.id} className="fixture" x={f.position[0] - f.size[0] / 2} y={f.position[2] - f.size[2] / 2} width={f.size[0]} height={f.size[2]} />)}
    {space.walls.map(w => { const { a, b } = model.wallAxis(w); return <line key={w.id} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth={w.thickness} />; })}
    {layout.placements.map(p => <polygon key={p.id} className={fresh.has(p.id) ? 'piece added' : 'piece'} points={footprint(p, catalogue).corners.join(' ')}><title>{catalogue.item(p.item).name}</title></polygon>)}
  </svg>;
}
