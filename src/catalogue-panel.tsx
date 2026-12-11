import { useEffect, useRef, useState } from 'react';
import { browse } from './catalogue';
import { catalogue, type FurnitureItem } from './designs';
import type { Colours } from './furniture-model';
import { FurniturePicture } from './furniture-picture';

/** A press that travels further than this, in pixels, drags the piece out of the panel. */
const DRAG_PIXELS = 5;

/** The furniture catalogue beside the plan (#107): pictures by category, with search. Click or Enter places a piece; a mouse can drag it onto the plan. */
export function CataloguePanel({ swapping, colours, onPlace, onDrop, onClose }: {
  /** The catalogue item being swapped: only what can stand in for it shows. */ swapping?: FurnitureItem;
  colours: Colours; onPlace(item: string): void; onDrop(item: string, x: number, y: number): void; onClose(): void;
}) {
  const [search, setSearch] = useState(''), [over, setOver] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ item: FurnitureItem; x: number; y: number } | null>(null);
  const press = useRef<{ x: number; y: number } | null>(null), input = useRef<HTMLInputElement>(null), dragged = useRef(false);
  useEffect(() => input.current?.focus(), [swapping]);
  const groups = browse(catalogue, { search, instead: swapping?.id });
  const key = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey) return;
    e.stopPropagation(); // the editor's own shortcuts must not act on keys meant for the catalogue
    if (e.key === 'Escape') onClose();
  };
  const hold = (item: FurnitureItem) => ({
    onPointerDown: (e: React.PointerEvent) => {
      dragged.current = false;
      if (swapping || e.button !== 0 || e.pointerType === 'touch') return; // a finger scrolls the list, and taps to place
      press.current = { x: e.clientX, y: e.clientY };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (press.current && (drag || Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) > DRAG_PIXELS)) { dragged.current = true; setDrag({ item, x: e.clientX, y: e.clientY }); }
    },
    onPointerUp: (e: React.PointerEvent) => {
      press.current = null;
      if (drag) { setDrag(null); (e.currentTarget as HTMLElement).blur(); onDrop(item.id, e.clientX, e.clientY); }
    },
    onPointerCancel: () => { press.current = null; setDrag(null); },
    onClick: () => { if (!dragged.current) onPlace(item.id); },
  });
  return <section className="catalogue-panel" aria-label="Furniture catalogue" onKeyDown={key}>
    <header><h2>{swapping ? `Swap ${swapping.name}` : 'Furniture'}</h2><button onClick={onClose} aria-label="Close the catalogue">×</button>
      <input ref={input} type="search" placeholder="Search" aria-label="Search furniture" value={search} onChange={e => setSearch(e.target.value)} /></header>
    <div className="catalogue-list">
      {groups.map(({ category, items }) => <section key={category} aria-label={category}><h3>{category}</h3><ul>
        {items.map(item => <li key={item.id}><button data-item={item.id} {...hold(item)} title={swapping ? undefined : 'Drag onto the plan, or click to place'}
          onPointerEnter={() => setOver(item.id)} onPointerLeave={() => setOver(null)} onFocus={() => setOver(item.id)} onBlur={() => setOver(null)}>
          <FurniturePicture item={item} colours={colours} turning={over === item.id} />
          <b>{item.name}</b><small>{item.size.map(n => Math.round(n * 100)).join(' × ')} cm</small>
          {item.proposed && <i>Proposed addition</i>}
        </button></li>)}
      </ul></section>)}
      {!groups.length && <p>{search ? `Nothing called “${search}”.` : 'Nothing else can stand in for it.'}</p>}
    </div>
    {drag && <div className="catalogue-drag" style={{ left: drag.x, top: drag.y }}><FurniturePicture item={drag.item} colours={colours} /></div>}
  </section>;
}
