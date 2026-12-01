// Throwaway UX prototype for #12 (ADR 0002-0004 behaviour). Dev only: open /prototype/plan-editor.html.
// shortcut: edits mutate the imported measurements in memory and remount the 3D scene; the real editor needs a draft store.
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import '../src/style.css';
import './plan-editor.css';
import { apartment } from '../src/apartment-model';
import { ApartmentScene } from '../src/scene';
import { visibility } from '../src/view-mode';

const data = apartment.measurements;
const V = data.vertices as Record<string, number[]>;
type XZ = [number, number];
type Sel = { kind: 'vertex' | 'wall' | 'opening' | 'room' | 'soffit'; id: string } | null;
type Tool = 'select' | 'wall' | 'door' | 'window';
const TOOLS: [Tool, string, string][] = [['select', 'V', 'Select'], ['wall', 'W', 'Wall'], ['door', 'D', 'Door'], ['window', 'N', 'Window']];
const GRID = 0.01, SNAP = 0.02, SCALE = 70, PAD = 0.6;
const round = (n: number) => Math.round(n / GRID) * GRID;
const fmt = (n: number) => n.toFixed(2);

/** Proper segment crossing (shared endpoints do not count). */
function crosses(a: XZ, b: XZ, c: XZ, d: XZ) {
  const o = (p: XZ, q: XZ, r: XZ) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}
const area = (ps: XZ[]) => Math.abs(ps.reduce((s, p, i) => { const q = ps[(i + 1) % ps.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;

type Msg = { msg: string; sel: Sel };
/** ADR 0004 in miniature: geometry errors block, the area guard warns. */
function validate() {
  const errors: Msg[] = [], warnings: Msg[] = [];
  for (const r of data.rooms) {
    const ps = apartment.polygon(r.polygon) as XZ[];
    const edges = ps.map((p, i) => [p, ps[(i + 1) % ps.length]] as [XZ, XZ]);
    const bad = edges.some((e, i) => edges.some((f, j) => j > i + 1 && !(i === 0 && j === edges.length - 1) && crosses(e[0], e[1], f[0], f[1])));
    if (bad || area(ps) < 1e-3) errors.push({ msg: `${r.name}: polygon crosses itself`, sel: { kind: 'room', id: r.id } });
  }
  // Rooms must still partition the perimeter: no edges crossing between rooms, areas summing to the perimeter.
  const edges = new Map<string, [XZ, XZ]>();
  for (const r of data.rooms) r.polygon.forEach((id, i) => { const b = r.polygon[(i + 1) % r.polygon.length]; edges.set([id, b].sort().join('-'), [V[id] as XZ, V[b] as XZ]); });
  const list = [...edges.values()];
  const crossing = list.some((e, i) => list.slice(i + 1).some(f => crosses(e[0], e[1], f[0], f[1])));
  const sum = data.rooms.reduce((s, r) => s + area(apartment.polygon(r.polygon) as XZ[]), 0);
  if (crossing || Math.abs(sum - area(apartment.polygon(data.perimeter) as XZ[])) > 1e-6) errors.push({ msg: 'Rooms overlap: they no longer partition the perimeter', sel: null });
  for (const o of data.openings) {
    const wall = data.walls.find(w => w.id === o.wall)!;
    if (o.offset + o.width > apartment.wallAxis(wall).length + 1e-6) errors.push({ msg: `${o.id} runs past wall ${wall.id}`, sel: { kind: 'opening', id: o.id } });
  }
  const gross = area(apartment.polygon(data.perimeter) as XZ[]);
  if (Math.abs(gross - 41.64) / 41.64 > 0.2) warnings.push({ msg: `Trace area ${fmt(gross)} m² is over 20% off 41.64`, sel: null });
  for (const r of data.rooms) if ((r.ceiling.status as string) === 'edited') warnings.push({ msg: `${r.name} ceiling edited without a new source`, sel: { kind: 'room', id: r.id } });
  return { errors, warnings };
}

const snapshot = () => JSON.stringify({ V, rooms: data.rooms.map(r => r.ceiling), openings: data.openings.map(o => [o.offset, o.width, o.height]), soffits: data.soffits.map(s => [s.depth, s.underside]) });
function restore(s: string) {
  const v = JSON.parse(s);
  for (const k of Object.keys(V)) V[k] = v.V[k];
  data.rooms.forEach((r, i) => Object.assign(r.ceiling, v.rooms[i]));
  data.openings.forEach((o, i) => { [o.offset, o.width, o.height] = v.openings[i]; });
  data.soffits.forEach((s, i) => { [s.depth, s.underside] = v.soffits[i]; });
}

function App() {
  const [, setVersion] = useState(0);
  const [sel, setSel] = useState<Sel>(null);
  const [hover, setHover] = useState<Sel>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [toast, setToast] = useState('');
  const [edited, setEdited] = useState<Set<string>>(new Set());
  const [drag, setDrag] = useState<{ id: string; start: string; rejected: boolean; snapTo?: string } | null>(null);
  const [split, setSplit] = useState(true);
  const history = useRef<{ undo: string[]; redo: string[] }>({ undo: [], redo: [] });
  const svg = useRef<SVGSVGElement>(null);
  const refresh = () => setVersion(v => v + 1);
  const commit = (before: string, keys: string[]) => {
    history.current.undo.push(before); history.current.redo = [];
    setEdited(e => new Set([...e, ...keys])); refresh();
  };
  const step = (from: 'undo' | 'redo', to: 'undo' | 'redo') => {
    const s = history.current[from].pop(); if (!s) return;
    history.current[to].push(snapshot()); restore(s); refresh();
  };
  const say = (msg: string) => { setToast(msg); setTimeout(() => setToast(''), 2400); };
  const pickTool = (t: Tool) => { setTool(t); if (t !== 'select') say(`Prototype: ${t} tool not wired (chained drawing per #8)`); };
  const { errors, warnings } = validate();
  const save = () => say(errors.length ? 'Fix errors before saving' : 'Prototype: save middleware (#11) not wired');

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      const k = e.key.toLowerCase();
      if (e.ctrlKey && k === 'z') { e.preventDefault(); if (e.shiftKey) step('redo', 'undo'); else step('undo', 'redo'); return; }
      if (e.ctrlKey && k === 's') { e.preventDefault(); save(); return; }
      if (k === 'escape') { setSel(null); setTool('select'); }
      if (k === 'delete') say('Prototype: delete follows ADR 0003, not wired');
      const t = TOOLS.find(([, key]) => key.toLowerCase() === k);
      if (t && !e.ctrlKey) pickTool(t[0]);
    };
    const leave = (e: BeforeUnloadEvent) => { if (history.current.undo.length) e.preventDefault(); };
    addEventListener('keydown', key); addEventListener('beforeunload', leave);
    return () => { removeEventListener('keydown', key); removeEventListener('beforeunload', leave); };
  });

  const xs = Object.values(V).map(v => v[0]), zs = Object.values(V).map(v => v[1]);
  const minX = Math.min(...xs) - PAD, minZ = Math.min(...zs) - PAD;
  const w = (Math.max(...xs) - minX + PAD) * SCALE, h = (Math.max(...zs) - minZ + PAD) * SCALE;
  const px = ([x, z]: number[]) => [(x - minX) * SCALE, (z - minZ) * SCALE];
  const toWorld = (e: React.PointerEvent): XZ => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());
    return [p.x / SCALE + minX, p.y / SCALE + minZ];
  };

  const move = (e: React.PointerEvent) => {
    if (!drag) return;
    let [x, z] = toWorld(e), snapTo: string | undefined;
    if (!e.altKey) {
      [x, z] = [round(x), round(z)];
      for (const [id, v] of Object.entries(V)) if (id !== drag.id && Math.hypot(v[0] - x, v[1] - z) < SNAP) { [x, z] = [v[0], v[1]]; snapTo = id; }
    }
    V[drag.id] = [x, z];
    // ADR 0003: openings clamp to their wall rather than rejecting the edit.
    for (const o of data.openings) {
      const len = apartment.wallAxis(data.walls.find(wl => wl.id === o.wall)!).length;
      const floor = (n: number) => Math.floor(n / GRID) * GRID;
      o.width = Math.min(o.width, floor(len)); o.offset = Math.max(0, Math.min(o.offset, floor(len - o.width)));
    }
    setDrag({ ...drag, rejected: validate().errors.length > 0, snapTo }); refresh();
  };
  const drop = () => {
    if (!drag) return;
    if (drag.rejected) { restore(drag.start); say('Rejected: edit would break a room polygon (ADR 0003)'); refresh(); }
    else if (drag.start !== snapshot()) commit(drag.start, [`vertex:${drag.id}`]);
    setDrag(null);
  };

  const live = drag ? data.walls.filter(wl => wl.a === drag.id || wl.b === drag.id) : [];
  const isSel = (k: string, id: string) => sel?.kind === k && sel.id === id;
  const isHover = (k: string, id: string) => hover?.kind === k && hover.id === id;
  const msgs = [...errors.map(m => ['err', m] as const), ...warnings.map(m => ['warn', m] as const)];

  return <main className="pe">
    <aside>
      <div className={'pe-status' + (errors.length ? ' bad' : '')}>
        <span>✗ {errors.length}</span>
        <span>△ {warnings.length}</span>
        <button disabled={!history.current.undo.length} onClick={() => step('undo', 'redo')} title="Ctrl+Z">↶</button>
        <button disabled={!history.current.redo.length} onClick={() => step('redo', 'undo')} title="Ctrl+Shift+Z">↷</button>
        <button className="save" disabled={errors.length > 0} onClick={save} title="Ctrl+S">Save{history.current.undo.length ? ' •' : ''}</button>
      </div>
      <ul className="pe-msgs">{msgs.map(([t, m], i) => <li key={i} className={t} onClick={() => m.sel && setSel(m.sel)}>{m.msg}</li>)}</ul>
      <div className="eyebrow">EDIT / STRUCTURE</div>
      <Inspector sel={sel} edited={edited} onChange={(key, fn) => { const before = snapshot(); fn(); commit(before, [key]); }} />
      <p className="pe-hint">Drag vertices · 1 cm grid · snaps to vertices within 2 cm · hold Alt to disable snapping · Esc deselects</p>
    </aside>
    <section className="pe-stage">
      <div className="pe-toolbar">
        {TOOLS.map(([t, k, label]) => <button key={t} aria-pressed={tool === t} onClick={() => pickTool(t)}>{label} <kbd>{k}</kbd></button>)}
        <span />
        <button aria-pressed={split} onClick={() => setSplit(s => !s)}>3D preview</button>
      </div>
      <div className="pe-panes">
        <div className="pe-plan">
          <svg ref={svg} viewBox={`0 0 ${w} ${h}`} onPointerMove={move} onPointerUp={drop} onPointerLeave={drop}
            onPointerDown={e => { if (e.target === svg.current) setSel(null); }}>
            {data.rooms.map(r => <polygon key={r.id} points={apartment.polygon(r.polygon).map(p => px(p).join(',')).join(' ')}
              fill={r.color} fillOpacity={isSel('room', r.id) ? .9 : .55} className={errors.some(e => e.sel?.id === r.id) ? 'err' : ''}
              onPointerEnter={() => setHover({ kind: 'room', id: r.id })} onPointerLeave={() => setHover(null)}
              onPointerDown={() => setSel({ kind: 'room', id: r.id })} />)}
            {data.soffits.map(s => {
              const b = apartment.soffitBox(s), [x0, z0] = px([b.min[0], b.min[2]]), [x1, z1] = px([b.max[0], b.max[2]]);
              return <rect key={s.id} x={Math.min(x0, x1)} y={Math.min(z0, z1)} width={Math.abs(x1 - x0)} height={Math.abs(z1 - z0)}
                className={'soffit' + (isSel('soffit', s.id) ? ' sel' : '')} onPointerDown={() => setSel({ kind: 'soffit', id: s.id })} />;
            })}
            {data.walls.map(wl => {
              const [a, b] = [px(V[wl.a]), px(V[wl.b])], ed = edited.has(`vertex:${wl.a}`) || edited.has(`vertex:${wl.b}`);
              const cls = 'wall' + (isSel('wall', wl.id) ? ' sel' : isHover('wall', wl.id) ? ' hover' : '') + (ed ? ' edited' : '') + (drag?.rejected && live.includes(wl) ? ' rejected' : '');
              return <line key={wl.id} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeWidth={Math.max(wl.thickness * SCALE, 5)} className={cls}
                onPointerEnter={() => setHover({ kind: 'wall', id: wl.id })} onPointerLeave={() => setHover(null)}
                onPointerDown={() => setSel({ kind: 'wall', id: wl.id })} />;
            })}
            {data.openings.map(o => {
              const ax = apartment.wallAxis(data.walls.find(x => x.id === o.wall)!), [a, b] = [px(ax.at(o.offset)), px(ax.at(o.offset + o.width))];
              return <line key={o.id} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className={'opening ' + o.type + (isSel('opening', o.id) ? ' sel' : '')}
                onPointerDown={() => setSel({ kind: 'opening', id: o.id })} />;
            })}
            {live.map(wl => {
              const ax = apartment.wallAxis(wl), [x, y] = px(ax.at(ax.length / 2));
              return <text key={wl.id} x={x} y={y - 8} className={'dim' + (drag?.rejected ? ' rejected' : '')}>{fmt(ax.length)} m</text>;
            })}
            {Object.entries(V).map(([id, v]) => {
              const [x, y] = px(v), on = isSel('vertex', id) || drag?.id === id;
              return <g key={id}>
                <rect x={x - 5} y={y - 5} width={10} height={10}
                  className={'handle' + (on ? ' sel' : '') + (drag?.snapTo === id ? ' snap' : '') + (edited.has(`vertex:${id}`) ? ' edited' : '')}
                  onPointerDown={e => { e.stopPropagation(); svg.current!.setPointerCapture(e.pointerId); setSel({ kind: 'vertex', id }); setDrag({ id, start: snapshot(), rejected: false }); }} />
                <text x={x + 8} y={y - 7} className="vid">{id}</text>
              </g>;
            })}
          </svg>
          {toast && <div className="pe-toast">{toast}</div>}
        </div>
        {split && <div className="pe-3d">
          <Canvas camera={{ position: [15, 14, 17], fov: 40 }}>
            <color attach="background" args={['#eeede8']} />
            <ambientLight intensity={1.4} /><directionalLight position={[2, 10, 4]} intensity={2} />
            <ApartmentScene key={snapshot()} visible={visibility('3d', { ceiling: false, labels: false, measurements: false })} />
            <OrbitControls target={[3.8, 0, 3]} makeDefault />
          </Canvas>
          <span className="pe-3d-label">Live 3D · click-to-select not wired</span>
        </div>}
      </div>
    </section>
  </main>;
}

type Field = { label: string; value: number; status: string; source?: string; key: string; set(n: number): void };
function Inspector({ sel, edited, onChange }: { sel: Sel; edited: Set<string>; onChange(key: string, fn: () => void): void }) {
  if (!sel) return <p className="pe-empty">Select a vertex, wall, opening, room or soffit on the plan.</p>;
  const fields: Field[] = [];
  let title = sel.id;
  if (sel.kind === 'vertex') {
    const v = V[sel.id], st = edited.has(`vertex:${sel.id}`) ? 'edited' : 'estimated';
    title = `Vertex ${sel.id}`;
    fields.push({ label: 'X', value: v[0], status: st, source: data.provenance.estimated, key: `vertex:${sel.id}`, set: n => { V[sel.id] = [round(n), v[1]]; } },
      { label: 'Z', value: v[1], status: st, source: data.provenance.estimated, key: `vertex:${sel.id}`, set: n => { V[sel.id] = [v[0], round(n)]; } });
  } else if (sel.kind === 'wall') {
    const wl = data.walls.find(w => w.id === sel.id)!;
    title = `Wall ${wl.a}–${wl.b}`;
    fields.push({ label: 'Length', value: apartment.wallAxis(wl).length, status: wl.status, key: '', set: () => {} },
      { label: 'Thickness', value: wl.thickness, status: wl.status, key: `wall:${wl.id}`, set: n => { wl.thickness = n; } });
  } else if (sel.kind === 'opening') {
    const o = data.openings.find(o => o.id === sel.id)!, len = apartment.wallAxis(data.walls.find(w => w.id === o.wall)!).length;
    title = `${o.type} ${o.id}`;
    // ADR 0003: openings clamp to their wall instead of being rejected.
    fields.push({ label: 'Offset', value: o.offset, status: o.status, key: `opening:${o.id}`, set: n => { o.offset = Math.max(0, Math.min(round(n), len - o.width)); } },
      { label: 'Width', value: o.width, status: o.status, key: `opening:${o.id}`, set: n => { o.width = Math.max(.1, Math.min(round(n), len - o.offset)); } },
      { label: 'Height', value: o.height, status: o.status, key: `opening:${o.id}`, set: n => { o.height = n; } });
  } else if (sel.kind === 'room') {
    const r = data.rooms.find(r => r.id === sel.id)!;
    title = r.name;
    fields.push({ label: 'Ceiling', value: r.ceiling.height, status: r.ceiling.status, source: r.ceiling.source, key: `room:${r.id}`,
      set: n => { r.ceiling.height = n; (r.ceiling as { status: string }).status = 'edited'; } });
  } else {
    const s = data.soffits.find(s => s.id === sel.id)!;
    title = `Soffit ${s.id}`;
    fields.push({ label: 'Depth', value: s.depth, status: s.status, source: s.source, key: `soffit:${s.id}`, set: n => { s.depth = n; } },
      { label: 'Underside', value: s.underside, status: s.status, source: s.source, key: `soffit:${s.id}`, set: n => { s.underside = n; } });
  }
  return <div className="pe-inspector">
    <h2>{title}</h2>
    {fields.map(f => {
      const status = edited.has(f.key) ? 'edited' : f.status;
      return <label key={f.label} className="pe-field">
        <span>{f.label}</span>
        <input type="number" step={0.01} defaultValue={fmt(f.value)} key={`${title}${f.value}`} readOnly={!f.key}
          onBlur={e => {
            const n = Number(e.target.value);
            if (!f.key || !Number.isFinite(n) || fmt(n) === fmt(f.value)) return;
            if (f.status === 'verified' && !confirm('This value is drawing-verified. Edit it and downgrade to "edited"?')) { e.target.value = fmt(f.value); return; }
            onChange(f.key, () => f.set(n));
          }}
          onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
        <small>m</small>
        <i className={'badge ' + status} title={f.source ?? 'No source recorded'}>{status}</i>
      </label>;
    })}
  </div>;
}

createRoot(document.getElementById('root')!).render(<App />);
