import { useState } from 'react';
import { diffDesigns, type MixRecipe } from './design-actions';
import type { DesignCheck, Layout } from './design-check';
import { catalogue, type Design, type DesignStatus } from './designs';

const ORDER: DesignStatus[] = ['chosen', 'kept', 'proposed', 'rejected'];

/**
 * Sidebar body in Design mode (ADR 0006): the gallery, the previewed Design's verdict and scorecard, and,
 * with the dev server, keep / reject / choose, notes and mixing. Viewing works in any build.
 */
export function DesignPanel({ designs, previewId, compareId, check, writable, notice, onPreview, onCompare, onStatus, onNotes, onMix }: {
  designs: Design[]; previewId: string | null; compareId: string | null; check: DesignCheck | null; writable: boolean; notice: string | null;
  onPreview(id: string): void; onCompare(id: string | null): void; onStatus(id: string, status: DesignStatus): void;
  onNotes(id: string, notes: string): void; onMix(recipe: MixRecipe): void;
}) {
  const preview = designs.find(d => d.id === previewId) ?? null;
  const sorted = [...designs].sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
  return <div className="design-panel">
    <div className="eyebrow">DESIGN / PROPOSALS</div>
    <ul className="design-gallery" aria-label="Designs">{sorted.map(d => <li key={d.id}>
      <button aria-pressed={d.id === previewId} onClick={() => onPreview(d.id)}>
        <span className="swatches">{[d.palette.walls, d.palette.floor, d.palette.secondary, d.palette.accent].map((c, i) => <i key={i} style={{ background: c }} />)}</span>
        <span>{d.name}</span><small className={'status ' + d.status}>{d.status}</small>
      </button>
    </li>)}</ul>
    {notice && <p className="design-notice" role="alert">{notice}</p>}
    {preview && check && <section className="design-verdict" aria-label="Verdict">
      <h2>{preview.name}</h2>
      <p className={check.ok ? 'ok' : 'bad'}>{check.ok ? 'Fits the flat and the program' : `${check.rejections.length + check.stale.length} problems`}</p>
      {!check.ok && <ul className="design-problems">
        {check.rejections.map((r, i) => <li key={i}><b>{r.rule}</b> {r.message}</li>)}
        {check.stale.map(s => <li key={s.id}><b>stale</b> {s.id}: {s.reason}</li>)}
      </ul>}
      <dl className="scorecard">
        <dt>60-30-10</dt><dd>{Math.round(check.scorecard.colour.score * 100)}% <small>({check.scorecard.colour.shares.slice(0, 3).map(s => Math.round(s.share * 100)).join(' / ')})</small></dd>
        <dt>Focal points</dt><dd>{Object.entries(check.scorecard.focal).map(([room, ok]) => `${room} ${ok ? '✓' : '✗'}`).join(' · ') || '-'}</dd>
        <dt>Multifunction</dt><dd>{Math.round(check.scorecard.multifunction * 100)}%</dd>
        <dt>Extras</dt><dd className="neutral">{check.scorecard.optional.filter(o => o.met).length} / {check.scorecard.optional.length} optional uses</dd>
      </dl>
      <LayoutScores layout={check.scorecard.layout} />
      <p className="design-notes-text">{preview.notes}</p>
      <label className="compare">Compare with
        <select value={compareId ?? ''} onChange={e => onCompare(e.target.value || null)}>
          <option value="">-</option>
          {designs.filter(d => d.id !== preview.id).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </label>
      <DesignDiff from={designs.find(d => d.id === compareId) ?? designs.find(d => d.status === 'chosen' && d.id !== preview.id)} to={preview} />
      {writable && <>
        <div className="views design-actions">
          <button onClick={() => onStatus(preview.id, 'kept')} disabled={preview.status === 'kept'}>Keep</button>
          <button onClick={() => onStatus(preview.id, 'rejected')} disabled={preview.status === 'rejected'}>Reject</button>
          <button onClick={() => onStatus(preview.id, 'chosen')} disabled={preview.status === 'chosen' || !check.ok}
            title={check.ok ? 'Show this Design in Live' : 'Only a Design that passes the checker can be chosen'}>Choose</button>
        </div>
        <label className="design-notes">Notes for the next round
          <textarea key={preview.id} defaultValue={preview.notes} rows={3} onBlur={e => e.target.value !== preview.notes && onNotes(preview.id, e.target.value)} />
        </label>
        <Mixer key={preview.id} designs={designs.filter(d => d.status !== 'rejected')} base={preview} onMix={onMix} />
      </>}
    </section>}
  </div>;
}

/** What the previewed Design changes from the compared one (or, with none picked, from the chosen one). */
function DesignDiff({ from, to }: { from?: Design; to: Design }) {
  if (!from) return null;
  const { palette, rooms } = diffDesigns(from, to);
  const names = (items: string[]) => items.map(i => catalogue.item(i).name).join(', ');
  return <section className="design-diff" aria-label="Differences">
    <h3>Changes from {from.name}</h3>
    {!palette.length && !rooms.length && <p>Same furniture and palette.</p>}
    {palette.length > 0 && <p><b>palette</b> {palette.map(k => <span key={k}><i className="chip" style={{ background: from.palette[k] }} />→<i className="chip" style={{ background: to.palette[k] }} /> {k} </span>)}</p>}
    <ul>{rooms.map(r => <li key={r.room}><b>{r.room}</b>
      {r.added.length > 0 && <span className="added"> adds {names(r.added)}</span>}
      {r.removed.length > 0 && <span className="removed"> drops {names(r.removed)}</span>}
      {r.moved.length > 0 && <span className="moved"> moves {names(r.moved)}</span>}
    </li>)}</ul>
  </section>;
}

const pct = (n: number) => `${Math.round(n * 100)}%`;

/** Practicality, one line per score with what to fix (ADR 0006 amendment). */
export function LayoutScores({ layout: { zoning, freeFloor, paths, orientation } }: { layout: Layout }) {
  const detour = paths.zones.reduce((a, z) => z.ratio > a.ratio ? z : a, { zone: '', ratio: 1 });
  const lines: [string, number, string][] = [
    ['Zoning', zoning.score, zoning.issues[0] ?? 'zones are compact and separate'],
    ['Free floor', freeFloor.score, Object.entries(freeFloor.rooms).map(([room, s]) => `${room} ${pct(s)}`).join(' · ')],
    ['Paths', paths.score, detour.zone ? `longest detour: ${detour.zone} ×${detour.ratio.toFixed(2)}` : 'direct'],
    ['Orientation', orientation.score, orientation.issues[0] ?? 'desks, sofa and bed well turned'],
  ];
  return <dl className="scorecard layout-scores" aria-label="Layout">
    {lines.map(([name, score, reason]) => <div key={name}><dt>{name}</dt><dd>{pct(score)} <small>{reason}</small></dd></div>)}
  </dl>;
}

/** Pick each room's furniture and the palette from any Design; the result is checked before it is saved. */
function Mixer({ designs, base, onMix }: { designs: Design[]; base: Design; onMix(recipe: MixRecipe): void }) {
  const rooms = [...new Set(designs.flatMap(d => d.placements.map(p => p.room)))];
  const [recipe, setRecipe] = useState<MixRecipe>({ rooms: Object.fromEntries(rooms.map(r => [r, base.id])), palette: base.id });
  const pick = (value: string, onChange: (id: string) => void) => <select value={value} onChange={e => onChange(e.target.value)}>
    {designs.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
  </select>;
  return <details className="mixer">
    <summary>Mix rooms and palette</summary>
    {rooms.map(room => <label key={room}>{room}{pick(recipe.rooms[room] ?? base.id, id => setRecipe(r => ({ ...r, rooms: { ...r.rooms, [room]: id } })))}</label>)}
    <label>palette{pick(recipe.palette, id => setRecipe(r => ({ ...r, palette: id })))}</label>
    <button onClick={() => onMix(recipe)}>Mix and check</button>
  </details>;
}
