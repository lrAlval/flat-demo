import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/** A menu at a point on screen: arrow keys move, Enter picks, Esc or a press elsewhere closes it. */
export function ContextMenu<Action extends string>({ x, y, label, items, onPick, onClose }: {
  x: number; y: number; label: string; items: { action: Action; label: string; shortcut?: string }[]; onPick(action: Action): void; onClose(): void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: x, top: y });
  // Keep the whole menu on screen, then move focus into it; focus goes back where it was on closing.
  useLayoutEffect(() => {
    const { width, height } = menu.current!.getBoundingClientRect();
    setPlace({ left: Math.max(4, Math.min(x, innerWidth - width - 4)), top: Math.max(4, Math.min(y, innerHeight - height - 4)) });
  }, [x, y]);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    menu.current!.querySelector('button')?.focus();
    return () => before?.focus?.();
  }, []);
  useEffect(() => {
    const outside = (e: PointerEvent) => { if (!menu.current!.contains(e.target as Node)) onClose(); };
    addEventListener('pointerdown', outside, true);
    addEventListener('blur', onClose);
    return () => { removeEventListener('pointerdown', outside, true); removeEventListener('blur', onClose); };
  }, [onClose]);
  const key = (e: React.KeyboardEvent) => {
    // The editor's own shortcuts must not act on keys meant for the menu.
    e.stopPropagation();
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); return onClose(); }
    const buttons = Array.from(menu.current!.querySelectorAll('button')), at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: buttons.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    buttons[(next + buttons.length) % buttons.length].focus();
  };
  return <div ref={menu} className="context-menu" role="menu" aria-label={label} style={place} onKeyDown={key} onContextMenu={e => e.preventDefault()}>
    {items.map(item => <button key={item.action} role="menuitem" tabIndex={-1} className={item.action === 'delete' ? 'danger' : undefined} onClick={() => { onClose(); onPick(item.action); }}>
      <span>{item.label}</span>{item.shortcut && <kbd>{item.shortcut}</kbd>}
    </button>)}
  </div>;
}
