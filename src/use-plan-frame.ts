import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { XZ } from './apartment-model';
import { centreOf, panBy, ZOOM_STEP, zoomAt, type Frame } from './plan-frame';

/** Pointer position in metres on a plan drawn at `scale` SVG units per metre. */
export function planPoint(svg: SVGSVGElement, e: { clientX: number; clientY: number }, scale: number): XZ {
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
  return [p.x / scale, p.y / scale];
}
export const isTyping = (e: KeyboardEvent) => ['INPUT', 'SELECT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName);

/**
 * The plan's zoom and pan: wheel at the pointer, middle-drag or Space-drag, and the + - keys.
 * Until the owner zooms, the plan follows `fit`. `pixel` is the size of one screen pixel in metres.
 */
export function usePlanFrame(svg: RefObject<SVGSVGElement | null>, fit: Frame, scale: number) {
  const [chosen, setChosen] = useState<Frame | null>(null);
  const [size, setSize] = useState({ width: 1, height: 1 });
  const [panning, setPanning] = useState<{ from: Frame; x: number; y: number } | null>(null);
  const space = useRef(false), frame = chosen ?? fit;
  const pixel = Math.max(frame.width / size.width, frame.depth / size.height);
  const zoom = (factor: number, at?: XZ) => setChosen(current => zoomAt(current ?? fit, at ?? centreOf(current ?? fit), factor));
  const latest = useRef(zoom);
  latest.current = zoom;

  // Measured before the first paint: until the size is known, handles would be drawn far too large.
  useLayoutEffect(() => {
    const el = svg.current!;
    const measure = () => setSize({ width: el.clientWidth || 1, height: el.clientHeight || 1 });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // React registers wheel listeners as passive, so the page would scroll along with the zoom.
    const wheel = (e: WheelEvent) => { e.preventDefault(); latest.current(Math.exp(-e.deltaY * .0015), planPoint(el, e, scale)); };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => { observer.disconnect(); el.removeEventListener('wheel', wheel); };
  }, [svg, scale]);
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (isTyping(e) || e.ctrlKey || e.metaKey) return;
      if (e.key === ' ' && (e.target as HTMLElement).tagName !== 'BUTTON') { space.current = true; e.preventDefault(); }
      else if (e.key === '+' || e.key === '=') latest.current(ZOOM_STEP);
      else if (e.key === '-') latest.current(1 / ZOOM_STEP);
    };
    const up = (e: KeyboardEvent) => { if (e.key === ' ') space.current = false; };
    const blur = () => { space.current = false; };
    addEventListener('keydown', down); addEventListener('keyup', up); addEventListener('blur', blur);
    return () => { removeEventListener('keydown', down); removeEventListener('keyup', up); removeEventListener('blur', blur); };
  }, []);

  /** Capture-phase handlers for the SVG, so a pan never reaches the item under the pointer. */
  const pan = {
    onPointerDownCapture: (e: React.PointerEvent) => {
      if (e.button !== 1 && !(e.button === 0 && space.current)) return;
      e.stopPropagation(); e.preventDefault();
      svg.current!.setPointerCapture(e.pointerId);
      setPanning({ from: frame, x: e.clientX, y: e.clientY });
    },
    onPointerMoveCapture: (e: React.PointerEvent) => {
      if (!panning) return;
      e.stopPropagation();
      setChosen(panBy(panning.from, [(panning.x - e.clientX) * pixel, (panning.y - e.clientY) * pixel]));
    },
    onPointerUpCapture: (e: React.PointerEvent) => { if (panning) { e.stopPropagation(); setPanning(null); } },
    onPointerCancelCapture: () => setPanning(null),
  };
  return { frame, pixel, zoom, show: setChosen, pan, panning: !!panning };
}
